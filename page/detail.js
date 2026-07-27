import { createWidget, widget, text_style, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, push, replace } from '@zos/router'
import { storage } from '../utils/storage'
import { formatTime } from '../utils/time'
import { keepAwake } from '../utils/display'
import { theme, catDot, pressBtn, categoryPicker, truncate, confirmOverlay } from '../utils/ui'

Page({
  state: { noteId: '' },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.noteId = p.id || ''
    }
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()
    var note = storage.getNoteById(self.state.noteId)

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    if (!note) {
      createWidget(widget.TEXT, { x: px(140), y: px(200), w: px(200), h: px(40), text_size: px(18), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '便签未找到' })
      pressBtn({ x: 180, y: 380, w: 120, h: 40, radius: 10, text: '返回', textSize: 16, kind: 'accent', onClick: function() { back() } })
      return
    }

    var marker = note.pinned ? '* ' : (note.important ? '! ' : '')
    var markerColor = note.pinned ? th.pin : (note.important ? th.important : th.text)
    var title = note.title || storage.deriveTitle(note.content || '')

    // 标题（点击可改名）：下划线装饰先创建（y=49 不与标题 BUTTON 重叠），
    // BUTTON 自带标题文字承担显示+点击（废除 alpha:0 透明叠层）
    createWidget(widget.FILL_RECT, { x: px(200), y: px(49), w: px(80), h: px(3), radius: px(1), color: th.accent })
    pressBtn({ x: 80, y: 18, w: 320, h: 30, radius: 6, text: marker + truncate(title, 14), textSize: 20, color: markerColor, kind: 'ghost', align_h: align.CENTER_H, align_v: align.CENTER_V, onClick: function() {
      push({ url: 'page/editor', params: JSON.stringify({ mode: 'edit', noteId: note.id, title: title, content: note.content || '', renameOnly: true }), anim: true })
    } })

    // 分类色点 + 分类·时间·字数（点击切换分类）
    catDot(note.category, 96, 62, 8)
    pressBtn({ x: 90, y: 56, w: 300, h: 18, radius: 4, text: (note.category || '默认') + ' · ' + formatTime(note.createdAt) + ' · ' + (note.content || '').length + '字', textSize: 12, kind: 'ghost', color: th.textSecondary, onClick: function() {
      categoryPicker({
        current: note.category || '默认',
        onPick: function(cat) {
          var notes = storage.getNotes()
          for (var i = 0; i < notes.length; i++) { if (notes[i].id === note.id) { notes[i].category = cat; storage.saveNotes(notes); break } }
          replace({ url: 'page/detail', params: JSON.stringify({ id: note.id }), anim: false })
        },
        onCancel: function() { replace({ url: 'page/detail', params: JSON.stringify({ id: note.id }), anim: false }) }
      })
    } })

    // 内容（WRAP 换行显示）
    createWidget(widget.TEXT, { x: px(80), y: px(84), w: px(320), h: px(276), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.TOP, text_style: text_style.WRAP, text: note.content || '空便签' })

    // 底部操作：提醒 / 阅读 / 编辑 / 删除 / 返回（5键压缩到安全区内）
    var by = 366, bw = 70, gap = 5, sx = px(240) - (5 * bw + 4 * gap) / 2
    pressBtn({ x: sx, y: by, w: bw, h: 34, radius: 8, text: '提醒', textSize: 12, kind: 'accent', onClick: function() { push({ url: 'page/reminder', params: JSON.stringify({ noteId: note.id, title: title, content: note.content || '' }), anim: true }) } })
    pressBtn({ x: sx + (bw + gap), y: by, w: bw, h: 34, radius: 8, text: '阅读', textSize: 12, kind: 'neutral', onClick: function() { push({ url: 'page/reader', params: JSON.stringify({ id: note.id }), anim: true }) } })
    pressBtn({ x: sx + 2 * (bw + gap), y: by, w: bw, h: 34, radius: 8, text: '编辑', textSize: 12, kind: 'neutral', onClick: function() {
      push({ url: 'page/editor', params: JSON.stringify({ mode: 'edit', noteId: note.id, title: title, content: note.content || '' }), anim: true })
    } })
    pressBtn({ x: sx + 3 * (bw + gap), y: by, w: bw, h: 34, radius: 8, text: '删除', textSize: 12, kind: 'danger', onClick: function() {
      confirmOverlay({
        title: '删除便签',
        message: '此操作不可撤销',
        confirmText: '确认删除',
        onConfirm: function() { storage.deleteNote(note.id); back() }
      })
    } })
    pressBtn({ x: sx + 4 * (bw + gap), y: by, w: bw, h: 34, radius: 8, text: '返回', textSize: 12, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
  },

  onDestroy() {}
})
