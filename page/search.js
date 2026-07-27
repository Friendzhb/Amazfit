import { createWidget, widget, align, prop } from '@zos/ui'
import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { push, back } from '@zos/router'
import { storage } from '../utils/storage'
import { keepAwake } from '../utils/display'
import { theme, titleBar, catDot, pressBtn, truncate } from '../utils/ui'

Page({
  state: { query: '', results: [], resultPage: 0 },

  build() {
    var self = this
    var th = theme()
    keepAwake()

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    titleBar('搜索便签')

    // 搜索框
    createWidget(widget.FILL_RECT, { x: px(100), y: px(52), w: px(280), h: px(36), radius: px(18), color: th.surface })
    self.searchInput = createWidget(widget.TEXT, { x: px(110), y: px(54), w: px(220), h: px(32), text_size: px(16), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: self.state.query || '输入关键词...' })
    pressBtn({ x: 340, y: 54, w: 36, h: 32, radius: 6, text: '×', textSize: 16, kind: 'neutral', color: th.textSecondary, onClick: function() {
      self.state.query = ''; self.state.results = []; self.state.resultPage = 0
      try { self.searchInput.setProperty(prop.TEXT, '输入关键词...') } catch (e) {}
      self._clearResults()
    } })

    // 键盘（3 行字母）
    var keyW = px(36), keyH = px(30), gap = px(2), startY = px(100), rowGap = px(34)
    var rows = [['q','w','e','r','t','y','u','i','o','p'],['a','s','d','f','g','h','j','k','l'],['z','x','c','v','b','n','m']]
    for (var ri = 0; ri < rows.length; ri++) {
      var row = rows[ri], rowY = startY + ri * rowGap, rw = row.length * keyW + (row.length - 1) * gap, sx = px(240) - rw / 2
      for (var ci = 0; ci < row.length; ci++) {
        var k = row[ci], bx = sx + ci * (keyW + gap)
        createWidget(widget.BUTTON, { x: bx, y: rowY, w: keyW, h: keyH, radius: px(6), text: k, text_size: px(16), color: th.keyboardKeyText, press_color: th.accent, normal_color: th.keyboardKey, click_func: (function(key) { return function() { self.state.query += key; try { self.searchInput.setProperty(prop.TEXT, self.state.query) } catch (e) {} } })(k) })
      }
    }

    var btmY = startY + 3 * rowGap + px(4)
    pressBtn({ x: 50, y: btmY, w: 55, h: 32, radius: 6, text: 'Del', textSize: 13, kind: 'neutral', color: th.textSecondary, onClick: function() { if (self.state.query.length > 0) { self.state.query = self.state.query.slice(0, -1); try { self.searchInput.setProperty(prop.TEXT, self.state.query || '输入关键词...') } catch (e) {} } } })
    pressBtn({ x: 115, y: btmY, w: 100, h: 32, radius: 6, text: '搜索', textSize: 14, kind: 'accent', onClick: function() { self._doSearch() } })
    pressBtn({ x: 225, y: btmY, w: 55, h: 32, radius: 6, text: '空格', textSize: 12, kind: 'neutral', color: th.textSecondary, onClick: function() { self.state.query += ' '; try { self.searchInput.setProperty(prop.TEXT, self.state.query) } catch (e) {} } })
    pressBtn({ x: 290, y: btmY, w: 55, h: 32, radius: 6, text: '返回', textSize: 12, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })

    self.resultWidgets = []
  },

  _doSearch() {
    var q = this.state.query.trim().toLowerCase()
    if (!q) return
    var notes = storage.getNotes(), results = []
    for (var i = 0; i < notes.length; i++) {
      var n = notes[i], c = (n.content || '').toLowerCase(), t = (n.title || '').toLowerCase()
      if (c.indexOf(q) !== -1 || t.indexOf(q) !== -1) results.push(n)
    }
    this.state.results = results
    this.state.resultPage = 0
    this._renderResults()
  },

  _clearResults() {
    for (var i = 0; i < this.resultWidgets.length; i++) try { hmUI.deleteWidget(this.resultWidgets[i]) } catch (e) {}
    this.resultWidgets = []
  },

  _renderResults() {
    var self = this, th = theme()
    self._clearResults()

    var results = self.state.results
    var page = self.state.resultPage
    var perPage = 4
    var totalPages = Math.ceil(results.length / perPage) || 1
    var start = page * perPage

    for (var i = 0; i < perPage; i++) {
      var idx = start + i
      var n = results[idx]
      if (!n) break
      var ry = px(244) + i * px(40)
      var title = n.title || storage.deriveTitle(n.content || '')
      var preview = (n.content || '').replace(/\s+/g, ' ').trim()
      if (preview.length > 16) preview = preview.substring(0, 16) + '…'
      var line = truncate(title, 8) + '：' + preview

      // z-order 修复 v2：BUTTON 自带 line 文字承担显示+点击（废除 TEXT+ghost 叠层）
      var rowDot = catDot(n.category, 84, ry + 13, 10)
      var rowBtn = pressBtn({ x: 100, y: ry, w: 280, h: 36, radius: 6, text: line, textSize: 13, color: th.text, kind: 'ghost', align_h: align.LEFT, align_v: align.CENTER_V, onClick: (function(note) { return function() { push({ url: 'page/detail', params: JSON.stringify({ id: note.id }), anim: true }) } })(n) })
      self.resultWidgets.push(rowDot, rowBtn)
    }

    if (results.length > perPage) {
      // 翻页提示：BUTTON 自带文字承担显示（废除 TEXT+ghost 叠层）
      var pageTouch = pressBtn({ x: 180, y: 408, w: 120, h: 20, radius: 4, text: (page + 1) + '/' + totalPages + '  共' + results.length + '条', textSize: 13, color: th.textSecondary, kind: 'ghost', onClick: function() {
        self.state.resultPage = (self.state.resultPage + 1) >= totalPages ? 0 : self.state.resultPage + 1
        self._renderResults()
      } })
      self.resultWidgets.push(pageTouch)
    } else if (results.length > 0) {
      var countText = createWidget(widget.TEXT, { x: px(180), y: px(408), w: px(120), h: px(20), text_size: px(13), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '共' + results.length + '条' })
      self.resultWidgets.push(countText)
    } else if (this.state.query.length > 0) {
      var noResult = createWidget(widget.TEXT, { x: px(140), y: px(300), w: px(200), h: px(40), text_size: px(14), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '未找到匹配便签' })
      self.resultWidgets.push(noResult)
    }
  },

  onDestroy() {}
})
