let brightTimeMs = 15000;
let wakeUpRelaunchEnabled = false;

export function setPageBrightTime(opts?: { brightTime?: number }): number {
  if (opts && typeof opts.brightTime === 'number') {
    brightTimeMs = opts.brightTime;
  }
  return 0;
}

export function setWakeUpRelaunch(opts?: { relaunch?: boolean }): number {
  if (opts && typeof opts.relaunch === 'boolean') {
    wakeUpRelaunchEnabled = opts.relaunch;
  }
  return 0;
}

export function getDisplayState(): { brightTimeMs: number; wakeUpRelaunchEnabled: boolean } {
  return { brightTimeMs, wakeUpRelaunchEnabled };
}
