import { MONITOR_SETTINGS, loadMonitorReceipts, rememberMonitorReceipt } from '../utils/monitorProtocol'
import { readMonitorConfig } from './monitor-config'

export function createMonitorSide(storage, request, send, now = Date.now, log = function() {}) {
  var endpoint = ''
  var token = ''
  var snapshot = null
  var ackedSnapshot = ''
  var lastStateAt = 0
  var lastRelayAt = 0
  var readGeneration = 0
  var lastConnection = ''
  var lastWorkerOnline = false
  var receiver = null
  var connection = 'unconfigured'
  var failedDelay = 1000
  var closed = false
  var receipts = loadMonitorReceipts(storage, MONITOR_SETTINGS.receipts)

  function setConnection(value) {
    if (connection !== value) log('relay ' + value)
    connection = value
  }

  function publish(forceState) {
    if (!receiver || closed) return
    var streamId = snapshot ? snapshot.streamId : ''
    var rev = snapshot ? snapshot.rev : 0
    var workerOnline = connection === 'connected' && snapshot && snapshot.workerOnline === true
    var needsSnapshot = ackedSnapshot !== streamId + ':' + rev
    if (forceState && receiver.notifySince && needsSnapshot && connection === 'connected') {
      send({ type: 'MONITOR_PULSE', streamId: streamId, rev: rev, workerOnline: workerOnline })
    }
    if (forceState || needsSnapshot || lastConnection !== connection || lastWorkerOnline !== workerOnline ||
        now() - lastStateAt >= 16000) {
      var packet = {
        type: 'MONITOR_STATE', streamId: streamId, rev: rev, connection: connection, workerOnline: workerOnline
      }
      if (needsSnapshot) packet.sessions = snapshot ? snapshot.sessions : []
      send(packet)
      lastStateAt = now()
      lastConnection = connection
      lastWorkerOnline = workerOnline
    }

    if (!snapshot || !receiver.notifySince) return
    for (var i = 0; i < snapshot.alerts.length; i++) {
      var event = snapshot.alerts[i]
      if (event.at < receiver.notifySince || now() - event.at > 86400000) continue
      if (receipts.indexOf(event.id) !== -1) continue
      send({ type: 'MONITOR_NOTICE', event: event })
      break
    }
  }

  function configure() {
    var config = readMonitorConfig(storage)
    if (config.url === endpoint && config.token === token) return
    endpoint = config.url
    token = config.token
    snapshot = null
    lastRelayAt = 0
    ackedSnapshot = ''
    setConnection(endpoint && token ? 'connecting' : 'unconfigured')
    failedDelay = 1000
    publish()
  }

  return {
    receive: function(packet) {
      if (closed || !packet) return false
      if (packet.type === 'MONITOR_HELLO' || packet.type === 'MONITOR_PULL') {
        configure()
        var hello = packet.type === 'MONITOR_HELLO' || !receiver
        if (hello) ackedSnapshot = ''
        receiver = { notifySince: Number(packet.notifySince) || 0 }
        if (connection === 'connected' && now() - lastRelayAt >= 30000) setConnection('connecting')
        if (hello) { log('watch hello'); publish() }
        else if (!endpoint || !token) publish(true)
        return true
      }
      if (packet.type === 'MONITOR_STATE_ACK' && snapshot &&
          packet.streamId === snapshot.streamId && packet.rev === snapshot.rev) {
        ackedSnapshot = packet.streamId + ':' + packet.rev
      } else if (packet.type === 'MONITOR_NOTICE_ACK' && snapshot &&
          snapshot.alerts.some(function(event) { return event.id === packet.id })) {
        rememberMonitorReceipt(receipts, packet.id)
        try { storage.setItem(MONITOR_SETTINGS.receipts, JSON.stringify(receipts)) } catch (e) {}
        return true
      }
      return false
    },

    poll: async function(immediate) {
      configure()
      if (closed || !endpoint || !token) return 2000
      var generation = ++readGeneration
      var activeEndpoint = endpoint
      var activeToken = token
      var stream = snapshot ? snapshot.streamId : ''
      var since = snapshot ? snapshot.rev : 0
      try {
        var reply = await request({
          url: activeEndpoint + '/api/v1/relay/state?compact=1&commentary=1&streamId=' +
            encodeURIComponent(stream) + '&sinceRev=' + since + '&waitMs=' + (receiver && !immediate ? 8000 : 0),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + activeToken }
        })
        if (closed || generation !== readGeneration) return 0
        configure()
        if (activeEndpoint !== endpoint || activeToken !== token) return 0
        var status = reply.status || reply.statusCode
        if (status === 401) {
          setConnection('unauthorized')
        } else {
          var data = typeof reply.body === 'string' ? JSON.parse(reply.body) : reply.body
          if ((!status || status === 200) && data && data.ok === true && typeof data.streamId === 'string' &&
              typeof data.rev === 'number' && (data.changed === false
                ? snapshot && data.streamId === stream && data.rev === since
                : Array.isArray(data.sessions) && Array.isArray(data.alerts))) {
            if (data.changed !== false) snapshot = data
            else snapshot.workerOnline = data.workerOnline
            setConnection('connected')
            lastRelayAt = now()
            failedDelay = 1000
            publish(immediate === true)
            return receiver ? 250 : 15000
          }
          setConnection('disconnected')
        }
      } catch (e) {
        if (closed || generation !== readGeneration) return 0
        configure()
        if (activeEndpoint !== endpoint || activeToken !== token) return 0
        setConnection('disconnected')
      }
      publish(immediate === true)
      failedDelay = Math.min(12000, failedDelay * 2)
      return failedDelay
    },

    close: function() {
      closed = true
    },

    detach: function() {
      readGeneration++
      receiver = null
      ackedSnapshot = ''
    }
  }
}
