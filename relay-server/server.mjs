#!/usr/bin/env node
/**
 * RingPilot Cloud Relay Server (环间智控 · 零依赖公网云服务器中继服务)
 *
 * 支持引擎：Codex · Claude · Antigravity
 * 链路位置：T-Rex 3 (@zos/ble 180B 分片) ⇄ 手机 Zepp App 伴侣 ⇄ [本云端中继服务] ⇄ 电脑端 desktop-agent
 *
 * 快速启动：
 *   PORT=8787 RELAY_SECRET="请替换为你的高强度私密口令" node relay-server/server.mjs
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function loadSiblingDotEnv() {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const envPath = path.join(dir, '.env');
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      let line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('export ')) line = line.slice(7).trim();
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      } else {
        const hashIdx = val.indexOf(' #');
        if (hashIdx !== -1) val = val.slice(0, hashIdx).trim();
      }
      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env
  }
}

loadSiblingDotEnv();

const MAX_BODY_BYTES = 262144; // 256 KB
const MAX_WAITERS = 24;
const MAX_WAIT_MS = 12000;
const MAX_DELTA_RING = 64;
const MAX_QUEUE_LEN = 64;
const WORKER_STALE_MS = 90 * 1000;
const AUTH_WINDOW_MS = 60 * 1000;
const AUTH_MAX_FAILURES = 20;

export function normalizeEngine(raw) {
  const e = String(raw || '').trim().toLowerCase();
  if (e === 'claude') return 'claude';
  if (e === 'antigravity') return 'antigravity';
  return 'codex';
}

export function engineDisplayName(engine) {
  const e = normalizeEngine(engine);
  if (e === 'claude') return 'Claude';
  if (e === 'antigravity') return 'Antigravity';
  return 'Codex';
}

function shortTime() {
  return new Date().toTimeString().slice(0, 8);
}

function constantTimeMatch(candidate, secret) {
  if (!candidate || !secret) return false;
  const a = crypto.createHash('sha256').update(String(candidate), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(secret), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function compactSession(s) {
  if (!s || typeof s !== 'object') return s;
  return {
    id: String(s.id || '').slice(0, 64),
    engine: normalizeEngine(s.engine),
    project: String(s.project || '').slice(0, 64),
    branch: String(s.branch || 'main').slice(0, 48),
    relayNode: String(s.relayNode || '').slice(0, 64),
    title: String(s.title || '').slice(0, 80),
    workspace: String(s.workspace || '').slice(0, 120),
    modelOrMode: String(s.modelOrMode || '').slice(0, 64),
    status: String(s.status || 'running').slice(0, 24),
    phase: String(s.phase || '').slice(0, 32),
    latestTime: String(s.latestTime || '').slice(0, 16),
    latestNarration: String(s.latestNarration || '').slice(0, 240),
    narrations: Array.isArray(s.narrations)
      ? s.narrations.slice(-6).map((n) => ({
          time: String(n?.time || '').slice(0, 16),
          text: String(n?.text || '').slice(0, 220),
        }))
      : [],
    diffAdd: Math.max(0, Number(s.diffAdd) || 0),
    diffDel: Math.max(0, Number(s.diffDel) || 0),
    updatedAt: Number(s.updatedAt) || Date.now(),
    changedFiles: Array.isArray(s.changedFiles)
      ? s.changedFiles.slice(0, 5).map((f) => ({
          path: String(f?.path || '').slice(0, 120),
          add: Math.max(0, Number(f?.add) || 0),
          del: Math.max(0, Number(f?.del) || 0),
        }))
      : [],
    pendingApproval:
      s.pendingApproval && typeof s.pendingApproval === 'object'
        ? {
            id: String(s.pendingApproval.id || '').slice(0, 48),
            risk: s.pendingApproval.risk === 'WRITE' ? 'WRITE' : 'SHELL',
            summary: String(s.pendingApproval.summary || '').slice(0, 140),
            command: String(s.pendingApproval.command || '').slice(0, 260),
            requestedAt: Number(s.pendingApproval.requestedAt) || Date.now(),
          }
        : null,
    logs: Array.isArray(s.logs)
      ? s.logs.slice(-6).map((l) => String(l || '').slice(0, 220))
      : [],
  };
}

function resolveSnapshotPath(dataDir, filename = 'relay-state.json') {
  if (!dataDir) return null;
  const baseDir = path.resolve(dataDir);
  const target = path.resolve(baseDir, filename);
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid RELAY_DATA_DIR snapshot path');
  }
  return { baseDir, target };
}

const MONITOR_ENGINES = ['codex', 'claude', 'antigravity'];
const MONITOR_PHASES = {
  running: '本轮进行中',
  activity: '正在处理任务',
  ended: '本轮结束',
  failed: '本轮失败',
  interrupted: '本轮已中断',
};
const MONITOR_ACTIVITIES = {
  command: '已执行命令',
  edit: '已处理文件修改',
  read: '已读取资料',
  search: '已执行搜索',
  tool: '已调用工具',
  tool_failed: '工具调用失败',
};
const MONITOR_HISTORY_MS = 24 * 60 * 60 * 1000;
const MONITOR_HEARTBEAT_TTL = 45000;
const OPEN_PHASES = { open: '会话已打开', running: '本轮进行中', idle: '等待下一轮', interrupted: '本轮已中断', failed: '本轮失败' };
const PROGRESS_LABELS = {
  ...OPEN_PHASES, idle: '本轮结束', command: '执行命令', edit: '修改文件', read: '读取文件', search: '搜索资料',
  tool: '调用工具', tool_failed: '工具返回错误', update: '更新任务进展', reply: '已生成回复', plan: '更新任务计划', steps: '记录步骤',
};

function validProgress(entry) {
  if (!entry || typeof entry.kind !== 'string' || !Object.hasOwn(PROGRESS_LABELS, entry.kind) ||
      !Number.isSafeInteger(entry.at) || entry.at <= 0 || entry.at > Date.now() + 300000) return false;
  if (entry.kind === 'steps') return Number.isSafeInteger(entry.count) && entry.count > 0;
  if (entry.kind === 'plan' && (entry.done !== undefined || entry.total !== undefined))
    return Number.isSafeInteger(entry.done) && Number.isSafeInteger(entry.total) && entry.total > 0 &&
      entry.done >= 0 && entry.done <= entry.total;
  return true;
}

function observedNarration(entry) {
  let text = PROGRESS_LABELS[entry.kind];
  if (entry.kind === 'steps') text = `已记录至第 ${entry.count} 步`;
  if (entry.kind === 'plan' && entry.total) text = `计划完成 ${entry.done}/${entry.total} 项`;
  return { at: entry.at, text };
}

function recentNarrations(observed, hooks) {
  const result = [];
  for (const row of [...observed, ...hooks].sort((a, b) => a.at - b.at)) {
    if (result.at(-1)?.text === row.text) result.pop();
    result.push(row);
  }
  return result.slice(-5);
}

function validCommentary(row) {
  return row && Number.isSafeInteger(row.at) && row.at > 0 && row.at <= Date.now() + 300000 &&
    typeof row.text === 'string' && row.text.length <= 320 && !!row.text.trim();
}

function recentCommentary(previous = [], incoming = []) {
  const result = [];
  for (const { at, text } of [...previous, ...incoming].sort((a, b) => a.at - b.at)) {
    if (!result.some(row => row.text === text && at - row.at <= 2000)) result.push({ at, text });
  }
  return result.slice(-3);
}

function validOpenSession(s) {
  return s && MONITOR_ENGINES.includes(s.engine) && typeof s.sessionId === 'string' &&
    /^[a-f0-9]{32}$/.test(s.sessionId) && Object.hasOwn(OPEN_PHASES, s.state) &&
    typeof s.title === 'string' && s.title.length <= 96 &&
    typeof s.project === 'string' && s.project.length <= 64 &&
    Number.isSafeInteger(s.updatedAt) && s.updatedAt >= 0 && s.updatedAt <= Date.now() + 300000 &&
    (s.turnStartedAt === undefined || (Number.isSafeInteger(s.turnStartedAt) && s.turnStartedAt >= 0 && s.turnStartedAt <= Date.now() + 300000)) &&
    (s.progress === undefined || (Array.isArray(s.progress) && s.progress.length <= 5 && s.progress.every(validProgress))) &&
    (s.commentary === undefined || (Array.isArray(s.commentary) && s.commentary.length <= 3 && s.commentary.every(validCommentary)));
}

function validMonitorEvent(event) {
  return Boolean(event &&
    typeof event.id === 'string' && /^[a-f0-9-]{36}$/.test(event.id) &&
    typeof event.sessionId === 'string' && /^[a-f0-9]{32}$/.test(event.sessionId) &&
    MONITOR_ENGINES.includes(event.engine) &&
    typeof event.kind === 'string' && Object.hasOwn(MONITOR_PHASES, event.kind) &&
    (event.kind !== 'activity' ||
      (typeof event.activity === 'string' && Object.hasOwn(MONITOR_ACTIVITIES, event.activity))) &&
    typeof event.project === 'string' && event.project.length <= 32 &&
    Number.isSafeInteger(event.at) && event.at > 0 && event.at <= Date.now() + 300000);
}

function inventoryCompletions(row, before, previousScanAt) {
  // The first inventory is a baseline. A historical idle session must not buzz the watch.
  const since = before?.updatedAt || previousScanAt;
  if (!since) return [];
  let active = !before || before.state === 'open' || before.state === 'running';
  let turnStart = row.turnStartedAt || 0;
  const completed = [];
  for (const step of row.progress || []) {
    if (step.at <= since) continue;
    if (step.kind === 'idle' || step.kind === 'failed') {
      if (active) {
        completed.push({ at: step.at, kind: step.kind === 'failed' ? 'failed' : 'ended', turnStart });
      }
      active = false;
    } else if (step.kind === 'interrupted') {
      active = false;
    } else if (step.kind !== 'steps' && step.kind !== 'open') {
      active = true;
      if (step.kind === 'running') turnStart = step.at;
    }
  }
  // Antigravity reports a transition to fully idle rather than a transcript end marker.
  const newGravityTurn = row.engine === 'antigravity' && turnStart > since && turnStart <= row.updatedAt;
  if (!completed.length && (before?.state === 'running' || newGravityTurn) && row.updatedAt > since &&
      (row.state === 'failed' || (row.engine === 'antigravity' && row.state === 'idle'))) {
    completed.push({ at: row.updatedAt, kind: row.state === 'failed' ? 'failed' : 'ended', turnStart });
  }
  return completed;
}

function recordTerminalAlert(alerts, alert, source, turnStart = 0) {
  if (alerts.some((old) => old.id === alert.id || old.pairedId === alert.id)) return;
  // Stop and the transcript timestamp describe the same finish on either side of a scan.
  // Pair each source once, retaining the ID already delivered to the watch.
  let match = -1;
  let closest = 30000;
  for (let i = 0; i < alerts.length; i++) {
    const old = alerts[i];
    if (old.sessionId !== alert.sessionId || old.phase !== alert.phase || old.pairedId ||
        (old.source || 'hook') === source || old.at < turnStart || alert.at < (old.turnStart || 0)) continue;
    const distance = Math.abs(alert.at - old.at);
    if (distance <= closest) { match = i; closest = distance; }
  }
  if (match >= 0) alerts[match] = { ...alerts[match], pairedId: alert.id };
  else alerts.push({ ...alert, source, turnStart });
}

function createMonitorState(snapshot) {
  const streamId = crypto.randomUUID();
  let revision = 1;
  let sessions = new Map();
  let accepted = new Map();
  let alerts = [];
  let openByNode = new Map();
  const inventorySeenAt = new Map();
  let lastHeartbeatAt = 0;
  if (snapshot && fs.existsSync(snapshot.target)) {
    const state = JSON.parse(fs.readFileSync(snapshot.target, 'utf8'));
    revision = state.rev;
    sessions = new Map(state.sessions.map((session) => [session.id, session]));
    accepted = new Map(state.accepted);
    alerts = state.alerts;
    openByNode = new Map(state.openByNode || []);
  }

  function update(body) {
    if (typeof body.nodeId !== 'string' || !body.nodeId.trim() || body.nodeId.length > 96 ||
        !Array.isArray(body.events) || body.events.length > 40 ||
        !body.events.every(validMonitorEvent) || (body.openSessions !== undefined &&
          (!Array.isArray(body.openSessions) || !body.openSessions.every(validOpenSession)))) return null;

    const now = Date.now();
    const cutoff = now - MONITOR_HISTORY_MS;
    const nextSessions = new Map(sessions);
    const nextOpen = new Map(openByNode);
    const closedWithCommentary = [];
    const nextAccepted = new Map(Array.from(accepted).filter(([, at]) => at >= cutoff));
    const nextAlerts = alerts.filter((alert) => alert.at >= cutoff);
    const alertIds = new Set(nextAlerts.map((alert) => alert.id));
    let changed = false;
    if (body.openSessions !== undefined) {
      const previous = new Map((openByNode.get(body.nodeId) || []).map(s => [s.engine + ':' + s.sessionId, s]));
      const observed = body.openSessions.map(({ engine, sessionId, title, project, state, updatedAt, turnStartedAt, progress = [], commentary }) => {
        const row = { engine, sessionId, title, project, state, updatedAt, turnStartedAt, narrations: progress.map(observedNarration) };
        if (commentary) row.commentary = recentCommentary(previous.get(engine + ':' + sessionId)?.commentary, commentary);
        return row;
      });
      if (JSON.stringify(observed) !== JSON.stringify(openByNode.get(body.nodeId))) {
        const stillOpen = new Set(observed.map(row => row.engine + ':' + row.sessionId));
        for (const [id, row] of previous) {
          if (row.commentary?.length && !stillOpen.has(id)) closedWithCommentary.push([id, row]);
        }
        for (const row of body.openSessions) {
          const id = row.engine + ':' + row.sessionId;
          for (const end of inventoryCompletions(row, previous.get(id), inventorySeenAt.get(body.nodeId))) {
            if (end.at < cutoff) continue;
            recordTerminalAlert(nextAlerts, {
              id: 'observed:' + id + ':' + end.kind + ':' + end.at, sessionId: id, engine: row.engine,
              project: row.project || row.title, phase: MONITOR_PHASES[end.kind], at: end.at,
            }, 'inventory', end.turnStart);
          }
        }
        nextOpen.set(body.nodeId, observed);
        changed = true;
      }
    }
    for (const event of body.events) {
      if (nextAccepted.has(event.id) || alertIds.has(event.id)) continue;
      nextAccepted.set(event.id, now);
      changed = true;
      if (event.at < cutoff) continue;

      const id = `${event.engine}:${event.sessionId}`;
      const previous = nextSessions.get(id);
      const phase = event.kind === 'activity' ? MONITOR_ACTIVITIES[event.activity] : MONITOR_PHASES[event.kind];
      const status = event.kind === 'failed' ? 'error'
        : (event.kind === 'running' || event.kind === 'activity' ? 'running' : 'idle');
      if (event.kind === 'ended' || event.kind === 'failed') {
        recordTerminalAlert(nextAlerts, {
          id: event.id, sessionId: id, engine: event.engine, project: event.project,
          phase, at: event.at,
        }, 'hook');
      }
      if (previous && previous.updatedAt > event.at) continue;
      if (previous?.status === 'running' && event.kind === 'running') {
        nextSessions.set(id, { ...previous, updatedAt: event.at });
        continue;
      }
      const narrations = [...(previous?.narrations || [])];
      if (narrations.at(-1)?.text !== phase) narrations.push({ at: event.at, text: phase });
      nextSessions.set(id, {
        ...previous,
        id, engine: event.engine, project: event.project, status, phase,
        state: event.kind, updatedAt: event.at, narrations: narrations.slice(-6),
      });
    }

    for (const [id, row] of closedWithCommentary) {
      const hook = nextSessions.get(id);
      const useHook = hook && hook.updatedAt >= row.updatedAt;
      nextSessions.set(id, {
        id, engine: row.engine, title: row.title, project: row.project || hook?.project || '',
        state: useHook ? hook.state : row.state,
        status: useHook ? hook.status : row.state === 'running' ? 'running' : row.state === 'failed' ? 'error' : 'idle',
        phase: useHook ? hook.phase : OPEN_PHASES[row.state],
        updatedAt: Math.max(row.updatedAt, hook?.updatedAt || 0),
        narrations: recentNarrations(row.narrations || [], hook?.narrations || []), commentary: row.commentary,
      });
    }

    if (changed) {
      const ordered = Array.from(nextSessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      const keptSessions = MONITOR_ENGINES.flatMap((engine) =>
        ordered.filter((item) => item.engine === engine).slice(0, 12));
      const state = {
        rev: revision + 1,
        sessions: keptSessions,
        accepted: Array.from(nextAccepted).slice(-4096),
        alerts: nextAlerts.slice(-256),
        openByNode: Array.from(nextOpen),
      };
      if (snapshot) {
        fs.mkdirSync(snapshot.baseDir, { recursive: true, mode: 0o700 });
        const temp = snapshot.target + '.tmp';
        fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
        fs.renameSync(temp, snapshot.target);
      }
      sessions = new Map(keptSessions.map((item) => [item.id, item]));
      accepted = new Map(state.accepted);
      alerts = state.alerts;
      openByNode = nextOpen;
      revision = state.rev;
    }

    if (body.openSessions !== undefined) inventorySeenAt.set(body.nodeId, now);
    lastHeartbeatAt = now;
    return { changed, acceptedEventIds: body.events.map((event) => event.id) };
  }

  function read(cursorStream, cursorRev, includeCommentary) {
    const changed = cursorStream !== streamId || cursorRev !== revision;
    const result = {
      ok: true, streamId, rev: revision, changed,
      workerOnline: Date.now() - lastHeartbeatAt <= MONITOR_HEARTBEAT_TTL,
    };
    if (changed) {
      const ordered = Array.from(sessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      const open = new Map();
      for (const group of openByNode.values()) {
        for (const item of group) {
          const id = item.engine + ':' + item.sessionId;
          const event = sessions.get(id);
          const observed = item.narrations || [];
          const useEvent = event && (event.updatedAt >= item.updatedAt || (item.state === 'open' && !observed.length));
          const status = item.state === 'running' ? 'running' : item.state === 'failed' ? 'error' : 'idle';
          const showActivity = item.state === 'open' || item.state === 'running';
          const phase = (showActivity && observed.at(-1)?.text) || OPEN_PHASES[item.state];
          const view = {
            id, engine: item.engine, title: item.title, project: item.project || event?.project || '',
            state: useEvent ? event.state : item.state, status: useEvent ? event.status : status,
            phase: useEvent ? event.phase : phase,
            updatedAt: Math.max(item.updatedAt, event?.updatedAt || 0),
            narrations: recentNarrations(observed, event?.narrations || []), open: true,
          };
          if (includeCommentary && item.commentary?.length) view.commentary = item.commentary;
          if (!open.has(id) || open.get(id).updatedAt < view.updatedAt) open.set(id, view);
        }
      }
      const recent = MONITOR_ENGINES.flatMap((engine) => ordered.filter((item) =>
        !open.has(item.id) && item.engine === engine && item.updatedAt >= Date.now() - MONITOR_HISTORY_MS).slice(0, 3));
      result.sessions = [...open.values()].sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') ||
        b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)).concat(recent.map(({ commentary, ...row }) =>
        includeCommentary && commentary?.length ? { ...row, commentary } : row));
      result.alerts = alerts.filter((alert) => alert.at >= Date.now() - MONITOR_HISTORY_MS)
        .map(({ id, sessionId, engine, project, phase, at }) => ({ id, sessionId, engine, project, phase, at }));
    }
    return result;
  }

  return { update, read };
}

export function createRelayServer(options = {}) {
  const relaySecret = String(options.relaySecret ?? process.env.RELAY_SECRET ?? '').trim();
  const publishToken = String(options.publishToken ?? process.env.RELAY_PUBLISH_TOKEN ?? '').trim();
  const readToken = String(options.readToken ?? process.env.RELAY_READ_TOKEN ?? '').trim();
  const allowedOrigin = String(options.allowedOrigin ?? process.env.ALLOWED_ORIGIN ?? '').trim();
  const dataDir = String(options.dataDir ?? process.env.RELAY_DATA_DIR ?? '').trim();
  const monitoring = Boolean(publishToken || readToken);

  if (monitoring && (publishToken.length < 16 || readToken.length < 16 || publishToken === readToken)) {
    throw new Error('监控模式需要分别设置至少 16 位的 RELAY_PUBLISH_TOKEN 和 RELAY_READ_TOKEN');
  }
  if (!monitoring && !relaySecret) {
    throw new Error('请在 .env 设置 RELAY_PUBLISH_TOKEN 和 RELAY_READ_TOKEN');
  }
  if (!monitoring && relaySecret.length < 6) {
    throw new Error(
      'RELAY_SECRET 未配置或长度不足 6 位，请通过环境变量 RELAY_SECRET 设置高强度中继口令。'
    );
  }

  const monitor = monitoring ? createMonitorState(resolveSnapshotPath(dataDir, 'monitor-state.json')) : null;
  const snapshotConfig = monitoring ? null : resolveSnapshotPath(dataDir);
  const sessions = new Map();
  const workers = new Map();
  const commandQueue = [];
  const recentDeltaEvents = [];
  const stateWaiters = new Set();
  const workerWaiters = new Set();
  const authFailures = new Map();
  let relayRevision = 1;
  let saveTimer = null;

  if (snapshotConfig && fs.existsSync(snapshotConfig.target)) {
    try {
      const raw = JSON.parse(fs.readFileSync(snapshotConfig.target, 'utf8'));
      if (typeof raw?.rev === 'number' && raw.rev >= 1) {
        relayRevision = Math.floor(raw.rev);
      }
      if (Array.isArray(raw?.sessions)) {
        for (const item of raw.sessions.slice(0, 40)) {
          if (item && typeof item.id === 'string') {
            sessions.set(item.id, compactSession(item));
          }
        }
      }
    } catch {
      // Ignore corrupted snapshot and start fresh
    }
  }

  function scheduleSnapshotFlush() {
    if (!snapshotConfig) return;
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        fs.mkdirSync(snapshotConfig.baseDir, { recursive: true });
        const tmpFile = `${snapshotConfig.target}.tmp`;
        const payload = JSON.stringify(
          {
            rev: relayRevision,
            savedAt: Date.now(),
            sessions: Array.from(sessions.values()),
          },
          null,
          2
        );
        fs.writeFileSync(tmpFile, payload, { encoding: 'utf8', mode: 0o600 });
        fs.renameSync(tmpFile, snapshotConfig.target);
      } catch {
        // Non-fatal persistence warning
      }
    }, 250);
  }

  function pruneStaleWorkers() {
    const cutoff = Date.now() - WORKER_STALE_MS;
    for (const [id, info] of workers.entries()) {
      if ((info.lastHeartbeatAt || 0) < cutoff) {
        workers.delete(id);
      }
    }
  }

  function clientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim().slice(0, 64);
    }
    return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
  }

  function isRateLimited(ip) {
    const entry = authFailures.get(ip);
    if (!entry) return false;
    if (Date.now() - entry.windowStart > AUTH_WINDOW_MS) {
      authFailures.delete(ip);
      return false;
    }
    return entry.count >= AUTH_MAX_FAILURES;
  }

  function recordAuthFailure(ip) {
    const now = Date.now();
    const entry = authFailures.get(ip);
    if (!entry || now - entry.windowStart > AUTH_WINDOW_MS) {
      authFailures.set(ip, { count: 1, windowStart: now });
      return;
    }
    entry.count += 1;
  }

  function verifyAuth(req, secret = relaySecret) {
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Bearer ')) return false;
    const token = header.slice(7).trim();
    return constantTimeMatch(token, secret);
  }

  function sendJson(req, res, status, payload) {
    if (res.writableEnded) return;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    const reqOrigin = req.headers.origin;
    if (allowedOrigin && reqOrigin === allowedOrigin) {
      headers['Access-Control-Allow-Origin'] = allowedOrigin;
      headers['Vary'] = 'Origin';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(payload));
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let byteLen = 0;
      req.on('data', (chunk) => {
        byteLen += chunk.length;
        if (byteLen > MAX_BODY_BYTES) {
          reject(new Error('PAYLOAD_TOO_LARGE'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!chunks.length) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
        } catch {
          reject(new Error('INVALID_JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  function sortedSessions(compact = false) {
    const list = Array.from(sessions.values()).sort(
      (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
    );
    return compact ? list.map(compactSession) : list;
  }

  function recordDelta(evt) {
    relayRevision += 1;
    recentDeltaEvents.push({
      ...evt,
      rev: relayRevision,
      seq: `rev_${relayRevision}`,
    });
    while (recentDeltaEvents.length > MAX_DELTA_RING) {
      recentDeltaEvents.shift();
    }
    scheduleSnapshotFlush();
    for (const waiter of Array.from(stateWaiters)) {
      waiter.cleanup();
      waiter.resolve();
    }
    return relayRevision;
  }

  function enqueueCommand(cmd) {
    commandQueue.push(cmd);
    while (commandQueue.length > MAX_QUEUE_LEN) {
      commandQueue.shift();
    }
    for (const waiter of Array.from(workerWaiters)) {
      waiter.cleanup();
      waiter.resolve();
    }
  }

  function clampWaitMs(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(MAX_WAIT_MS, Math.floor(n));
  }

  function waitOnPool(pool, waitMs, connection) {
    if (waitMs <= 0 || pool.size >= MAX_WAITERS) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      const waiter = {
        resolve: finish,
        cleanup: () => {
          clearTimeout(timer);
          pool.delete(waiter);
          connection.off('close', onClose);
        },
      };
      const onClose = () => {
        waiter.cleanup();
        finish();
      };
      const timer = setTimeout(() => {
        waiter.cleanup();
        finish();
      }, waitMs);
      pool.add(waiter);
      connection.on('close', onClose);
    });
  }

  function appendNarration(session, text) {
    const tm = shortTime();
    session.latestTime = tm;
    session.latestNarration = text;
    session.narrations = (Array.isArray(session.narrations) ? session.narrations : [])
      .concat([{ time: tm, text }])
      .slice(-24);
    session.updatedAt = Date.now();
    const tag = `[${engineDisplayName(session.engine)} 播报]`;
    session.logs = (Array.isArray(session.logs) ? session.logs : [])
      .concat([`[${tm}] ${tag} ${text}`])
      .slice(-30);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        return sendJson(req, res, 204, {});
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (monitor) {
        const isRead = req.method === 'GET' && url.pathname === '/api/v1/relay/state';
        const isPublish = req.method === 'POST' && url.pathname === '/api/v1/relay/worker/sync';
        if (req.method === 'GET' && url.pathname === '/api/v1/relay/health') {
          return sendJson(req, res, 200, { ok: true, mode: 'monitor', authAuthorized: verifyAuth(req, readToken) });
        }
        if (!isRead && !isPublish) {
          return sendJson(req, res, 404, { ok: false, error: 'Route not found' });
        }
        const ip = clientIp(req);
        if (isRateLimited(ip)) return sendJson(req, res, 429, { ok: false, error: 'Rate limited' });
        if (!verifyAuth(req, isRead ? readToken : publishToken)) {
          recordAuthFailure(ip);
          return sendJson(req, res, 401, { ok: false, error: 'Unauthorized relay token' });
        }
        if (isPublish) {
          const update = monitor.update(await readJsonBody(req));
          if (!update) return sendJson(req, res, 400, { ok: false, error: 'Invalid monitor events' });
          if (update.changed) {
            for (const waiter of Array.from(stateWaiters)) {
              waiter.cleanup();
              waiter.resolve();
            }
          }
          return sendJson(req, res, 200, { ok: true, acceptedEventIds: update.acceptedEventIds });
        }

        const stream = url.searchParams.get('streamId');
        const revision = Number(url.searchParams.get('sinceRev'));
        const includeCommentary = url.searchParams.get('commentary') === '1';
        const state = monitor.read(stream, revision, includeCommentary);
        if (state.changed) return sendJson(req, res, 200, state);
        await waitOnPool(stateWaiters, clampWaitMs(url.searchParams.get('waitMs')), res);
        if (res.destroyed) return;
        return sendJson(req, res, 200, monitor.read(stream, revision, includeCommentary));
      }
      pruneStaleWorkers();

      // Public liveness probe (never leaks session/node contents when unauthenticated)
      if (
        req.method === 'GET' &&
        (url.pathname === '/api/v1/relay/health' || url.pathname === '/api/v1/health')
      ) {
        const authorized = verifyAuth(req);
        return sendJson(req, res, 200, {
          ok: true,
          mode: 'cloud_relay',
          authConfigured: true,
          authAuthorized: authorized,
          ...(authorized
            ? {
                rev: relayRevision,
                activeNodes: workers.size,
                activeSessions: sessions.size,
              }
            : {}),
          ts: Date.now(),
        });
      }

      const ip = clientIp(req);
      if (isRateLimited(ip)) {
        return sendJson(req, res, 429, {
          ok: false,
          error: '鉴权失败次数过多，请 1 分钟后重试',
        });
      }

      if (!verifyAuth(req)) {
        recordAuthFailure(ip);
        return sendJson(req, res, 401, {
          ok: false,
          error: 'Unauthorized relay token',
        });
      }

      if (
        req.method === 'GET' &&
        (url.pathname === '/api/v1/relay/state' || url.pathname === '/api/v1/sessions')
      ) {
        const sinceRevRaw = Number(url.searchParams.get('sinceRev') || 0);
        const sinceRev =
          Number.isFinite(sinceRevRaw) && sinceRevRaw > 0 ? Math.floor(sinceRevRaw) : 0;
        const compact = url.searchParams.get('compact') === '1';
        const waitMs = clampWaitMs(url.searchParams.get('waitMs'));

        if (sinceRev > 0 && sinceRev >= relayRevision && waitMs > 0) {
          await waitOnPool(stateWaiters, waitMs, req);
        }
        if (res.writableEnded) return;

        if (sinceRev > 0 && sinceRev >= relayRevision) {
          return sendJson(req, res, 200, {
            ok: true,
            rev: relayRevision,
            changed: false,
            activeNodes: workers.size,
            queuedCommands: commandQueue.length,
          });
        }

        if (
          sinceRev > 0 &&
          recentDeltaEvents.length > 0 &&
          sinceRev >= recentDeltaEvents[0].rev - 1
        ) {
          const deltaEvents = recentDeltaEvents
            .filter((e) => e.rev > sinceRev)
            .map((e) => (compact && e.session ? { ...e, session: compactSession(e.session) } : e));
          return sendJson(req, res, 200, {
            ok: true,
            rev: relayRevision,
            changed: true,
            deltaOnly: true,
            deltaEvents,
            activeNodes: workers.size,
            queuedCommands: commandQueue.length,
          });
        }

        return sendJson(req, res, 200, {
          ok: true,
          rev: relayRevision,
          changed: true,
          nodes: Array.from(workers.values()),
          sessions: sortedSessions(compact),
          queuedCommands: commandQueue.length,
        });
      }

      if (
        req.method === 'POST' &&
        (url.pathname === '/api/v1/relay/narration' || url.pathname === '/api/v1/narration')
      ) {
        const body = await readJsonBody(req);
        const text = String(body.text || '').trim().slice(0, 400);
        if (!text) {
          return sendJson(req, res, 400, { ok: false, error: '播报内容不能为空' });
        }

        const engine = normalizeEngine(body.engine);
        const dispName = engineDisplayName(engine);
        const defaultProj =
          engine === 'claude'
            ? 'claude-workspace'
            : engine === 'antigravity'
              ? 'antigravity-workspace'
              : 'codex-repo';
        const sessionId = String(body.sessionId || `${engine}_live`).trim().slice(0, 64);
        const existing = sessions.get(sessionId) || {
          id: sessionId,
          engine,
          project: String(body.project || defaultProj).slice(0, 64),
          branch: String(body.branch || 'main').slice(0, 48),
          relayNode: String(body.relayNode || 'workstation-01').slice(0, 64),
          title: String(body.title || `${dispName}：实时任务`).slice(0, 80),
          workspace: String(body.workspace || `~/work/${defaultProj}`).slice(0, 120),
          modelOrMode: `${dispName} · Cloud Relay`,
          status: 'running',
          phase: '实时播报中',
          latestTime: shortTime(),
          latestNarration: text,
          narrations: [],
          diffAdd: Math.max(0, Number(body.diffAdd) || 0),
          diffDel: Math.max(0, Number(body.diffDel) || 0),
          updatedAt: Date.now(),
          changedFiles: [],
          pendingApproval: null,
          logs: [],
        };

        if (typeof body.diffAdd === 'number' && Number.isFinite(body.diffAdd)) {
          existing.diffAdd = Math.max(0, Math.floor(body.diffAdd));
        }
        if (typeof body.diffDel === 'number' && Number.isFinite(body.diffDel)) {
          existing.diffDel = Math.max(0, Math.floor(body.diffDel));
        }
        if (typeof body.status === 'string' && body.status) {
          existing.status = body.status.slice(0, 24);
        } else if (existing.status === 'idle') {
          existing.status = 'running';
        }
        if (typeof body.phase === 'string' && body.phase) {
          existing.phase = body.phase.slice(0, 32);
        }

        appendNarration(existing, text);
        sessions.set(sessionId, existing);
        recordDelta({
          type: 'PUSH_NARRATION',
          sessionId,
          engine,
          status: existing.status,
          phase: existing.phase,
          diffAdd: existing.diffAdd,
          diffDel: existing.diffDel,
          text,
        });
        return sendJson(req, res, 200, {
          ok: true,
          rev: relayRevision,
          sessions: sortedSessions(),
        });
      }

      if (
        req.method === 'POST' &&
        (url.pathname === '/api/v1/relay/dispatch' || url.pathname === '/api/v1/dispatch')
      ) {
        const body = await readJsonBody(req);
        const engine = normalizeEngine(body.engine);
        const dispName = engineDisplayName(engine);
        const prompt = String(body.prompt || '').trim().slice(0, 500);
        if (!prompt) {
          return sendJson(req, res, 400, { ok: false, error: '指令内容不能为空' });
        }

        const defaultProj =
          engine === 'claude'
            ? 'claude-workspace'
            : engine === 'antigravity'
              ? 'antigravity-workspace'
              : 'codex-repo';
        const sessionId = String(body.sessionId || `${engine}_${Date.now()}`).trim().slice(0, 64);
        const firstMsg = `已收到手表指令「${prompt}」，正在唤醒电脑端 ${dispName} 守护进程...`;
        const existing = sessions.get(sessionId) || {
          id: sessionId,
          engine,
          project: defaultProj,
          branch: 'main',
          relayNode: '等待开发机认领',
          title: `${dispName}：${prompt.slice(0, 14)}`,
          workspace: `~/work/${defaultProj}`,
          modelOrMode: `${dispName} · Cloud Relay`,
          status: 'running',
          phase: '云端已入队',
          latestTime: shortTime(),
          latestNarration: firstMsg,
          narrations: [],
          diffAdd: 0,
          diffDel: 0,
          updatedAt: Date.now(),
          changedFiles: [],
          pendingApproval: null,
          logs: [],
        };

        existing.status = 'running';
        existing.phase = '云端已入队';
        existing.pendingApproval = null;
        appendNarration(existing, firstMsg);
        sessions.set(sessionId, existing);

        recordDelta({
          type: 'SESSION_UPDATED',
          sessionId,
          engine,
          status: existing.status,
          phase: existing.phase,
          text: firstMsg,
          session: existing,
        });

        enqueueCommand({
          id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
          actionType: 'DISPATCH',
          payload: { sessionId, engine, prompt },
        });

        return sendJson(req, res, 200, {
          ok: true,
          rev: relayRevision,
          sessionId,
          sessions: sortedSessions(),
        });
      }

      if (
        req.method === 'POST' &&
        (url.pathname === '/api/v1/relay/approval' || url.pathname === '/api/v1/approval')
      ) {
        const body = await readJsonBody(req);
        const sessionId = String(body.sessionId || '').trim().slice(0, 64);
        const approved = Boolean(body.approved);
        const s = sessions.get(sessionId);
        const approvalId = s?.pendingApproval?.id || String(body.approvalId || '');

        if (s) {
          s.pendingApproval = null;
          s.status = approved ? 'running' : 'paused';
          s.phase = approved ? '已授权执行' : '已拦截挂起';
          appendNarration(
            s,
            approved
              ? '收到手表放行确认，已通知电脑端继续执行待审命令。'
              : '收到手表拦截指令，已通知电脑端中止该高危操作。'
          );
          recordDelta({
            type: 'SESSION_UPDATED',
            sessionId: s.id,
            engine: s.engine,
            status: s.status,
            phase: s.phase,
            text: s.latestNarration,
            session: s,
          });
        }

        enqueueCommand({
          id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
          actionType: 'APPROVAL',
          payload: { sessionId, approvalId, approved },
        });

        return sendJson(req, res, 200, {
          ok: true,
          rev: relayRevision,
          sessions: sortedSessions(),
        });
      }

      if (
        req.method === 'POST' &&
        (url.pathname === '/api/v1/relay/action' || url.pathname === '/api/v1/action')
      ) {
        const body = await readJsonBody(req);
        const sessionId = String(body.sessionId || '').trim().slice(0, 64);
        const action = String(body.action || '').trim().slice(0, 32);
        const s = sessions.get(sessionId);

        if (s) {
          if (action === 'pause') {
            s.status = 'paused';
            s.phase = '已暂停';
            appendNarration(s, '收到手表暂停指令，当前任务已挂起。');
          } else if (action === 'resume') {
            s.status = 'running';
            s.phase = '实时播报中';
            appendNarration(s, '收到手表恢复运行指令，继续执行当前会话。');
          } else if (action === 'run_tests') {
            s.status = 'running';
            s.phase = '测试运行中';
            appendNarration(s, '收到手表单元测试指令，已通知开发机运行测试套件...');
          } else if (action === 'stop') {
            s.status = 'idle';
            s.phase = '已终止';
            s.pendingApproval = null;
            appendNarration(s, '已按手表指令安全终止当前轮次任务。');
          }
          recordDelta({
            type: 'SESSION_UPDATED',
            sessionId: s.id,
            engine: s.engine,
            status: s.status,
            phase: s.phase,
            text: s.latestNarration,
            session: s,
          });
        }

        enqueueCommand({
          id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
          actionType: 'ACTION',
          payload: { sessionId, action },
        });

        return sendJson(req, res, 200, {
          ok: true,
          rev: relayRevision,
          sessions: sortedSessions(),
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/v1/relay/worker/sync') {
        const body = await readJsonBody(req);
        const nodeId = String(body.nodeId || 'dev-node-1').trim().slice(0, 64);
        const engines = Array.isArray(body.engines)
          ? body.engines.map(normalizeEngine).slice(0, 6)
          : ['codex', 'claude', 'antigravity'];

        workers.set(nodeId, {
          nodeId,
          label: String(body.label || nodeId).trim().slice(0, 64),
          engines,
          lastHeartbeatAt: Date.now(),
        });

        if (Array.isArray(body.sessions)) {
          for (const rawItem of body.sessions.slice(0, 30)) {
            if (rawItem && typeof rawItem.id === 'string') {
              const item = {
                ...rawItem,
                id: String(rawItem.id).slice(0, 64),
                engine: normalizeEngine(rawItem.engine),
                updatedAt: Number(rawItem.updatedAt) || Date.now(),
              };
              const prev = sessions.get(item.id);
              const prevApr = prev?.pendingApproval?.id || '';
              const nextApr = item.pendingApproval?.id || '';
              const aprAdded =
                item.status === 'waiting_approval' && Boolean(nextApr) && nextApr !== prevApr;
              const narrChanged =
                !prev ||
                (Boolean(item.latestNarration) && prev.latestNarration !== item.latestNarration);
              const metaChanged =
                !prev ||
                prev.status !== item.status ||
                prev.diffAdd !== item.diffAdd ||
                prev.diffDel !== item.diffDel ||
                prevApr !== nextApr;

              sessions.set(item.id, item);

              if (aprAdded) {
                recordDelta({
                  type: 'PUSH_APPROVAL',
                  sessionId: item.id,
                  engine: item.engine,
                  session: item,
                });
              } else if (narrChanged && item.latestNarration) {
                recordDelta({
                  type: 'PUSH_NARRATION',
                  sessionId: item.id,
                  engine: item.engine,
                  status: item.status,
                  phase: item.phase,
                  diffAdd: item.diffAdd,
                  diffDel: item.diffDel,
                  text: item.latestNarration,
                });
              } else if (metaChanged) {
                recordDelta({
                  type: 'SESSION_UPDATED',
                  sessionId: item.id,
                  engine: item.engine,
                  status: item.status,
                  phase: item.phase,
                  session: item,
                });
              }
            }
          }
        }

        const waitMs = clampWaitMs(body.waitMs);
        if (commandQueue.length === 0 && waitMs > 0) {
          await waitOnPool(workerWaiters, waitMs, req);
        }
        if (res.writableEnded) return;

        const commands = commandQueue.splice(0, commandQueue.length);
        return sendJson(req, res, 200, {
          ok: true,
          rev: relayRevision,
          commands,
          ts: Date.now(),
        });
      }

      return sendJson(req, res, 404, { ok: false, error: 'Route not found' });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'PAYLOAD_TOO_LARGE') {
        return sendJson(req, res, 413, { ok: false, error: 'Payload too large' });
      }
      if (code === 'INVALID_JSON') {
        return sendJson(req, res, 400, { ok: false, error: 'Invalid JSON body' });
      }
      return sendJson(req, res, 500, { ok: false, error: 'Internal relay error' });
    }
  });

  function closeGracefully() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    for (const w of Array.from(stateWaiters)) {
      w.cleanup();
      w.resolve();
    }
    for (const w of Array.from(workerWaiters)) {
      w.cleanup();
      w.resolve();
    }
    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  return { server, closeGracefully, sessions, workers };
}

export function startCliRelayServer() {
  const port = Number(process.env.PORT || 8787);
  const host = String(process.env.HOST || '0.0.0.0');
  let instance;
  try {
    instance = createRelayServer();
  } catch (err) {
    console.error(`[RingPilot Relay] 启动失败: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  instance.server.listen(port, host, () => {
    console.log(`[RingPilot Cloud Relay] Listening on http://${host}:${port}`);
    console.log('[RingPilot Cloud Relay] Supported engines: Codex · Claude · Antigravity');
  });

  const shutdown = () => {
    void instance.closeGracefully().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return instance;
}

const isDirectEntry =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  startCliRelayServer();
}
