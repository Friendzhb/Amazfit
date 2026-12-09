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

function resolveSnapshotPath(dataDir) {
  if (!dataDir) return null;
  const baseDir = path.resolve(dataDir);
  const target = path.resolve(baseDir, 'relay-state.json');
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid RELAY_DATA_DIR snapshot path');
  }
  return { baseDir, target };
}

export function createRelayServer(options = {}) {
  const relaySecret = String(options.relaySecret ?? process.env.RELAY_SECRET ?? '').trim();
  const allowedOrigin = String(options.allowedOrigin ?? process.env.ALLOWED_ORIGIN ?? '').trim();
  const dataDir = String(options.dataDir ?? process.env.RELAY_DATA_DIR ?? '').trim();

  if (!relaySecret || relaySecret.length < 6) {
    throw new Error(
      'RELAY_SECRET 未配置或长度不足 6 位，请通过环境变量 RELAY_SECRET 设置高强度中继口令。'
    );
  }

  const snapshotConfig = dataDir ? resolveSnapshotPath(dataDir) : null;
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

  function verifyAuth(req) {
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Bearer ')) return false;
    const token = header.slice(7).trim();
    return constantTimeMatch(token, relaySecret);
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
      let raw = '';
      let byteLen = 0;
      req.on('data', (chunk) => {
        byteLen += chunk.length;
        if (byteLen > MAX_BODY_BYTES) {
          reject(new Error('PAYLOAD_TOO_LARGE'));
          req.destroy();
          return;
        }
        raw += chunk.toString('utf8');
      });
      req.on('end', () => {
        if (!raw) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(raw);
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

  function waitOnPool(pool, waitMs, req) {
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
          req.off('close', onClose);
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
      req.on('close', onClose);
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
