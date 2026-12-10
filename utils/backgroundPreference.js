import { LocalStorage } from '@zos/storage'

var KEY = 'ringpilot.backgroundSince'
export var MONITOR_SERVICE = 'app-service/monitor'
export var WAKE_SERVICE = 'app-service/monitor-wake'
export var PERIODIC_WAKE = 'rp_tick'
export var REFRESH_WAKE = 'rp_refresh'
export var TEST_WAKE = 'rp_test='

export function backgroundPreference() {
  try {
    var stored = new LocalStorage().getItem(KEY)
    // Version 3.0.4 recorded a positive timestamp when reminders were enabled.
    if (stored == null) stored = new LocalStorage('ringpilot-monitor-preferences').getItem('notifySince')
    if (stored == null) return null
    var since = Number(stored)
    return isFinite(since) && since >= 0 ? since : null
  } catch (e) { return null }
}

export function readBackgroundSince() {
  return backgroundPreference() || 0
}

export function alarmTestAt(param) {
  if (typeof param !== 'string' || param.indexOf(TEST_WAKE) !== 0) return 0
  return Number(param.slice(TEST_WAKE.length)) || 0
}

export function writeBackgroundSince(since) {
  // A persisted zero is an explicit opt-out, including on upgrade.
  new LocalStorage().setItem(KEY, since)
  return new LocalStorage().getItem(KEY) === since
}
