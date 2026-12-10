import { set as setAlarm, cancel, getAllAlarms, REPEAT_MINUTE } from '@zos/alarm'
import { LocalStorage } from '@zos/storage'
import { WAKE_SERVICE, TEST_WAKE, PERIODIC_WAKE } from './backgroundPreference'

var STORE = 'ringpilot-monitor-alarms'

function schedule(key, options, reuse) {
  var id = 0
  try {
    var store = new LocalStorage(STORE)
    var previous = Number(store.getItem(key))
    var active = previous && getAllAlarms().indexOf(previous) >= 0
    if (active && reuse) return true
    id = setAlarm(Object.assign({ url: WAKE_SERVICE }, options))
    if (!id) return false
    store.setItem(key, id)
    if (active && previous !== id) { try { cancel(previous) } catch (e) {} }
    return true
  } catch (e) {
    if (id) { try { cancel(id) } catch (ignored) {} }
    return false
  }
}

export function scheduleMonitorWake() {
  var ok = schedule('wake', { delay: 120, repeat_type: REPEAT_MINUTE, repeat_period: 2,
    repeat_duration: 1, param: PERIODIC_WAKE, store: true }, true)
  if (ok) cancelSaved('monitor')
  return ok
}

export function scheduleTestWake(at) {
  return schedule('test', { delay: 65, param: TEST_WAKE + at, store: false }, false)
}

function cancelSaved(key) {
  try {
    var store = new LocalStorage(STORE)
    var id = Number(store.getItem(key))
    if (!id) return
    if (getAllAlarms().indexOf(id) >= 0) cancel(id)
    store.removeItem(key)
  } catch (e) {}
}

export function cancelMonitorAlarms() {
  var keys = ['monitor', 'wake', 'test']
  keys.forEach(cancelSaved)
}
