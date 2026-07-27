import { createWidget, widget, align, text_style } from '@zos/ui'
import { px } from '@zos/utils'
import { back } from '@zos/router'
import { localStorage } from '@zos/storage'
import { cancel, set } from '@zos/alarm'
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'
import { keepAwake } from '../utils/display'
import { theme, pressBtn } from '../utils/ui'

function doVibrate() {
  try {
    var vibrator = new Vibrator()
    vibrator.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    return vibrator
  } catch (e) { return null }
}

var MAX_BURSTS = 5
var PULSES_PER_BURST = 5
var PULSE_ON_MS = 180
var PULSE_GAP_MS = 120
var BURST_GAP_MS = 1500

function pulseInBurst(vibrator, done, active) {
  var pulseCount = 0
  function pulse() {
    if (!active()) return
    if (pulseCount >= PULSES_PER_BURST) { if (done) done(); return }
    pulseCount++
    try { vibrator.start() } catch (e) {}
    setTimeout(function() {
      if (!active()) return
      try { vibrator.stop() } catch (e) {}
      setTimeout(function() { if (active()) pulse() }, PULSE_GAP_MS)
    }, PULSE_ON_MS)
  }
  pulse()
}

Page({
  state: { noteId: '', title: '', content: '', minutes: 0, reminderId: '', reminderTime: 0, alarmId: 0, vibrator: null, vibrationTimer: null, vibrationStopTimer: null, exitTimer: null, burstCount: 0, vibrationActive: false },

  onInit: function(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.noteId = p.noteId || ''
      this.state.title = p.title || ''
      this.state.content = p.content || ''
      this.state.minutes = p.minutes || 0
      this.state.reminderId = p.reminderId || ''
      this.state.reminderTime = p.reminderTime || 0
      this.state.alarmId = p.alarmId || 0
    }
  },

  build: function() {
    var self = this, th = theme()
    keepAwake()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: 0x200000 })
    createWidget(widget.TEXT, { x: px(160), y: px(50), w: px(160), h: px(60), text_size: px(48), color: th.important, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '!' })
    createWidget(widget.TEXT, { x: px(100), y: px(120), w: px(280), h: px(36), text_size: px(24), color: th.important, align_h: align.CENTER_H, align_v: align.CENTER_V, text: self.state.title || '便签提醒' })
    createWidget(widget.TEXT, { x: px(80), y: px(170), w: px(320), h: px(80), text_size: px(18), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text_style: text_style.WRAP, text: self.state.content || '便签提醒' })
    createWidget(widget.TEXT, { x: px(120), y: px(260), w: px(240), h: px(24), text_size: px(14), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '提醒已到' })

    pressBtn({ x: 140, y: 310, w: 200, h: 50, radius: 12, text: '知道了', textSize: 20, kind: 'accent', onClick: function() { try { if (self.state.alarmId) cancel(self.state.alarmId) } catch (e) {}; self._stopVibration(); self._removeCurrentReminder(); back() } })
    pressBtn({ x: 140, y: 370, w: 200, h: 40, radius: 10, text: '延后5分钟', textSize: 14, kind: 'neutral', color: th.text, onClick: function() {
      self._stopVibration()
      var content = self.state.content || '便签提醒', title = self.state.title || '便签提醒', reminderId = 'snooze_' + Date.now(), reminderTime = Date.now() + 300000, alarmId = 0
      try { alarmId = set({ url: 'page/alarm', time: Math.floor(reminderTime / 1000), store: true, param: JSON.stringify({ title: title, content: content, minutes: 5, reminderId: reminderId, noteId: self.state.noteId, reminderTime: reminderTime, scheduledAt: Date.now() }) }) } catch (e) {}
      if (alarmId) {
        var reminders = []
        try { var d = localStorage.getItem('rn_reminders'); if (d) reminders = JSON.parse(d) } catch (e) {}
        reminders = Array.isArray(reminders) ? reminders.filter(function(r) { return r.reminderId !== self.state.reminderId }) : []
        reminders.push({ reminderId: reminderId, alarmId: alarmId, noteId: self.state.noteId, title: title, content: content, reminderTime: reminderTime, minutes: 5, createdAt: Date.now() })
        try { localStorage.setItem('rn_reminders', JSON.stringify(reminders)); localStorage.removeItem('rn_alarm_active_' + self.state.reminderId) } catch (e) {}
      }
      back()
    } })

    self.state.vibrator = doVibrate()
    self.state.vibrationActive = true
    function runBurst() {
      if (!self.state.vibrationActive || self.state.burstCount >= MAX_BURSTS) { self._stopVibration(); return }
      self.state.burstCount++
      if (!self.state.vibrator) self.state.vibrator = doVibrate()
      if (self.state.vibrator) pulseInBurst(self.state.vibrator, function() {
        if (!self.state.vibrationActive) return
        if (self.state.burstCount < MAX_BURSTS) {
          self.state.vibrationTimer = setTimeout(function() { self.state.vibrationTimer = null; runBurst() }, BURST_GAP_MS)
        } else {
          self._stopVibration()
        }
      }, function() { return self.state.vibrationActive })
      else self._stopVibration()
    }
    runBurst()
    self.state.exitTimer = setTimeout(function() { try { if (self.state.alarmId) cancel(self.state.alarmId) } catch (e) {}; self._stopVibration(); self._removeCurrentReminder(); back() }, 60000)
  },

  _stopVibration: function() {
    this.state.vibrationActive = false
    if (this.state.vibrationTimer) { clearTimeout(this.state.vibrationTimer); this.state.vibrationTimer = null }
    if (this.state.vibrationStopTimer) { clearTimeout(this.state.vibrationStopTimer); this.state.vibrationStopTimer = null }
    if (this.state.vibrator) { try { this.state.vibrator.stop() } catch (e) {}; this.state.vibrator = null }
  },

  _removeCurrentReminder: function() {
    try {
      var d = localStorage.getItem('rn_reminders'), reminders = d ? JSON.parse(d) : []
      if (!Array.isArray(reminders)) return
      var removedAlarmId = 0
      var keep = []
      for (var i = 0; i < reminders.length; i++) {
        var r = reminders[i]
        var match = this.state.reminderId ? r.reminderId === this.state.reminderId : (!this.state.reminderId && this.state.reminderTime && r.reminderTime === this.state.reminderTime)
        if (match) removedAlarmId = r.alarmId || this.state.alarmId || 0
        else keep.push(r)
      }
      if (removedAlarmId) { try { cancel(removedAlarmId) } catch (e) {} }
      localStorage.setItem('rn_reminders', JSON.stringify(keep))
      localStorage.removeItem('rn_alarm_active_' + (this.state.reminderId || ('legacy_' + this.state.reminderTime)))
    } catch (e) {}
  },

  onDestroy: function() {
    this._stopVibration()
    if (this.state.exitTimer) { clearTimeout(this.state.exitTimer); this.state.exitTimer = null }
  }
})
