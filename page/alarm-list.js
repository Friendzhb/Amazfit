import { createWidget, widget, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { back, push, replace } from '@zos/router'
import { localStorage } from '@zos/storage'
import { cancel } from '@zos/alarm'
import { keepAwake } from '../utils/display'
import { theme, titleBar, pressBtn, confirmOverlay } from '../utils/ui'

Page({
  state: { reminders: [] },

  onInit() {
    this._load()
  },

  _load() {
    try {
      var raw = localStorage.getItem('rn_reminders')
      var list = raw ? JSON.parse(raw) : []
      this.state.reminders = Array.isArray(list) ? list.filter(function(r) { return r && r.reminderTime > Date.now() }) : []
    } catch (e) { this.state.reminders = [] }
  },

  build() {
    var self = this, th = theme()
    keepAwake()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('提醒管理', { size: 24 })

    if (this.state.reminders.length === 0) {
      createWidget(widget.TEXT, { x: px(90), y: px(170), w: px(300), h: px(40), text_size: px(16), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '暂无待提醒' })
    } else {
      for (var i = 0; i < this.state.reminders.length && i < 5; i++) {
        (function(r, idx) {
          var y = 80 + idx * 54
          var title = (r.title || '便签提醒')
          if (title.length > 13) title = title.substring(0, 13) + '…'
          var date = new Date(r.reminderTime)
          var timeText = date.getMonth() + 1 + '/' + date.getDate() + ' ' + (date.getHours() < 10 ? '0' : '') + date.getHours() + ':' + (date.getMinutes() < 10 ? '0' : '') + date.getMinutes()
          createWidget(widget.FILL_RECT, { x: px(70), y: px(y), w: px(340), h: px(46), radius: px(10), color: th.surface })
          createWidget(widget.TEXT, { x: px(84), y: px(y + 4), w: px(210), h: px(20), text_size: px(14), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: title })
          createWidget(widget.TEXT, { x: px(84), y: px(y + 25), w: px(150), h: px(16), text_size: px(11), color: th.textSecondary, align_h: align.LEFT, align_v: align.CENTER_V, text: timeText })
          pressBtn({ x: 300, y: y + 7, w: 92, h: 32, radius: 8, text: '取消', textSize: 12, kind: 'danger', onClick: function() { self._cancel(r) } })
        })(this.state.reminders[i], i)
      }
    }
    pressBtn({ x: 180, y: 410, w: 120, h: 38, radius: 10, text: '返回', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
  },

  _cancel(reminder) {
    var self = this
    confirmOverlay({
      title: '取消提醒', message: reminder.title || '便签提醒', confirmText: '确认取消',
      onConfirm: function() {
        try { if (reminder.alarmId) cancel(reminder.alarmId) } catch (e) {}
        var raw = localStorage.getItem('rn_reminders'), list = raw ? JSON.parse(raw) : []
        list = Array.isArray(list) ? list.filter(function(r) { return r.reminderId !== reminder.reminderId }) : []
        localStorage.setItem('rn_reminders', JSON.stringify(list))
        replace({ url: 'page/alarm-list', anim: false })
      },
      onCancel: function() { replace({ url: 'page/alarm-list', anim: false }) }
    })
  },

  onDestroy() {}
})
