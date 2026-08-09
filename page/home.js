import { createWidget, widget, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { push, replace } from '@zos/router'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT } from '@zos/interaction'
import { storage } from '../utils/storage'
import { formatShortTime } from '../utils/time'
import { keepAwake } from '../utils/display'
import { theme, ringArc, catDot, pressBtn, truncate, onNavCrownOrKey, confirmOverlay } from '../utils/ui'

Page({
  state: { page: 0, notes: [], sorted: [], filter: 'all' },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      if (p.page !== undefined) this.state.page = parseInt(p.page) || 0
      if (p.filter) this.state.filter = p.filter
    }
    this.state.notes = storage.getNotes()
    this.state.sorted = this.state.notes.slice().sort(function(a, b) {
      if (a.pinned && !b.pinned) return -1
      if (!a.pinned && b.pinned) return 1
      return b.updatedAt - a.updatedAt
    })
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()
    var sorted = self.state.sorted
    var filter = self.state.filter || 'all'
    var view = sorted.filter(function(n) {
      if (filter === 'pinned') return !!n.pinned
      if (filter === 'important') return !!n.important
      return true
    })
    var perPage = 3
    var maxPage = Math.ceil(view.length / perPage) - 1
    if (maxPage < 0) maxPage = 0
    if (self.state.page > maxPage) self.state.page = maxPage

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    // 签名元素：顶部环弧（点亮段数 = 便签数量，封顶 11）
    // stagger=-1：关闭逐点亮动画，避免每次翻页都跑 264ms 入场动画导致反应慢
    ringArc({ lit: Math.min(sorted.length, 11), count: 11, stagger: -1 })

    // 头部：应用名（左）+ 新建（右）
    createWidget(widget.TEXT, { x: px(100), y: px(84), w: px(180), h: px(24), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: '环间便签' })
    pressBtn({ x: 300, y: 82, w: 80, h: 28, radius: 14, text: '新建', textSize: 15, kind: 'accent', onClick: function() { push({ url: 'page/editor', params: JSON.stringify({ mode: 'new' }), anim: true }) } })

    // 筛选：全部 / 置顶 / 重要
    var filters = [
      { key: 'all', label: '全部' },
      { key: 'pinned', label: '置顶' },
      { key: 'important', label: '重要' }
    ]
    for (var fi = 0; fi < filters.length; fi++) {
      (function(f) {
        var active = filter === f.key
        pressBtn({
          x: 80 + fi * 60, y: 116, w: 54, h: 26, radius: 13,
          text: f.label, textSize: 13,
          kind: active ? 'accent' : 'neutral',
          onClick: function() { replace({ url: 'page/home', params: JSON.stringify({ page: 0, filter: f.key }), anim: false }) }
        })
      })(filters[fi])
    }
    // 统计（右对齐，圆顶安全区）
    var pinnedCount = 0
    for (var i = 0; i < sorted.length; i++) { if (sorted[i].pinned) pinnedCount++ }
    var statsText = filter === 'all' ? (sorted.length + '条 · ' + pinnedCount + '置顶')
      : (filter === 'pinned' ? '置顶 ' : '重要 ') + view.length + '条'
    createWidget(widget.TEXT, { x: px(252), y: px(118), w: px(128), h: px(22), text_size: px(12), color: th.textSecondary, align_h: align.RIGHT, align_v: align.CENTER_V, text: statsText })

    if (view.length === 0) {
      var emptyText = sorted.length === 0 ? '暂无便签 · 点「新建」' : (filter === 'pinned' ? '没有置顶便签' : '没有重要便签')
      createWidget(widget.TEXT, { x: px(60), y: px(210), w: px(360), h: px(40), text_size: px(16), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: emptyText })
    } else {
      var start = self.state.page * perPage
      for (var i = 0; i < perPage; i++) {
        var idx = start + i
        var note = view[idx]
        if (!note) continue
        var ry = px(150) + i * px(68)
        var marker = note.pinned ? '* ' : (note.important ? '! ' : '')
        var title = note.title || storage.deriveTitle(note.content || '')
        if (title.length > 13) title = title.substring(0, 13) + '…'
        var preview = (note.content || '').replace(/\s+/g, ' ').trim()
        if (preview.length > 16) preview = preview.substring(0, 16) + '…'
        var sub = (preview || '空便签') + '  ·  ' + formatShortTime(note.updatedAt)

        // z-order 修复 v2：废除 alpha:0 透明叠层（实机不透明，盖住下层 TEXT 导致标题/预览不显示）
        // 改为「BUTTON 自带 text 显示 + 自己接收点击」：catDot 装饰先创建（不重叠区域），
        // 标题/副行各为一个 ghost BUTTON（normal=bg 与底色融合、自带文字承担显示），
        // 菜单按钮独立放右侧（与标题/副行 BUTTON 不重叠）
        catDot(note.category, 66, ry + 9, 12)
        pressBtn({
          x: 80, y: ry + 3, w: 276, h: 24, radius: 0,
          text: marker + title, textSize: 16,
          color: note.pinned ? th.pin : (note.important ? th.important : th.text),
          kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V,
          onClick: (function(n) { return function() { push({ url: 'page/detail', params: JSON.stringify({ id: n.id }), anim: true }) } })(note)
        })
        pressBtn({
          x: 80, y: ry + 30, w: 276, h: 20, radius: 0,
          text: sub, textSize: 12,
          color: th.textSecondary,
          kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V,
          onClick: (function(n) { return function() { push({ url: 'page/detail', params: JSON.stringify({ id: n.id }), anim: true }) } })(note)
        })
        // 菜单按钮（右侧独立）
        pressBtn({
          x: 360, y: ry + 2, w: 44, h: 56, radius: 12, text: '⋯', textSize: 18, kind: 'neutral',
          onClick: (function(n) { return function() { self._showContextMenu(n) } })(note)
        })
      }

      if (view.length > perPage) {
        // 翻页提示：BUTTON 自带 "1/3" 文字承担显示（废除 TEXT+ghost 叠层）
        pressBtn({ x: 180, y: 362, w: 120, h: 22, radius: 4, text: (self.state.page + 1) + '/' + (maxPage + 1), textSize: 14, color: th.textSecondary, kind: 'ghost', onClick: function() {
          var nextPage = (self.state.page + 1) > maxPage ? 0 : self.state.page + 1
          replace({ url: 'page/home', params: JSON.stringify({ page: nextPage, filter: filter }), anim: false })
        } })
      }
    }

    // 底部导航
    var navs = ['搜索', '分类', '设置']
    var navX = [120, 195, 270]
    for (var ni = 0; ni < navs.length; ni++) {
      (function(t) {
        pressBtn({
          x: navX[ni], y: 404, w: 70, h: 32, radius: 8, text: t, textSize: 14, kind: 'neutral', color: th.textSecondary,
          onClick: function() {
            if (t === '搜索') push({ url: 'page/search', anim: true })
            else if (t === '分类') push({ url: 'page/category', params: JSON.stringify({ mode: 'list' }), anim: true })
            else push({ url: 'page/settings', anim: true })
          }
        })
      })(navs[ni])
    }

    // 左右滑翻页：手势必须始终 return true 拦截，防止系统接管（上滑=退出）
    try {
      offGesture()
      self._gestureLastTs = 0
      onGesture({
        callback: function(e) {
          if (e === GESTURE_LEFT || e === GESTURE_RIGHT) {
            var now = Date.now()
            if (now - self._gestureLastTs >= 300) {
              self._gestureLastTs = now
              if (view.length > perPage) {
                if (e === GESTURE_LEFT && self.state.page < maxPage) {
                  replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page + 1, filter: filter }), anim: false })
                } else if (e === GESTURE_RIGHT && self.state.page > 0) {
                  replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page - 1, filter: filter }), anim: false })
                }
              }
            }
            return true
          }
          return false
        }
      })
    } catch (e) {}

    // 表冠 / 方向键：上下翻页（不注册手势，左右滑专属）
    self._navCleanup = onNavCrownOrKey({
      onUp: function() {
        if (view.length <= perPage) return
        if (self.state.page > 0) replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page - 1, filter: filter }), anim: false })
      },
      onDown: function() {
        if (view.length <= perPage) return
        if (self.state.page < maxPage) replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page + 1, filter: filter }), anim: false })
      }
    })
  },

  _showContextMenu(note) {
    var self = this
    var th = theme()
    var filter = self.state.filter || 'all'
    var title = note.title || storage.deriveTitle(note.content || '')
    var preview = (note.content || '').replace(/\s+/g, ' ').trim()

    // 全屏背景 + 点外部关闭
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    createWidget(widget.BUTTON, { x: 0, y: 0, w: 480, h: 480, radius: 0, text: '', kind: 'ghost', normal: th.scrim, alpha: 160, onClick: function() { replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page, filter: filter }), anim: false }) } })

    // 头部：便签标题 + 预览
    createWidget(widget.TEXT, { x: px(70), y: px(38), w: px(340), h: px(30), text_size: px(19), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: title })
    createWidget(widget.TEXT, { x: px(70), y: px(70), w: px(340), h: px(24), text_size: px(13), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: preview || '空便签' })
    createWidget(widget.FILL_RECT, { x: px(90), y: px(100), w: px(300), h: px(2), radius: px(1), color: th.border })

    // 两列大卡：置顶 | 重要 / 阅读 | 改标题 / 复制 | 删除
    var cardW = 150, cardH = 50, gap = 14
    var x0 = 78, x1 = 252
    var rows = [
      [
        { x: x0, text: note.pinned ? '取消置顶' : '置顶', color: th.pin, y: 116, action: function() {
          var notes = storage.getNotes()
          for (var i = 0; i < notes.length; i++) { if (notes[i].id === note.id) { notes[i].pinned = !notes[i].pinned; if (notes[i].pinned) notes[i].important = false; notes[i].updatedAt = Date.now(); break } }
          storage.saveNotes(notes)
          replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page, filter: filter }), anim: false })
        }},
        { x: x1, text: note.important ? '取消重要' : '重要', color: th.important, y: 116, action: function() {
          var notes = storage.getNotes()
          for (var i = 0; i < notes.length; i++) { if (notes[i].id === note.id) { notes[i].important = !notes[i].important; if (notes[i].important) notes[i].pinned = false; notes[i].updatedAt = Date.now(); break } }
          storage.saveNotes(notes)
          replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page, filter: filter }), anim: false })
        }}
      ],
      [
        { x: x0, text: '阅读', color: th.accent, y: 178, action: function() { push({ url: 'page/reader', params: JSON.stringify({ id: note.id }), anim: true }) }},
        { x: x1, text: '改标题', color: th.text, y: 178, action: function() {
          push({ url: 'page/editor', params: JSON.stringify({ mode: 'edit', noteId: note.id, content: note.content || '', title: note.title || storage.deriveTitle(note.content || ''), renameOnly: true }), anim: false })
        }}
      ],
      [
        { x: x0, text: '复制', color: th.text, y: 240, action: function() {
          var newNote = { id: 'n_' + Date.now(), title: (note.title || storage.deriveTitle(note.content || '')) + ' 副本', content: (note.content || '') + ' (副本)', category: note.category || '默认', pinned: false, important: false, createdAt: Date.now(), updatedAt: Date.now() }
          storage.addNote(newNote)
          replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page, filter: filter }), anim: false })
        }},
        { x: x1, text: '删除', color: th.important, y: 240, action: function() {
          confirmOverlay({
            title: '删除便签',
            message: '此操作不可撤销',
            confirmText: '确认删除',
            onConfirm: function() {
              storage.deleteNote(note.id)
              replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page, filter: filter }), anim: false })
            }
          })
        }}
      ]
    ]
    for (var ri = 0; ri < rows.length; ri++) {
      for (var ci = 0; ci < 2; ci++) {
        var b = rows[ri][ci]
        var isDanger = b.text === '删除'
        pressBtn({
          x: b.x, y: b.y, w: cardW, h: cardH, radius: 18,
          text: b.text, textSize: 16, kind: 'neutral',
          color: isDanger ? 0xffffff : b.color,
          normal_color: isDanger ? 0x8a2323 : th.surface,
          press_color: isDanger ? 0x6e1b1b : th.surfaceAlt,
          onClick: b.action
        })
      }
    }

    // 底部取消大按钮
    pressBtn({ x: 130, y: 330, w: 220, h: 42, radius: 21, text: '取消', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() {
      replace({ url: 'page/home', params: JSON.stringify({ page: self.state.page, filter: filter }), anim: false })
    } })
  },

  onDestroy() { try { if (this._navCleanup) this._navCleanup() } catch (e) {}; try { offGesture() } catch (e) {} }
})
