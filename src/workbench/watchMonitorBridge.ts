import { emitSimulatorHaptic } from '../zos/sensor';
import { bridge } from '../../utils/bridge.js';
import { formatNarrationMessage } from '../../utils/messageFormat.js';

export interface MonitorTimedEntry {
  at: number;
  text: string;
}

export interface MonitorWatchSession {
  id: string;
  project: string;
  open: boolean;
  title: string;
  engine: 'codex' | 'claude' | 'antigravity';
  state: 'running' | 'open' | 'idle' | 'ended' | 'failed';
  status: string;
  phase: string;
  updatedAt: number;
  narrations: MonitorTimedEntry[];
  commentary: MonitorTimedEntry[];
}

export interface MonitorWatchSnapshot {
  streamId: string;
  rev: number;
  connection: 'connected' | 'syncing_inventory';
  workerOnline: boolean;
  lastSyncAt: number;
  backgroundSyncAt: number;
  backgroundExecutedAt: number;
  backgroundClockLate: boolean;
  lastDeliveryAt: number;
  deliveryAccepted: boolean;
  backgroundStatus: 'off' | 'running' | 'restoring' | 'paused' | 'unknown';
  backgroundEnabled: boolean;
  backgroundBusy: boolean;
  backgroundMessage: string;
  sessions: MonitorWatchSession[];
}

export interface StudioWatchMonitor {
  subscribe: (listener: (state: MonitorWatchSnapshot) => void) => () => void;
  reconnect: () => void;
  toggleBackground: () => void;
  testBackground: () => void;
  close: () => void;
  getSnapshot: () => MonitorWatchSnapshot;
}

interface RawBridgeNarration {
  time?: string;
  at?: number;
  text?: string;
}

interface RawBridgeChangedFile {
  path?: string;
  add?: number;
  del?: number;
}

export interface RawBridgeSession {
  id: string;
  engine?: string;
  project?: string;
  workspace?: string;
  title?: string;
  status?: string;
  phase?: string;
  updatedAt?: number;
  latestTime?: string;
  latestNarration?: string;
  narrations?: RawBridgeNarration[];
  changedFiles?: RawBridgeChangedFile[];
  diffAdd?: number;
  diffDel?: number;
  pendingApproval?: {
    summary?: string;
    command?: string;
  } | null;
}

const REACTIVE_MONITOR_ROUTES = new Set([
  'page/monitor-home',
  'page/monitor-project',
  'page/session',
  'page/monitor-settings',
]);

export function isReactiveMonitorRoute(routeUrl: string): boolean {
  const clean = String(routeUrl || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.js$/, '');
  return REACTIVE_MONITOR_ROUTES.has(clean);
}

function normalizeEngineKey(raw?: string): 'codex' | 'claude' | 'antigravity' {
  const lower = String(raw || '').toLowerCase();
  if (lower === 'claude') return 'claude';
  if (lower === 'antigravity') return 'antigravity';
  return 'codex';
}

function parseClockTimestamp(clock: string | undefined, fallbackAt: number, offsetIdx: number): number {
  if (clock && /^\d{1,2}:\d{2}(:\d{2})?$/.test(clock.trim())) {
    const parts = clock.trim().split(':').map((n) => parseInt(n, 10));
    const d = new Date(fallbackAt);
    d.setHours(parts[0] || 0, parts[1] || 0, parts[2] || 0, 0);
    const candidate = d.getTime();
    if (Number.isFinite(candidate) && Math.abs(candidate - fallbackAt) < 18 * 3600 * 1000) {
      return candidate;
    }
  }
  return fallbackAt + offsetIdx * 1000;
}

function resolveProjectPath(raw: RawBridgeSession): string {
  const ws = String(raw.workspace || '').trim();
  if (ws) return ws;
  const proj = String(raw.project || '').trim();
  if (!proj) return '';
  return proj.startsWith('~/') || proj.startsWith('/') ? proj : `~/work/${proj}`;
}

export function mapBridgeSessionToMonitorSession(
  raw: RawBridgeSession,
  nowMs = Date.now()
): MonitorWatchSession {
  const engine = normalizeEngineKey(raw.engine);
  const project = resolveProjectPath(raw);
  const rawNarrs = Array.isArray(raw.narrations) ? raw.narrations : [];
  const baseUpdatedAt = Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : nowMs;

  // Keep cx_cli_04 as a closed historical record until new live broadcasts arrive so '最近记录' works out of the box
  const isCompletedHistory =
    raw.id === 'cx_cli_04' &&
    raw.status === 'idle' &&
    rawNarrs.length <= 3;

  const open = !isCompletedHistory;
  const isRunning = open && (raw.status === 'running' || raw.status === 'waiting_approval');
  const state: MonitorWatchSession['state'] = !open
    ? 'ended'
    : isRunning
      ? 'running'
      : 'idle';

  const commentary: MonitorTimedEntry[] = [];
  const activity: MonitorTimedEntry[] = [];

  const sourceList: RawBridgeNarration[] =
    rawNarrs.length > 0
      ? rawNarrs
      : raw.latestNarration
        ? [{ time: raw.latestTime, text: raw.latestNarration }]
        : [];

  const baseEntryAt = baseUpdatedAt - Math.max(0, sourceList.length - 1) * 18000;

  sourceList.forEach((entry, idx) => {
    const text = String(entry.text || '').trim();
    if (!text) return;
    const at =
      typeof entry.at === 'number' && entry.at > 0
        ? entry.at
        : parseClockTimestamp(entry.time, baseEntryAt, idx * 18);

    commentary.push({ at, text });

    const fmt = formatNarrationMessage(
      { time: entry.time || '', text },
      {
        engine,
        changedFiles: raw.changedFiles,
        diffAdd: raw.diffAdd || 0,
        diffDel: raw.diffDel || 0,
        pendingApproval: raw.pendingApproval || null,
      },
      { isLatest: idx === sourceList.length - 1 }
    ) as {
      stageLabel?: string;
      headline?: string;
      verification?: string;
    };

    const stage = String(fmt.stageLabel || '执行进展').trim();
    const headline = String(fmt.headline || text).trim();
    const milestone =
      idx === sourceList.length - 2 && /通过|完成/.test(text)
        ? `计划完成 ${idx + 1}/${sourceList.length} 项 · ${headline}`
        : `${stage} · ${headline}`;
    activity.push({ at, text: milestone.slice(0, 56) });
  });

  if (Array.isArray(raw.changedFiles) && raw.changedFiles.length > 0 && activity.length > 0) {
    const fileSummary = `修改 ${raw.changedFiles[0].path || '源码'} (+${raw.diffAdd || 0}/-${raw.diffDel || 0})`;
    const insertAt = Math.max(1, baseUpdatedAt - 9000);
    activity.splice(Math.max(0, activity.length - 1), 0, {
      at: insertAt,
      text: fileSummary,
    });
  }

  const phase =
    String(raw.phase || '').trim() ||
    (raw.status === 'waiting_approval'
      ? '待腕端审批'
      : isRunning
        ? '实时播报中'
        : !open
          ? '本轮结束'
          : '等待下一轮');

  return {
    id: String(raw.id),
    project,
    open,
    title: String(raw.title || '').trim(),
    engine,
    state,
    status: isRunning ? 'running' : 'idle',
    phase,
    updatedAt: baseUpdatedAt,
    narrations: activity.slice(-16),
    commentary: commentary.slice(-16),
  };
}

export function createStudioWatchMonitor(): StudioWatchMonitor {
  const subscribers = new Set<(state: MonitorWatchSnapshot) => void>();
  let rev = 1;
  let connection: MonitorWatchSnapshot['connection'] = 'connected';
  let backgroundEnabled = false;
  let backgroundStatus: MonitorWatchSnapshot['backgroundStatus'] = 'off';
  let backgroundBusy = false;
  let backgroundMessage = '';
  let backgroundSyncAt = 0;
  let backgroundExecutedAt = 0;
  let lastDeliveryAt = 0;
  let deliveryAccepted = true;
  let lastSyncAt = Date.now();
  let busyTimer: ReturnType<typeof setTimeout> | null = null;

  function buildSnapshot(): MonitorWatchSnapshot {
    const gw = bridge.getGateway() as { connected?: boolean } | null;
    const rawSessions = (bridge.getSessions() || []) as RawBridgeSession[];
    const now = Date.now();
    return {
      streamId: 'ringpilot-studio-v3',
      rev,
      connection,
      workerOnline: gw ? gw.connected !== false : true,
      lastSyncAt,
      backgroundSyncAt,
      backgroundExecutedAt,
      backgroundClockLate: false,
      lastDeliveryAt,
      deliveryAccepted,
      backgroundStatus,
      backgroundEnabled,
      backgroundBusy,
      backgroundMessage,
      sessions: rawSessions.map((s) => mapBridgeSessionToMonitorSession(s, now)),
    };
  }

  function broadcast(): void {
    const snap = buildSnapshot();
    for (const fn of subscribers) {
      fn(snap);
    }
  }

  const unsubscribeBridge = bridge.subscribe(() => {
    rev += 1;
    lastSyncAt = Date.now();
    if (backgroundEnabled) {
      backgroundSyncAt = lastSyncAt;
    }
    broadcast();
  });

  return {
    subscribe(listener) {
      subscribers.add(listener);
      listener(buildSnapshot());
      return () => {
        subscribers.delete(listener);
      };
    },

    reconnect() {
      connection = 'syncing_inventory';
      emitSimulatorHaptic({ kind: 'tick', durationMs: 18 });
      broadcast();
      if (busyTimer) clearTimeout(busyTimer);
      busyTimer = setTimeout(() => {
        connection = 'connected';
        rev += 1;
        lastSyncAt = Date.now();
        emitSimulatorHaptic({ kind: 'confirm', durationMs: 36 });
        broadcast();
      }, 180);
    },

    toggleBackground() {
      if (backgroundBusy) return;
      const enabling = !backgroundEnabled;
      backgroundBusy = true;
      emitSimulatorHaptic({ kind: 'tick', durationMs: 18 });
      broadcast();
      if (busyTimer) clearTimeout(busyTimer);
      busyTimer = setTimeout(() => {
        backgroundBusy = false;
        backgroundEnabled = enabling;
        backgroundStatus = enabling ? 'running' : 'off';
        const now = Date.now();
        if (enabling) {
          backgroundExecutedAt = now;
          backgroundSyncAt = now;
          backgroundMessage = '后台服务运行中';
          emitSimulatorHaptic({ kind: 'confirm', durationMs: 44 });
        } else {
          backgroundMessage = '后台提醒已关闭';
          emitSimulatorHaptic({ kind: 'swipe', direction: 'right', durationMs: 22 });
        }
        rev += 1;
        broadcast();
      }, 140);
    },

    testBackground() {
      if (!backgroundEnabled || backgroundBusy) return;
      const now = Date.now();
      backgroundExecutedAt = now;
      backgroundSyncAt = now;
      lastDeliveryAt = now;
      deliveryAccepted = true;
      backgroundMessage = '通知已发 · 手机已同步';
      rev += 1;
      emitSimulatorHaptic({ kind: 'confirm', durationMs: 48 });
      broadcast();
    },

    close() {
      if (busyTimer) {
        clearTimeout(busyTimer);
        busyTimer = null;
      }
      unsubscribeBridge();
      subscribers.clear();
    },

    getSnapshot: buildSnapshot,
  };
}
