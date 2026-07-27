import { localStorage } from '@zos/storage'
import { cancel } from '@zos/alarm'
import { push } from '@zos/router'
import { storage } from './utils/storage'
import { keepAwake } from './utils/display'

App({
  globalData: {
    theme: 'dark'
  },

  onCreate(params) {
    console.log('Ring Notes onCreate, params:', JSON.stringify(params))
    keepAwake()
    this.checkClearFlag()

    // 系统 Alarm 的 param 是 JSON 字符串；兼容旧版直接传对象的兜底路径。
    var alarmPayload = params
    if (typeof params === 'string') {
      try { alarmPayload = JSON.parse(params) } catch (e) { alarmPayload = null }
    }
    if (alarmPayload && alarmPayload.reminderId) {
      var activeKey = 'rn_alarm_active_' + alarmPayload.reminderId
      var alreadyActive = localStorage.getItem(activeKey)
      if (alreadyActive && Date.now() - parseInt(alreadyActive) < 2 * 60 * 60 * 1000) return
      localStorage.setItem(activeKey, String(Date.now()))
      setTimeout(function() {
        push({
          url: 'page/alarm',
          params: JSON.stringify(alarmPayload),
          anim: false
        })
      }, 0)
    } else {
      // 旧版本未成功创建系统 Alarm 时，保留本地到期提醒作为兜底。
      this.checkDueReminders()
    }
  },

  onDestroy() {
    console.log('Ring Notes onDestroy')
  },

  // 只清理指定提醒；没有 reminderId 时兼容旧记录并按内容和时间近似匹配
  clearReminder(reminderId, reminderTime) {
    try {
      var d = localStorage.getItem('rn_reminders')
      var reminders = d ? JSON.parse(d) : []
      if (!Array.isArray(reminders)) return
      var remaining = []
      for (var i = 0; i < reminders.length; i++) {
        var r = reminders[i]
        if ((reminderId && r.reminderId === reminderId) || (!reminderId && reminderTime && r.reminderTime === reminderTime)) {
          if (r.alarmId) { try { cancel(r.alarmId) } catch (e) {} }
        } else remaining.push(r)
      }
      localStorage.setItem('rn_reminders', JSON.stringify(remaining))
      localStorage.removeItem('rn_alarm_active_' + (reminderId || ('legacy_' + reminderTime)))
    } catch (e) {}
  },

  clearDueReminders(reminderId) {
    try {
      var d = localStorage.getItem('rn_reminders')
      var reminders = d ? JSON.parse(d) : []
      if (!Array.isArray(reminders)) return
      var now = Date.now()
      var remaining = reminders.filter(function(r) {
        if (reminderId && r.reminderId === reminderId) return false
        return !(r.reminderTime && r.reminderTime <= now + 1000)
      })
      localStorage.setItem('rn_reminders', JSON.stringify(remaining))
    } catch (e) {}
  },

  checkDueReminders() {
    var reminders = []
    try { var d = localStorage.getItem('rn_reminders'); if (d) reminders = JSON.parse(d) } catch (e) {}

    if (reminders.length === 0) return

    var now = Date.now()
    var dueReminders = []
    var remaining = []

    for (var i = 0; i < reminders.length; i++) {
      if (reminders[i].reminderTime && reminders[i].reminderTime <= now) {
        dueReminders.push(reminders[i])
      } else {
        remaining.push(reminders[i])
      }
    }

      if (dueReminders.length > 0) {
      // 只消费当前要展示的一条，其余到期提醒保留，避免批量吞掉
      var r = dueReminders[0]
      var remainingDue = dueReminders.slice(1)
      localStorage.setItem('rn_reminders', JSON.stringify(remaining.concat(remainingDue)))
      var activeKey = 'rn_alarm_active_' + (r.reminderId || ('legacy_' + r.reminderTime))
      if (localStorage.getItem(activeKey)) return
      localStorage.setItem(activeKey, String(Date.now()))
      setTimeout(function() {
        push({
          url: 'page/alarm',
          params: JSON.stringify({ title: r.title || '便签提醒', content: r.content, minutes: r.minutes, reminderId: r.reminderId || '', reminderTime: r.reminderTime, alarmId: r.alarmId || 0 }),
          anim: false
        })
      }, 0)
    }
  },

  checkClearFlag() {
    try {
      var flag = localStorage.getItem('rn_clear_flag')
      if (flag === '1') {
      storage.clearAllData()
      localStorage.removeItem('rn_clear_flag')
      console.log('Notes cleared by phone request')
      }
    } catch (e) {}
  }
})
