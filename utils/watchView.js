import { createWidget, widget, align, prop, text_style, event } from '@zos/ui'
import { px } from '@zos/utils'
import { pressBtn, theme } from './ui'
import { emptyMonitorSnapshot } from './monitorProtocol'
import { watchAppData } from './watchAppData'

export function deviceMonitor() {
  var data = watchAppData()
  if (!data) return null
  if (!data.monitor && data.createMonitor) data.monitor = data.createMonitor()
  return data.monitor
}

export function observeWatch(listener) {
  var monitor = deviceMonitor()
  if (monitor) return monitor.subscribe(listener)
  listener(emptyMonitorSnapshot())
  return function() {}
}

export function watchSurface() {
  var colors = theme()
  createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: colors.bg })
  return colors
}

function dynamic(widgetHandle, initialText) {
  var text = initialText
  var shown = true
  return {
    text: function(value) {
      if (text === value) return
      widgetHandle.setProperty(prop.TEXT, value)
      text = value
    },
    visible: function(value) {
      if (shown === value) return
      widgetHandle.setProperty(prop.VISIBLE, value)
      shown = value
    }
  }
}

export function watchText(x, y, w, h, size, color, text, onClick) {
  var handle = createWidget(widget.TEXT, {
    x: px(x), y: px(y), w: px(w), h: px(h),
    text_size: px(size), color: color, text: text || '',
    align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.ELLIPSIS
  })
  if (onClick && event && handle.addEventListener) handle.addEventListener(event.CLICK_UP, onClick)
  return dynamic(handle, text || '')
}

export function watchButton(x, y, w, h, text, onClick, kind) {
  var initialKind = kind || 'neutral'
  var handle = pressBtn({
    x: x, y: y, w: w, h: h, text: text,
    radius: 17, textSize: 24, kind: initialKind, onClick: onClick
  })
  var ctrl = dynamic(handle, text)
  var activeState = initialKind === 'accent'
  ctrl.active = function(nextActive) {
    var flag = !!nextActive
    if (activeState === flag) return
    activeState = flag
    var th = theme()
    var isLight = th.bg > 0x777777
    var pillFg = isLight ? 0xffffff : 0x000000
    handle.setProperty(prop.MORE, {
      x: px(x),
      y: px(y),
      w: px(w),
      h: px(h),
      radius: px(17),
      normal_color: flag ? th.accent : th.keyboardKey,
      press_color: flag ? th.accentPress : th.surfaceAlt,
      color: flag ? pillFg : th.text
    })
  }
  return ctrl
}

export function linkLabel(state) {
  switch (state.connection) {
    case 'connected': return state.workerOnline ? '电脑在线' : '电脑离线'
    case 'connecting_phone': return '正在连接手机'
    case 'refreshing_cached': return '上次同步 ' + eventTime(state.lastSyncAt)
    case 'syncing_inventory': return '正在同步会话'
    case 'waiting_background': return '等待后台同步'
    case 'phone_timeout': return '手机伴侣未响应'
    case 'receiver_error': return '手表通信启动失败'
    case 'connecting': return '正在连接中继'
    case 'relay_offline': return '中继连接失败'
    case 'unconfigured': return '待配置中继'
    case 'unauthorized': return '请检查只读令牌'
    default: return '手机连接中断'
  }
}

export function eventTime(timestamp) {
  return timestamp ? new Date(timestamp).toTimeString().slice(0, 5) : ''
}

export function eventStamp(timestamp) {
  if (!timestamp) return ''
  var date = new Date(timestamp)
  var today = new Date(Date.now())
  var clock = eventTime(timestamp)
  return date.toDateString() === today.toDateString() ? clock : (date.getMonth() + 1) + '/' + date.getDate() + ' ' + clock
}
