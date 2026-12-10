#!/usr/bin/env node
/**
 * RingPilot Desktop Adapter & Local Companion Console (电脑端三引擎适配守护进程 + 本地控制台)
 *
 * 兼容系统：macOS · Windows · Linux (零第三方依赖，Node.js >= 18)
 * 统一适配引擎：
 *   - Codex       (`codex exec --json`)
 *   - Claude      (`claude -p --output-format stream-json --verbose` 及 Claude Code Hooks)
 *   - Antigravity (`~/.gemini/antigravity/brain/<session>/task.md` 实时脑图追踪)
 *
 * 启动示例：
 *   RELAY_URL="http://你的云服务器IP:8787" \
 *   RELAY_SECRET="你的中继口令" \
 *   NODE_ID="MacBook-Pro" \
 *   WORKDIR="/path/to/your/repo" \
 *   node desktop-agent/agent.mjs
 *
 * 启动后自动在本机回环地址开启电脑端控制台：http://127.0.0.1:8788
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startMonitorAgent } from './monitor.mjs';
import {
  normalizeEngine,
  engineTitleName,
  stripAnsi,
  extractHumanNarrationFromLine,
  extractAntigravityTaskNarration,
  parseDotEnvText,
} from './streamParser.mjs';

function loadSiblingDotEnv() {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const envPath = path.join(dir, '.env');
    if (!fs.existsSync(envPath)) return;
    const parsed = parseDotEnvText(fs.readFileSync(envPath, 'utf8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (process.env[k] === undefined || process.env[k] === '') {
        process.env[k] = v;
      }
    }
  } catch {
    // Ignore unreadable .env
  }
}

loadSiblingDotEnv();

const DESKTOP_UI_HOST = '127.0.0.1'; // 严格绑定本机回环网卡，拒绝外部局域网未授权访问
const DESKTOP_UI_PORT = Number(process.env.DESKTOP_UI_PORT || 8788);
const LAN_PORT = Number(process.env.PORT || 8787);
const RELAY_URL = (process.env.RELAY_URL || '').trim().replace(/\/+$/, '');
const SECRET = (process.env.RELAY_SECRET || process.env.BRIDGE_SECRET || '').trim();
const NODE_ID = (process.env.NODE_ID || os.hostname() || 'workstation-01').trim().slice(0, 48);
const WORKDIR = path.resolve(process.env.WORKDIR || process.cwd());
const ALLOWED_ORIGIN = (process.env.ALLOWED_ORIGIN || '').trim();
const AG_BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');

// 进程内存级本地控制台防跨站令牌（绝不落盘或写入 localStorage）
const LOCAL_UI_TOKEN = crypto.randomBytes(24).toString('hex');

const sessions = new Map();
const childProcs = new Map();
const pendingNarrationTimers = new Map();
const approvalGateWaiters = new Map(); // sessionId -> Set<{ resolve, timer }>

let lastSeenAgLine = '';
let localRevision = 1;
let sessionsDirty = true;
let relayConnected = false;
let relayLastSyncAt = 0;
let relayLastError = '';
let stopRequested = false;

function shortTime() {
  return new Date().toTimeString().slice(0, 8);
}

function clock() {
  return '[' + shortTime() + ']';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function constantTimeMatch(candidate, expected) {
  if (!candidate || !expected) return false;
  const a = crypto.createHash('sha256').update(String(candidate), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function validateRelayBaseUrl(rawUrl) {
  if (!rawUrl) return '';
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('RELAY_URL 仅支持 http:// 或 https:// 协议');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function bumpLocalRevision() {
  localRevision += 1;
  sessionsDirty = true;
}

function compactSession(s) {
  if (!s || typeof s !== 'object') return s;
  return {
    ...s,
    latestNarration: String(s.latestNarration || '').slice(0, 240),
    narrations: Array.isArray(s.narrations)
      ? s.narrations.slice(-6).map((n) => ({
          time: String(n.time || ''),
          text: String(n.text || '').slice(0, 220),
        }))
      : [],
    changedFiles: Array.isArray(s.changedFiles) ? s.changedFiles.slice(0, 5) : [],
    logs: Array.isArray(s.logs) ? s.logs.slice(-6) : [],
  };
}

function readGitBranchAndDiff() {
  try {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: WORKDIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const numstat = execFileSync('git', ['diff', '--numstat'], {
      cwd: WORKDIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    let diffAdd = 0;
    let diffDel = 0;
    const changedFiles = [];
    if (numstat) {
      for (const line of numstat.split('\n').slice(0, 8)) {
        const parts = line.split('\t');
        const a = parseInt(parts[0], 10) || 0;
        const d = parseInt(parts[1], 10) || 0;
        const filePath = parts[2] || '';
        diffAdd += a;
        diffDel += d;
        if (filePath) changedFiles.push({ path: filePath, add: a, del: d });
      }
    }
    return { branch: branch || 'main', diffAdd, diffDel, changedFiles };
  } catch {
    return { branch: 'main', diffAdd: 0, diffDel: 0, changedFiles: [] };
  }
}

function scheduleImmediateNarrationPush(session) {
  if (!RELAY_URL || !SECRET || !session || !session.id) return;
  const prevTimer = pendingNarrationTimers.get(session.id);
  if (prevTimer) clearTimeout(prevTimer);

  const timer = setTimeout(async () => {
    pendingNarrationTimers.delete(session.id);
    if (!session.latestNarration) return;
    try {
      const res = await fetch(`${RELAY_URL}/api/v1/relay/narration`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${SECRET}`,
        },
        body: JSON.stringify({
          sessionId: session.id,
          engine: session.engine,
          project: session.project,
          branch: session.branch,
          relayNode: NODE_ID,
          title: session.title,
          workspace: session.workspace,
          status: session.status,
          phase: session.phase,
          diffAdd: session.diffAdd || 0,
          diffDel: session.diffDel || 0,
          text: session.latestNarration,
        }),
      });
      if (res.ok) {
        relayConnected = true;
        relayLastSyncAt = Date.now();
        relayLastError = '';
      } else {
        sessionsDirty = true;
      }
    } catch (err) {
      sessionsDirty = true;
      relayLastError = err instanceof Error ? err.message : '网络请求失败';
    }
  }, 120);

  pendingNarrationTimers.set(session.id, timer);
}

async function flushSnapshotToRelayNow() {
  if (!RELAY_URL || !SECRET) return;
  try {
    const res = await fetch(`${RELAY_URL}/api/v1/relay/worker/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${SECRET}`,
      },
      body: JSON.stringify({
        nodeId: NODE_ID,
        label: `${NODE_ID} (${path.basename(WORKDIR)})`,
        engines: ['codex', 'claude', 'antigravity'],
        waitMs: 0,
        sessions: Array.from(sessions.values()),
      }),
    });
    if (res.ok) {
      relayConnected = true;
      relayLastSyncAt = Date.now();
      relayLastError = '';
      const data = await res.json();
      if (Array.isArray(data.commands)) {
        for (const cmd of data.commands) {
          handleCommand(cmd.actionType, cmd.payload || {});
        }
      }
    }
  } catch (err) {
    sessionsDirty = true;
    relayLastError = err instanceof Error ? err.message : '同步异常';
  }
}

function ensureSession(engineRaw, sessionIdRaw, titleHint) {
  const engine = normalizeEngine(engineRaw);
  const dispName = engineTitleName(engine);
  const sid = String(sessionIdRaw || `${engine}_desktop`).trim().slice(0, 64);
  const gitMeta = readGitBranchAndDiff();
  let s = sessions.get(sid);
  if (!s) {
    const modeLabel =
      engine === 'antigravity'
        ? 'Antigravity · Brain Sync'
        : engine === 'claude'
          ? 'Claude Code · stream-json'
          : 'Codex CLI · --json';
    s = {
      id: sid,
      engine,
      project: path.basename(WORKDIR),
      branch: gitMeta.branch,
      relayNode: NODE_ID,
      title: String(titleHint || `${dispName}：${path.basename(WORKDIR)}`).slice(0, 80),
      workspace: WORKDIR,
      modelOrMode: modeLabel,
      status: 'running',
      phase: '实时播报中',
      latestTime: shortTime(),
      latestNarration: '',
      narrations: [],
      diffAdd: gitMeta.diffAdd,
      diffDel: gitMeta.diffDel,
      updatedAt: Date.now(),
      changedFiles: gitMeta.changedFiles,
      pendingApproval: null,
      logs: [],
    };
    sessions.set(sid, s);
  } else {
    s.branch = gitMeta.branch;
    s.diffAdd = gitMeta.diffAdd;
    s.diffDel = gitMeta.diffDel;
    s.changedFiles = gitMeta.changedFiles;
  }
  return s;
}

function appendNarration(session, rawText, immediate = true) {
  const clean = stripAnsi(rawText).replace(/\s+/g, ' ').trim();
  if (!clean || clean.length < 2) return;
  if (session.latestNarration === clean) return;

  const tm = shortTime();
  session.latestTime = tm;
  session.latestNarration = clean.slice(0, 220);
  session.narrations = (session.narrations || [])
    .concat([{ time: tm, text: session.latestNarration }])
    .slice(-24);
  session.logs = (session.logs || [])
    .concat([`[${tm}] [${engineTitleName(session.engine)}] ${session.latestNarration}`])
    .slice(-40);
  session.updatedAt = Date.now();
  bumpLocalRevision();
  if (immediate) {
    scheduleImmediateNarrationPush(session);
  }
}

function resolveWaitingApprovalGates(sessionId, approved) {
  const waiters = approvalGateWaiters.get(sessionId);
  if (!waiters || waiters.size === 0) return;
  for (const item of Array.from(waiters)) {
    clearTimeout(item.timer);
    item.resolve(Boolean(approved));
  }
  approvalGateWaiters.delete(sessionId);
}

function pollAntigravityBrainNarration() {
  try {
    if (!fs.existsSync(AG_BRAIN_DIR)) return;
    const dirs = fs
      .readdirSync(AG_BRAIN_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const taskFile = path.join(AG_BRAIN_DIR, d.name, 'task.md');
        const stat = fs.existsSync(taskFile) ? fs.statSync(taskFile) : null;
        return stat ? { id: d.name, taskFile, mtimeMs: stat.mtimeMs } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    if (dirs.length === 0) return;
    const latest = dirs[0];
    if (Date.now() - latest.mtimeMs > 30 * 60 * 1000) return;

    const content = fs.readFileSync(latest.taskFile, 'utf8');
    const extracted = extractAntigravityTaskNarration(content);
    if (extracted && extracted.text !== lastSeenAgLine) {
      lastSeenAgLine = extracted.text;
      const sid = 'ag_brain_' + latest.id.slice(0, 8);
      const s = ensureSession('antigravity', sid, `Antigravity：${path.basename(WORKDIR)}`);
      s.status = extracted.active ? 'running' : 'idle';
      s.phase = extracted.active ? '实时播报中' : '阶段已完成';
      appendNarration(s, extracted.text);
    }
  } catch {
    // Ignore transient file read races
  }
}

function spawnEngineProcess(session, promptText) {
  const eng = normalizeEngine(session.engine);
  const bin =
    eng === 'codex'
      ? process.env.CODEX_BIN || 'codex'
      : eng === 'claude'
        ? process.env.CLAUDE_BIN || 'claude'
        : process.env.ANTIGRAVITY_BIN || 'agy';
  const args =
    eng === 'codex'
      ? ['exec', '--json', promptText]
      : eng === 'claude'
        ? ['-p', promptText, '--output-format', 'stream-json', '--verbose']
        : ['prompt', promptText];

  session.status = 'running';
  session.phase = '实时播报中';
  bumpLocalRevision();

  // 安全铁律：始终使用 shell: false 参数数组启动进程，杜绝命令注入
  const proc = spawn(bin, args, {
    cwd: WORKDIR,
    env: process.env,
    shell: false,
  });
  childProcs.set(session.id, proc);

  let stdoutCarry = '';
  proc.stdout.on('data', (buf) => {
    stdoutCarry += String(buf);
    const lines = stdoutCarry.split('\n');
    stdoutCarry = lines.pop() || '';

    const gitMeta = readGitBranchAndDiff();
    session.branch = gitMeta.branch;
    session.diffAdd = gitMeta.diffAdd;
    session.diffDel = gitMeta.diffDel;
    session.changedFiles = gitMeta.changedFiles;

    for (const rawLine of lines) {
      const narration = extractHumanNarrationFromLine(rawLine);
      if (narration) {
        appendNarration(session, narration);
      }
    }
    session.updatedAt = Date.now();
  });

  proc.stderr.on('data', (buf) => {
    const line = stripAnsi(buf).trim();
    if (line) {
      session.logs.push(`${clock()} [stderr] ${line.slice(0, 200)}`);
      session.logs = session.logs.slice(-40);
    }
  });

  proc.on('error', (err) => {
    session.status = 'error';
    session.phase = '启动异常';
    appendNarration(
      session,
      `未能启动本地 ${bin} 命令 (${err.message})，请检查电脑端 PATH 或二进制配置。`
    );
    childProcs.delete(session.id);
  });

  proc.on('close', (code) => {
    if (stdoutCarry.trim()) {
      const last = extractHumanNarrationFromLine(stdoutCarry);
      if (last) appendNarration(session, last);
    }
    const gitMeta = readGitBranchAndDiff();
    session.diffAdd = gitMeta.diffAdd;
    session.diffDel = gitMeta.diffDel;
    session.changedFiles = gitMeta.changedFiles;
    session.status = code === 0 ? 'idle' : 'error';
    session.phase = code === 0 ? '已完成待命' : '退出异常';
    if (code !== 0) {
      appendNarration(session, `进程退出码为 ${code}，请在手表查看最近一条输出定位原因。`);
    } else {
      bumpLocalRevision();
      void flushSnapshotToRelayNow();
    }
    session.updatedAt = Date.now();
    childProcs.delete(session.id);
  });
}

function handleCommand(actionType, payload) {
  if (actionType === 'DISPATCH') {
    const engine = normalizeEngine(payload.engine);
    const dispName = engineTitleName(engine);
    const prompt = String(payload.prompt || '').trim().slice(0, 500);
    if (!prompt) return;
    const id = String(payload.sessionId || `${engine}_${Date.now()}`).slice(0, 64);
    const s = ensureSession(engine, id, `${dispName}：${prompt.slice(0, 14)}`);
    s.status = 'running';
    s.pendingApproval = null;
    appendNarration(s, `已收到你的手表指令「${prompt}」，正在启动电脑端 ${dispName} 引擎处理...`);
    spawnEngineProcess(s, prompt);
  } else if (actionType === 'APPROVAL') {
    const sid = String(payload.sessionId || '');
    const approved = Boolean(payload.approved);
    const s = sessions.get(sid);
    if (s) {
      s.pendingApproval = null;
      s.status = approved ? 'running' : 'paused';
      s.phase = approved ? '已授权执行' : '已拒绝挂起';
      appendNarration(
        s,
        approved ? '收到手表放行指令，正在继续执行本地命令...' : '收到手表拦截指令，已在电脑端阻断该操作。'
      );
    }
    resolveWaitingApprovalGates(sid, approved);
  } else if (actionType === 'ACTION') {
    const sid = String(payload.sessionId || '');
    const s = sessions.get(sid);
    const proc = childProcs.get(sid);
    if (s) {
      if (payload.action === 'stop') {
        if (proc) proc.kill('SIGTERM');
        s.status = 'idle';
        s.phase = '已终止';
        s.pendingApproval = null;
        resolveWaitingApprovalGates(sid, false);
        appendNarration(s, '已按手表指令安全终止电脑端进程。');
      } else if (payload.action === 'pause') {
        s.status = 'paused';
        s.phase = '已暂停';
        appendNarration(s, '收到手表暂停指令，会话已标记挂起。');
      } else if (payload.action === 'resume') {
        s.status = 'running';
        s.phase = '实时播报中';
        appendNarration(s, '收到手表恢复指令，继续监听当前工作区任务。');
      } else if (payload.action === 'run_tests') {
        spawnEngineProcess(s, '运行当前仓库单元测试并用中文简明汇报测试结果');
      }
    }
  }
}

async function runRelayWorkerLoop() {
  let backoffMs = 1000;
  while (!stopRequested) {
    const sendFullSnapshot = sessionsDirty;
    const payload = {
      nodeId: NODE_ID,
      label: `${NODE_ID} (${path.basename(WORKDIR)})`,
      engines: ['codex', 'claude', 'antigravity'],
      heartbeatOnly: !sendFullSnapshot,
      waitMs: 10000,
      sessions: sendFullSnapshot ? Array.from(sessions.values()) : undefined,
    };

    try {
      sessionsDirty = false;
      const res = await fetch(`${RELAY_URL}/api/v1/relay/worker/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${SECRET}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        relayConnected = false;
        relayLastError = `HTTP ${res.status}`;
        if (sendFullSnapshot) sessionsDirty = true;
        backoffMs = Math.min(8000, backoffMs * 2);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }

      backoffMs = 1000;
      relayConnected = true;
      relayLastSyncAt = Date.now();
      relayLastError = '';
      const data = await res.json();
      if (Array.isArray(data.commands) && data.commands.length > 0) {
        for (const cmd of data.commands) {
          handleCommand(cmd.actionType, cmd.payload || {});
        }
        sessionsDirty = true;
        continue;
      }
    } catch (err) {
      relayConnected = false;
      relayLastError = err instanceof Error ? err.message : '连接云中继失败';
      if (sendFullSnapshot) sessionsDirty = true;
      backoffMs = Math.min(8000, backoffMs * 2);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 262144) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

export function verifyLocalControlAuth(req, configuredSecret = SECRET, uiToken = LOCAL_UI_TOKEN) {
  const uiTok = String(req.headers['x-desktop-token'] || '').trim();
  if (uiTok && uiToken && constantTimeMatch(uiTok, uiToken)) {
    return true;
  }
  const auth = String(req.headers.authorization || '');
  if (configuredSecret) {
    return auth.startsWith('Bearer ') && constantTimeMatch(auth.slice(7).trim(), configuredSecret);
  }
  // 仅当本机离线运行（未配置 RELAY_SECRET）且请求来自 127.0.0.1 无跨站 Origin 的 CLI 工具时放行
  const cliHeader = String(req.headers['x-ringpilot-client'] || '').trim();
  const origin = String(req.headers.origin || '').trim();
  return !origin && cliHeader === 'cli-push';
}

function isAllowedLoopbackHost(req) {
  const host = String(req.headers.host || '').toLowerCase();
  return (
    host === `127.0.0.1:${DESKTOP_UI_PORT}` ||
    host === `localhost:${DESKTOP_UI_PORT}` ||
    host === '127.0.0.1' ||
    host === 'localhost'
  );
}

function renderDesktopConsoleHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>环间智控 · 电脑端适配控制台 (${escapeHtml(NODE_ID)})</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #070a10;
      --surface: #0f1623;
      --border: #1e293b;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --amber: #f59e0b;
      --codex: #34d399;
      --claude: #fb923c;
      --ag: #38bdf8;
      --danger: #f87171;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .wrap { max-width: 1040px; margin: 0 auto; padding: 28px 20px 48px; }
    header {
      display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between;
      gap: 12px; padding-bottom: 18px; border-bottom: 1px solid var(--border);
    }
    h1 { font-size: 20px; margin: 0; font-weight: 600; }
    .meta { font-size: 13px; color: var(--muted); font-family: ui-monospace, monospace; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 22px; }
    @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
    section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px;
    }
    h2 { font-size: 15px; margin: 0 0 12px; font-weight: 600; }
    label { display: block; font-size: 12px; color: var(--muted); margin: 10px 0 4px; }
    input, select, textarea {
      width: 100%; background: #090e17; color: var(--text);
      border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 13px;
    }
    button {
      margin-top: 12px; background: var(--amber); color: #090d13; border: 0;
      border-radius: 8px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    button.secondary { background: #1e293b; color: var(--text); }
    .hint { font-size: 12px; color: var(--muted); margin-top: 8px; min-height: 18px; }
    .sessions { margin-top: 22px; }
    .row {
      padding: 12px 0; border-top: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 4px;
    }
    .row:first-child { border-top: 0; }
    .row-top { display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; }
    .row-nar { font-size: 13px; color: #dce5f2; }
    .tag-codex { color: var(--codex); }
    .tag-claude { color: var(--claude); }
    .tag-antigravity { color: var(--ag); }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>环间智控 · 电脑端适配控制台</h1>
      <div class="meta" id="conn-meta">正在读取本机守护状态...</div>
    </header>

    <div class="grid">
      <section>
        <h2>主动推送中文进展到手表</h2>
        <form id="push-form">
          <label for="engine-sel">AI 引擎</label>
          <select id="engine-sel">
            <option value="codex">Codex</option>
            <option value="claude">Claude</option>
            <option value="antigravity">Antigravity</option>
          </select>
          <label for="narration-input">中文进展说明</label>
          <textarea id="narration-input" rows="2" placeholder="例如：已完成鉴权中间件重构，16 个单测全部通过"></textarea>
          <button type="submit">立即推送至 T-Rex 3</button>
          <div class="hint" id="push-hint"></div>
        </form>
      </section>

      <section>
        <h2>发起腕端高危命令审批门禁</h2>
        <form id="approve-form">
          <label for="apr-engine">请求引擎</label>
          <select id="apr-engine">
            <option value="claude">Claude</option>
            <option value="codex">Codex</option>
            <option value="antigravity">Antigravity</option>
          </select>
          <label for="apr-cmd">待审批终端命令</label>
          <input id="apr-cmd" type="text" placeholder="例如：npx prisma migrate deploy" />
          <label for="apr-sum">风险摘要（手表端展示）</label>
          <input id="apr-sum" type="text" placeholder="例如：执行生产数据库迁移" />
          <button type="submit" class="secondary">推送审批并等待手表点击</button>
          <div class="hint" id="apr-hint"></div>
        </form>
      </section>
    </div>

    <section class="sessions">
      <h2>本机活跃会话 (Codex · Claude · Antigravity)</h2>
      <div id="session-list" class="meta">暂无活跃会话，等待终端输出或手表指令...</div>
    </section>
  </div>

  <script>
    const TOKEN = ${JSON.stringify(LOCAL_UI_TOKEN)};
    const connMeta = document.getElementById('conn-meta');
    const sessionList = document.getElementById('session-list');

    async function refreshState() {
      try {
        const res = await fetch('/api/local/status', {
          headers: { 'X-Desktop-Token': TOKEN }
        });
        const data = await res.json();
        const relayTxt = data.relayUrl
          ? (data.relayConnected ? ('云中继已连通 · ' + data.relayUrl) : ('连接云中继中 · ' + (data.relayLastError || data.relayUrl)))
          : '仅本地模式 (未设置 RELAY_URL)';
        connMeta.textContent = data.nodeId + ' · ' + data.workdir + ' · ' + relayTxt;

        sessionList.replaceChildren();
        if (!data.sessions || data.sessions.length === 0) {
          sessionList.textContent = '暂无活跃会话，可通过上方表单或 cli-push.mjs 推送首条中文动态。';
          return;
        }
        for (const s of data.sessions) {
          const row = document.createElement('div');
          row.className = 'row';
          const top = document.createElement('div');
          top.className = 'row-top';
          const left = document.createElement('span');
          left.className = 'tag-' + s.engine;
          left.textContent = s.title + ' (' + s.phase + ')';
          const right = document.createElement('span');
          right.className = 'meta';
          right.textContent = (s.latestTime || '') + ' · +' + (s.diffAdd || 0) + '/-' + (s.diffDel || 0);
          top.append(left, right);

          const nar = document.createElement('div');
          nar.className = 'row-nar';
          nar.textContent = s.latestNarration || '等待输出...';
          row.append(top, nar);
          sessionList.appendChild(row);
        }
      } catch (e) {
        connMeta.textContent = '本地守护连接断开';
      }
    }

    document.getElementById('push-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const engine = document.getElementById('engine-sel').value;
      const text = document.getElementById('narration-input').value.trim();
      const hint = document.getElementById('push-hint');
      if (!text) {
        hint.textContent = '请先输入要推送到手表上的中文说明。';
        return;
      }
      hint.textContent = '正在推送...';
      const res = await fetch('/api/local/narration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Desktop-Token': TOKEN },
        body: JSON.stringify({ engine, text })
      });
      const out = await res.json();
      hint.textContent = out.ok ? '已推送至云中继与手表。' : (out.error || '推送失败');
      if (out.ok) document.getElementById('narration-input').value = '';
      refreshState();
    });

    document.getElementById('approve-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const engine = document.getElementById('apr-engine').value;
      const command = document.getElementById('apr-cmd').value.trim();
      const summary = document.getElementById('apr-sum').value.trim() || '请求执行终端高危操作';
      const hint = document.getElementById('apr-hint');
      if (!command) {
        hint.textContent = '请填写待审批的命令。';
        return;
      }
      hint.textContent = '已推送至手表，请在 T-Rex 3 表盘点击「允许执行」或「拒绝拦截」...';
      const res = await fetch('/api/local/approval-gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Desktop-Token': TOKEN },
        body: JSON.stringify({ engine, command, summary, timeoutMs: 120000 })
      });
      const out = await res.json();
      hint.textContent = out.approved
        ? '手表已点击「允许执行」，门禁放行！'
        : ('操作已拦截 (' + (out.reason || '手表点击拒绝') + ')');
      refreshState();
    });

    refreshState();
    setInterval(refreshState, 2000);
  </script>
</body>
</html>`;
}

function createLocalDesktopUiServer() {
  return http.createServer(async (req, res) => {
    if (!isAllowedLoopbackHost(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Loopback access only' }));
      return;
    }

    const url = new URL(req.url || '/', `http://127.0.0.1:${DESKTOP_UI_PORT}`);

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(renderDesktopConsoleHtml());
      return;
    }

    if (!verifyLocalControlAuth(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized local request' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/local/status') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          nodeId: NODE_ID,
          workdir: WORKDIR,
          relayUrl: RELAY_URL,
          relayConnected,
          relayLastSyncAt,
          relayLastError,
          sessions: Array.from(sessions.values()).sort(
            (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
          ),
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/local/narration') {
      const body = await parseBody(req);
      const text = String(body.text || '').trim().slice(0, 360);
      if (!text) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '播报内容不能为空' }));
        return;
      }
      const engine = normalizeEngine(body.engine);
      const s = ensureSession(engine, body.sessionId, body.title);
      if (s.status === 'idle') {
        s.status = 'running';
        s.phase = '实时播报中';
      }
      appendNarration(s, text, true);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, sessionId: s.id }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/local/approval-gate') {
      const body = await parseBody(req);
      const engine = normalizeEngine(body.engine);
      const command = String(body.command || '').trim().slice(0, 260);
      const summary = String(body.summary || '请求执行高风险命令').trim().slice(0, 140);
      const timeoutMs = Math.min(300000, Math.max(3000, Number(body.timeoutMs) || 180000));
      if (!command) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, approved: false, error: '命令不能为空' }));
        return;
      }

      const s = ensureSession(engine, body.sessionId, body.title);
      const approvalId = `apr_${Date.now()}`;
      s.status = 'waiting_approval';
      s.phase = '待腕端审批';
      s.pendingApproval = {
        id: approvalId,
        risk: body.risk === 'WRITE' ? 'WRITE' : 'SHELL',
        summary,
        command,
        requestedAt: Date.now(),
      };
      appendNarration(s, `${summary}，等待手表确认：${command}`, false);
      await flushSnapshotToRelayNow();

      const approved = await new Promise((resolve) => {
        const set = approvalGateWaiters.get(s.id) || new Set();
        const waiter = {
          resolve,
          timer: setTimeout(() => {
            set.delete(waiter);
            resolve(false);
          }, timeoutMs),
        };
        set.add(waiter);
        approvalGateWaiters.set(s.id, set);
        req.on('close', () => {
          clearTimeout(waiter.timer);
          set.delete(waiter);
        });
      });

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          approved,
          sessionId: s.id,
          reason: approved ? 'approved_on_watch' : 'rejected_or_timeout',
        })
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });
}

function createLanDirectServer() {
  return http.createServer(async (req, res) => {
    const headers = { 'Content-Type': 'application/json; charset=utf-8' };
    if (ALLOWED_ORIGIN && req.headers.origin === ALLOWED_ORIGIN) {
      headers['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
      headers['Vary'] = 'Origin';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, headers);
      res.end('{}');
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/api/v1/health') {
      res.writeHead(200, headers);
      res.end(
        JSON.stringify({
          ok: true,
          service: 'ringpilot-desktop-agent',
          nodeId: NODE_ID,
          ts: Date.now(),
        })
      );
      return;
    }

    const auth = String(req.headers.authorization || '');
    const authed =
      SECRET && auth.startsWith('Bearer ') && constantTimeMatch(auth.slice(7).trim(), SECRET);
    if (!authed) {
      res.writeHead(401, headers);
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized: set RELAY_SECRET' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/v1/sessions') {
      const sinceRev = Number(url.searchParams.get('sinceRev') || 0);
      const compact = url.searchParams.get('compact') === '1';
      if (sinceRev > 0 && sinceRev >= localRevision) {
        res.writeHead(200, headers);
        res.end(JSON.stringify({ ok: true, rev: localRevision, changed: false }));
        return;
      }
      const list = Array.from(sessions.values());
      res.writeHead(200, headers);
      res.end(
        JSON.stringify({
          ok: true,
          rev: localRevision,
          changed: true,
          sessions: compact ? list.map(compactSession) : list,
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/v1/dispatch') {
      handleCommand('DISPATCH', await parseBody(req));
      res.writeHead(200, headers);
      res.end(JSON.stringify({ ok: true, rev: localRevision }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/approval') {
      handleCommand('APPROVAL', await parseBody(req));
      res.writeHead(200, headers);
      res.end(JSON.stringify({ ok: true, rev: localRevision }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/action') {
      handleCommand('ACTION', await parseBody(req));
      res.writeHead(200, headers);
      res.end(JSON.stringify({ ok: true, rev: localRevision }));
      return;
    }

    res.writeHead(404, headers);
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });
}

export function startDesktopAgent() {
  const publishToken = (process.env.RELAY_PUBLISH_TOKEN || '').trim();
  if (process.env.RELAY_PUBLISH_TOKEN !== undefined) {
    if (publishToken.length < 16) throw new Error('请设置至少 16 位的 RELAY_PUBLISH_TOKEN');
    return startMonitorAgent({ relayUrl: RELAY_URL, token: publishToken, nodeId: NODE_ID });
  }

  if (RELAY_URL) {
    validateRelayBaseUrl(RELAY_URL);
    if (!SECRET) {
      console.error('[RingPilot Desktop] 连接云服务器需设置 RELAY_SECRET 环境变量');
      process.exit(1);
    }
    console.log(`[RingPilot Desktop] 云中继长轮询已启动 -> ${RELAY_URL} (节点: ${NODE_ID})`);
    void runRelayWorkerLoop();
  }

  const agTimer = setInterval(pollAntigravityBrainNarration, 800);

  const uiServer = createLocalDesktopUiServer();
  uiServer.listen(DESKTOP_UI_PORT, DESKTOP_UI_HOST, () => {
    console.log(
      `[RingPilot Desktop] 本地电脑端控制台已就绪 -> http://${DESKTOP_UI_HOST}:${DESKTOP_UI_PORT}`
    );
  });

  let lanServer = null;
  if (!RELAY_URL || process.env.ENABLE_LOCAL_PORT === '1') {
    lanServer = createLanDirectServer();
    lanServer.listen(LAN_PORT, '0.0.0.0', () => {
      console.log(`[RingPilot Desktop] 局域网直连端口已开启 -> http://0.0.0.0:${LAN_PORT}`);
    });
  }

  const shutdown = () => {
    stopRequested = true;
    clearInterval(agTimer);
    uiServer.close();
    if (lanServer) lanServer.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isDirectEntry =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  Promise.resolve().then(startDesktopAgent).catch((err) => {
    console.error(`[RingPilot Desktop] 启动失败 (${err.message})`);
    process.exitCode = 1;
  });
}
