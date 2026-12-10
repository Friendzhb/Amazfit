import { BLE_MAX_MESSAGE_BYTES, unwrapSettingsScalar, utf8EncodeBytes } from './bleCodec'

export var MONITOR_SETTINGS = {
  url: 'rp_monitor_relay_url',
  token: 'rp_monitor_read_token',
  receipts: 'rp_monitor_receipts'
}

export function monitorRelayUrl(value) {
  var url = unwrapSettingsScalar(value)
  var match = /^https?:\/\/(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::(\d{1,5}))?\/?$/i.exec(url)
  if (!match || (match[1] && (+match[1] < 1 || +match[1] > 65535))) return ''
  return url.replace(/\/$/, '')
}

export function loadMonitorReceipts(storage, key) {
  try {
    var raw = storage.getItem(key)
    var list = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(list) ? list.filter(function(id) { return typeof id === 'string' }).slice(-256) : []
  } catch (e) {
    return []
  }
}

export function rememberMonitorReceipt(receipts, id) {
  if (receipts.indexOf(id) >= 0) return
  receipts.push(id)
  if (receipts.length > 256) receipts.shift()
}

export function splitMonitorState(packet) {
  var rows = packet.sessions
  if (packet.type !== 'MONITOR_STATE' || !rows || !rows.length) return [packet]
  var envelope = Object.assign({}, packet, { type: 'MONITOR_STATE_PART', part: rows.length, parts: rows.length, sessions: [] })
  var overhead = utf8EncodeBytes(JSON.stringify(envelope)).byteLength
  var group = []
  var size = overhead
  var parts = []
  rows.forEach(function(row) {
    var bytes = utf8EncodeBytes(JSON.stringify(row)).byteLength
    if (group.length && (group.length === 6 || size + bytes + 1 > BLE_MAX_MESSAGE_BYTES)) {
      parts.push(group)
      group = []
      size = overhead
    }
    size += bytes + (group.length ? 1 : 0)
    group.push(row)
  })
  if (!parts.length) return [packet]
  parts.push(group)
  return parts.map(function(items, i) {
    return Object.assign({}, packet, { type: 'MONITOR_STATE_PART', part: i, parts: parts.length, sessions: items })
  })
}

function withRecentActivity(rows, prior) {
  var old = Object.create(null)
  prior.forEach(function(session) { old[session.id] = session.narrations })
  return rows.map(function(session) {
    var history = old[session.id]
    if (!Array.isArray(history) || !history.length) return session
    var seen = Object.create(null)
    var entries = history.concat(session.narrations || []).filter(function(item) {
      if (!item || !item.at || !item.text) return false
      var key = item.at + '/' + item.text
      if (seen[key]) return false
      seen[key] = true
      return true
    })
    entries.sort(function(a, b) { return a.at - b.at })
    return Object.assign({}, session, { narrations: entries.slice(-16) })
  })
}

export function mapMonitorSnapshot(packet, previous, now) {
  // A cold phone companion has no relay snapshot until its first HTTP request returns.
  if (!packet.streamId && previous.lastSyncAt && packet.connection === 'connecting') {
    return Object.assign({}, previous, { connection: 'connecting', workerOnline: false, receivedAt: now })
  }
  var hasSessions = Array.isArray(packet.sessions)
  var sameStream = packet.streamId === previous.streamId
  if (!hasSessions && !sameStream && packet.connection === 'connected') return null
  if (sameStream && packet.rev < previous.rev) return null
  return {
    streamId: packet.streamId || '',
    rev: packet.rev || 0,
    connection: packet.connection,
    workerOnline: packet.workerOnline === true,
    sessions: hasSessions ? (sameStream ? withRecentActivity(packet.sessions, previous.sessions) : packet.sessions) : previous.sessions,
    receivedAt: now,
    lastSyncAt: packet.connection === 'connected' ? now : previous.lastSyncAt
  }
}

export function emptyMonitorSnapshot() {
  return {
    streamId: '', rev: 0, connection: 'disconnected', workerOnline: false,
    sessions: [], receivedAt: 0, lastSyncAt: 0
  }
}
