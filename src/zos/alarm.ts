import { push } from './router';
import { localStorage } from './storage';

export interface ScheduledAlarmRecord {
  alarmId: number;
  url: string;
  timeSec: number;
  param: string;
}

const SYS_ALARMS_KEY = 'rn_sys_alarms_sim';
export const REPEAT_MINUTE = 1;
const activeTimers = new Map<number, ReturnType<typeof setTimeout>>();
let alarmSeq = 100;

type AlarmListener = (alarms: readonly ScheduledAlarmRecord[]) => void;
const alarmListeners = new Set<AlarmListener>();

function readStoredAlarms(): ScheduledAlarmRecord[] {
  try {
    const raw = localStorage.getItem(SYS_ALARMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredAlarms(list: ScheduledAlarmRecord[]): void {
  try {
    localStorage.setItem(SYS_ALARMS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage write errors
  }
  const snapshot = list.slice();
  for (const cb of alarmListeners) {
    cb(snapshot);
  }
}

function fireAlarm(record: ScheduledAlarmRecord): void {
  const timer = activeTimers.get(record.alarmId);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(record.alarmId);
  }
  const remaining = readStoredAlarms().filter((a) => a.alarmId !== record.alarmId);
  writeStoredAlarms(remaining);

  push({
    url: record.url || 'page/alarm',
    params: record.param,
    anim: false,
  });
}

function scheduleTimer(record: ScheduledAlarmRecord): void {
  const existing = activeTimers.get(record.alarmId);
  if (existing) {
    clearTimeout(existing);
  }
  const delayMs = Math.max(400, record.timeSec * 1000 - Date.now());
  // Cap browser setTimeout at 24 hours (MAX_INT32 safe)
  const boundedDelay = Math.min(delayMs, 24 * 60 * 60 * 1000);
  const handle = setTimeout(() => {
    fireAlarm(record);
  }, boundedDelay);
  activeTimers.set(record.alarmId, handle);
}

export function set(opts: {
  url?: string;
  time?: number;
  delay?: number;
  store?: boolean;
  param?: string;
}): number {
  if (opts.url?.startsWith('app-service/')) return 0; // The browser preview only launches pages.
  alarmSeq += 1;
  const alarmId = (Date.now() % 100000) * 10 + (alarmSeq % 10);
  const record: ScheduledAlarmRecord = {
    alarmId,
    url: opts.url || 'page/alarm',
    timeSec: Number(opts.time) || Math.floor(Date.now() / 1000) + (opts.delay ?? 60),
    param: opts.param || '',
  };

  const list = readStoredAlarms();
  list.push(record);
  writeStoredAlarms(list);
  scheduleTimer(record);
  return alarmId;
}

export function getAllAlarms(): number[] {
  return readStoredAlarms().map(record => record.alarmId);
}

export function cancel(alarmId: number): void {
  const timer = activeTimers.get(alarmId);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(alarmId);
  }
  const list = readStoredAlarms().filter((a) => a.alarmId !== alarmId);
  writeStoredAlarms(list);
}

export function restoreAlarmsOnBoot(): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const list = readStoredAlarms();
  const future: ScheduledAlarmRecord[] = [];
  for (const item of list) {
    if (item.timeSec > nowSec) {
      future.push(item);
      scheduleTimer(item);
    }
  }
  writeStoredAlarms(future);
}

export function onAlarmsChange(cb: AlarmListener): () => void {
  alarmListeners.add(cb);
  cb(readStoredAlarms());
  return () => alarmListeners.delete(cb);
}

export function triggerNextScheduledAlarmNow(): boolean {
  const list = readStoredAlarms().slice().sort((a, b) => a.timeSec - b.timeSec);
  if (list.length === 0) return false;
  fireAlarm(list[0]);
  return true;
}
