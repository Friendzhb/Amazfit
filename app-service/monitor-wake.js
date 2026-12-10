import { start } from '@zos/app-service'
import { notify } from '@zos/notification'
import { MONITOR_SERVICE, REFRESH_WAKE, alarmTestAt, readBackgroundSince } from '../utils/backgroundPreference'
import { backgroundRunning, saveServiceRecord, serviceRecord } from '../utils/monitorService'
import { createBackgroundTest } from '../utils/backgroundTest'
import { MONITOR_LINK_TIMEOUT, readWatchSnapshot } from '../utils/monitorReceiver'
import { watchAppData } from '../utils/watchAppData'

function wake(param) {
  var since = readBackgroundSince()
  if (!since) return
  var now = Date.now()
  var testAt = alarmTestAt(param)
  var data = watchAppData()
  var running = backgroundRunning()
  var snapshot = readWatchSnapshot()
  if (!testAt && running && snapshot.fromBackground && now - snapshot.receivedAt < MONITOR_LINK_TIMEOUT) return
  if (running && data && typeof data.ringpilotWakeMonitor === 'function') {
    try { data.ringpilotWakeMonitor(param); return } catch (e) {}
  }
  if (testAt) createBackgroundTest(notify)(snapshot, now, testAt)
  if (running && snapshot.fromBackground && now - snapshot.receivedAt < MONITOR_LINK_TIMEOUT) return

  // Only the continuous service owns BLE. A cold alarm exits as soon as it asks
  // the OS to start that service with the original opt-in time for pending alerts.
  var previous = serviceRecord('monitorRecovery')
  if (!running && previous && previous.since === since) {
    if ([3, 5, 6, 7].indexOf(previous.code) >= 0) return
    if (now >= previous.at && now - previous.at < (previous.code ? 300000 : 100000)) return
  }
  var record = { at: now, since: since, code: 0 }
  function outcome(code) {
    record.code = code
    saveServiceRecord('monitorRecovery', record)
  }
  if (!running) outcome(0)
  try {
    var code = start({ file: MONITOR_SERVICE, url: MONITOR_SERVICE, reload: true,
      param: running ? REFRESH_WAKE : String(since),
      complete_func: function(reply) { if (!running && reply && !reply.result && !record.code) outcome(-1) }
    })
    if (typeof code === 'number' && code !== 0) outcome(code)
  } catch (e) { outcome(-1) }
}

AppService({ onInit: wake, onEvent: wake })
