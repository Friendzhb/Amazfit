import { createWidget, widget, align, prop, deleteWidget } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace } from '@zos/router'
import { localStorage } from '@zos/storage'
import { set, cancel } from '@zos/alarm'
import { THEMES } from '../utils/constants'
import { storage as noteStorage } from '../utils/storage'
import { keepAwake } from '../utils/display'

var TIME_OPTIONS = [
  { label: '1分钟', value: 1 },
  { label: '5分钟', value: 5 },
  { label: '10分钟', value: 10 },
  { label: '15分钟', value: 15 },
  { label: '30分钟', value: 30 },
  { label: '1小时', value: 60 },
  { label: '2小时', value: 120 },
  { label: '4小时', value: 240 }
]

function pad2(n) { return n < 10 ? '0' + n : '' + n }

function wheelData(max, start, offset) {
  var data = []
  var begin = offset === -1 ? start - 1 : start
  for (var i = 0; i < max; i++) data.push({ src: '', text: pad2((begin + i + max) % max) })
  return data
}


function wheelIndex(value, max) {
  return ((value % max) + max) % max
}

Page({
  state: { noteId: '', content: '', title: '', message: '', dateText: '', timeText: '', hour: 0, minute: 0, selectedUnit: 'hour' },

  _formatDate: function(date) {
    return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate()
  },

  _formatTime: function(date) {
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes())
  },

  onInit: function(params) {
    var defaultTime = new Date(Date.now() + 5 * 60 * 1000)
    this.state.dateText = this._formatDate(defaultTime)
    this.state.timeText = this._formatTime(defaultTime)
    this.state.hour = defaultTime.getHours()
    this.state.minute = defaultTime.getMinutes()
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.noteId = p.noteId || ''
      this.state.content = p.content || ''
      this.state.title = p.title || ''
      this.state.message = p.message || ''
      this.state.dateText = p.dateText || this.state.dateText
      this.state.timeText = p.timeText || this.state.timeText
      this.state.selectedUnit = p.selectedUnit === 'minute' ? 'minute' : 'hour'
    }
    var timeParts = this.state.timeText.split(':')
    this.state.hour = Math.max(0, Math.min(23, parseInt(timeParts[0]) || 0))
    this.state.minute = Math.max(0, Math.min(59, parseInt(timeParts[1]) || 0))
    this.state.timeText = pad2(this.state.hour) + ':' + pad2(this.state.minute)
  },

  _styleWheel: function(wheel, index, focused) {
    try {
      wheel.setProperty(prop.ITEM_MORE, { index: index, item_text_color: focused ? THEMES[noteStorage.getTheme() || 'dark'].accent : THEMES[noteStorage.getTheme() || 'dark'].textSecondary, item_text_size: px(focused ? 30 : 20) })
    } catch (e) {}
  },

  _syncTime: function() {
    this.state.hour = wheelIndex(this.state.hour, 24)
    this.state.minute = wheelIndex(this.state.minute, 60)
    this.state.timeText = pad2(this.state.hour) + ':' + pad2(this.state.minute)
    if (this.timeTextWidget) this.timeTextWidget.setProperty(prop.TEXT, this.state.timeText)
  },

  _updateWheelText: function(wheel, index, text) {
    try { wheel.setProperty(prop.TEXT, text) } catch (e) {}
  },

  _selectUnit: function(unit) {
    this.state.selectedUnit = unit
    if (this.hourHint) this.hourHint.setProperty(prop.TEXT, unit === 'hour' ? '● 小时' : '小时')
    if (this.minuteHint) this.minuteHint.setProperty(prop.TEXT, unit === 'minute' ? '● 分钟' : '分钟')
  },

  _changeUnit: function(unit, delta) {
    this._selectUnit(unit)
    if (unit === 'hour') this.state.hour += delta
    else this.state.minute += delta
    if (this.state.minute > 59) { this.state.minute = 0; this.state.hour++ }
    if (this.state.minute < 0) { this.state.minute = 59; this.state.hour-- }
    this._syncTime()
  },

  _adjustDate: function(days) {
    var parts = this.state.dateText.split('-')
    var d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]) + days, 0, 0, 0, 0)
    this.state.dateText = this._formatDate(d)
    if (this.dateTextWidget) this.dateTextWidget.setProperty(prop.TEXT, this.state.dateText)
  },

  _bindGestures: function() {
    var self = this
    try {
      offGesture()
      onGesture({ callback: function(e) {
        if (e === GESTURE_UP) { self._changeUnit(self.state.selectedUnit, 1); return true }
        if (e === GESTURE_DOWN) { self._changeUnit(self.state.selectedUnit, -1); return true }
        return false
      } })
    } catch (e) {}
  },

  build: function() {
    var self = this
    var th = THEMES[noteStorage.getTheme() || 'dark']
    keepAwake()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    createWidget(widget.TEXT, { x: px(120), y: px(14), w: px(240), h: px(32), text_size: px(22), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '设置提醒' })
    var preview = self.state.content || ''
    if (preview.length > 18) preview = preview.substring(0, 18) + '...'
    createWidget(widget.TEXT, { x: px(70), y: px(48), w: px(340), h: px(22), text_size: px(13), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '便签：' + (self.state.title || preview) })

    createWidget(widget.BUTTON, { x: px(58), y: px(80), w: px(60), h: px(28), radius: px(6), text: '前一天', text_size: px(11), color: th.text, normal_color: th.keyboardKey, press_color: th.accent, click_func: function() { self._adjustDate(-1) } })
    self.dateTextWidget = createWidget(widget.TEXT, { x: px(135), y: px(82), w: px(210), h: px(24), text_size: px(14), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: self.state.dateText })
    createWidget(widget.BUTTON, { x: px(362), y: px(80), w: px(60), h: px(28), radius: px(6), text: '后一天', text_size: px(11), color: th.text, normal_color: th.keyboardKey, press_color: th.accent, click_func: function() { self._adjustDate(1) } })

    self.hourHint = createWidget(widget.TEXT, { x: px(90), y: px(116), w: px(120), h: px(22), text_size: px(13), color: self.state.selectedUnit === 'hour' ? th.accent : th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: self.state.selectedUnit === 'hour' ? '● 小时' : '小时' })
    self.minuteHint = createWidget(widget.TEXT, { x: px(270), y: px(116), w: px(120), h: px(22), text_size: px(13), color: self.state.selectedUnit === 'minute' ? th.accent : th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: self.state.selectedUnit === 'minute' ? '● 分钟' : '分钟' })
    createWidget(widget.TEXT, { x: px(90), y: px(138), w: px(120), h: px(20), text_size: px(12), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: pad2((self.state.hour + 23) % 24) })
    createWidget(widget.TEXT, { x: px(270), y: px(138), w: px(120), h: px(20), text_size: px(12), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: pad2((self.state.minute + 59) % 60) })
    var hourData = wheelData(24, self.state.hour, -1)
    var minuteData = wheelData(60, self.state.minute, -1)
    self.hourWheel = createWidget(widget.CYCLE_IMAGE_TEXT_LIST, { x: px(90), y: px(138), w: px(120), h: px(130), data_array: hourData, data_size: 24, item_height: px(34), item_bg_color: th.keyboardKey, item_text_color: th.textSecondary, item_text_x: px(30), item_text_y: px(5), item_text_size: px(20), item_focus_change_func: function(list, index, focused) { self._styleWheel(list, index, focused); if (focused) { self.state.hour = parseInt(hourData[index].text); self._syncTime() } } })
    self.minuteWheel = createWidget(widget.CYCLE_IMAGE_TEXT_LIST, { x: px(270), y: px(138), w: px(120), h: px(130), data_array: minuteData, data_size: 60, item_height: px(34), item_bg_color: th.keyboardKey, item_text_color: th.textSecondary, item_text_x: px(30), item_text_y: px(5), item_text_size: px(20), item_focus_change_func: function(list, index, focused) { self._styleWheel(list, index, focused); if (focused) { self.state.minute = parseInt(minuteData[index].text); self._syncTime() } } })
    self.hourWheel.setProperty(prop.LIST_TOP, { index: 0 })
    self.minuteWheel.setProperty(prop.LIST_TOP, { index: 0 })
    self._styleWheel(self.hourWheel, 1, true)
    self._styleWheel(self.minuteWheel, 1, true)
    createWidget(widget.TEXT, { x: px(90), y: px(268), w: px(120), h: px(20), text_size: px(11), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '上下滑动小时' })
    createWidget(widget.TEXT, { x: px(270), y: px(268), w: px(120), h: px(20), text_size: px(11), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '上下滑动分钟' })

    createWidget(widget.BUTTON, { x: px(100), y: px(270), w: px(280), h: px(32), radius: px(8), text: '设置此时间', text_size: px(16), color: th.text, press_color: th.accentPress, normal_color: th.accent, click_func: function() {
      var dateParts = self.state.dateText.split('-')
      var timeParts = self.state.timeText.split(':')
      var target = new Date(
        parseInt(dateParts[0]),
        parseInt(dateParts[1]) - 1,
        parseInt(dateParts[2]),
        parseInt(timeParts[0]),
        parseInt(timeParts[1]),
        0,
        0
      ).getTime()
      if (isNaN(target)) {
        self._showMessage('日期或时间无效')
        return
      }
      self._setAtTime(target, self.state.dateText + ' ' + self.state.timeText)
    } })
    if (self.state.message) createWidget(widget.TEXT, { x: px(70), y: px(305), w: px(340), h: px(20), text_size: px(12), color: 0x66bb6a, align_h: align.CENTER_H, align_v: align.CENTER_V, text: self.state.message })

    for (var i = 0; i < TIME_OPTIONS.length; i++) {
      var opt = TIME_OPTIONS[i], col = i % 2, row = Math.floor(i / 2)
      createWidget(widget.BUTTON, { x: px(80 + col * 170), y: px(328 + row * 28), w: px(150), h: px(24), radius: px(6), text: opt.label, text_size: px(12), color: th.text, press_color: th.accent, normal_color: th.keyboardKey, click_func: (function(idx) { return function() { self._setReminder(TIME_OPTIONS[idx].value, TIME_OPTIONS[idx].label) } })(i) })
    }
    createWidget(widget.BUTTON, { x: px(180), y: px(445), w: px(120), h: px(30), radius: px(8), text: '返回', text_size: px(14), color: th.text, press_color: 0x333333, normal_color: th.keyboardKey, click_func: function() { back() } })
    this._bindGestures()
  },

  _readReminders: function() {
    try { var d = localStorage.getItem('rn_reminders'), list = d ? JSON.parse(d) : []; return Array.isArray(list) ? list : [] } catch (e) { return [] }
  },

  _cancelAlarm: function(alarmId) { if (alarmId) { try { cancel(alarmId) } catch (e) {} } },

  _setAtTime: function(reminderTime, label) {
    if (!reminderTime || reminderTime <= Date.now()) { this._showMessage('请选择未来时间'); return }
    this._createReminder(reminderTime, label)
  },

  _showMessage: function(message) {
    replace({ url: 'page/reminder', params: JSON.stringify({ noteId: this.state.noteId, content: this.state.content, title: this.state.title, message: message, dateText: this.state.dateText, timeText: this.state.timeText, selectedUnit: this.state.selectedUnit }), anim: false })
  },

  _createReminder: function(reminderTime, label) {
    var self = this, reminders = this._readReminders()
    for (var i = 0; i < reminders.length; i++) if (reminders[i].noteId === self.state.noteId) this._cancelAlarm(reminders[i].alarmId)
    reminders = reminders.filter(function(r) { return r.noteId !== self.state.noteId })
    var reminder = { reminderId: 'rn_' + Date.now(), noteId: self.state.noteId, title: self.state.title || '未命名便签', content: self.state.content, reminderTime: reminderTime, label: label, createdAt: Date.now(), alarmId: 0 }
    try { reminder.alarmId = set({ url: 'page/alarm', time: Math.floor(reminderTime / 1000), store: true, param: JSON.stringify({ reminderId: reminder.reminderId, noteId: reminder.noteId, title: reminder.title, content: reminder.content, reminderTime: reminder.reminderTime, scheduledAt: Date.now() }) }) } catch (e) { reminder.alarmId = 0 }
    if (!reminder.alarmId) { this._showMessage('系统提醒创建失败，请检查设备权限'); return }
    reminders.push(reminder)
    localStorage.setItem('rn_reminders', JSON.stringify(reminders))
    this._showMessage('已设置：' + label)
  },

  _setReminder: function(minutes, label) { this._createReminder(Date.now() + minutes * 60 * 1000, label) },

  onDestroy: function() { try { offGesture() } catch (e) {} }
})
