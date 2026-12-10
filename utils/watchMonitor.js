import { queryPermission, requestPermission } from '@zos/app'
import { start, stop } from '@zos/app-service'
import { connectStatus } from '@zos/ble'
import { MONITOR_SERVICE, REFRESH_WAKE, readBackgroundSince, writeBackgroundSince } from './backgroundPreference'
import { backgroundTestStatus, requestBackgroundTest } from './backgroundTest'
import { cancelMonitorAlarms, scheduleMonitorWake, scheduleTestWake } from './monitorAlarms'
import { emptyMonitorSnapshot } from './monitorProtocol'
import { MONITOR_LINK_TIMEOUT, readWatchSnapshot, startMonitorReceiver } from './monitorReceiver'
import { backgroundRunning, serviceFailure, serviceRecord } from './monitorService'
import { watchAppData } from './watchAppData'

var PERMISSIONS = ['device:os.bg_service']
var REGISTRY_GRACE = 2000

function phoneConnected() {
  try { return connectStatus() } catch (e) { return false }
}

export function createWatchMonitor() {
  var receiver = null
  var frontSnapshot = null
  var active = true
  var busy = false
  var backgroundStatus = 'off'
  var message = ''
  var receiverError = false
  var waitingSince = Date.now()
  var wantedSince = 0
  var restoreAfter = 0
  var restoreTried = false
  var lastRunningUntil = 0
  var checkedService = false
  var foregroundFallback = false
  var nextAlarmCheck = 0
  var operationTimer = null
  var timer = null
  var testMessage = ''
  var listeners = []
  var view = Object.assign(emptyMonitorSnapshot(), {
    backgroundEnabled: false, backgroundBusy: false, backgroundStatus: 'off', backgroundMessage: ''
  })

  function closeReceiver(releaseNative) {
    if (receiver) receiver.close(releaseNative)
    receiver = null
    frontSnapshot = null
  }

  function leavePages() {
    if (timer !== null) clearInterval(timer)
    timer = null
    if (receiver) closeReceiver(backgroundRunning() !== true && (!wantedSince || foregroundFallback))
  }

  function applySnapshot(snapshot, backgroundStatus) {
    var now = Date.now()
    var detail = testMessage && testMessage !== '请退回表盘，等待测试通知' ? testMessage : (message || testMessage)
    var recovery = wantedSince && serviceRecord('monitorRecovery')
    if (!detail && backgroundStatus === 'paused' && recovery && recovery.since === wantedSince && recovery.code)
      detail = serviceFailure(recovery.code)
    var delivery = serviceRecord('monitorDelivery')
    var execution = wantedSince && serviceRecord('monitorExecution')
    var executedAt = execution && execution.since === wantedSince ? execution.at : 0
    var clockLate = !!executedAt && now - executedAt > 150000
    var backgroundSyncAt = snapshot.backgroundSyncAt || (snapshot.fromBackground && snapshot.connection === 'connected' ? snapshot.lastSyncAt : 0)
    var background = backgroundStatus === 'running'
    var fresh = (background ? snapshot.fromBackground === true : !!frontSnapshot) && snapshot.receivedAt > 0 &&
      now - snapshot.receivedAt < MONITOR_LINK_TIMEOUT
    var connection = snapshot.connection
    if (!fresh) {
      if (receiverError && !background) connection = 'receiver_error'
      else if (!phoneConnected()) connection = 'phone_offline'
      else if (now - Math.max(waitingSince, snapshot.receivedAt) > MONITOR_LINK_TIMEOUT) connection = 'phone_timeout'
      else if (snapshot.lastSyncAt) connection = 'refreshing_cached'
      else if (background || backgroundStatus === 'restoring') connection = 'waiting_background'
      else connection = 'connecting_phone'
    }
    if (connection === 'disconnected') connection = 'relay_offline'
    var workerOnline = fresh && snapshot.workerOnline
    var changed = view.streamId !== snapshot.streamId || view.rev !== snapshot.rev ||
      view.sessions.length !== snapshot.sessions.length

    if (!changed && view.connection === connection && view.workerOnline === workerOnline &&
        view.backgroundStatus === backgroundStatus && view.backgroundBusy === busy &&
        view.backgroundMessage === detail && view.lastDeliveryAt === (delivery && delivery.at || 0) &&
        view.backgroundExecutedAt === executedAt && view.backgroundClockLate === clockLate &&
        Math.floor(view.backgroundSyncAt / 60000) === Math.floor(backgroundSyncAt / 60000)) return

    view = {
      streamId: snapshot.streamId,
      rev: snapshot.rev,
      sessions: changed ? snapshot.sessions : view.sessions,
      connection: connection,
      workerOnline: workerOnline,
      lastSyncAt: snapshot.lastSyncAt,
      backgroundSyncAt: backgroundSyncAt,
      backgroundExecutedAt: executedAt,
      backgroundClockLate: clockLate,
      lastDeliveryAt: delivery && delivery.at || 0,
      deliveryAccepted: delivery && delivery.ok,
      backgroundStatus: backgroundStatus,
      backgroundEnabled: background,
      backgroundBusy: busy,
      backgroundMessage: detail
    }
    listeners.slice().forEach(function(listener) {
      try { listener(view) } catch (e) {}
    })
  }

  function refresh() {
    if (!active || timer === null) return
    var now = Date.now()
    var listed = backgroundRunning()
    if (listed === true) { lastRunningUntil = now + REGISTRY_GRACE; foregroundFallback = false }
    var running = listed === true || now < lastRunningUntil
    if (running && receiver) closeReceiver(false)
    if (wantedSince && !running && !busy && !restoreTried && now >= restoreAfter) {
      if (listed === false || hasBackgroundPermission() === false) {
        beginEnable(false)
        return
      }
    }
    backgroundStatus = running ? 'running' : 'off'
    if (!running && wantedSince) {
      if (busy || (!restoreTried && now < restoreAfter)) backgroundStatus = 'restoring'
      else if (listed === null && hasBackgroundPermission() !== false) backgroundStatus = 'unknown'
      else backgroundStatus = 'paused'
    }
    try { testMessage = wantedSince || running ? backgroundTestStatus(now) : '' } catch (e) { testMessage = '' }
    if ((backgroundStatus === 'off' || (backgroundStatus === 'paused' && foregroundFallback)) && !busy && !receiver) {
      frontSnapshot = null
      try {
        receiver = startMonitorReceiver(0, function(next) {
          frontSnapshot = next
          applySnapshot(next, backgroundStatus)
        })
        receiverError = false
      } catch (e) {
        if (!receiverError) console.log('[RingPilot] watch channel init failed: ' + String(e))
        receiverError = true
      }
    }
    if (receiver) receiver.refresh()
    var snapshot = receiver && frontSnapshot ? frontSnapshot : readWatchSnapshot()
    if (wantedSince && !busy) {
      if (now >= nextAlarmCheck) {
        nextAlarmCheck = now + (scheduleMonitorWake() ? 600000 : 60000)
      }
      if (listed === true && !checkedService) {
        checkedService = true
        if (!snapshot.fromBackground || !snapshot.receivedAt || now - snapshot.receivedAt >= MONITOR_LINK_TIMEOUT) signalService()
      }
    }
    applySnapshot(snapshot, backgroundStatus)
  }

  function signalService() {
    var data = watchAppData()
    if (data && typeof data.ringpilotWakeMonitor === 'function') {
      try { data.ringpilotWakeMonitor(REFRESH_WAKE); return } catch (e) {}
    }
    try {
      start({ file: MONITOR_SERVICE, url: MONITOR_SERVICE, param: REFRESH_WAKE, reload: true, complete_func: function() {} })
    } catch (e) {}
  }

  function finish(messageText) {
    if (!active || !busy) return
    if (operationTimer !== null) clearTimeout(operationTimer)
    operationTimer = null
    busy = false
    foregroundFallback = !!messageText
    message = messageText
    refresh()
  }

  function switchService(enable) {
    if (!active || !busy || operationTimer !== null) return
    var since = enable ? wantedSince || Date.now() : 0
    try {
      if (!writeBackgroundSince(since)) { finish('提醒设置保存失败'); return }
    } catch (e) { finish('提醒设置保存失败'); return }
    wantedSince = since
    if (enable) closeReceiver()
    else {
      cancelMonitorAlarms()
      try { requestBackgroundTest(0) } catch (e) {}
      nextAlarmCheck = 0
    }
    var failure = enable ? '后台服务启动失败' : '后台服务关闭失败'
    var registry = backgroundRunning()
    if (registry === enable) {
      if (!enable) lastRunningUntil = 0
      finish('')
      return
    }
    function completed(succeeded) {
      if (!active || operationTimer !== deadline) return
      if (succeeded) lastRunningUntil = enable ? Date.now() + REGISTRY_GRACE : 0
      finish(succeeded ? '' : failure)
    }
    var deadline = setTimeout(function() {
      completed(backgroundRunning() === enable)
    }, 5000)
    operationTimer = deadline

    try {
      var perform = enable ? start : stop
      var status = perform({
        file: MONITOR_SERVICE, url: MONITOR_SERVICE,
        param: enable ? String(since) : '',
        reload: true,
        complete_func: function(reply) { completed(!!(reply && reply.result)) }
      })
      if (typeof status === 'number' && status !== 0 && operationTimer === deadline) {
        failure = serviceFailure(status)
        completed(backgroundRunning() === enable)
      }
    } catch (e) { completed(false) }
  }

  function hasBackgroundPermission() {
    try { return queryPermission({ permissions: PERMISSIONS })[0] === 2 } catch (e) { return null }
  }

  function beginEnable(mayPrompt) {
    restoreTried = true
    busy = true
    message = ''
    if (hasBackgroundPermission()) { switchService(true); return }
    if (!mayPrompt) { finish('系统后台权限未开启'); return }
    try {
      var result = requestPermission({
        permissions: PERMISSIONS,
        callback: function(permissions) {
          if (permissions[0] === 2 || hasBackgroundPermission()) switchService(true)
          else finish('系统后台权限未开启')
        }
      })
      if (result === 2) switchService(true)
      else if (result !== 0) finish('系统后台权限未开启')
    } catch (e) { finish('系统后台权限未开启') }
    refresh()
  }

  return {
    subscribe: function(listener) {
      // A service-only launch must leave BLE ownership to AppService.
      if (timer === null && active) {
        checkedService = false
        wantedSince = readBackgroundSince()
        waitingSince = Date.now()
        restoreAfter = waitingSince + REGISTRY_GRACE
        timer = setInterval(refresh, 1000)
        refresh()
      }
      listeners.push(listener)
      listener(view)
      return function() {
        listeners = listeners.filter(function(item) { return item !== listener })
        if (!listeners.length) leavePages()
      }
    },

    reconnect: function() {
      if (!active || busy) return
      if (wantedSince && backgroundRunning() !== true) { beginEnable(true); return }
      waitingSince = Date.now()
      refresh()
      if (receiver) receiver.reconnect()
    },

    testBackground: function() {
      if (!active || busy || !backgroundRunning()) return
      var now = Date.now()
      try { requestBackgroundTest(now) } catch (e) {}
      var scheduled = scheduleTestWake(now)
      signalService()
      message = scheduled ? '' : '定时唤醒未安排，等待后台'
      refresh()
    },

    toggleBackground: function() {
      if (!active || busy) return
      if (wantedSince || backgroundRunning() === true) {
        restoreTried = true
        busy = true
        switchService(false)
      } else beginEnable(true)
    },

    close: function() {
      active = false
      leavePages()
      if (operationTimer !== null) clearTimeout(operationTimer)
      listeners = []
    }
  }
}
