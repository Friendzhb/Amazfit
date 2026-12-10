import {
  onBleTraffic,
  pushSideEventToWatch,
  setBridgeInterceptor,
  type BleRpcPacket,
} from '../zos/ble';
import { getRouteStack, rebuildCurrentPage } from '../zos/router';
import { isReactiveMonitorRoute } from './watchMonitorBridge';
import { bridge } from '../../utils/bridge.js';

export type BridgeTransportMode = 'relay_sandbox' | 'server_relay_api';

export interface RpcTrafficEntry {
  id: string;
  time: string;
  direction: 'WATCH → BLE → ZEPP → RELAY' | 'PC → RELAY → ZEPP → BLE';
  action: string;
  detail: string;
  bleFrames: number;
  bleBytes: number;
  rev: number;
  latencyMs: number;
}

export interface RelayAuthStatus {
  checked: boolean;
  authConfigured: boolean;
  requiresClaim: boolean;
  authenticated: boolean;
  activeNodes: number;
  errorMsg: string;
}

export interface PushWaitState {
  inFlight: boolean;
  streaming: boolean;
  sessionId: string;
  source: 'none' | 'custom' | 'next' | 'remote';
  label: string;
}

export interface PipelineTelemetry {
  mtu: number;
  rev: number;
  txFrames: number;
  rxFrames: number;
  totalFrames: number;
  totalBytes: number;
  lastFrames: number;
  lastBytes: number;
  queuedOutbox: number;
}

type WorkbenchListener = () => void;
type PacketPulseListener = (direction: 'outbound' | 'inbound') => void;

let transportMode: BridgeTransportMode = 'relay_sandbox';
// Held strictly in JS memory (never stored in localStorage or sessionStorage)
let inMemoryRelaySessionToken = '';
let sandboxRevision = 1;
let lastServerRevision = 0;

const relayAuthStatus: RelayAuthStatus = {
  checked: false,
  authConfigured: false,
  requiresClaim: true,
  authenticated: false,
  activeNodes: 2,
  errorMsg: '',
};

const trafficHistory: RpcTrafficEntry[] = [];
const listeners = new Set<WorkbenchListener>();
const pulseListeners = new Set<PacketPulseListener>();
let autoStreamTimer: ReturnType<typeof setInterval> | null = null;
let inFlightCount = 0;
let inFlightSessionId = '';
let inFlightSource: 'none' | 'custom' | 'next' = 'none';
let inFlightLabel = '';
let lastHopFrames = 1;
let lastHopBytes = 0;

const SERVER_DEMO_SENTENCES = [
  '正在读取关联模块源码，检查修改后的接口签名是否完全兼容现有调用方。',
  '已完成核心逻辑补丁写入，正在本地启动单元测试套件校验边界条件...',
  '单元测试全部通过，控制台零警告，已更新工作区 Git 变更摘要。',
  '正在做最终静态类型检查 tsc --noEmit，随时可接收你的下一条手表指令。',
];
let serverDemoIdx = 0;

function clockStr(): string {
  return new Date().toTimeString().slice(0, 8);
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function activeRevision(): number {
  return transportMode === 'server_relay_api' && lastServerRevision > 0
    ? lastServerRevision
    : sandboxRevision;
}

function emitChange(): void {
  for (const fn of listeners) {
    fn();
  }
}

function rebuildWatchIfLegacyRoute(): void {
  const stack = getRouteStack();
  const topUrl = stack[stack.length - 1]?.url || '';
  if (!isReactiveMonitorRoute(topUrl)) {
    rebuildCurrentPage();
  }
}

function triggerPulse(dir: 'outbound' | 'inbound'): void {
  for (const fn of pulseListeners) {
    fn(dir);
  }
}

function recordTraffic(entry: Omit<RpcTrafficEntry, 'id' | 'time'>): void {
  lastHopFrames = entry.bleFrames;
  lastHopBytes = entry.bleBytes;
  trafficHistory.unshift({
    id: 'tr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    time: clockStr(),
    ...entry,
  });
  if (trafficHistory.length > 24) {
    trafficHistory.length = 24;
  }
  triggerPulse(entry.direction === 'WATCH → BLE → ZEPP → RELAY' ? 'outbound' : 'inbound');
  emitChange();
}

export function getPipelineTelemetry(): PipelineTelemetry {
  const stats = bridge.getBleStats() as {
    mtu: number;
    txFrames: number;
    rxFrames: number;
    txBytes: number;
    rxBytes: number;
    queuedOutbox: number;
    lastRev: number;
  };
  const rev = Math.max(activeRevision(), stats.lastRev || 0);
  return {
    mtu: stats.mtu || 180,
    rev,
    txFrames: stats.txFrames || 0,
    rxFrames: stats.rxFrames || 0,
    totalFrames: (stats.txFrames || 0) + (stats.rxFrames || 0),
    totalBytes: (stats.txBytes || 0) + (stats.rxBytes || 0),
    lastFrames: lastHopFrames,
    lastBytes: lastHopBytes,
    queuedOutbox: stats.queuedOutbox || 0,
  };
}

export function getTransportMode(): BridgeTransportMode {
  return transportMode;
}

export async function setTransportMode(mode: BridgeTransportMode): Promise<void> {
  transportMode = mode;
  emitChange();
  if (mode === 'server_relay_api') {
    await refreshServerRelayState();
  }
}

export function getRelayAuthStatus(): Readonly<RelayAuthStatus> {
  return relayAuthStatus;
}

export function getTrafficHistory(): readonly RpcTrafficEntry[] {
  return trafficHistory;
}

export function subscribeWorkbench(fn: WorkbenchListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function onPacketPulse(fn: PacketPulseListener): () => void {
  pulseListeners.add(fn);
  return () => pulseListeners.delete(fn);
}

export function isAutoStreaming(): boolean {
  return autoStreamTimer !== null;
}

export function getPushWaitState(): PushWaitState {
  const streaming = isAutoStreaming();
  if (inFlightCount > 0) {
    return {
      inFlight: true,
      streaming,
      sessionId: inFlightSessionId,
      source: inFlightSource,
      label: inFlightLabel || '正在通过云中继与手机蓝牙分片向手表推送中文动态…',
    };
  }
  if (bridge.isAwaitingPush()) {
    return {
      inFlight: true,
      streaming,
      sessionId: '',
      source: 'remote',
      label: String(bridge.getAwaitingReason() || '正在等待远端 AI 推送最新中文进展…'),
    };
  }
  return {
    inFlight: false,
    streaming,
    sessionId: '',
    source: 'none',
    label: streaming ? '连续播报流监听中 · 正在等待下一条 AI 中文动态…' : '',
  };
}

export function toggleAutoNarrationStream(targetSessionId?: string): boolean {
  if (autoStreamTimer) {
    clearInterval(autoStreamTimer);
    autoStreamTimer = null;
    emitChange();
    return false;
  }
  autoStreamTimer = setInterval(() => {
    void pushLiveNarrationToWatch(targetSessionId);
  }, 2600);
  emitChange();
  return true;
}

export async function refreshServerRelayState(): Promise<void> {
  try {
    const started = performance.now();
    const query =
      lastServerRevision > 0
        ? `?compact=1&sinceRev=${lastServerRevision}`
        : '?compact=1';
    const headers: Record<string, string> = {};
    if (inMemoryRelaySessionToken) {
      headers.Authorization = `Bearer ${inMemoryRelaySessionToken}`;
    }
    const res = await fetch(`/api/v1/relay/state${query}`, { method: 'GET', headers });
    const rtt = Math.max(1, Math.round(performance.now() - started));
    if (!res.ok) return;
    const data = (await res.json()) as {
      rev?: number;
      changed?: boolean;
      deltaEvents?: Array<Record<string, unknown>>;
      authConfigured?: boolean;
      requiresClaim?: boolean;
      activeNodes?: number;
      nodes?: unknown[];
      sessions?: unknown[];
    };
    relayAuthStatus.checked = true;
    if (typeof data.authConfigured === 'boolean') {
      relayAuthStatus.authConfigured = data.authConfigured;
    }
    if (typeof data.requiresClaim === 'boolean') {
      relayAuthStatus.requiresClaim = data.requiresClaim;
    }
    if (typeof data.activeNodes === 'number') {
      relayAuthStatus.activeNodes = data.activeNodes;
    } else if (Array.isArray(data.nodes)) {
      relayAuthStatus.activeNodes = data.nodes.length;
    }
    if (typeof data.rev === 'number' && data.rev > 0) {
      lastServerRevision = data.rev;
    }
    relayAuthStatus.errorMsg = '';

    if (data.changed === false) {
      emitChange();
      return;
    }

    if (Array.isArray(data.deltaEvents) && data.deltaEvents.length > 0) {
      let totalFrames = 0;
      let totalBytes = 0;
      for (const evt of data.deltaEvents) {
        const meta = pushSideEventToWatch(evt);
        totalFrames += meta.frames;
        totalBytes += meta.wireBytes;
      }
      recordTraffic({
        direction: 'PC → RELAY → ZEPP → BLE',
        action: 'DELTA_SYNC',
        detail: `增量同步 ${data.deltaEvents.length} 条变更（省去全量重传）`,
        bleFrames: totalFrames,
        bleBytes: totalBytes,
        rev: lastServerRevision,
        latencyMs: rtt,
      });
      rebuildWatchIfLegacyRoute();
      emitChange();
      return;
    }

    if (Array.isArray(data.sessions) && data.sessions.length > 0) {
      const syncMeta = pushSideEventToWatch({
        type: 'SYNC_SESSIONS',
        rev: lastServerRevision || 1,
        seq: `sync_${lastServerRevision || 1}`,
        sessions: data.sessions,
      });
      pushSideEventToWatch({
        type: 'PONG_GATEWAY',
        rev: lastServerRevision || 1,
        connected: true,
        activeNodes: relayAuthStatus.activeNodes,
        latencyMs: rtt,
      });
      recordTraffic({
        direction: 'PC → RELAY → ZEPP → BLE',
        action: 'SYNC_SESSIONS (compact)',
        detail: `腕端精简快照同步 ${data.sessions.length} 个会话`,
        bleFrames: syncMeta.frames,
        bleBytes: syncMeta.wireBytes,
        rev: lastServerRevision || 1,
        latencyMs: rtt,
      });
      rebuildWatchIfLegacyRoute();
    }
    emitChange();
  } catch {
    relayAuthStatus.errorMsg = '无法连接云中继接口 /api/v1/relay/state';
    emitChange();
  }
}

export async function claimOrAuthRelayPasscode(passcode: string): Promise<boolean> {
  const clean = passcode.trim();
  if (!clean) {
    relayAuthStatus.errorMsg = '请输入中继访问口令';
    emitChange();
    return false;
  }
  const endpoint = relayAuthStatus.requiresClaim ? '/api/v1/relay/claim' : '/api/v1/relay/auth';
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: clean }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      sessionToken?: string;
      error?: string;
      requiresClaim?: boolean;
    };
    if (!res.ok || !data.ok || !data.sessionToken) {
      relayAuthStatus.errorMsg = data.error || '中继口令验证失败';
      if (typeof data.requiresClaim === 'boolean') {
        relayAuthStatus.requiresClaim = data.requiresClaim;
      }
      emitChange();
      return false;
    }
    inMemoryRelaySessionToken = data.sessionToken;
    lastServerRevision = 0;
    relayAuthStatus.authenticated = true;
    relayAuthStatus.authConfigured = true;
    relayAuthStatus.requiresClaim = false;
    relayAuthStatus.errorMsg = '';
    recordTraffic({
      direction: 'PC → RELAY → ZEPP → BLE',
      action: 'RELAY_AUTH_OK',
      detail: '云服务器中继会话令牌已在内存中签发',
      bleFrames: 1,
      bleBytes: 64,
      rev: activeRevision(),
      latencyMs: 9,
    });
    await refreshServerRelayState();
    return true;
  } catch {
    relayAuthStatus.errorMsg = '请求云中继鉴权接口异常';
    emitChange();
    return false;
  }
}

async function handleServerRelayApi(packet: BleRpcPacket): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (inMemoryRelaySessionToken) {
    headers.Authorization = `Bearer ${inMemoryRelaySessionToken}`;
  }

  const started = performance.now();
  try {
    if (packet.type === 'PING_GATEWAY') {
      const res = await fetch('/api/v1/relay/health', { method: 'GET' });
      const rtt = Math.max(1, Math.round(performance.now() - started));
      const body = (await res.json()) as { activeNodes?: number; rev?: number };
      if (typeof body.rev === 'number') {
        lastServerRevision = body.rev;
      }
      const reply = {
        type: 'PONG_GATEWAY',
        rev: lastServerRevision,
        connected: res.ok,
        activeNodes: body.activeNodes || 2,
        latencyMs: rtt,
      };
      recordTraffic({
        direction: 'PC → RELAY → ZEPP → BLE',
        action: 'GET /api/v1/relay/health',
        detail: res.ok
          ? `云中继在线 · ${body.activeNodes || 2} 台工作站长连中`
          : `HTTP ${res.status}`,
        bleFrames: 1,
        bleBytes: JSON.stringify(reply).length,
        rev: lastServerRevision || 1,
        latencyMs: rtt,
      });
      return reply;
    }

    if (packet.type === 'PULL_STATE') {
      await refreshServerRelayState();
      return null;
    }

    const endpointMap: Record<string, string> = {
      DISPATCH_TASK: '/api/v1/relay/dispatch',
      RESOLVE_APPROVAL: '/api/v1/relay/approval',
      SESSION_ACTION: '/api/v1/relay/action',
    };
    const path = endpointMap[packet.type];
    if (path) {
      const res = await fetch(path, {
        method: 'POST',
        headers,
        body: JSON.stringify(packet.payload || {}),
      });
      const rtt = Math.max(1, Math.round(performance.now() - started));
      const data = (await res.json()) as {
        rev?: number;
        sessions?: unknown[];
        error?: string;
        requiresClaim?: boolean;
      };
      if (res.status === 401) {
        relayAuthStatus.authenticated = false;
        if (typeof data.requiresClaim === 'boolean') {
          relayAuthStatus.requiresClaim = data.requiresClaim;
        }
        relayAuthStatus.errorMsg = data.error || '请先在右侧中继栏完成口令绑定/验证';
        recordTraffic({
          direction: 'PC → RELAY → ZEPP → BLE',
          action: `401 ${path}`,
          detail: relayAuthStatus.errorMsg,
          bleFrames: 1,
          bleBytes: 72,
          rev: activeRevision(),
          latencyMs: rtt,
        });
        return null;
      }
      if (typeof data.rev === 'number') {
        lastServerRevision = data.rev;
      }
      if (data && Array.isArray(data.sessions)) {
        const reply = {
          type: 'SYNC_SESSIONS',
          rev: lastServerRevision,
          seq: `rpc_sync_${lastServerRevision}_${Date.now()}`,
          sessions: data.sessions,
        };
        const byteEstimate = new TextEncoder().encode(JSON.stringify(reply)).byteLength;
        recordTraffic({
          direction: 'PC → RELAY → ZEPP → BLE',
          action: `POST ${path}`,
          detail: '云中继已秒级唤醒开发机并经蓝牙分片回传状态',
          bleFrames: Math.max(1, Math.ceil(byteEstimate / 174)),
          bleBytes: byteEstimate,
          rev: lastServerRevision || 1,
          latencyMs: rtt,
        });
        return reply;
      }
    }
    return null;
  } catch {
    const rtt = Math.max(1, Math.round(performance.now() - started));
    recordTraffic({
      direction: 'PC → RELAY → ZEPP → BLE',
      action: '中继请求失败',
      detail: '无法访问 /api/v1/relay 接口',
      bleFrames: 1,
      bleBytes: 58,
      rev: activeRevision(),
      latencyMs: rtt,
    });
    return { type: 'PONG_GATEWAY', connected: false, latencyMs: 0 };
  }
}

export async function pushLiveNarrationToWatch(
  sessionId?: string,
  customText?: string
): Promise<void> {
  const cleanCustom = (customText || '').trim();
  const sessions = bridge.getSessions() as Array<{ id: string; status?: string }>;
  const runningFallback = sessions.find((item) => item.status === 'running')?.id;
  const targetId = sessionId || runningFallback || sessions[0]?.id || '';

  inFlightCount += 1;
  inFlightSessionId = targetId;
  inFlightSource = cleanCustom ? 'custom' : 'next';
  inFlightLabel = cleanCustom
    ? '正在经云中继与手机蓝牙分片将中文动态推送至手表…'
    : '正在增量提取并经蓝牙分片向手表推送下一条 AI 中文播报…';

  if (targetId) {
    bridge.setAwaitingPush(targetId, true, inFlightLabel);
  }
  rebuildWatchIfLegacyRoute();
  emitChange();

  try {
    if (transportMode === 'server_relay_api' && inMemoryRelaySessionToken) {
      const textToSend =
        cleanCustom || SERVER_DEMO_SENTENCES[serverDemoIdx++ % SERVER_DEMO_SENTENCES.length];
      const started = performance.now();
      const res = await fetch('/api/v1/relay/narration', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${inMemoryRelaySessionToken}`,
        },
        body: JSON.stringify({ sessionId: targetId, text: textToSend }),
      });
      const rtt = Math.max(1, Math.round(performance.now() - started));
      if (rtt < 320) {
        await delayMs(320 - rtt);
      }
      if (res.ok) {
        const data = (await res.json()) as { rev?: number };
        if (typeof data.rev === 'number') {
          lastServerRevision = data.rev;
        }
        // Delta-only BLE push (just like app-side/index.js deltaEvents forwarding!)
        const bleMeta = pushSideEventToWatch({
          type: 'PUSH_NARRATION',
          rev: lastServerRevision,
          seq: `rev_${lastServerRevision}_${Date.now()}`,
          sessionId: targetId,
          text: textToSend,
        });
        recordTraffic({
          direction: 'PC → RELAY → ZEPP → BLE',
          action: 'PUSH_NARRATION (Δ增量)',
          detail: `增量推表: ${textToSend.slice(0, 32)}`,
          bleFrames: bleMeta.frames,
          bleBytes: bleMeta.wireBytes,
          rev: lastServerRevision,
          latencyMs: rtt,
        });
        return;
      }
    }

    await delayMs(380);
    sandboxRevision += 1;

    if (cleanCustom) {
      const bleMeta = pushSideEventToWatch({
        type: 'PUSH_NARRATION',
        rev: sandboxRevision,
        seq: `sbx_${sandboxRevision}_${Date.now()}`,
        sessionId: targetId,
        text: cleanCustom,
      });
      recordTraffic({
        direction: 'PC → RELAY → ZEPP → BLE',
        action: 'PUSH_NARRATION (Δ增量)',
        detail: `增量推表: ${cleanCustom.slice(0, 32)}`,
        bleFrames: bleMeta.frames,
        bleBytes: bleMeta.wireBytes,
        rev: sandboxRevision,
        latencyMs: 11,
      });
      return;
    }

    const demoPool = [
      '正在扫描关联组件的 Props 引用链，确认新接口不会破坏旧页面调用。',
      '已完成视图层代码替换，正在启动无头浏览器截取页面验证排版与对比度。',
      '已修改目标文件并补齐边界异常捕获，刚刚跑完 18 个单元测试全部通过。',
      '所有检查均已通过，工作区改动已保存，随时可以接收你的下一条手表指令。',
    ];
    const nextSentence = demoPool[serverDemoIdx++ % demoPool.length];
    const targetObj = bridge.getSessionById(targetId) as {
      diffAdd?: number;
      diffDel?: number;
    } | null;
    const bleMeta = pushSideEventToWatch({
      type: 'PUSH_NARRATION',
      rev: sandboxRevision,
      seq: `sbx_${sandboxRevision}_${Date.now()}`,
      sessionId: targetId,
      diffAdd: (targetObj?.diffAdd || 0) + 12,
      diffDel: (targetObj?.diffDel || 0) + 3,
      text: nextSentence,
    });
    recordTraffic({
      direction: 'PC → RELAY → ZEPP → BLE',
      action: 'PUSH_NARRATION (Δ增量)',
      detail: `AI 中文播报: ${nextSentence.slice(0, 32)}`,
      bleFrames: bleMeta.frames,
      bleBytes: bleMeta.wireBytes,
      rev: sandboxRevision,
      latencyMs: 12,
    });
  } finally {
    inFlightCount = Math.max(0, inFlightCount - 1);
    if (inFlightCount === 0) {
      inFlightSessionId = '';
      inFlightSource = 'none';
      inFlightLabel = '';
    }
    if (targetId) {
      bridge.setAwaitingPush(targetId, false);
    }
    rebuildWatchIfLegacyRoute();
    emitChange();
  }
}

export function initWorkbenchBridge(): void {
  onBleTraffic((rawJson, meta) => {
    try {
      const pkt = JSON.parse(rawJson) as BleRpcPacket;
      const p = pkt.payload || {};
      const hopTag = pkt.mode === 'lan_direct' ? '蓝牙→手机WiFi→LAN' : '蓝牙→手机4G→云中继';
      let summary = `[${hopTag}] ${pkt.host || ''}:${pkt.port || 8787}`;
      if (pkt.type === 'DISPATCH_TASK') {
        summary = `[${hopTag}→${p.engine}] ${String(p.prompt || '').slice(0, 26)}`;
      } else if (pkt.type === 'RESOLVE_APPROVAL') {
        summary = `[${hopTag}] ${p.sessionId} -> ${p.approved ? '放行命令' : '拒绝拦截'}`;
      } else if (pkt.type === 'SESSION_ACTION') {
        summary = `[${hopTag}] ${p.sessionId} -> ${p.action}`;
      } else if (pkt.type === 'PULL_STATE') {
        summary = `[${hopTag}] sinceRev=${pkt.sinceRev || 0} 增量拉取`;
      }
      recordTraffic({
        direction: 'WATCH → BLE → ZEPP → RELAY',
        action: pkt.type,
        detail: summary,
        bleFrames: meta.frames,
        bleBytes: meta.wireBytes,
        rev: activeRevision(),
        latencyMs: 7,
      });
    } catch {
      // Ignore malformed JSON
    }
  });

  bridge.subscribe(() => {
    emitChange();
  });

  setBridgeInterceptor(async (packet) => {
    if (transportMode === 'server_relay_api') {
      return handleServerRelayApi(packet);
    }

    const simulatedRtt = 11 + Math.floor(Math.random() * 5);

    if (packet.type === 'PING_GATEWAY') {
      const reply = {
        type: 'PONG_GATEWAY',
        rev: sandboxRevision,
        connected: true,
        activeNodes: 2,
        latencyMs: simulatedRtt,
      };
      recordTraffic({
        direction: 'PC → RELAY → ZEPP → BLE',
        action: 'PONG_GATEWAY',
        detail: `免热点蓝牙通道就绪 ${packet.host}:${packet.port} (2 台工作站长连)`,
        bleFrames: 1,
        bleBytes: JSON.stringify(reply).length,
        rev: sandboxRevision,
        latencyMs: simulatedRtt,
      });
      return reply;
    }

    if (packet.type === 'PULL_STATE') {
      const since = typeof packet.sinceRev === 'number' ? packet.sinceRev : 0;
      if (since >= sandboxRevision) {
        recordTraffic({
          direction: 'PC → RELAY → ZEPP → BLE',
          action: 'DELTA_NOOP',
          detail: `sinceRev=${since} 已是最新版本，零蓝牙帧下发`,
          bleFrames: 0,
          bleBytes: 48,
          rev: sandboxRevision,
          latencyMs: simulatedRtt,
        });
        return null;
      }
      return null;
    }

    if (packet.type === 'DISPATCH_TASK') {
      const payload = packet.payload || {};
      const sessionId = String(payload.sessionId || '');
      const engKey = String(payload.engine || '').toLowerCase();
      const engine =
        engKey === 'antigravity' ? 'Antigravity' : engKey === 'claude' ? 'Claude' : 'Codex';
      const reply =
        engKey === 'antigravity'
          ? '我已经定位到相关页面组件，正在分析渲染逻辑并准备修改代码...'
          : engKey === 'claude'
            ? '已梳理完模块调用链路与事务边界，正在生成重构代码并运行回归测试...'
            : '已用 ripgrep 找到目标函数定义，正在生成补丁并准备跑单测验证...';
      emitChange();
      setTimeout(() => {
        sandboxRevision += 1;
        const bleMeta = pushSideEventToWatch({
          type: 'PUSH_NARRATION',
          rev: sandboxRevision,
          seq: `sbx_${sandboxRevision}_${Date.now()}`,
          sessionId,
          status: 'running',
          phase: '实时播报中',
          text: reply,
        });
        recordTraffic({
          direction: 'PC → RELAY → ZEPP → BLE',
          action: 'PUSH_NARRATION (Δ增量)',
          detail: `${engine} 120ms防抖直推: ${reply.slice(0, 28)}`,
          bleFrames: bleMeta.frames,
          bleBytes: bleMeta.wireBytes,
          rev: sandboxRevision,
          latencyMs: 14,
        });
        rebuildWatchIfLegacyRoute();
      }, 680);
      return null;
    }

    if (packet.type === 'RESOLVE_APPROVAL') {
      const payload = packet.payload || {};
      const sessionId = String(payload.sessionId || '');
      if (payload.approved) {
        const doneMsg = '刚刚批准的命令已秒级唤醒开发机执行完毕（退出码 0），所有检查均已通过。';
        emitChange();
        setTimeout(() => {
          sandboxRevision += 1;
          const bleMeta = pushSideEventToWatch({
            type: 'PUSH_NARRATION',
            rev: sandboxRevision,
            seq: `sbx_${sandboxRevision}_${Date.now()}`,
            sessionId,
            status: 'idle',
            phase: '已完成待命',
            text: doneMsg,
          });
          recordTraffic({
            direction: 'PC → RELAY → ZEPP → BLE',
            action: 'PUSH_NARRATION (Δ增量)',
            detail: `${sessionId} 播报: ${doneMsg.slice(0, 28)}`,
            bleFrames: bleMeta.frames,
            bleBytes: bleMeta.wireBytes,
            rev: sandboxRevision,
            latencyMs: 13,
          });
          rebuildWatchIfLegacyRoute();
        }, 680);
      }
      return null;
    }

    if (packet.type === 'SESSION_ACTION') {
      const payload = packet.payload || {};
      const sessionId = String(payload.sessionId || '');
      if (payload.action === 'run_tests') {
        const testMsg = '测试套件运行结束：18 个单元测试用例全部通过，未发现回归问题。';
        emitChange();
        setTimeout(() => {
          sandboxRevision += 1;
          const bleMeta = pushSideEventToWatch({
            type: 'PUSH_NARRATION',
            rev: sandboxRevision,
            seq: `sbx_${sandboxRevision}_${Date.now()}`,
            sessionId,
            status: 'idle',
            phase: '已完成待命',
            text: testMsg,
          });
          recordTraffic({
            direction: 'PC → RELAY → ZEPP → BLE',
            action: 'PUSH_NARRATION (Δ增量)',
            detail: `${sessionId} 单测播报: ${testMsg.slice(0, 28)}`,
            bleFrames: bleMeta.frames,
            bleBytes: bleMeta.wireBytes,
            rev: sandboxRevision,
            latencyMs: 13,
          });
          rebuildWatchIfLegacyRoute();
        }, 680);
      }
      return null;
    }

    return null;
  });
}

export function simulateIncomingApproval(engine: 'codex' | 'claude' | 'antigravity'): void {
  const now = Date.now();
  const isAg = engine === 'antigravity';
  const isCl = engine === 'claude';
  const tm = clockStr();
  const narration = isAg
    ? '我已经完成了前端路由守卫的代码修改 (+86/-21)，接下来需要启动构建与无头冒烟测试，请你在手表上确认放行。'
    : isCl
      ? '已完成分布式锁超时补偿补丁 (+58/-19)，现在需要执行账本集成测试并覆写事务配置，请在手表上确认放行。'
      : '已写好清理废弃字段的数据库迁移脚本 (+42/-35)，执行迁移前需要你在手表上批准该操作。';

  const session = {
    id: (isAg ? 'ag_push_' : isCl ? 'cl_push_' : 'cx_push_') + (now % 100000),
    engine,
    project: isAg ? 'antigravity-studio' : isCl ? 'payment-ledger' : 'core-billing-api',
    branch: isAg ? 'feat/smoke-pipeline' : isCl ? 'fix/lock-lease' : 'fix/schema-cleanup',
    relayNode: '主力工作站 · RTX-4090',
    title: isAg
      ? 'Antigravity：生产构建与路由冒烟'
      : isCl
        ? 'Claude：账本事务锁补丁与集成测试'
        : 'Codex：清理废弃表字段迁移',
    workspace: isAg
      ? '~/work/antigravity-studio'
      : isCl
        ? '~/work/payment-ledger'
        : '~/work/core-billing-api',
    modelOrMode: isAg
      ? 'Antigravity · Cloud Relay'
      : isCl
        ? 'Claude Code · stream-json'
        : 'Codex CLI · --json',
    status: 'waiting_approval',
    phase: '待腕端审批',
    latestTime: tm,
    latestNarration: narration,
    narrations: [{ time: tm, text: narration }],
    diffAdd: isAg ? 86 : isCl ? 58 : 28,
    diffDel: isAg ? 21 : isCl ? 19 : 31,
    updatedAt: now,
    changedFiles: isAg
      ? [
          { path: 'src/router/guard.ts', add: 54, del: 12 },
          { path: 'tests/smoke.spec.ts', add: 32, del: 9 },
        ]
      : isCl
        ? [
            { path: 'src/ledger/lockLease.ts', add: 41, del: 14 },
            { path: 'src/ledger/lockLease.test.ts', add: 17, del: 5 },
          ]
        : [
            { path: 'migrations/004_drop_legacy.sql', add: 28, del: 31 },
          ],
    pendingApproval: {
      id: 'apr_' + now,
      risk: isAg || isCl ? 'SHELL' : 'WRITE',
      summary: isAg
        ? '申请启动无头冒烟测试并更新构建产物'
        : isCl
          ? '申请执行账本并发锁集成测试套件'
          : '申请执行数据库迁移脚本并更新 schema',
      command: isAg
        ? 'npm run build && npx playwright test smoke.spec.ts'
        : isCl
          ? 'npx vitest run src/ledger/lockLease.test.ts && npm run typecheck'
          : 'codex apply migrations/004_drop_legacy.sql && npm test',
      requestedAt: now,
    },
    logs: [`[${tm}] ${narration}`],
  };

  if (transportMode === 'server_relay_api' && inMemoryRelaySessionToken) {
    void fetch('/api/v1/relay/worker/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${inMemoryRelaySessionToken}`,
      },
      body: JSON.stringify({
        nodeId: 'studio-simulator',
        label: '主力工作站 · RTX-4090',
        waitMs: 0,
        sessions: [session],
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { rev?: number } | null) => {
        if (data && typeof data.rev === 'number' && data.rev > lastServerRevision) {
          lastServerRevision = data.rev;
          emitChange();
        }
      })
      .catch(() => {
        // Ignore transient sync error in simulator
      });
  }

  sandboxRevision += 1;
  const bleMeta = pushSideEventToWatch({
    type: 'PUSH_APPROVAL',
    rev: activeRevision(),
    seq: `apr_${now}`,
    session,
  });

  recordTraffic({
    direction: 'PC → RELAY → ZEPP → BLE',
    action: 'PUSH_APPROVAL (分片重组)',
    detail: `推送高危审批至手表: ${session.title}`,
    bleFrames: bleMeta.frames,
    bleBytes: bleMeta.wireBytes,
    rev: activeRevision(),
    latencyMs: 12,
  });
}
