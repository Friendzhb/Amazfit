import { getPackageInfo } from '@zos/app'
import { addListener, createConnect, disConnect, removeListener, send } from '@zos/ble'
import { LocalStorage } from '@zos/storage'
import { BLE_MTU_BYTES, createBleReassembler, splitBleFrames } from './bleCodec'
import { encodeZeppFrame, decodeZeppFrame, ZEPP_SHAKE, ZEPP_DATA, ZEPP_CLOSE } from './zeppChannel'
import { watchAppData } from './watchAppData'
import {
  emptyMonitorSnapshot, loadMonitorReceipts, mapMonitorSnapshot, rememberMonitorReceipt
} from './monitorProtocol'

var SNAPSHOT_PATH = 'ringpilot-monitor-state'
var RECEIPTS_PATH = 'ringpilot-monitor-notices'
var RECEIPTS_KEY = 'delivered'
export var MONITOR_LINK_TIMEOUT = 30000

export function readWatchSnapshot() {
  var app = watchAppData()
  var live = app && app.ringpilotSnapshot
  var stored
  try {
    stored = new LocalStorage(SNAPSHOT_PATH).getItem('snapshot')
  } catch (e) {}
  if (live && (!stored || live.observedAt >= (stored.observedAt || stored.receivedAt || 0))) return live
  return stored || emptyMonitorSnapshot()
}

export function startMonitorReceiver(notifySince, onSnapshot, onNotice) {
  var appId = getPackageInfo().appId
  var devicePort = 20
  var sidePort = 0
  var snapshot = readWatchSnapshot()
  var reassembler = createBleReassembler(false)
  var pendingState = null
  var receipts = []
  try {
    if (onNotice) receipts = loadMonitorReceipts(new LocalStorage(RECEIPTS_PATH), RECEIPTS_KEY)
  } catch (e) {}
  var awaitingHello = true
  var lastHelloAt = 0
  var open = true
  var app = watchAppData()
  var registration = {}

  function ownsChannel() {
    return open && (!app || app.ringpilotBleOwner === registration)
  }

  function sendFrame(type, payload) {
    var data = encodeZeppFrame(type, appId, devicePort, sidePort, payload)
    try { send(data, data.byteLength) } catch (e) { /* Retry on the next handshake. */ }
  }

  function write(packet) {
    if (!ownsChannel() || !sidePort) return
    var frames = splitBleFrames(JSON.stringify(packet), BLE_MTU_BYTES, false)
    for (var i = 0; i < frames.length; i++) sendFrame(ZEPP_DATA, frames[i])
  }

  function refresh() {
    var now = Date.now()
    if (!ownsChannel() || now - lastHelloAt < 4000) return
    if (awaitingHello || now - snapshot.receivedAt > MONITOR_LINK_TIMEOUT) {
      awaitingHello = true
      lastHelloAt = now
      sidePort = 0
      sendFrame(ZEPP_SHAKE)
    }
  }

  function save(next) {
    var lastBackground = snapshot.backgroundSyncAt ||
      (snapshot.fromBackground && snapshot.connection === 'connected' ? snapshot.lastSyncAt : 0)
    next.backgroundSyncAt = notifySince && (next.connection === 'connected' || next.connection === 'syncing_inventory')
      ? next.receivedAt : lastBackground
    snapshot = next
    next.observedAt = Date.now()
    next.fromBackground = !!notifySince
    var app = watchAppData()
    if (app) app.ringpilotSnapshot = next
    var persisted = false
    try {
      new LocalStorage(SNAPSHOT_PATH).setItem('snapshot', next)
      persisted = true
    } catch (e) {}
    if (onSnapshot) onSnapshot(next)
    return persisted || !!onSnapshot
  }

  function receive(packet) {
    if (packet.type === 'MONITOR_PULSE' && notifySince) {
      if (!packet.streamId || typeof packet.rev !== 'number' ||
          (snapshot.streamId === packet.streamId && packet.rev < snapshot.rev)) return
      var now = Date.now()
      var current = snapshot.streamId === packet.streamId && snapshot.rev === packet.rev
      awaitingHello = false
      // A small verified relay reply proves the link while the full list is in flight.
      // Only a reassembled inventory may replace its stream, revision or rows.
      save(Object.assign({}, snapshot, { receivedAt: now, lastSyncAt: current ? now : snapshot.lastSyncAt,
        connection: current ? 'connected' : 'syncing_inventory', workerOnline: packet.workerOnline === true }))
      return
    }
    if (packet.type === 'MONITOR_STATE_PART') {
      if (!Array.isArray(packet.sessions) || !Number.isInteger(packet.part) ||
          !Number.isInteger(packet.parts) || packet.part < 0 || packet.part >= packet.parts) return
      if (packet.part === 0) pendingState = { stream: packet.streamId, rev: packet.rev, next: 0, total: packet.parts, rows: [] }
      if (!pendingState || pendingState.stream !== packet.streamId || pendingState.rev !== packet.rev ||
          pendingState.total !== packet.parts || pendingState.next !== packet.part) return
      for (var i = 0; i < packet.sessions.length; i++) pendingState.rows.push(packet.sessions[i])
      lastHelloAt = Date.now()
      pendingState.next++
      if (pendingState.next < pendingState.total) return
      packet = Object.assign({}, packet, { type: 'MONITOR_STATE', sessions: pendingState.rows })
    }
    if (packet.type === 'MONITOR_STATE') {
      pendingState = null
      var next = mapMonitorSnapshot(packet, snapshot, Date.now())
      if (!next) return
      awaitingHello = false
      if (save(next) && next.streamId === packet.streamId && Array.isArray(packet.sessions)) {
        write({ type: 'MONITOR_STATE_ACK', streamId: packet.streamId, rev: packet.rev })
      }
    } else if (packet.type === 'MONITOR_NOTICE' && onNotice && notifySince) {
      var event = packet.event
      if (!event || typeof event.id !== 'string' || event.at < notifySince) return
      if (receipts.indexOf(event.id) < 0) {
        if (!onNotice(event)) return
        rememberMonitorReceipt(receipts, event.id)
        try { new LocalStorage(RECEIPTS_PATH).setItem(RECEIPTS_KEY, receipts) } catch (e) {}
      }
      write({ type: 'MONITOR_NOTICE_ACK', id: event.id })
    }
  }

  function onConnection(connected) {
    if (!ownsChannel()) return
    if (connected !== false && sidePort && !awaitingHello &&
        Date.now() - snapshot.receivedAt < MONITOR_LINK_TIMEOUT) return
    sidePort = 0
    pendingState = null
    awaitingHello = true
    lastHelloAt = 0
    reassembler.reset()
    if (connected === false) {
      save(Object.assign({}, snapshot, { connection: 'phone_offline', workerOnline: false, receivedAt: 0 }))
    } else {
      refresh()
    }
  }

  var previous = app && app.ringpilotBleOwner
  if (app) app.ringpilotBleOwner = registration
  var registered = false
  try {
    createConnect(function(_index, data, size) {
      if (!ownsChannel() || !data) return
      try {
        var frame = decodeZeppFrame(data, size)
        if (!frame || frame.appId !== appId || frame.devicePort !== devicePort || !frame.sidePort) return
        if (frame.type === ZEPP_SHAKE && awaitingHello) {
          sidePort = frame.sidePort
          reassembler.reset()
          write({ type: 'MONITOR_HELLO', notifySince: notifySince })
          return
        }
        if (frame.sidePort !== sidePort) return
        if (frame.type === ZEPP_CLOSE) {
          onConnection(false)
          return
        }
        if (frame.type !== ZEPP_DATA) return
        var message = reassembler.pushFrame(frame.payload)
        if (message.complete) receive(JSON.parse(message.text))
      } catch (e) {}
    })
    registered = true
    addListener(onConnection)
    refresh()
  } catch (e) {
    if (ownsChannel()) {
      if (registered) {
        try { removeListener() } catch (err) {}
        try { disConnect() } catch (err) {}
      }
      if (app) app.ringpilotBleOwner = registered ? null : previous
    }
    open = false
    throw e
  }

  return {
    refresh: refresh,
    pull: function() {
      if (sidePort && !awaitingHello) write({ type: 'MONITOR_PULL', notifySince: notifySince })
      else refresh()
    },
    reconnect: function() {
      awaitingHello = true
      lastHelloAt = 0
      refresh()
    },
    close: function(releaseNative) {
      if (!open) return
      var owner = ownsChannel()
      open = false
      if (!owner) return
      if (app) app.ringpilotBleOwner = null
      // Native disconnect/removeListener act on the current app channel, with no handle.
      if (releaseNative === false) return
      if (sidePort) sendFrame(ZEPP_CLOSE)
      try { removeListener() } catch (e) {}
      try { disConnect() } catch (e) {}
    }
  }
}
