#!/usr/bin/env node
/**
 * RingPilot CLI & Claude Code / Codex Hook Pusher (电脑端一行命令推送 & 腕端审批门禁工具)
 *
 * 用法 1 — 在任意脚本或终端主动推送一条中文进展到 T-Rex 3 手表：
 *   RELAY_SECRET="你的口令" node desktop-agent/cli-push.mjs --engine codex --text "已完成限流器重构，单测全部通过"
 *
 * 用法 2 — 触发高危命令腕端审批门禁（阻塞等待手表点击「允许执行」返回 0，「拒绝拦截」返回 2）：
 *   RELAY_SECRET="你的口令" node desktop-agent/cli-push.mjs --engine claude --approve "npx prisma migrate deploy" --summary "执行生产库迁移"
 *
 * 用法 3 — 接入 Claude Code `.claude/settings.json` Hooks (自动读取 stdin JSON)：
 *   RELAY_SECRET="你的口令" node /path/to/desktop-agent/cli-push.mjs --claude-hook
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeEngine, parseClaudeHookPayload, parseDotEnvText } from './streamParser.mjs';
import { parseMonitorHook, queueMonitorEvent } from './monitor.mjs';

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

const LOCAL_AGENT_URL = (process.env.DESKTOP_AGENT_URL || 'http://127.0.0.1:8788').replace(
  /\/+$/,
  ''
);
const RELAY_URL = (process.env.RELAY_URL || '').trim().replace(/\/+$/, '');
const SECRET = (process.env.RELAY_SECRET || process.env.BRIDGE_SECRET || '').trim();

function parseCliArgs(argv) {
  const out = {
    engine: 'codex',
    text: '',
    approve: '',
    summary: '',
    sessionId: '',
    claudeHook: false,
    observe: '',
    project: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--engine' && argv[i + 1]) out.engine = normalizeEngine(argv[++i]);
    else if (a === '--text' && argv[i + 1]) out.text = argv[++i];
    else if (a === '--approve' && argv[i + 1]) out.approve = argv[++i];
    else if (a === '--summary' && argv[i + 1]) out.summary = argv[++i];
    else if (a === '--session' && argv[i + 1]) out.sessionId = argv[++i];
    else if (a === '--claude-hook') out.claudeHook = true;
    else if (a === '--observe' && argv[i + 1]) out.observe = argv[++i];
    else if (a === '--project' && argv[i + 1]) out.project = argv[++i];
  }
  return out;
}

async function postJson(url, payload) {
  const headers = {
    'Content-Type': 'application/json',
    'X-RingPilot-Client': 'cli-push',
  };
  if (SECRET) headers.Authorization = `Bearer ${SECRET}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function pushNarration(engine, text, sessionId) {
  try {
    await postJson(`${LOCAL_AGENT_URL}/api/local/narration`, { engine, text, sessionId });
    return;
  } catch {
    if (!RELAY_URL || !SECRET) {
      throw new Error('本地 desktop-agent 未启动且未配置 RELAY_URL + RELAY_SECRET');
    }
    await postJson(`${RELAY_URL}/api/v1/relay/narration`, { engine, text, sessionId });
  }
}

async function requestWristApproval(engine, command, summary, sessionId) {
  const out = await postJson(`${LOCAL_AGENT_URL}/api/local/approval-gate`, {
    engine,
    command,
    summary: summary || '请求执行高危终端命令',
    sessionId,
  });
  return Boolean(out.approved);
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.observe) {
    let hook;
    try {
      hook = JSON.parse(fs.readFileSync(0, 'utf8'));
      const event = parseMonitorHook(args.observe, hook, args.project);
      if (event) queueMonitorEvent(event);
    } catch {
      process.stderr.write('[RingPilot] 本地监控事件未能入队。\n');
    }
    const result = args.observe === 'antigravity' && hook?.hookEventName === 'Stop'
      ? { decision: 'stop' }
      : {};
    process.stdout.write(JSON.stringify(result) + '\n');
    return;
  }

  if (args.claudeHook) {
    let stdinRaw = '';
    try {
      stdinRaw = fs.readFileSync(0, 'utf8').trim();
    } catch {
      process.exit(0);
    }
    if (!stdinRaw) process.exit(0);
    let parsed;
    try {
      parsed = JSON.parse(stdinRaw);
    } catch {
      process.exit(0);
    }
    const action = parseClaudeHookPayload(parsed);
    if (!action) process.exit(0);

    if (action.kind === 'approval') {
      const ok = await requestWristApproval('claude', action.command, action.summary, args.sessionId);
      if (!ok) {
        process.stderr.write('已在 T-Rex 3 手表端拦截该高危命令执行。\n');
        process.exit(2);
      }
      process.exit(0);
    } else if (action.kind === 'narration' && action.text) {
      await pushNarration('claude', action.text, args.sessionId);
      process.exit(0);
    }
    process.exit(0);
  }

  if (args.approve) {
    const ok = await requestWristApproval(args.engine, args.approve, args.summary, args.sessionId);
    if (!ok) {
      console.error('[RingPilot] 手表端已拒绝或超时拦截该命令。');
      process.exit(2);
    }
    console.log('[RingPilot] 手表端已允许执行。');
    process.exit(0);
  }

  if (args.text) {
    await pushNarration(args.engine, args.text, args.sessionId);
    console.log('[RingPilot] 已推送中文进展至手表。');
    process.exit(0);
  }

  console.error(
    '用法: node desktop-agent/cli-push.mjs --engine <codex|claude|antigravity> --text "中文动态" | --approve "待审命令" | --claude-hook'
  );
  process.exit(1);
}

main().catch((err) => {
  console.error(`[RingPilot CLI] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
