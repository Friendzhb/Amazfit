// Zepp App 手机端伴侣服务 (App-Side Service) — 4 跳免热点链路优化版
// 链路架构（全程无需开启手机个人热点）：
// 1. T-Rex 3 ⇄ 手机 Zepp App (@zos/ble ⇄ messaging.peerSocket)：180B MTU 二进制自动分片与无损重组，防止长中文 JSON 截断；
// 2. 手机 Zepp App ⇄ 云服务器中继 (?sinceRev=N&compact=1&waitMs=8000)：增量版本号长轮询 + 指数退避重连，
//    空闲时仅消耗 ~48B 心跳、零蓝牙唤醒，有新中文播报或高危审批时毫秒级下发增量包并裁剪冗余日志（节省 >85% 蓝牙开销）。

import {
  BLE_MTU_BYTES,
  buildHttpRelayPrefix,
  compactSessionForWatch,
  compactSessionsForWatch,
  createBleReassembler,
  normalizeEndpointConfig,
  splitBleFrames
} from '../utils/bleCodec'

var _activeEndpoint = null
var _syncTimer = null
var _syncInFlight = false
var _destroyed = false
var _lastRelayRev = 0
var _backoffMs = 1200
var _seenNarrationSig = {}
var _seenApprovalIds = {}
var _rxFromWatch = createBleReassembler(false)

function readStoredSettingsEndpoint() {
  try {
    if (typeof settings !== 'undefined' && settings && settings.settingsStorage) {
      var host = settings.settingsStorage.getItem('relay_host') || ''
      var port = settings.settingsStorage.getItem('relay_port') || '8787'
      var mode = settings.settingsStorage.getItem('relay_mode') || 'cloud_relay'
      var tlsPref = settings.settingsStorage.getItem('relay_tls')
      var token = settings.settingsStorage.getItem('relay_token') || ''
      var norm = normalizeEndpointConfig({
        host: host,
        port: port,
        mode: mode,
        tls: tlsPref,
        token: token
      })
      if (norm.host) {
        return norm
      }
    }
  } catch (e) {}
  return null
}

function persistWatchOverrideToSettings(ep) {
  try {
    if (ep && ep.host && typeof settings !== 'undefined' && settings && settings.settingsStorage) {
      settings.settingsStorage.setItem('relay_host', String(ep.host))
      settings.settingsStorage.setItem('relay_port', String(ep.port || 8787))
      settings.settingsStorage.setItem('relay_mode', String(ep.mode || 'cloud_relay'))
    }
  } catch (e) {}
}

function sendBleToWatch(obj) {
  if (!obj) return
  try {
    if (typeof messaging !== 'undefined' && messaging && messaging.peerSocket) {
      var out = obj
      if (obj.type === 'SYNC_SESSIONS' && Array.isArray(obj.sessions)) {
        out = {
          type: 'SYNC_SESSIONS',
          rev: obj.rev || _lastRelayRev,
          seq: obj.seq || ('sync_' + (_lastRelayRev || Date.now())),
          sessions: compactSessionsForWatch(obj.sessions)
        }
      } else if (obj.type === 'PUSH_APPROVAL' && obj.session) {
        out = {
          type: 'PUSH_APPROVAL',
          rev: obj.rev || _lastRelayRev,
          seq: obj.seq || '',
          session: compactSessionForWatch(obj.session)
        }
      }
      var frames = splitBleFrames(JSON.stringify(out), BLE_MTU_BYTES, false)
      for (var i = 0; i < frames.length; i++) {
        messaging.peerSocket.send(frames[i])
      }
    }
  } catch (e) {}
}

function buildEndpointPrefix(packet) {
  return buildHttpRelayPrefix(packet || _activeEndpoint || {})
}

function parseReplyBody(res) {
  if (!res || !res.body) return null
  if (typeof res.body === 'string') {
    try { return JSON.parse(res.body) } catch (e) { return null }
  }
  return res.body
}

function recordBaselineSignatures(sessions) {
  if (!Array.isArray(sessions)) return
  for (var i = 0; i < sessions.length; i++) {
    var s = sessions[i]
    if (!s || !s.id) continue
    _seenNarrationSig[s.id] = (s.latestTime || '') + '|' + (s.latestNarration || '')
    if (s.pendingApproval && s.pendingApproval.id) {
      _seenApprovalIds[s.pendingApproval.id] = true
    }
  }
}

function forwardDeltaEventToWatch(evt) {
  if (!evt || !evt.type) return
  if (typeof evt.rev === 'number' && evt.rev > _lastRelayRev) {
    _lastRelayRev = evt.rev
  }
  if (evt.type === 'PUSH_APPROVAL' && evt.session) {
    var aprId = evt.session.pendingApproval && evt.session.pendingApproval.id
    if (aprId) _seenApprovalIds[aprId] = true
    _seenNarrationSig[evt.session.id] =
      (evt.session.latestTime || '') + '|' + (evt.session.latestNarration || '')
    sendBleToWatch({
      type: 'PUSH_APPROVAL',
      rev: evt.rev || _lastRelayRev,
      seq: evt.seq || ('apr_' + (aprId || Date.now())),
      session: evt.session
    })
    return
  }
  if (evt.type === 'PUSH_NARRATION' && evt.text) {
    sendBleToWatch({
      type: 'PUSH_NARRATION',
      rev: evt.rev || _lastRelayRev,
      seq: evt.seq || ('nar_' + Date.now()),
      sessionId: evt.sessionId || '',
      engine: evt.engine,
      status: evt.status,
      phase: evt.phase,
      diffAdd: evt.diffAdd,
      diffDel: evt.diffDel,
      text: evt.text
    })
    return
  }
  if (evt.type === 'SESSION_UPDATED' && evt.session) {
    if (evt.session.latestNarration) {
      sendBleToWatch({
        type: 'PUSH_NARRATION',
        rev: evt.rev || _lastRelayRev,
        seq: evt.seq || ('upd_' + Date.now()),
        sessionId: evt.session.id,
        engine: evt.session.engine,
        status: evt.session.status,
        phase: evt.session.phase,
        diffAdd: evt.session.diffAdd,
        diffDel: evt.session.diffDel,
        text: evt.session.latestNarration
      })
    }
  }
}

function scheduleNextRelaySync(delayMs) {
  if (_destroyed) return
  if (_syncTimer) {
    clearTimeout(_syncTimer)
    _syncTimer = null
  }
  var wait = typeof delayMs === 'number' && delayMs >= 0 ? delayMs : 1200
  _syncTimer = setTimeout(function() {
    _syncTimer = null
    runIncrementalRelaySync()
  }, wait)
}

async function runIncrementalRelaySync() {
  if (_destroyed || _syncInFlight) return
  if (!_activeEndpoint) {
    _activeEndpoint = readStoredSettingsEndpoint()
  }
  if (!_activeEndpoint || !_activeEndpoint.host) {
    scheduleNextRelaySync(2500)
    return
  }

  _syncInFlight = true
  var prefix = buildEndpointPrefix(_activeEndpoint)
  var isRelay = _activeEndpoint.mode !== 'lan_direct'
  var headers = { 'Content-Type': 'application/json' }
  if (_activeEndpoint.token) {
    headers['Authorization'] = 'Bearer ' + _activeEndpoint.token
  }

  var query = '?compact=1&sinceRev=' + _lastRelayRev + (isRelay ? '&waitMs=8000' : '')

  try {
    var res = await fetch({
      url: prefix + (isRelay ? '/state' : '/sessions') + query,
      method: 'GET',
      headers: headers
    })
    var data = parseReplyBody(res)
    if (!data || data.ok === false) {
      _backoffMs = Math.min(12000, _backoffMs * 2)
      _syncInFlight = false
      scheduleNextRelaySync(_backoffMs)
      return
    }

    _backoffMs = 1200
    if (typeof data.rev === 'number' && data.rev > _lastRelayRev) {
      _lastRelayRev = data.rev
    }

    // 1. 无变化（~48B 极简响应）：零蓝牙包发送，直接进入下一轮长轮询
    if (data.changed === false) {
      _syncInFlight = false
      scheduleNextRelaySync(isRelay ? 250 : 1500)
      return
    }

    // 2. 服务端返回精确增量事件队列：仅向手表推送发生变更的单条播报/审批
    if (Array.isArray(data.deltaEvents) && data.deltaEvents.length > 0) {
      for (var d = 0; d < data.deltaEvents.length; d++) {
        forwardDeltaEventToWatch(data.deltaEvents[d])
      }
      _syncInFlight = false
      scheduleNextRelaySync(200)
      return
    }

    // 3. 首次同步或版本号跨度超出环形缓冲：比对签名后按需推送
    if (Array.isArray(data.sessions)) {
      var hadBaseline = Object.keys(_seenNarrationSig).length > 0
      if (!hadBaseline) {
        recordBaselineSignatures(data.sessions)
        sendBleToWatch({
          type: 'SYNC_SESSIONS',
          rev: _lastRelayRev,
          sessions: data.sessions
        })
      } else {
        for (var i = 0; i < data.sessions.length; i++) {
          var s = data.sessions[i]
          if (!s || !s.id) continue

          if (s.status === 'waiting_approval' && s.pendingApproval && s.pendingApproval.id) {
            if (!_seenApprovalIds[s.pendingApproval.id]) {
              _seenApprovalIds[s.pendingApproval.id] = true
              _seenNarrationSig[s.id] = (s.latestTime || '') + '|' + (s.latestNarration || '')
              sendBleToWatch({
                type: 'PUSH_APPROVAL',
                rev: _lastRelayRev,
                seq: 'apr_' + s.pendingApproval.id,
                session: s
              })
              continue
            }
          }

          var sig = (s.latestTime || '') + '|' + (s.latestNarration || '')
          if (_seenNarrationSig[s.id] && _seenNarrationSig[s.id] !== sig && s.latestNarration) {
            _seenNarrationSig[s.id] = sig
            sendBleToWatch({
              type: 'PUSH_NARRATION',
              rev: _lastRelayRev,
              seq: 'sig_' + s.id + '_' + _lastRelayRev,
              sessionId: s.id,
              engine: s.engine,
              status: s.status,
              phase: s.phase,
              diffAdd: s.diffAdd,
              diffDel: s.diffDel,
              text: s.latestNarration
            })
          } else if (!_seenNarrationSig[s.id]) {
            _seenNarrationSig[s.id] = sig
          }
        }
      }
    }
    _syncInFlight = false
    scheduleNextRelaySync(isRelay ? 300 : 1500)
  } catch (e) {
    _backoffMs = Math.min(12000, _backoffMs * 2)
    _syncInFlight = false
    scheduleNextRelaySync(_backoffMs)
  }
}

async function forwardToRelayOrLan(packet) {
  var stored = readStoredSettingsEndpoint()
  var isUserOverride = !!(packet && packet.payload && packet.payload.userOverride)

  if (isUserOverride && packet && packet.host) {
    var nextOverride = normalizeEndpointConfig({
      mode: packet.mode || 'cloud_relay',
      host: packet.host,
      port: packet.port || 8787,
      tls: packet.tls,
      token: packet.token || (stored && stored.token) || (_activeEndpoint && _activeEndpoint.token) || ''
    })
    _activeEndpoint = nextOverride
    persistWatchOverrideToSettings(nextOverride)
    _lastRelayRev = 0
    _backoffMs = 1200
    scheduleNextRelaySync(100)
  } else if (stored && stored.host) {
    _activeEndpoint = stored
  } else if ((!_activeEndpoint || !_activeEndpoint.host) && packet && packet.host && packet.host !== 'relay.myserver.cn') {
    _activeEndpoint = normalizeEndpointConfig({
      mode: packet.mode || 'cloud_relay',
      host: packet.host,
      port: packet.port || 8787,
      tls: packet.tls,
      token: packet.token || ''
    })
  }

  var targetEp = _activeEndpoint || normalizeEndpointConfig(packet || {})
  var prefix = buildEndpointPrefix(targetEp)
  var isRelay = targetEp.mode !== 'lan_direct'
  var headers = {
    'Content-Type': 'application/json'
  }
  if (targetEp.token) {
    headers['Authorization'] = 'Bearer ' + targetEp.token
  }

  var started = Date.now()
  try {
    if (packet.type === 'PING_GATEWAY') {
      var pingRes = await fetch({
        url: prefix + '/health',
        method: 'GET',
        headers: headers
      })
      var ok = pingRes && (pingRes.status === 200 || pingRes.ok)
      var pingBody = parseReplyBody(pingRes)
      if (pingBody && typeof pingBody.rev === 'number' && pingBody.rev > _lastRelayRev) {
        _lastRelayRev = pingBody.rev
      }
      return {
        type: 'PONG_GATEWAY',
        rev: _lastRelayRev,
        connected: !!ok,
        host: targetEp.host,
        port: targetEp.port,
        mode: targetEp.mode,
        tls: !!targetEp.tls,
        activeNodes: (pingBody && pingBody.activeNodes) || 1,
        latencyMs: Math.max(1, Date.now() - started)
      }
    }

    if (packet.type === 'PULL_STATE') {
      var since = typeof packet.sinceRev === 'number' && packet.sinceRev > 0 ? packet.sinceRev : 0
      var stateRes = await fetch({
        url: prefix + (isRelay ? '/state' : '/sessions') + '?compact=1&sinceRev=' + since,
        method: 'GET',
        headers: headers
      })
      var stateData = parseReplyBody(stateRes)
      if (!stateData) return null
      if (typeof stateData.rev === 'number' && stateData.rev > _lastRelayRev) {
        _lastRelayRev = stateData.rev
      }
      if (stateData.changed === false) {
        return null
      }
      if (Array.isArray(stateData.deltaEvents) && stateData.deltaEvents.length > 0) {
        for (var i = 0; i < stateData.deltaEvents.length; i++) {
          forwardDeltaEventToWatch(stateData.deltaEvents[i])
        }
        return null
      }
      if (Array.isArray(stateData.sessions)) {
        recordBaselineSignatures(stateData.sessions)
        return {
          type: 'SYNC_SESSIONS',
          rev: _lastRelayRev,
          sessions: stateData.sessions
        }
      }
      return null
    }

    var routeMap = {
      DISPATCH_TASK: '/dispatch',
      RESOLVE_APPROVAL: '/approval',
      SESSION_ACTION: '/action'
    }
    var subPath = routeMap[packet.type]
    if (subPath) {
      var rpcRes = await fetch({
        url: prefix + subPath,
        method: 'POST',
        headers: headers,
        body: JSON.stringify(packet.payload || {})
      })
      var data = parseReplyBody(rpcRes)
      if (data && typeof data.rev === 'number' && data.rev > _lastRelayRev) {
        _lastRelayRev = data.rev
      }
      if (data && Array.isArray(data.sessions)) {
        recordBaselineSignatures(data.sessions)
        return {
          type: 'SYNC_SESSIONS',
          rev: _lastRelayRev,
          sessions: data.sessions
        }
      }
      return null
    }
  } catch (e) {
    return {
      type: 'PONG_GATEWAY',
      connected: false,
      latencyMs: 0
    }
  }
  return null
}

AppSideService({
  onInit() {
    _destroyed = false
    _activeEndpoint = readStoredSettingsEndpoint()

    // 监听来自 T-Rex 3 手表 @zos/ble send() 的 180B 二进制蓝牙分片帧并无损重组
    try {
      if (typeof messaging !== 'undefined' && messaging && messaging.peerSocket) {
        messaging.peerSocket.addListener('message', function(payload) {
          try {
            var assembled = _rxFromWatch.pushFrame(payload)
            if (!assembled || !assembled.complete) return
            var packet = JSON.parse(assembled.text)
            forwardToRelayOrLan(packet).then(function(reply) {
              if (reply) sendBleToWatch(reply)
            })
          } catch (e) {}
        })
      }
    } catch (e) {}

    // 监听手机 Zepp App 设置页 (setting/index.js) 修改并热重载中继地址与口令
    try {
      if (typeof settings !== 'undefined' && settings && settings.settingsStorage && settings.settingsStorage.addListener) {
        settings.settingsStorage.addListener('change', function() {
          var updated = readStoredSettingsEndpoint()
          if (updated && updated.host) {
            _activeEndpoint = updated
            _lastRelayRev = 0
            _seenNarrationSig = {}
            _backoffMs = 1200
            sendBleToWatch({
              type: 'PONG_GATEWAY',
              rev: _lastRelayRev,
              connected: true,
              host: updated.host,
              port: updated.port,
              mode: updated.mode,
              tls: !!updated.tls
            })
            scheduleNextRelaySync(80)
          }
        })
      }
    } catch (e) {}

    // 启动增量版本号 (sinceRev) 长轮询与指数退避同步引擎
    scheduleNextRelaySync(400)
  },

  onRun() {},

  onRequest(req, res) {
    forwardToRelayOrLan(req).then(function(reply) {
      res(null, reply || { ok: true })
    }).catch(function(err) {
      res(err || 'RELAY_ERR')
    })
  },

  onDestroy() {
    _destroyed = true
    if (_syncTimer) {
      clearTimeout(_syncTimer)
      _syncTimer = null
    }
    _rxFromWatch.reset()
  }
})
