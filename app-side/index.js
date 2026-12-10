import { BLE_MTU_BYTES, createBleReassembler, splitBleFrames } from '../utils/bleCodec'
import { MONITOR_SETTINGS, splitMonitorState } from '../utils/monitorProtocol'
import { createMonitorSide } from './monitor-side'

AppSideService({
  onInit() {
    if (this.stopMonitor) this.stopMonitor()
    console.log('[RingPilot] side init')
    var service = this
    var store = settings.settingsStorage
    var socket = messaging.peerSocket
    var receiver = createBleReassembler(false)
    var timer = null
    var attached = false
    var currentPoll = null
    var pending = false
    var closed = false
    var writeTimer = null
    var frames = []
    var queuedState = null
    var lastFrameAt = 0

    function writeNextFrame() {
      writeTimer = null
      if (closed) return
      if (!frames.length) {
        var packet = queuedState
        if (!packet) return
        queuedState = null
        var parts = splitMonitorState(packet)
        for (var i = 0; i < parts.length; i++) {
          var group = splitBleFrames(JSON.stringify(parts[i]), BLE_MTU_BYTES, false)
          for (var j = 0; j < group.length; j++) frames.push(group[j])
        }
      }
      try {
        socket.send(frames.shift())
        lastFrameAt = Date.now()
      } catch (e) { frames = [] }
      if (frames.length || queuedState) writeTimer = setTimeout(writeNextFrame, 16)
    }

    function fetchWithTimeout(options) {
      return new Promise(function(resolve, reject) {
        var deadline = setTimeout(function() { reject(new Error('Relay timeout')) }, 16000)
        Promise.resolve().then(function() { return fetch(options) }).then(function(reply) {
          clearTimeout(deadline)
          resolve(reply)
        }, function(err) {
          clearTimeout(deadline)
          reject(err)
        })
      })
    }

    function log(event) { console.log('[RingPilot] ' + event) }

    var monitor = createMonitorSide(store, fetchWithTimeout, function(packet) {
      // A completion is only a few frames. The watch can reassemble it between
      // inventory frames, even when the phone suspends its frame-pacing timer.
      if (packet.type !== 'MONITOR_STATE') {
        var urgent = splitBleFrames(JSON.stringify(packet), BLE_MTU_BYTES, false)
        try { for (var i = 0; i < urgent.length; i++) socket.send(urgent[i]) } catch (e) {}
        return
      }
      queuedState = packet
      if (writeTimer === null) writeNextFrame()
    }, Date.now, log)

    function poll(immediate) {
      if (!attached || closed) return
      clearTimeout(timer)
      if (currentPoll && Date.now() - currentPoll.started < 16000) {
        if (immediate) pending = true
        return
      }
      var attempt = { started: Date.now() }
      currentPoll = attempt
      pending = false
      function complete(delay) {
        if (closed || currentPoll !== attempt) return
        currentPoll = null
        if (pending) poll(true)
        else if (attached) timer = setTimeout(function() { poll(false) }, delay)
      }
      monitor.poll(immediate).then(complete, function() { complete(2000) })
    }

    function resetTransfer() {
      clearTimeout(writeTimer)
      writeTimer = null
      frames = []
      queuedState = null
    }

    function onMessage(payload) {
      try {
        var packet = receiver.pushFrame(payload)
        if (!packet.complete) return
        var message = JSON.parse(packet.text)
        if (message.type === 'MONITOR_HELLO' || message.type === 'MONITOR_PULL') {
          attached = true
          if (message.type === 'MONITOR_HELLO' || Date.now() - lastFrameAt >= 15000) resetTransfer()
        }
        if (monitor.receive(message)) poll(true)
      } catch (e) {}
    }
    function onSettings(event) {
      if (event && event.key === MONITOR_SETTINGS.receipts) return
      poll(true)
    }
    function onPeerClose() {
      receiver.reset()
      resetTransfer()
      attached = false
      currentPoll = null
      pending = false
      clearTimeout(timer)
      monitor.detach()
    }

    service.resumeMonitor = function() { poll(true) }
    socket.addListener('message', onMessage)
    try { socket.addListener('close', onPeerClose) } catch (e) {}
    try { socket.addListener('open', service.resumeMonitor) } catch (e) {}
    if (typeof store.addListener === 'function') store.addListener('change', onSettings)
    service.stopMonitor = function() {
      closed = true
      clearTimeout(timer)
      clearTimeout(writeTimer)
      monitor.close()
      if (typeof socket.removeListener === 'function') {
        socket.removeListener('message', onMessage)
        socket.removeListener('close', onPeerClose)
        socket.removeListener('open', service.resumeMonitor)
      }
      if (typeof store.removeListener === 'function') store.removeListener('change', onSettings)
    }
    log('side ready')
  },

  onRun() {
    if (this.resumeMonitor) this.resumeMonitor()
  },

  onDestroy() {
    if (this.stopMonitor) this.stopMonitor()
  }
})
