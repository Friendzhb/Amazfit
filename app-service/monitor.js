import { notify } from '@zos/notification'
import { exit } from '@zos/app-service'
import { Time } from '@zos/sensor'
import { MONITOR_LINK_TIMEOUT, readWatchSnapshot, startMonitorReceiver } from '../utils/monitorReceiver'
import { createBackgroundTest } from '../utils/backgroundTest'
import { PERIODIC_WAKE, alarmTestAt, backgroundPreference } from '../utils/backgroundPreference'
import { scheduleMonitorWake } from '../utils/monitorAlarms'
import { saveServiceRecord } from '../utils/monitorService'
import { watchAppData } from '../utils/watchAppData'

function handleSingleWake(param) {
  var app = watchAppData()
  if (app && app.ringpilotWakeMonitor) { app.ringpilotWakeMonitor(param); return }
  var preference = backgroundPreference()
  if (preference === 0) return
  // Migrate a still-scheduled 3.0.6 alarm without opening the UI.
  if (param === PERIODIC_WAKE && preference) scheduleMonitorWake()
  var at = alarmTestAt(param)
  if (at) createBackgroundTest(notify)(readWatchSnapshot(), Date.now(), at)
}

AppService({
  onInit(param) {
    if (this.wakeMonitor) { this.wakeMonitor(param); return }
    // An alarm can open a single-execution service when the continuous one is absent.
    if (param === PERIODIC_WAKE || alarmTestAt(param)) { handleSingleWake(param); return }
    console.log('[RingPilot] background init')
    var preference = backgroundPreference()
    var enabledAt = preference == null ? Number(param) : preference
    if (!(enabledAt > 0)) {
      // A delayed native reload can arrive after the user has disabled reminders.
      try { exit() } catch (e) {}
      return
    }
    var active = true
    var receiver = null
    var pendingSince = 0
    var lastRequest = 0
    var latest = null
    var checkTest = createBackgroundTest(notify)
    function testReminder(at) {
      try { checkTest(latest, Date.now(), at) } catch (e) { console.log('[RingPilot] background test unavailable') }
    }
    function sendReminder(event) {
      if (!active || backgroundPreference() === 0) return false
      pendingSince = 0
      var engine = event.engine === 'antigravity' ? 'Antigravity'
        : event.engine === 'claude' ? 'Claude' : 'Codex'
      var sessions = latest && latest.sessions || []
      var session = sessions.find(function(item) { return item.id === event.sessionId })
      var description = [session && session.title, session && session.project || event.project].filter(Boolean).join(' · ')
      var options = {
        title: engine + ' · ' + event.phase,
        content: description || engine,
        vibrate: 1,
        actions: [{
          text: '查看会话', file: 'page/session',
          param: JSON.stringify({ id: event.sessionId, notice: event })
        }]
      }
      var id = 0
      try { id = notify(options) } catch (e) {}
      saveServiceRecord('monitorDelivery', { at: Date.now(), ok: !!id, phase: event.phase })
      console.log('[RingPilot] background notice ' + (id ? 'sent' : 'rejected'))
      return !!id
    }
    function keepConnected() {
      var now = Date.now()
      if (receiver && now >= lastRequest && now - lastRequest < 4000) return
      if (receiver && ((pendingSince && now - pendingSince >= MONITOR_LINK_TIMEOUT) ||
          now - lastRequest >= 120000)) {
        // An unanswered request or a long OS suspension can leave a dead native listener.
        receiver.close()
        receiver = null
        pendingSince = 0
      }
      lastRequest = now
      if (!pendingSince) pendingSince = now
      if (receiver) { receiver.pull(); return }
      try {
        receiver = startMonitorReceiver(enabledAt, function(snapshot) {
          if (!active) return
          if (snapshot.receivedAt) pendingSince = 0
          latest = snapshot
          testReminder()
        }, sendReminder)
      } catch (e) { console.log('[RingPilot] background BLE unavailable, retry on next minute') }
    }
    this.wakeMonitor = function(event) {
      if (!active) return
      if (backgroundPreference() === 0) {
        try { exit() } catch (e) {}
        return
      }
      keepConnected()
      testReminder(alarmTestAt(event))
    }
    function recordExecution() {
      saveServiceRecord('monitorExecution', { at: Date.now(), since: enabledAt })
    }
    recordExecution()
    saveServiceRecord('monitorRecovery', { at: Date.now(), since: enabledAt, code: 0 })
    var app = watchAppData()
    if (app) app.ringpilotWakeMonitor = this.wakeMonitor
    keepConnected()
    var clock
    try {
      clock = new Time()
      var wake = this.wakeMonitor
      clock.onPerMinute(function() {
        if (!active) return
        recordExecution()
        wake()
      })
    } catch (e) { console.log('[RingPilot] background minute unavailable, using system wake') }
    this.releaseMonitor = function() {
      active = false
      if (app && app.ringpilotWakeMonitor === this.wakeMonitor) app.ringpilotWakeMonitor = null
      try { if (clock && clock.offPerMinute) clock.offPerMinute() } finally { if (receiver) receiver.close() }
    }
  },

  onEvent(param) {
    if (this.wakeMonitor) this.wakeMonitor(param)
    else handleSingleWake(param)
  },

  onDestroy() {
    if (this.releaseMonitor) this.releaseMonitor()
    this.wakeMonitor = this.releaseMonitor = null
  }
})
