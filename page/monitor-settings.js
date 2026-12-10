import { back } from '@zos/router'
import { watchSurface, watchText, watchButton, observeWatch, deviceMonitor, linkLabel, eventStamp } from '../utils/watchView'

var SERVICE_HINT = { restoring: '正在恢复后台服务', paused: '后台已暂停，可点下方重试', unknown: '暂时无法查询后台状态' }

Page({
  build() {
    var colors = watchSurface()
    var monitor = deviceMonitor()
    watchText(111, 43, 258, 39, 31, colors.text, '连接设置')
    var link = watchText(85, 89, 310, 36, 24, colors.text, '')
    var firstHint = watchText(61, 138, 358, 35, 22, colors.textSecondary, '')
    var secondHint = watchText(65, 173, 350, 35, 22, colors.textSecondary, '')

    var reminder = watchButton(94, 213, 292, 49, '开启后台提醒', function() {
      if (monitor) monitor.toggleBackground()
    }, 'accent')
    var status = watchText(62, 264, 356, 32, 22, colors.textSecondary, '')
    var receipt = watchText(61, 296, 358, 30, 21, colors.textSecondary, '')
    var retry = watchButton(109, 333, 262, 45, '重新连接', function() {
      if (monitor) monitor.reconnect()
    })
    var test = watchButton(109, 333, 262, 45, '测试后台通知', function() {
      if (monitor) monitor.testBackground()
    })
    watchButton(162, 391, 156, 45, '返回', function() { back() })

    this.clearMonitor = observeWatch(function(state) {
      link.text(linkLabel(state))
      var phoneOffline = ['phone_offline', 'connecting_phone', 'phone_timeout', 'receiver_error'].indexOf(state.connection) >= 0
      var connected = state.connection === 'connected'
      var syncing = state.connection === 'refreshing_cached' || state.connection === 'syncing_inventory' || state.connection === 'waiting_background' ||
        state.connection === 'connecting'
      var requested = !!state.backgroundStatus && state.backgroundStatus !== 'off'
      firstHint.text(state.backgroundEnabled
        ? (state.backgroundExecutedAt ? '后台执行 ' + eventStamp(state.backgroundExecutedAt) : '等待后台首次执行')
        : (connected ? '手机已连接到中继' : syncing ? '正在更新会话' : phoneOffline ? '请打开手机 Zepp' : '请打开 Zepp 的应用设置'))
      secondHint.text(requested && state.backgroundSyncAt ? '后台上次同步 ' + eventStamp(state.backgroundSyncAt) :
        requested && connected ? '等待首条后台同步' : connected ? (state.workerOnline ? '电脑心跳正常' : '等待电脑端上报') :
        (syncing ? '' : (phoneOffline ? '确认手机蓝牙已连接' : '检查中继地址和只读令牌')))
      reminder.text(state.backgroundBusy ? '正在切换提醒'
        : (requested ? '关闭后台提醒' : '开启后台提醒'))
      status.text(state.backgroundMessage || (state.backgroundEnabled
        ? (state.backgroundClockLate ? '后台分钟回调已延迟' : state.backgroundExecutedAt ? '后台服务运行中' : '系统已登记后台服务')
        : (SERVICE_HINT[state.backgroundStatus] || '后台提醒已关闭')))
      receipt.text(state.lastDeliveryAt ? (state.deliveryAccepted ? '任务通知已提交 ' : '系统拒收任务通知 ') + eventStamp(state.lastDeliveryAt)
        : (requested ? '尚无任务通知回执' : ''))
      retry.text(requested ? '重试后台提醒' : '重新连接')
      retry.visible(!!monitor && !state.backgroundEnabled && !state.backgroundBusy && state.backgroundStatus !== 'restoring')
      test.visible(!!monitor && state.backgroundEnabled && !state.backgroundBusy)
    })
  },

  onDestroy() {
    if (this.clearMonitor) this.clearMonitor()
  }
})
