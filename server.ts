import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';

export interface NarrationEntry {
  time: string;
  text: string;
}

export interface ChangedFileEntry {
  path: string;
  add: number;
  del: number;
}

export type RelayEngineId = 'codex' | 'claude' | 'antigravity';

export interface RelaySessionRecord {
  id: string;
  engine: RelayEngineId;
  project: string;
  branch: string;
  relayNode: string;
  title: string;
  workspace: string;
  modelOrMode: string;
  status: 'waiting_approval' | 'running' | 'paused' | 'idle' | 'error';
  phase: string;
  latestTime: string;
  latestNarration: string;
  narrations: NarrationEntry[];
  diffAdd: number;
  diffDel: number;
  updatedAt: number;
  changedFiles: ChangedFileEntry[];
  pendingApproval: {
    id: string;
    risk: 'SHELL' | 'WRITE';
    summary: string;
    command: string;
    requestedAt: number;
  } | null;
  logs: string[];
}

interface WorkerNodeStatus {
  nodeId: string;
  label: string;
  engines: string[];
  lastHeartbeatAt: number;
  rttMs: number;
}

interface QueuedCommand {
  id: string;
  createdAt: number;
  actionType: 'DISPATCH' | 'APPROVAL' | 'ACTION';
  payload: Record<string, unknown>;
}

export interface RelayDeltaEvent {
  rev: number;
  seq: string;
  type: 'PUSH_NARRATION' | 'PUSH_APPROVAL' | 'SESSION_UPDATED';
  sessionId: string;
  engine?: RelayEngineId;
  status?: string;
  phase?: string;
  diffAdd?: number;
  diffDel?: number;
  text?: string;
  session?: RelaySessionRecord;
}

interface LongPollWaiter {
  resolve: () => void;
  cleanup: () => void;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function shortTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

function clock(): string {
  return '[' + shortTime() + ']';
}

function normalizeRelayEngine(raw: unknown): RelayEngineId {
  const e = String(raw || '').toLowerCase();
  if (e === 'claude') return 'claude';
  if (e === 'antigravity') return 'antigravity';
  return 'codex';
}

function relayEngineName(engine: RelayEngineId): string {
  if (engine === 'claude') return 'Claude';
  if (engine === 'antigravity') return 'Antigravity';
  return 'Codex';
}

// Server-side credential state (never persisted in plaintext files, never sent to client)
let claimedSalt: Buffer | null = null;
let claimedHash: Buffer | null = null;
const activeSessionTokens = new Map<string, number>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function getEnvRelaySecret(): string {
  return (process.env.RELAY_SECRET || '').trim();
}

function constantTimeStringMatch(candidate: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function issueSessionToken(): string {
  const tok = crypto.randomBytes(32).toString('hex');
  activeSessionTokens.set(tok, Date.now() + SESSION_TTL_MS);
  return tok;
}

function verifyBearerToken(rawHeader: string | undefined): boolean {
  if (!rawHeader || !rawHeader.startsWith('Bearer ')) return false;
  const token = rawHeader.slice(7).trim();
  if (!token) return false;

  const expiry = activeSessionTokens.get(token);
  if (expiry) {
    if (Date.now() <= expiry) return true;
    activeSessionTokens.delete(token);
  }

  const envSecret = getEnvRelaySecret();
  if (envSecret && constantTimeStringMatch(token, envSecret)) {
    return true;
  }

  if (!envSecret && claimedSalt && claimedHash) {
    const derived = crypto.scryptSync(token, claimedSalt, 64);
    if (crypto.timingSafeEqual(derived, claimedHash)) {
      return true;
    }
  }

  return false;
}

function requireRelayAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifyBearerToken(req.headers.authorization)) {
    res.status(401).json({
      ok: false,
      error: '需要有效的中继授权令牌，请先完成中继口令验证或绑定。',
      requiresClaim: !getEnvRelaySecret() && !claimedHash,
    });
    return;
  }
  next();
}

function createInitialRelaySessions(): RelaySessionRecord[] {
  const now = Date.now();
  return [
    {
      id: 'ag_ws_01',
      engine: 'antigravity',
      project: 'antigravity-console',
      branch: 'feat/cloud-relay',
      relayNode: '主力工作站 · RTX-4090',
      title: 'Antigravity：多端监控面板重构',
      workspace: '~/work/antigravity-ui',
      modelOrMode: 'Antigravity · Agent Mode',
      status: 'waiting_approval',
      phase: '待腕端审批',
      latestTime: '14:21:06',
      latestNarration:
        '已完成 3 个状态同步组件重构且类型检查零报错，现在需要执行数据库迁移并重新构建，请确认是否放行。',
      narrations: [
        {
          time: '14:20:15',
          text: '正在读取 src/relay 目录下的 6 个组件，梳理 WebSocket 重连与状态同步依赖。',
        },
        {
          time: '14:20:34',
          text: '已重写 stateSync.ts 与 NodeBoard.tsx (+142 / -38)，消除了断线重连时的重复订阅问题。',
        },
        {
          time: '14:20:51',
          text: '跑完了本地 tsc --noEmit 和 16 个单元测试，全部通过。',
        },
        {
          time: '14:21:06',
          text: '已完成 3 个状态同步组件重构且类型检查零报错，现在需要执行数据库迁移并重新构建，请确认是否放行。',
        },
      ],
      diffAdd: 142,
      diffDel: 38,
      updatedAt: now - 25 * 1000,
      changedFiles: [
        { path: 'src/relay/stateSync.ts', add: 84, del: 19 },
        { path: 'prisma/migrations/02_relay.sql', add: 36, del: 4 },
        { path: 'src/components/NodeBoard.tsx', add: 22, del: 15 },
      ],
      pendingApproval: {
        id: 'apr_901',
        risk: 'SHELL',
        summary: '运行数据库迁移并重新构建生产资源',
        command: 'npx prisma migrate deploy && npm run build',
        requestedAt: now - 25 * 1000,
      },
      logs: [
        '[14:20:15] [Antigravity 播报] 正在读取 src/relay 目录下的 6 个组件...',
        '[14:20:34] [Antigravity 播报] 已重写 stateSync.ts 与 NodeBoard.tsx (+142 -38)',
        '[14:21:06] [等待手表审批] npx prisma migrate deploy && npm run build',
      ],
    },
    {
      id: 'cx_cli_02',
      engine: 'codex',
      project: 'lan-relay-gateway',
      branch: 'fix/sliding-window',
      relayNode: '主力工作站 · RTX-4090',
      title: 'Codex：网关鉴权与限流补丁',
      workspace: '~/work/lan-gateway',
      modelOrMode: 'Codex CLI · --json',
      status: 'waiting_approval',
      phase: '待腕端审批',
      latestTime: '14:18:30',
      latestNarration:
        '定位到滑动窗口限流器在高并发下的竞态计数漏判，已生成原子计数补丁，请求覆写 rateLimit.ts。',
      narrations: [
        {
          time: '14:18:04',
          text: '正在检查 src/middleware/rateLimit.ts 和现有的 12 个限流单元测试。',
        },
        {
          time: '14:18:19',
          text: '发现多个请求在同一毫秒进入窗口时未做原子递增，导致突发流量逃逸。',
        },
        {
          time: '14:18:30',
          text: '定位到滑动窗口限流器在高并发下的竞态计数漏判，已生成原子计数补丁，请求覆写 rateLimit.ts。',
        },
      ],
      diffAdd: 64,
      diffDel: 19,
      updatedAt: now - 60 * 1000,
      changedFiles: [
        { path: 'src/middleware/rateLimit.ts', add: 48, del: 17 },
        { path: 'src/middleware/rateLimit.test.ts', add: 16, del: 2 },
      ],
      pendingApproval: {
        id: 'apr_902',
        risk: 'WRITE',
        summary: '覆写 src/middleware/rateLimit.ts 并运行并发单测',
        command: 'apply_patch src/middleware/rateLimit.ts && npm test',
        requestedAt: now - 60 * 1000,
      },
      logs: [
        '[14:18:02] $ codex exec --json "修复中继网关滑动窗口限流器的并发竞态"',
        '[14:18:30] [等待手表审批] apply_patch src/middleware/rateLimit.ts && npm test',
      ],
    },
    {
      id: 'cl_code_03',
      engine: 'claude',
      project: 'payment-ledger',
      branch: 'fix/idempotency-lock',
      relayNode: '主力工作站 · RTX-4090',
      title: 'Claude：订单幂等与事务锁重构',
      workspace: '~/work/payment-ledger',
      modelOrMode: 'Claude Code · stream-json',
      status: 'running',
      phase: '实时播报中',
      latestTime: '14:20:48',
      latestNarration:
        '正在梳理分布式锁释放时序，已完成幂等键校验重构，正在补齐并发扣款回归单测。',
      narrations: [
        {
          time: '14:19:52',
          text: '已扫描 src/ledger 下的事务提交链路，发现超时重试时存在二次获取旧锁句柄的风险。',
        },
        {
          time: '14:20:20',
          text: '已将幂等令牌写入与余额扣减合并为同一事务边界 (+76 / -23)。',
        },
        {
          time: '14:20:48',
          text: '正在梳理分布式锁释放时序，已完成幂等键校验重构，正在补齐并发扣款回归单测。',
        },
      ],
      diffAdd: 76,
      diffDel: 23,
      updatedAt: now - 95 * 1000,
      changedFiles: [
        { path: 'src/ledger/idempotency.ts', add: 52, del: 18 },
        { path: 'src/ledger/idempotency.test.ts', add: 24, del: 5 },
      ],
      pendingApproval: null,
      logs: [
        '[14:19:50] $ claude -p --output-format stream-json "修复订单扣款幂等锁竞态"',
        '[14:20:48] [Claude 播报] 正在补齐并发扣款回归单测...',
      ],
    },
    {
      id: 'ag_ws_03',
      engine: 'antigravity',
      project: 'checkout-e2e',
      branch: 'test/visual-verify',
      relayNode: '云编译节点 · Ubuntu-24',
      title: 'Antigravity：结账流浏览器巡检',
      workspace: '~/work/checkout-flow',
      modelOrMode: 'Antigravity · Headless Verify',
      status: 'running',
      phase: '实时播报中',
      latestTime: '14:19:42',
      latestNarration:
        '正在无头浏览器里逐页巡检移动端结账表单，刚刚测完优惠券叠加逻辑，未发现控制台报错。',
      narrations: [
        {
          time: '14:18:50',
          text: '已启动本地隔离测试服务，开始加载桌面端 1440×900 结账页面。',
        },
        {
          time: '14:19:16',
          text: '桌面端地址校验与空提交拦截均正常，现在切换到 390×844 移动端视口。',
        },
        {
          time: '14:19:42',
          text: '正在无头浏览器里逐页巡检移动端结账表单，刚刚测完优惠券叠加逻辑，未发现控制台报错。',
        },
      ],
      diffAdd: 28,
      diffDel: 9,
      updatedAt: now - 3 * 60 * 1000,
      changedFiles: [{ path: 'tests/e2e/checkout.spec.ts', add: 28, del: 9 }],
      pendingApproval: null,
      logs: ['[14:19:42] [Antigravity 播报] 正在巡检移动端结账表单与优惠券叠加逻辑...'],
    },
    {
      id: 'cx_cli_04',
      engine: 'codex',
      project: 'zepp-ble-codec',
      branch: 'perf/frame-pack',
      relayNode: 'MacBook-M3Max',
      title: 'Codex：T-Rex 3 报文帧头瘦身',
      workspace: '~/work/zepp-bridge',
      modelOrMode: 'Codex CLI · --json',
      status: 'idle',
      phase: '已完成待命',
      latestTime: '13:53:01',
      latestNarration:
        '已精简蓝牙分片 JSON 帧头冗余字段，实测单包有效载荷提升 31%，18 个编解码测试全部通过。',
      narrations: [
        {
          time: '13:52:12',
          text: '正在分析 bridgeCodec.js 蓝牙分片头部字段开销，准备合并短键名。',
        },
        {
          time: '13:53:01',
          text: '已精简蓝牙分片 JSON 帧头冗余字段，实测单包有效载荷提升 31%，18 个编解码测试全部通过。',
        },
      ],
      diffAdd: 95,
      diffDel: 41,
      updatedAt: now - 20 * 60 * 1000,
      changedFiles: [
        { path: 'utils/bridgeCodec.js', add: 67, del: 31 },
        { path: 'app-side/index.js', add: 28, del: 10 },
      ],
      pendingApproval: null,
      logs: ['[13:53:01] [Codex 播报] 单包有效载荷提升 31%，18 个编解码测试全部通过。'],
    },
  ];
}

const relaySessions = new Map<string, RelaySessionRecord>(
  createInitialRelaySessions().map((s) => [s.id, s])
);

const workerNodes = new Map<string, WorkerNodeStatus>([
  [
    'ws-rtx4090',
    {
      nodeId: 'ws-rtx4090',
      label: '主力工作站 · RTX-4090',
      engines: ['codex', 'claude', 'antigravity'],
      lastHeartbeatAt: Date.now(),
      rttMs: 14,
    },
  ],
  [
    'mbp-m3max',
    {
      nodeId: 'mbp-m3max',
      label: 'MacBook-M3Max',
      engines: ['codex', 'claude', 'antigravity'],
      lastHeartbeatAt: Date.now() - 8000,
      rttMs: 19,
    },
  ],
]);

const pendingWorkerQueue: QueuedCommand[] = [];
let relayRevision = 1;
const recentDeltaEvents: RelayDeltaEvent[] = [];
const stateWaiters = new Set<LongPollWaiter>();
const workerWaiters = new Set<LongPollWaiter>();
const MAX_LONG_POLL_WAITERS = 16;
const MAX_LONG_POLL_MS = 12000;
const MAX_DELTA_RING = 48;

function compactSessionRecord(s: RelaySessionRecord): RelaySessionRecord {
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

function recordRelayDelta(
  eventInit: Omit<RelayDeltaEvent, 'rev' | 'seq'>
): number {
  relayRevision += 1;
  const entry: RelayDeltaEvent = {
    ...eventInit,
    rev: relayRevision,
    seq: `rev_${relayRevision}`,
  };
  recentDeltaEvents.push(entry);
  while (recentDeltaEvents.length > MAX_DELTA_RING) {
    recentDeltaEvents.shift();
  }
  for (const waiter of Array.from(stateWaiters)) {
    waiter.cleanup();
    waiter.resolve();
  }
  return relayRevision;
}

function enqueueWorkerCommand(cmd: QueuedCommand): void {
  pendingWorkerQueue.push(cmd);
  while (pendingWorkerQueue.length > 64) {
    pendingWorkerQueue.shift();
  }
  for (const waiter of Array.from(workerWaiters)) {
    waiter.cleanup();
    waiter.resolve();
  }
}

function clampWaitMs(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_LONG_POLL_MS, Math.floor(n));
}

function waitOnLongPollSet(
  pool: Set<LongPollWaiter>,
  waitMs: number,
  req: Request
): Promise<void> {
  if (waitMs <= 0 || pool.size >= MAX_LONG_POLL_WAITERS) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const waiter: LongPollWaiter = {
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

function listSortedSessions(compact = false): RelaySessionRecord[] {
  const sorted = Array.from(relaySessions.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  return compact ? sorted.map(compactSessionRecord) : sorted;
}

function appendNarrationToSession(session: RelaySessionRecord, text: string): void {
  const tm = shortTime();
  session.latestTime = tm;
  session.latestNarration = text;
  session.narrations = session.narrations.concat([{ time: tm, text }]).slice(-24);
  session.updatedAt = Date.now();
  const tag = `[${relayEngineName(session.engine)} 播报]`;
  session.logs = session.logs.concat([`[${tm}] ${tag} ${text}`]).slice(-30);
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  function pruneStaleWorkerNodes(): void {
    const cutoff = Date.now() - 120 * 1000;
    for (const [id, node] of workerNodes.entries()) {
      if (id !== 'ws-rtx4090' && id !== 'mbp-m3max' && node.lastHeartbeatAt < cutoff) {
        workerNodes.delete(id);
      }
    }
  }

  app.get('/api/v1/relay/health', (_req: Request, res: Response) => {
    pruneStaleWorkerNodes();
    res.json({
      ok: true,
      mode: 'cloud_relay',
      rev: relayRevision,
      activeNodes: workerNodes.size,
      activeSessions: relaySessions.size,
      authConfigured: Boolean(getEnvRelaySecret() || claimedHash),
      requiresClaim: !getEnvRelaySecret() && !claimedHash,
      ts: Date.now(),
    });
  });

  app.get('/api/v1/relay/state', async (req: Request, res: Response) => {
    const sinceRevRaw = Number(req.query.sinceRev);
    const sinceRev = Number.isFinite(sinceRevRaw) && sinceRevRaw > 0 ? Math.floor(sinceRevRaw) : 0;
    const compact = req.query.compact === '1';
    const waitMs = clampWaitMs(req.query.waitMs);

    if (sinceRev > 0 && sinceRev >= relayRevision && waitMs > 0) {
      await waitOnLongPollSet(stateWaiters, waitMs, req);
    }

    if (res.writableEnded) return;

    if (sinceRev > 0 && sinceRev >= relayRevision) {
      res.json({
        ok: true,
        rev: relayRevision,
        changed: false,
        activeNodes: workerNodes.size,
        queuedCommands: pendingWorkerQueue.length,
      });
      return;
    }

    if (
      sinceRev > 0 &&
      recentDeltaEvents.length > 0 &&
      sinceRev >= recentDeltaEvents[0].rev - 1
    ) {
      const deltaEvents = recentDeltaEvents
        .filter((e) => e.rev > sinceRev)
        .map((e) =>
          compact && e.session ? { ...e, session: compactSessionRecord(e.session) } : e
        );

      res.json({
        ok: true,
        rev: relayRevision,
        changed: true,
        deltaOnly: true,
        deltaEvents,
        activeNodes: workerNodes.size,
        queuedCommands: pendingWorkerQueue.length,
      });
      return;
    }

    res.json({
      ok: true,
      rev: relayRevision,
      changed: true,
      authConfigured: Boolean(getEnvRelaySecret() || claimedHash),
      requiresClaim: !getEnvRelaySecret() && !claimedHash,
      nodes: Array.from(workerNodes.values()),
      sessions: listSortedSessions(compact),
      queuedCommands: pendingWorkerQueue.length,
    });
  });

  app.post('/api/v1/relay/claim', (req: Request, res: Response) => {
    if (getEnvRelaySecret() || claimedHash) {
      res.status(409).json({
        ok: false,
        error: '中继服务已配置口令，请直接使用已设置的口令验证连接。',
      });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 6 || passcode.length > 128) {
      res.status(400).json({
        ok: false,
        error: '请设置至少 6 位字符的中继访问口令。',
      });
      return;
    }
    const salt = crypto.randomBytes(16);
    claimedSalt = salt;
    claimedHash = crypto.scryptSync(passcode, salt, 64);
    const sessionToken = issueSessionToken();
    res.json({
      ok: true,
      sessionToken,
      authConfigured: true,
    });
  });

  app.post('/api/v1/relay/auth', (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      res.status(400).json({ ok: false, error: '请输入中继访问口令。' });
      return;
    }
    const envSecret = getEnvRelaySecret();
    let matched = false;
    if (envSecret) {
      matched = constantTimeStringMatch(passcode, envSecret);
    } else if (claimedSalt && claimedHash) {
      const derived = crypto.scryptSync(passcode, claimedSalt, 64);
      matched = crypto.timingSafeEqual(derived, claimedHash);
    } else {
      res.status(400).json({
        ok: false,
        error: '尚未绑定初始中继口令，请先设置口令。',
        requiresClaim: true,
      });
      return;
    }

    if (!matched) {
      res.status(401).json({ ok: false, error: '中继口令校验未通过。' });
      return;
    }

    res.json({
      ok: true,
      sessionToken: issueSessionToken(),
    });
  });

  // Push a live Chinese AI narration message to a session -> broadcast to T-Rex 3 watch
  app.post('/api/v1/relay/narration', requireRelayAuth, (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 400) : '';
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const engine = normalizeRelayEngine(req.body?.engine);
    if (!text) {
      res.status(400).json({ ok: false, error: '播报内容不能为空' });
      return;
    }

    let target = sessionId ? relaySessions.get(sessionId) : undefined;
    if (!target) {
      target = listSortedSessions().find((s) => s.engine === engine) || listSortedSessions()[0];
    }
    if (target) {
      if (target.status === 'idle') {
        target.status = 'running';
        target.phase = '实时播报中';
      }
      appendNarrationToSession(target, text);
      recordRelayDelta({
        type: 'PUSH_NARRATION',
        sessionId: target.id,
        engine: target.engine,
        status: target.status,
        phase: target.phase,
        diffAdd: target.diffAdd,
        diffDel: target.diffDel,
        text,
      });
    }

    res.json({ ok: true, rev: relayRevision, sessions: listSortedSessions() });
  });

  app.post('/api/v1/relay/dispatch', requireRelayAuth, (req: Request, res: Response) => {
    const engine = normalizeRelayEngine(req.body?.engine);
    const dispName = relayEngineName(engine);
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 500) : '';
    const requestedId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    if (!prompt) {
      res.status(400).json({ ok: false, error: '指令内容不能为空' });
      return;
    }

    let target = requestedId ? relaySessions.get(requestedId) : undefined;
    if (target) {
      target.status = 'running';
      target.phase = '实时播报中';
      target.pendingApproval = null;
      appendNarrationToSession(target, `已收到你的手表指令「${prompt}」，正在读取上下文并开始处理...`);
    } else {
      const id = requestedId || `${engine}_${Date.now()}`;
      const shortTitle = prompt.length > 12 ? prompt.slice(0, 12) + '…' : prompt;
      const tm = shortTime();
      const firstText = `已收到手表指令「${prompt}」，正在扫描代码仓库并规划修改步骤...`;
      const proj =
        engine === 'antigravity'
          ? 'antigravity-app'
          : engine === 'claude'
            ? 'claude-workspace'
            : 'codex-service';
      const modeLabel =
        engine === 'antigravity'
          ? 'Antigravity · Cloud Relay'
          : engine === 'claude'
            ? 'Claude Code · stream-json'
            : 'Codex CLI · --json';
      target = {
        id,
        engine,
        project: proj,
        branch: 'feat/watch-task',
        relayNode: '主力工作站 · RTX-4090',
        title: `${dispName}：${shortTitle}`,
        workspace: `~/work/${proj}`,
        modelOrMode: modeLabel,
        status: 'running',
        phase: '实时播报中',
        latestTime: tm,
        latestNarration: firstText,
        narrations: [{ time: tm, text: firstText }],
        diffAdd: 0,
        diffDel: 0,
        updatedAt: Date.now(),
        changedFiles: [],
        pendingApproval: null,
        logs: [
          `${clock()} [T-Rex 3 → 云服务器] 新建 ${dispName} 任务`,
          `${clock()} Prompt: ${prompt}`,
        ],
      };
      relaySessions.set(id, target);
    }

    recordRelayDelta({
      type: 'SESSION_UPDATED',
      sessionId: target.id,
      engine: target.engine,
      status: target.status,
      phase: target.phase,
      text: target.latestNarration,
      session: target,
    });

    enqueueWorkerCommand({
      id: 'cmd_' + Date.now(),
      createdAt: Date.now(),
      actionType: 'DISPATCH',
      payload: { sessionId: target.id, engine, prompt },
    });

    res.json({ ok: true, rev: relayRevision, sessions: listSortedSessions() });
  });

  app.post('/api/v1/relay/approval', requireRelayAuth, (req: Request, res: Response) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const approved = Boolean(req.body?.approved);
    const target = relaySessions.get(sessionId);

    if (target && target.pendingApproval) {
      const cmd = target.pendingApproval.command;
      target.pendingApproval = null;
      if (approved) {
        target.status = 'running';
        target.phase = '已授权执行';
        appendNarrationToSession(
          target,
          `收到你在手表上的放行确认，正在开始执行 \`${cmd}\`，完成后会立刻中文播报结果。`
        );
      } else {
        target.status = 'paused';
        target.phase = '已拦截挂起';
        appendNarrationToSession(
          target,
          '你在手表上拒绝了该操作，我已暂停执行并保留当前工作区改动，等待你的新指示。'
        );
      }

      recordRelayDelta({
        type: 'SESSION_UPDATED',
        sessionId: target.id,
        engine: target.engine,
        status: target.status,
        phase: target.phase,
        text: target.latestNarration,
        session: target,
      });

      enqueueWorkerCommand({
        id: 'cmd_' + Date.now(),
        createdAt: Date.now(),
        actionType: 'APPROVAL',
        payload: { sessionId, approved },
      });
    }

    res.json({ ok: true, rev: relayRevision, sessions: listSortedSessions() });
  });

  app.post('/api/v1/relay/action', requireRelayAuth, (req: Request, res: Response) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
    const target = relaySessions.get(sessionId);

    if (target) {
      if (action === 'pause') {
        target.status = 'paused';
        target.phase = '已暂停';
        appendNarrationToSession(target, '收到手表暂停指令，当前任务已挂起。');
      } else if (action === 'resume') {
        target.status = 'running';
        target.phase = '实时播报中';
        appendNarrationToSession(target, '已恢复任务运行，继续执行刚才未完成的代码修改。');
      } else if (action === 'run_tests') {
        target.status = 'running';
        target.phase = '测试运行中';
        appendNarrationToSession(target, '收到手表指令，正在工作区启动单元测试套件并收集断言结果...');
      } else if (action === 'stop') {
        target.status = 'idle';
        target.phase = '已终止';
        target.pendingApproval = null;
        appendNarrationToSession(target, '已按手表指令安全终止本轮运行，未提交改动仍保留在工作区。');
      }

      recordRelayDelta({
        type: 'SESSION_UPDATED',
        sessionId: target.id,
        engine: target.engine,
        status: target.status,
        phase: target.phase,
        text: target.latestNarration,
        session: target,
      });

      enqueueWorkerCommand({
        id: 'cmd_' + Date.now(),
        createdAt: Date.now(),
        actionType: 'ACTION',
        payload: { sessionId, action },
      });
    }

    res.json({ ok: true, rev: relayRevision, sessions: listSortedSessions() });
  });

  app.post('/api/v1/relay/worker/sync', requireRelayAuth, async (req: Request, res: Response) => {
    const nodeId =
      typeof req.body?.nodeId === 'string' && req.body.nodeId.trim()
        ? req.body.nodeId.trim().slice(0, 64)
        : 'workstation-01';
    const label =
      typeof req.body?.label === 'string' && req.body.label.trim()
        ? req.body.label.trim().slice(0, 64)
        : nodeId;

    workerNodes.set(nodeId, {
      nodeId,
      label,
      engines: ['codex', 'claude', 'antigravity'],
      lastHeartbeatAt: Date.now(),
      rttMs: 12,
    });

    if (Array.isArray(req.body?.sessions)) {
      for (const raw of req.body.sessions.slice(0, 25)) {
        if (raw && typeof raw.id === 'string') {
          const incoming = raw as RelaySessionRecord;
          const prev = relaySessions.get(incoming.id);
          const prevApprovalId = prev?.pendingApproval?.id || '';
          const nextApprovalId = incoming.pendingApproval?.id || '';
          const narrationChanged =
            !prev ||
            (Boolean(incoming.latestNarration) &&
              prev.latestNarration !== incoming.latestNarration);
          const approvalAdded =
            incoming.status === 'waiting_approval' &&
            Boolean(nextApprovalId) &&
            nextApprovalId !== prevApprovalId;
          const metaChanged =
            !prev ||
            prev.status !== incoming.status ||
            prev.diffAdd !== incoming.diffAdd ||
            prev.diffDel !== incoming.diffDel ||
            prevApprovalId !== nextApprovalId;

          relaySessions.set(incoming.id, incoming);

          if (approvalAdded) {
            recordRelayDelta({
              type: 'PUSH_APPROVAL',
              sessionId: incoming.id,
              engine: incoming.engine,
              session: incoming,
            });
          } else if (narrationChanged && incoming.latestNarration) {
            recordRelayDelta({
              type: 'PUSH_NARRATION',
              sessionId: incoming.id,
              engine: incoming.engine,
              status: incoming.status,
              phase: incoming.phase,
              diffAdd: incoming.diffAdd,
              diffDel: incoming.diffDel,
              text: incoming.latestNarration,
            });
          } else if (metaChanged) {
            recordRelayDelta({
              type: 'SESSION_UPDATED',
              sessionId: incoming.id,
              engine: incoming.engine,
              status: incoming.status,
              phase: incoming.phase,
              session: incoming,
            });
          }
        }
      }
    }

    const waitMs = clampWaitMs(req.body?.waitMs);
    if (pendingWorkerQueue.length === 0 && waitMs > 0) {
      await waitOnLongPollSet(workerWaiters, waitMs, req);
    }

    if (res.writableEnded) return;

    const commands = pendingWorkerQueue.splice(0, pendingWorkerQueue.length);
    res.json({
      ok: true,
      rev: relayRevision,
      commands,
      serverTs: Date.now(),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const cliArgs = process.argv.slice(2);
  let cliPort = 0;
  for (let i = 0; i < cliArgs.length; i += 1) {
    if (cliArgs[i] === '--port' && cliArgs[i + 1]) {
      cliPort = Number(cliArgs[i + 1]) || 0;
    } else if (cliArgs[i].startsWith('--port=')) {
      cliPort = Number(cliArgs[i].slice(7)) || 0;
    }
  }
  const port = cliPort || Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`[RingPilot Studio & Cloud Relay] http://0.0.0.0:${port}`);
  });
}

void startServer();
