import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back } from '@zos/router'
import { localStorage } from '@zos/storage'
import { storage } from '../utils/storage'
import { keepAwake } from '../utils/display'
import { theme, titleBar, pressBtn } from '../utils/ui'

Page({
  build() {
    var th = theme(), notes = storage.getNotes(), cats = storage.getCategories(), reminders = []
    try { var raw = localStorage.getItem('rn_reminders'); reminders = raw ? JSON.parse(raw) : [] } catch (e) {}
    reminders = Array.isArray(reminders) ? reminders.filter(function(r) { return r && r.reminderTime > Date.now() }) : []
    keepAwake()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('使用统计', { size: 24 })
    var pinned = 0, important = 0
    for (var i = 0; i < notes.length; i++) { if (notes[i].pinned) pinned++; if (notes[i].important) important++ }
    var rows = [
      ['便签总数', notes.length + ' 条'],
      ['分类数量', cats.length + ' 个'],
      ['置顶便签', pinned + ' 条'],
      ['重要便签', important + ' 条'],
      ['待提醒', reminders.length + ' 条']
    ]
    for (var j = 0; j < rows.length; j++) {
      var y = 100 + j * 48
      createWidget(widget.FILL_RECT, { x: px(78), y: px(y), w: px(324), h: px(38), radius: px(9), color: th.surface })
      createWidget(widget.TEXT, { x: px(96), y: px(y), w: px(150), h: px(38), text_size: px(15), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: rows[j][0] })
      createWidget(widget.TEXT, { x: px(270), y: px(y), w: px(110), h: px(38), text_size: px(15), color: th.accent, align_h: align.RIGHT, align_v: align.CENTER_V, text: rows[j][1] })
    }
    pressBtn({ x: 180, y: 390, w: 120, h: 38, radius: 10, text: '返回', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
  },
  onDestroy() {}
})
