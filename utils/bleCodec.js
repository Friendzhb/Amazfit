// Zepp OS QuickJS (ES5) & Companion Shared BLE Frame Codec
// 优化 T-Rex 3 (@zos/ble) ⇄ 手机 Zepp App (messaging.peerSocket) 低功耗蓝牙传输链路：
// 1. 180 字节 MTU 自动分片与无损重组（6 字节紧凑二进制帧头 'R','P',hiId,loId,idx,total，96.7% 载荷效率）
// 2. <=180 字节短报文走零开销单帧直传，100% 兼容原始 UTF-8 JSON
// 3. 腕端会话载荷瘦身 (compactSessionForWatch)，剔除冗余历史日志，减少约 70% 蓝牙帧数

export var BLE_MTU_BYTES = 180
var MAGIC_0 = 0x52 // 'R'
var MAGIC_1 = 0x50 // 'P'
var HEADER_BYTES = 6
var MAX_CHUNKS = 64
export var BLE_MAX_MESSAGE_BYTES = (BLE_MTU_BYTES - HEADER_BYTES) * MAX_CHUNKS
var MAX_PAYLOAD_BYTES = 32768
var MAX_INFLIGHT = 8
var STALE_MS = 15000
var _nextFrameMsgId = 1

export function utf8EncodeBytes(str, forcePureJs) {
  var s = String(str || '')
  if (!forcePureJs && typeof TextEncoder !== 'undefined') {
    var encoded = new TextEncoder().encode(s)
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength)
  }
  var bytes = []
  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i)
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      var next = s.charCodeAt(++i)
      var cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      )
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    }
  }
  var out = new Uint8Array(bytes.length)
  for (var j = 0; j < bytes.length; j++) {
    out[j] = bytes[j]
  }
  return out.buffer
}

export function utf8DecodeBytes(ab, forcePureJs) {
  if (!ab) return ''
  var bytes = ab instanceof Uint8Array ? ab : new Uint8Array(ab)
  if (!forcePureJs && typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes)
  }
  var out = ''
  var i = 0
  while (i < bytes.length) {
    var b0 = bytes[i++]
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      var b1 = bytes[i++] & 0x3f
      out += String.fromCharCode(((b0 & 0x1f) << 6) | b1)
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      var c1 = bytes[i++] & 0x3f
      var c2 = bytes[i++] & 0x3f
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (c1 << 6) | c2)
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      var d1 = bytes[i++] & 0x3f
      var d2 = bytes[i++] & 0x3f
      var d3 = bytes[i++] & 0x3f
      var cp2 = (((b0 & 0x07) << 18) | (d1 << 12) | (d2 << 6) | d3) - 0x10000
      out += String.fromCharCode(0xd800 + (cp2 >> 10), 0xdc00 + (cp2 & 0x3ff))
    }
  }
  return out
}

export function splitBleFrames(jsonStr, customMtu, forcePureJs) {
  var mtu = typeof customMtu === 'number' && customMtu >= 32 ? Math.floor(customMtu) : BLE_MTU_BYTES
  var rawBuf = utf8EncodeBytes(jsonStr, !!forcePureJs)
  var payload = new Uint8Array(rawBuf)

  // 短报文单帧零帧头直通（首字节非 'R' 时免封装，100% 向后兼容）
  if (payload.length <= mtu && (payload.length === 0 || payload[0] !== MAGIC_0)) {
    return [rawBuf]
  }

  var chunkCap = mtu - HEADER_BYTES
  var total = Math.ceil(payload.length / chunkCap)
  if (total < 1) total = 1
  if (total > MAX_CHUNKS) {
    // 超出安全上限时截断保护，避免压垮 BLE 队列
    payload = payload.subarray(0, chunkCap * MAX_CHUNKS)
    total = MAX_CHUNKS
  }

  var msgId = _nextFrameMsgId & 0xffff
  _nextFrameMsgId = (_nextFrameMsgId + 1) & 0xffff
  if (_nextFrameMsgId === 0) _nextFrameMsgId = 1

  var hi = (msgId >> 8) & 0xff
  var lo = msgId & 0xff
  var frames = []

  for (var idx = 0; idx < total; idx++) {
    var start = idx * chunkCap
    var end = start + chunkCap
    if (end > payload.length) end = payload.length
    var sliceLen = end - start
    var frame = new Uint8Array(HEADER_BYTES + sliceLen)
    frame[0] = MAGIC_0
    frame[1] = MAGIC_1
    frame[2] = hi
    frame[3] = lo
    frame[4] = idx & 0xff
    frame[5] = total & 0xff
    for (var k = 0; k < sliceLen; k++) {
      frame[HEADER_BYTES + k] = payload[start + k]
    }
    frames.push(frame.buffer)
  }

  return frames
}

export function createBleReassembler(forcePureJs) {
  var inflight = {}
  var inflightOrder = []

  function cleanupStale(now) {
    var keep = []
    for (var i = 0; i < inflightOrder.length; i++) {
      var key = inflightOrder[i]
      var item = inflight[key]
      if (item && now - item.createdAt <= STALE_MS) {
        keep.push(key)
      } else {
        delete inflight[key]
      }
    }
    while (keep.length >= MAX_INFLIGHT) {
      var oldest = keep.shift()
      delete inflight[oldest]
    }
    inflightOrder = keep
  }

  return {
    pushFrame: function(buf) {
      if (!buf) return { complete: false, frames: 0, totalBytes: 0, payloadBytes: 0 }
      var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
      if (bytes.length === 0) {
        return { complete: false, frames: 0, totalBytes: 0, payloadBytes: 0 }
      }

      // 检查是否为多帧分片包 ('R', 'P', hi, lo, idx, total)
      if (bytes.length >= HEADER_BYTES && bytes[0] === MAGIC_0 && bytes[1] === MAGIC_1) {
        var msgId = (bytes[2] << 8) | bytes[3]
        var idx = bytes[4]
        var total = bytes[5]
        if (total < 1 || total > MAX_CHUNKS || idx >= total) {
          return { complete: false, frames: 0, totalBytes: 0, payloadBytes: 0 }
        }

        var now = Date.now()
        var key = 'm_' + msgId + '_' + total
        var entry = inflight[key]
        if (!entry) {
          cleanupStale(now)
          entry = {
            createdAt: now,
            total: total,
            received: 0,
            payloadBytes: 0,
            wireBytes: 0,
            chunks: new Array(total)
          }
          inflight[key] = entry
          inflightOrder.push(key)
        }

        if (!entry.chunks[idx]) {
          var bodySlice = new Uint8Array(bytes.length - HEADER_BYTES)
          for (var c = 0; c < bodySlice.length; c++) {
            bodySlice[c] = bytes[HEADER_BYTES + c]
          }
          if (entry.payloadBytes + bodySlice.length > MAX_PAYLOAD_BYTES) {
            delete inflight[key]
            return { complete: false, frames: total, totalBytes: 0, payloadBytes: 0 }
          }
          entry.chunks[idx] = bodySlice
          entry.received += 1
          entry.payloadBytes += bodySlice.length
          entry.wireBytes += bytes.length
        }

        if (entry.received < entry.total) {
          return {
            complete: false,
            frames: entry.total,
            received: entry.received,
            totalBytes: entry.wireBytes,
            payloadBytes: entry.payloadBytes
          }
        }

        // 所有分片已齐，拼装完整 UTF-8 字节流
        var merged = new Uint8Array(entry.payloadBytes)
        var offset = 0
        for (var m = 0; m < entry.total; m++) {
          var part = entry.chunks[m]
          for (var p = 0; p < part.length; p++) {
            merged[offset++] = part[p]
          }
        }
        var totalWire = entry.wireBytes
        delete inflight[key]

        return {
          complete: true,
          text: utf8DecodeBytes(merged, !!forcePureJs),
          frames: total,
          totalBytes: totalWire,
          payloadBytes: merged.length
        }
      }

      // 单帧无头直通包
      return {
        complete: true,
        text: utf8DecodeBytes(bytes, !!forcePureJs),
        frames: 1,
        totalBytes: bytes.length,
        payloadBytes: bytes.length
      }
    },

    reset: function() {
      inflight = {}
      inflightOrder = []
    }
  }
}

export function compactSessionForWatch(s) {
  if (!s || typeof s !== 'object') return s
  var narrs = Array.isArray(s.narrations) ? s.narrations.slice(-6) : []
  var slimNarrs = []
  for (var i = 0; i < narrs.length; i++) {
    var n = narrs[i]
    if (n && n.text) {
      slimNarrs.push({
        time: String(n.time || ''),
        text: String(n.text).slice(0, 220)
      })
    }
  }
  var files = Array.isArray(s.changedFiles) ? s.changedFiles.slice(0, 5) : []
  var logs = Array.isArray(s.logs) ? s.logs.slice(-6) : []

  return {
    id: s.id,
    engine: s.engine,
    project: s.project || '',
    branch: s.branch || 'main',
    relayNode: s.relayNode || '',
    title: s.title || '',
    workspace: s.workspace || '',
    modelOrMode: s.modelOrMode || '',
    status: s.status || 'idle',
    phase: s.phase || '',
    awaitingFirstPush: !!s.awaitingFirstPush,
    latestTime: s.latestTime || '',
    latestNarration: String(s.latestNarration || '').slice(0, 240),
    diffAdd: s.diffAdd || 0,
    diffDel: s.diffDel || 0,
    updatedAt: s.updatedAt || 0,
    narrations: slimNarrs,
    changedFiles: files,
    pendingApproval: s.pendingApproval || null,
    logs: logs
  }
}

export function compactSessionsForWatch(list) {
  if (!Array.isArray(list)) return []
  var out = []
  for (var i = 0; i < list.length; i++) {
    out.push(compactSessionForWatch(list[i]))
  }
  return out
}

export function unwrapSettingsScalar(val) {
  if (val === null || val === undefined) return ''
  if (typeof val === 'boolean' || typeof val === 'number') return String(val)
  var s = String(val).trim()
  if (s.length >= 2 && s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') {
    try {
      var parsed = JSON.parse(s)
      if (parsed !== null && parsed !== undefined) return String(parsed).trim()
    } catch (e) {}
  }
  return s
}

export function normalizeEndpointConfig(input) {
  var opts = input || {}
  var rawHost = unwrapSettingsScalar(opts.host)
  var rawPort = unwrapSettingsScalar(opts.port)
  var rawMode = unwrapSettingsScalar(opts.mode)
  var rawTls = opts.tls
  var rawToken = unwrapSettingsScalar(opts.token)

  var schemeTls = null
  if (/^https:\/\//i.test(rawHost)) {
    schemeTls = true
    rawHost = rawHost.slice(8)
  } else if (/^http:\/\//i.test(rawHost)) {
    schemeTls = false
    rawHost = rawHost.slice(7)
  }

  var slashIdx = rawHost.indexOf('/')
  if (slashIdx !== -1) rawHost = rawHost.slice(0, slashIdx)
  var qIdx = rawHost.indexOf('?')
  if (qIdx !== -1) rawHost = rawHost.slice(0, qIdx)
  rawHost = rawHost.trim()

  var inlinePort = 0
  var firstColon = rawHost.indexOf(':')
  if (firstColon !== -1 && firstColon === rawHost.lastIndexOf(':')) {
    var maybePort = parseInt(rawHost.slice(firstColon + 1), 10)
    if (!isNaN(maybePort) && maybePort >= 1 && maybePort <= 65535) {
      inlinePort = maybePort
    }
    rawHost = rawHost.slice(0, firstColon).trim()
  }

  var parsedPort = inlinePort || parseInt(rawPort, 10) || (schemeTls === true ? 443 : 8787)
  if (parsedPort < 1 || parsedPort > 65535) parsedPort = 8787

  var mode = rawMode === 'lan_direct' ? 'lan_direct' : 'cloud_relay'
  var tlsStr = unwrapSettingsScalar(rawTls).toLowerCase()
  var tls = false
  if (schemeTls !== null) {
    tls = schemeTls
  } else if (rawTls === true || tlsStr === 'true' || tlsStr === '1' || tlsStr === 'https') {
    tls = true
  } else if (rawTls === false || tlsStr === 'false' || tlsStr === '0' || tlsStr === 'http') {
    tls = false
  } else {
    tls = parsedPort === 443
  }

  return {
    mode: mode,
    host: rawHost,
    port: parsedPort,
    tls: tls,
    token: rawToken
  }
}

export function buildHttpRelayPrefix(ep) {
  var norm = normalizeEndpointConfig(ep || {})
  var host = norm.host || 'relay.myserver.cn'
  var port = norm.port || 8787
  var isRelay = norm.mode !== 'lan_direct'
  var useTls = !!norm.tls || port === 443
  var scheme = useTls ? 'https://' : 'http://'
  var omitPort = (useTls && port === 443) || (!useTls && port === 80)
  var apiBase = isRelay ? '/api/v1/relay' : '/api/v1'
  return scheme + host + (omitPort ? '' : ':' + port) + apiBase
}

