import { createWidget, widget, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { back, push, replace } from '@zos/router'
import { storage } from '../utils/storage'
import { keepAwake } from '../utils/display'
import { theme, titleBar, catDot, pressBtn, confirmOverlay, truncate } from '../utils/ui'

Page({
  state: { mode: 'list', category: '', page: 0 },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      if (p.mode) this.state.mode = p.mode
      if (p.category) this.state.category = p.category
      if (p.page !== undefined) this.state.page = parseInt(p.page) || 0
    }
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    if (self.state.mode === 'list') self._renderCategoryList()
    else if (self.state.mode === 'notes') self._renderNotesByCategory()
    else if (self.state.mode === 'manage') self._renderManage()
  },

  _renderCategoryList() {
    var self = this
    var th = theme()
    var cats = storage.getCategories()
    var notes = storage.getNotes()

    titleBar('分类管理', { size: 24 })

    for (var i = 0; i < cats.length && i < 5; i++) {
      var cat = cats[i], ry = px(84) + i * px(50)
      var count = 0
      for (var j = 0; j < notes.length; j++) if (notes[j].category === cat) count++

      // z-order 修复 v2：catDot 底层 + 分类名/数量各为 ghost BUTTON 自带文字
      // 箭头 TEXT 独立放右侧非按钮区，避免被覆盖
      catDot(cat, 84, ry + 9, 10)
      pressBtn({ x: 100, y: ry - px(4), w: 180, h: 40, radius: 0, text: cat, textSize: 18, color: th.text, kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V, onClick: (function(c) { return function() { push({ url: 'page/category', params: JSON.stringify({ mode: 'notes', category: c, page: 0 }), anim: true }) } })(cat) })
      pressBtn({ x: 290, y: ry - px(4), w: 70, h: 40, radius: 0, text: count + '条', textSize: 14, color: th.textSecondary, kind: 'ghost', align_h: align.CENTER_H, align_v: align.CENTER_V, onClick: (function(c) { return function() { push({ url: 'page/category', params: JSON.stringify({ mode: 'notes', category: c, page: 0 }), anim: true }) } })(cat) })
      createWidget(widget.TEXT, { x: px(360), y: ry, w: px(30), h: px(28), text_size: px(16), color: 0x555555, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '>' })
    }

    pressBtn({ x: 150, y: 360, w: 180, h: 36, radius: 10, text: '管理分类', textSize: 15, kind: 'neutral', onClick: function() { replace({ url: 'page/category', params: JSON.stringify({ mode: 'manage' }), anim: false }) } })
    pressBtn({ x: 180, y: 410, w: 120, h: 38, radius: 10, text: '返回', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
  },

  _renderNotesByCategory() {
    var self = this
    var th = theme()
    var cat = self.state.category || ''
    var allNotes = storage.getNotes()
    var filtered = []
    for (var i = 0; i < allNotes.length; i++) if (allNotes[i].category === cat) filtered.push(allNotes[i])
    var page = self.state.page || 0
    var perPage = 4
    var totalPages = Math.ceil(filtered.length / perPage) || 1
    if (page < 0) page = 0
    if (page >= totalPages) page = totalPages - 1
    self.state.page = page
    var start = page * perPage

    titleBar(cat + ' · ' + filtered.length + '条', { size: 22 })

    for (var i = 0; i < perPage; i++) {
      var idx = start + i
      var n = filtered[idx]
      if (!n) break
      var ry = px(80) + i * px(55)
      var title = n.title || storage.deriveTitle(n.content || '')
      if (title.length > 13) title = title.substring(0, 13) + '…'
      var preview = (n.content || '').replace(/\s+/g, ' ').trim()
      if (preview.length > 16) preview = preview.substring(0, 16) + '…'

      // z-order 修复 v2：catDot 底层 + 标题/预览各为 ghost BUTTON 自带文字承担显示+点击
      catDot(cat, 66, ry + 6, 10)
      pressBtn({ x: 80, y: ry + px(2), w: 310, h: 20, radius: 0, text: title, textSize: 15, color: th.text, kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V, onClick: (function(note) { return function() { push({ url: 'page/detail', params: JSON.stringify({ id: note.id }), anim: true }) } })(n) })
      pressBtn({ x: 80, y: ry + px(22), w: 310, h: 16, radius: 0, text: preview || '空便签', textSize: 12, color: th.textSecondary, kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V, onClick: (function(note) { return function() { push({ url: 'page/detail', params: JSON.stringify({ id: note.id }), anim: true }) } })(n) })
    }

    if (filtered.length > perPage) {
      var pageY = px(344)
      // 翻页提示：BUTTON 自带文字承担显示
      pressBtn({ x: 180, y: pageY, w: 120, h: 20, radius: 4, text: (page + 1) + '/' + totalPages, textSize: 14, color: th.textSecondary, kind: 'ghost', onClick: function() {
        var nextPage = (page + 1) >= totalPages ? 0 : page + 1
        replace({ url: 'page/category', params: JSON.stringify({ mode: 'notes', category: cat, page: nextPage }), anim: false })
      } })
    }

    pressBtn({ x: 180, y: 410, w: 120, h: 38, radius: 10, text: '返回', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
  },

  _renderManage() {
    var self = this
    var th = theme()
    var cats = storage.getCategories()
    if (cats.length > 6) cats = cats.slice(0, 6)

    titleBar('管理分类', { size: 24 })

    for (var i = 0; i < cats.length; i++) {
      var cat = cats[i], ry = px(74) + i * px(46)
      // z-order 修复 v2：catDot 底层 + ghost BUTTON 自带分类名承担显示+点击
      catDot(cat, 84, ry + 9, 10)
      pressBtn({ x: 100, y: ry, w: 280, h: 40, radius: 0, text: cat, textSize: 16, color: th.text, kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V, onClick: (function(c) { return function() { self._showCategoryActions(c) } })(cat) })
    }

    pressBtn({ x: 150, y: 352, w: 180, h: 36, radius: 10, text: '新建分类', textSize: 15, kind: 'accent', onClick: function() {
      push({ url: 'page/editor', params: JSON.stringify({ mode: 'new', catMode: true, catRename: false, catFrom: '', content: '', renameOnly: false }), anim: true })
    } })
    pressBtn({ x: 180, y: 410, w: 120, h: 38, radius: 10, text: '返回', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
  },

  _showCategoryActions(cat) {
    var self = this
    var th = theme()
    pressBtn({ x: 0, y: 0, w: 480, h: 480, kind: 'ghost', normal: th.scrim, alpha: 180, text: '', onClick: function() { replace({ url: 'page/category', params: JSON.stringify({ mode: 'manage' }), anim: false }) } })
    createWidget(widget.FILL_RECT, { x: px(60), y: px(140), w: px(360), h: px(220), radius: px(16), color: th.surface })
    createWidget(widget.TEXT, { x: px(60), y: px(150), w: px(360), h: px(28), text_size: px(16), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: cat })
    pressBtn({ x: 90, y: 190, w: 300, h: 36, radius: 10, text: '重命名', textSize: 15, kind: 'neutral', onClick: function() {
      push({ url: 'page/editor', params: JSON.stringify({ mode: 'new', catMode: true, catRename: true, catFrom: cat, content: cat, renameOnly: false }), anim: true })
    } })
    pressBtn({ x: 90, y: 234, w: 300, h: 36, radius: 10, text: cat === '默认' ? '默认不可删' : '删除', textSize: 15, kind: cat === '默认' ? 'neutral' : 'danger', color: cat === '默认' ? th.textSecondary : 0xff4444, onClick: cat === '默认' ? function() {} : function() { self._confirmDeleteCategory(cat) } })
    pressBtn({ x: 90, y: 278, w: 300, h: 36, radius: 10, text: '取消', textSize: 14, kind: 'neutral', color: th.textSecondary, onClick: function() { replace({ url: 'page/category', params: JSON.stringify({ mode: 'manage' }), anim: false }) } })
  },

  _confirmDeleteCategory(cat) {
    var self = this
    confirmOverlay({
      title: '删除分类',
      message: cat + ' 下的便签将归入「默认」',
      confirmText: '删除',
      onConfirm: function() { storage.deleteCategory(cat); replace({ url: 'page/category', params: JSON.stringify({ mode: 'manage' }), anim: false }) },
      onCancel: function() { replace({ url: 'page/category', params: JSON.stringify({ mode: 'manage' }), anim: false }) }
    })
  },

  onDestroy() {}
})
