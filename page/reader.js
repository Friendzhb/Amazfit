import { createWidget, widget, text_style, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace } from '@zos/router'
import { localStorage } from '@zos/storage'
import { storage } from '../utils/storage'
import { keepAwake } from '../utils/display'
import { theme, titleBar, pressBtn, onNavCrownOrKey } from '../utils/ui'

// 阅读模式字体和行宽映射
var FONT_SIZES = [14, 16, 18, 20, 22, 24, 26, 28]
var CHARS_PER_LINE = [20, 17, 15, 13, 12, 11, 10, 9]

function getReaderSettings() {
  try { var d = localStorage.getItem('rn_reader_settings'); return d ? JSON.parse(d) : { fontSizeIdx: 2 } } catch (e) { return { fontSizeIdx: 2 } }
}
function saveReaderSettings(s) {
  try { localStorage.setItem('rn_reader_settings', JSON.stringify(s)) } catch (e) {}
}

Page({
  state: { noteId: '', note: null, page: 0, totalPages: 1, fontSizeIdx: 2 },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.noteId = p.id || ''
      var savedPage = parseInt(p.page)
      var savedFont = parseInt(p.fontSizeIdx)
      if (!isNaN(savedPage) && savedPage >= 0) this.state.page = savedPage
      if (!isNaN(savedFont) && savedFont >= 0 && savedFont < FONT_SIZES.length) this.state.fontSizeIdx = savedFont
    }
    if (this.state.noteId) this.state.note = storage.getNoteById(this.state.noteId)
    if (this.state.fontSizeIdx === 2) {
      var settings = getReaderSettings()
      var savedSetting = parseInt(settings.fontSizeIdx)
      if (!isNaN(savedSetting) && savedSetting >= 0 && savedSetting < FONT_SIZES.length) this.state.fontSizeIdx = savedSetting
    }
    // 首次进入也要先计算页数，否则长便签会显示 1/1 且无法翻页。
    this._calcPages()
  },

  _calcPages() {
    if (!this.state.note) return
    var content = this.state.note.content || ''
    var fontSize = FONT_SIZES[this.state.fontSizeIdx]
    var charsPerLine = CHARS_PER_LINE[this.state.fontSizeIdx]
    var linesPerPage = Math.floor(300 / (fontSize + 4))
    var charsPerPage = charsPerLine * linesPerPage
    this.state.totalPages = Math.ceil(content.length / charsPerPage) || 1
    if (this.state.page >= this.state.totalPages) this.state.page = this.state.totalPages - 1
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()
    var note = self.state.note

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    if (!note) {
      createWidget(widget.TEXT, { x: px(140), y: px(200), w: px(200), h: px(40), text_size: px(18), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '便签未找到' })
      pressBtn({ x: 180, y: 380, w: 120, h: 40, radius: 10, text: '返回', textSize: 16, kind: 'accent', onClick: function() { back() } })
      return
    }

    var content = note.content || ''
    var fontSize = FONT_SIZES[self.state.fontSizeIdx]
    var charsPerLine = CHARS_PER_LINE[self.state.fontSizeIdx]
    var linesPerPage = Math.floor(300 / (fontSize + 4))
    var charsPerPage = charsPerLine * linesPerPage
    var page = self.state.page
    var start = page * charsPerPage
    var pageContent = content.substring(start, start + charsPerPage)

    // 页码 / 字号 / 字数
    createWidget(widget.TEXT, {
      x: px(130), y: px(28), w: px(220), h: px(20),
      text_size: px(12), color: th.textSecondary,
      align_h: align.CENTER_H, align_v: align.CENTER_V,
      text: (page + 1) + '/' + self.state.totalPages + '  字体:' + fontSize + '  ' + content.length + '字'
    })

    // 内容（缩窄并下移，避开圆顶最窄处）
    createWidget(widget.TEXT, {
      x: px(110), y: px(70), w: px(260), h: px(280),
      text_size: fontSize, color: th.text,
      align_h: align.LEFT, align_v: align.TOP,
      text_style: text_style.WRAP, text: pageContent
    })

    // 底部按钮：返回 / 上页 / 下页 / 字- / 字+
    var btnY = 380, btnW = 52, btnGap = 4
    var btnSx = px(240) - (5 * btnW + 4 * btnGap) / 2
    pressBtn({ x: btnSx, y: btnY, w: btnW, h: 30, radius: 8, text: '返回', textSize: 13, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })
    pressBtn({ x: btnSx + (btnW + btnGap), y: btnY, w: btnW, h: 30, radius: 8, text: '上页', textSize: 13, kind: 'neutral', onClick: function() {
      if (self.state.page > 0) { self.state.page--; replace({ url: 'page/reader', params: JSON.stringify({ id: self.state.noteId, page: self.state.page, fontSizeIdx: self.state.fontSizeIdx }), anim: false }) }
    } })
    pressBtn({ x: btnSx + 2 * (btnW + btnGap), y: btnY, w: btnW, h: 30, radius: 8, text: '下页', textSize: 13, kind: 'neutral', onClick: function() {
      if (self.state.page < self.state.totalPages - 1) { self.state.page++; replace({ url: 'page/reader', params: JSON.stringify({ id: self.state.noteId, page: self.state.page, fontSizeIdx: self.state.fontSizeIdx }), anim: false }) }
    } })
    pressBtn({ x: btnSx + 3 * (btnW + btnGap), y: btnY, w: btnW, h: 30, radius: 8, text: '字-', textSize: 13, kind: 'neutral', onClick: function() {
      if (self.state.fontSizeIdx > 0) {
        self.state.fontSizeIdx--
        saveReaderSettings({ fontSizeIdx: self.state.fontSizeIdx })
        self._calcPages()
        if (self.state.page >= self.state.totalPages) self.state.page = self.state.totalPages - 1
        replace({ url: 'page/reader', params: JSON.stringify({ id: self.state.noteId, page: self.state.page, fontSizeIdx: self.state.fontSizeIdx }), anim: false })
      }
    } })
    pressBtn({ x: btnSx + 4 * (btnW + btnGap), y: btnY, w: btnW, h: 30, radius: 8, text: '字+', textSize: 13, kind: 'neutral', onClick: function() {
      if (self.state.fontSizeIdx < FONT_SIZES.length - 1) {
        self.state.fontSizeIdx++
        saveReaderSettings({ fontSizeIdx: self.state.fontSizeIdx })
        self._calcPages()
        replace({ url: 'page/reader', params: JSON.stringify({ id: self.state.noteId, page: self.state.page, fontSizeIdx: self.state.fontSizeIdx }), anim: false })
      }
    } })

    // 导航输入：表冠（GTR4/Balance）或方向键（TREX 系列）或上下滑触控统一翻页
    self._navCleanup = onNavCrownOrKey({
      enableGesture: true,
      onUp: function() {
        if (page > 0) { self.state.page--; replace({ url: 'page/reader', params: JSON.stringify({ id: self.state.noteId, page: self.state.page, fontSizeIdx: self.state.fontSizeIdx }), anim: false }) }
      },
      onDown: function() {
        if (page < self.state.totalPages - 1) { self.state.page++; replace({ url: 'page/reader', params: JSON.stringify({ id: self.state.noteId, page: self.state.page, fontSizeIdx: self.state.fontSizeIdx }), anim: false }) }
      }
    })
  },

  onDestroy() { try { if (this._navCleanup) this._navCleanup() } catch (e) {} }
})
