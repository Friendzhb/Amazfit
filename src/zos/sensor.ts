export const VIBRATOR_SCENE_SHORT_LIGHT = 1;
export const VIBRATOR_SCENE_DURATION = 2;

export type HapticEventKind = 'idle' | 'tick' | 'boundary' | 'alert';

export interface HapticEventPayload {
  kind: HapticEventKind;
  dotIndex?: number;
  totalDots?: number;
  edge?: 'top' | 'bottom' | 'left' | 'right' | string;
  durationMs?: number;
  seq: number;
}

type VibrationListener = (active: boolean) => void;
type HapticEventListener = (event: HapticEventPayload) => void;

const listeners = new Set<VibrationListener>();
const hapticListeners = new Set<HapticEventListener>();
let vibrating = false;
let pulseResetTimer: ReturnType<typeof setTimeout> | null = null;
let hapticSeq = 0;
let lastHapticEvent: HapticEventPayload = { kind: 'idle', seq: 0 };
let lastTickEmitTs = 0;

function emitHapticEvent(payload: Omit<HapticEventPayload, 'seq'>): void {
  lastHapticEvent = { ...payload, seq: ++hapticSeq };
  for (const fn of hapticListeners) {
    fn(lastHapticEvent);
  }
}

function notifyVibration(next: boolean): void {
  vibrating = next;
  for (const listener of listeners) {
    listener(vibrating);
  }
}

export function onVibrationChange(cb: VibrationListener): () => void {
  listeners.add(cb);
  cb(vibrating);
  return () => listeners.delete(cb);
}

export function onHapticEvent(cb: HapticEventListener): () => void {
  hapticListeners.add(cb);
  cb(lastHapticEvent);
  return () => hapticListeners.delete(cb);
}

export function emitSimulatorCrownDetent(opts: {
  kind: 'tick' | 'boundary';
  dotIndex?: number;
  totalDots?: number;
  edge?: string;
  durationMs?: number;
}): void {
  if (vibrating) return;
  const now = Date.now();
  if (opts.kind === 'tick' && opts.dotIndex === undefined && now - lastTickEmitTs < 24) {
    return;
  }
  if (opts.kind === 'tick') {
    lastTickEmitTs = now;
  }
  if (pulseResetTimer) {
    clearTimeout(pulseResetTimer);
    pulseResetTimer = null;
  }
  const dur = opts.durationMs ?? (opts.kind === 'boundary' ? 32 : 18);
  emitHapticEvent({
    kind: opts.kind,
    dotIndex: opts.dotIndex,
    totalDots: opts.totalDots,
    edge: opts.edge,
    durationMs: dur,
  });
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(opts.kind === 'boundary' ? [14, 18, 16] : dur);
    } catch {
      // Ignore restricted browser vibration calls
    }
  }
  pulseResetTimer = setTimeout(() => {
    pulseResetTimer = null;
    if (!vibrating) {
      emitHapticEvent({ kind: 'idle' });
    }
  }, 420);
}

export class Vibrator {
  private mode = VIBRATOR_SCENE_SHORT_LIGHT;

  setMode(mode: number): void {
    this.mode = mode;
  }

  getMode(): number {
    return this.mode;
  }

  triggerCrownDetent(opts: {
    kind: 'tick' | 'boundary';
    dotIndex?: number;
    totalDots?: number;
    edge?: string;
    durationMs?: number;
  }): void {
    emitSimulatorCrownDetent(opts);
  }

  start(): void {
    if (pulseResetTimer) {
      clearTimeout(pulseResetTimer);
      pulseResetTimer = null;
    }
    notifyVibration(true);
    emitHapticEvent({ kind: 'alert', durationMs: 140 });
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(140);
      } catch {
        // Ignore restricted browser vibration calls
      }
    }
  }

  stop(): void {
    notifyVibration(false);
    emitHapticEvent({ kind: 'idle' });
  }
}
