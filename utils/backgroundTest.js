import { LocalStorage } from '@zos/storage'
import { watchAppData } from './watchAppData'

// A separate request and receipt keep UI and service writes independent.
var REQUEST = 'ringpilot-background-test-request'
var RECEIPT = 'ringpilot-background-test-receipt'
var EXPIRES = 180000

function requestTime() {
  var app = watchAppData()
  var memory = app && app.ringpilotTestAt
  try {
    var stored = new LocalStorage(REQUEST).getItem('at')
    if (typeof stored === 'number') return stored
  } catch (e) {}
  return typeof memory === 'number' ? memory : undefined
}

function receiptFor(at) {
  var app = watchAppData()
  var receipt = app && app.ringpilotTestReceipt
  if (receipt && receipt.at === at) return receipt
  try { receipt = new LocalStorage(RECEIPT).getItem('result') } catch (e) {}
  return receipt && receipt.at === at ? receipt : null
}

export function requestBackgroundTest(at) {
  var app = watchAppData()
  if (app) app.ringpilotTestAt = at
  try { new LocalStorage(REQUEST).setItem('at', at) } catch (e) { if (!app) throw e }
}

export function backgroundTestStatus(now) {
  var at = requestTime()
  if (!at || now < at) return ''
  var receipt = receiptFor(at)
  if (receipt) return receipt.message
  if (now - at >= 95000) return '后台测试未收到回执'
  return '请退回表盘，等待测试通知'
}

export function createBackgroundTest(sendNotice) {
  var handled = 0
  var lastRead = 0
  return function check(snapshot, now, alarmAt) {
    if (!alarmAt && now >= lastRead && now - lastRead < 4000) return
    lastRead = now
    var stored = requestTime()
    if (alarmAt && stored !== undefined && stored !== alarmAt) return
    var at = alarmAt || stored
    if (!at || at === handled || now - at < 8000 || now - at > EXPIRES) return
    if (receiptFor(at)) { handled = at; return }
    var connected = snapshot && snapshot.fromBackground === true &&
      (snapshot.connection === 'connected' || snapshot.connection === 'syncing_inventory') && snapshot.receivedAt >= at &&
      now - snapshot.receivedAt < 30000
    if (!connected && now - at < 60000) return
    handled = at
    var content = connected ? (snapshot.workerOnline ? '已收到手机同步，电脑在线' : '已收到手机同步，电脑离线')
      : '手表已执行测试，尚未收到手机同步'
    var id = 0
    try {
      id = sendNotice({
        title: 'RingPilot 后台通知测试', content: content, vibrate: 1,
        actions: [{ text: '查看设置', file: 'page/monitor-settings' }]
      })
    } catch (e) {}
    var receipt = { at: at, id: id || 0, message: !id ? '系统未接收测试通知' :
      (connected ? '通知已发 · 手机已同步' : '通知已发 · 手机未同步') }
    var app = watchAppData()
    if (app) app.ringpilotTestReceipt = receipt
    try { new LocalStorage(RECEIPT).setItem('result', receipt) } catch (e) {}
  }
}
