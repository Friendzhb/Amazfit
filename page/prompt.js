import { createWidget, widget, align, text_style, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { replace, back } from '@zos/router'
import { offGesture, onGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { getCharsByPinyin, composeCandidates, splitSyllables } from '../utils/pinyin'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import {
  theme,
  engineKind,
  engineLabel,
  pressBtn,
  onNavCrownOrKey,
  beginScrollZone,
  setScrollItemKey,
  endScrollZone
} from '../utils/ui'

var PREVIEW_ROWS = 3
var MAX_VISUAL_WIDTH = 30
var ENGINE_CYCLE = ['codex', 'claude', 'antigravity']

Page({
  state: {
    sessionId: '',
    engine: 'codex',
    macroMode: false,
    content: '',
    pinyin: '',
    cursor: 0,
    candidates: [],
    candidatePage: 0,
    textPage: 0,
    chineseMode: true,
    keyPage: 0
  },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      if (p.sessionId) this.state.sessionId = p.sessionId
      if (p.engine === 'codex' || p.engine === 'claude' || p.engine === 'antigravity') this.state.engine = p.engine
      if (p.macroMode !== undefined) this.state.macroMode = !!p.macroMode
      if (p.content !== undefined) this.state.content = p.content
      if (p.pinyin !== undefined) this.state.pinyin = p.pinyin || ''
      if (p.cursor !== undefined) {
        var pc = parseInt(p.cursor)
        if (!isNaN(pc)) this.state.cursor = pc
      } else {
        this.state.cursor = this.state.content.length
      }
      if (p.candidatePage !== undefined) this.state.candidatePage = parseInt(p.candidatePage) || 0
      if (p.textPage !== undefined) this.state.textPage = parseInt(p.textPage) || 0
      if (p.keyPage !== undefined) this.state.keyPage = parseInt(p.keyPage) || 0
      if (p.chineseMode !== undefined) this.state.chineseMode = !!p.chineseMode
    }
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    // 顶部目标引擎切换胶囊（y=32..58, x=148..332, 圆角 13，圆心距 <= 223.4px）
    var targetLabel = (self.state.macroMode ? '新宏·' : (self.state.sessionId ? '追加·' : '发往·')) + engineLabel(self.state.engine)
    pressBtn({
      x: 148,
      y: 32,
      w: 184,
      h: 26,
      radius: 13,
      text: self.state.sessionId ? targetLabel : targetLabel + ' ↻',
      textSize: 12,
      kind: engineKind(self.state.engine),
      onClick: function() {
        if (self.state.sessionId) return
        var curIdx = ENGINE_CYCLE.indexOf(self.state.engine)
        var nextEng = ENGINE_CYCLE[(curIdx + 1) % ENGINE_CYCLE.length]
        self.state.engine = nextEng
        self._relaunch('silent')
      }
    })

    // 拼音分词预览行
    self.pinyinText = createWidget(widget.TEXT, {
      x: px(118),
      y: px(58),
      w: px(244),
      h: px(18),
      text_size: px(13),
      color: th.accent,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: ''
    })

    // 候选词区（y=78..112, x=88..392, 四角圆心距 <= 218px）
    var candY = 78
    self.candidateBtns = []
    pressBtn({
      x: 88,
      y: candY,
      w: 34,
      h: 34,
      radius: 11,
      text: '‹',
      textSize: 19,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() { self._changeCandidatePage(-1) }
    })

    for (var i = 0; i < 4; i++) {
      var cx = 126 + i * 58
      self.candidateBtns[i] = createWidget(widget.BUTTON, {
        x: px(cx),
        y: px(candY),
        w: px(54),
        h: px(34),
        radius: px(10),
        text: '',
        text_size: px(16),
        color: th.text,
        press_color: th.surfaceAlt,
        normal_color: th.bg,
        click_func: (function(idx) {
          return function() { self._selectCandidate(idx) }
        })(i)
      })
    }

    pressBtn({
      x: 358,
      y: candY,
      w: 34,
      h: 34,
      radius: 11,
      text: '›',
      textSize: 19,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() { self._changeCandidatePage(1) }
    })

    // 中上段加宽指令编辑舱（x=62..418, radius=18）
    createWidget(widget.FILL_RECT, {
      x: px(62),
      y: px(116),
      w: px(356),
      h: px(90),
      radius: px(18),
      color: th.surface
    })
    self.textDisplay = createWidget(widget.TEXT, {
      x: px(76),
      y: px(123),
      w: px(328),
      h: px(76),
      text_size: px(16),
      color: th.text,
      align_h: align.LEFT,
      align_v: align.TOP,
      text_style: text_style.NONE,
      text: self._getDisplayText()
    })

    // 贴合圆屏弦宽的 QWERTY / 数字符号双页键盘（赤道行 10 键舒展，下移逐行加宽键帽并自然收窄总宽）
    var kbdY = 212, rowGap = 35
    var rowSpecs = [
      { keyW: 40, gap: 3, radius: 8 },
      { keyW: 41, gap: 3, radius: 8 },
      { keyW: 44, gap: 4, radius: 9 }
    ]
    var keyPages = [
      [
        ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
        ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
        ['z', 'x', 'c', 'v', 'b', 'n', 'm']
      ],
      [
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
        ['/', '-', '_', '.', ':', '@', '#', '*', '='],
        ['!', '?', ',', ';', '+', '&', '"']
      ]
    ]
    var curKeys = keyPages[self.state.keyPage] || keyPages[0]
    beginScrollZone({ top: 208, bottom: 315 })
    setScrollItemKey('kbd_page_' + self.state.keyPage)
    for (var ri = 0; ri < curKeys.length; ri++) {
      var row = curKeys[ri]
      var spec = rowSpecs[ri] || rowSpecs[0]
      var rowY = kbdY + ri * rowGap
      var rw = row.length * spec.keyW + (row.length - 1) * spec.gap
      var sx = Math.round(240 - rw / 2)
      for (var ci = 0; ci < row.length; ci++) {
        ;(function(keyChar, xPos, kw, kr) {
          pressBtn({
            x: xPos,
            y: rowY,
            w: kw,
            h: 31,
            radius: kr,
            text: keyChar,
            textSize: 16,
            kind: 'neutral',
            color: th.keyboardKeyText,
            onClick: function() { self._onKey(keyChar) }
          })
        })(row[ci], sx + ci * (spec.keyW + spec.gap), spec.keyW, spec.radius)
      }
    }
    endScrollZone()

    // 功能键行：随 y=318 圆弦收缩至 x=74..406
    var row4Y = kbdY + 3 * rowGap + 1
    var row4 = [
      { label: 'Del', w: 52, onClick: function() { self._onBackspace() } },
      { label: '←', w: 42, onClick: function() { self._moveCursor(-1) } },
      {
        label: '空格',
        w: 128,
        onClick: function() {
          if (self.state.chineseMode && self.state.pinyin) self._selectCandidate(0)
          else self._insertChar(' ')
        }
      },
      { label: '→', w: 42, onClick: function() { self._moveCursor(1) } },
      { label: '取消', w: 52, onClick: function() { back() } }
    ]
    var r4Gap = 4
    var totalR4W = 52 + 42 + 128 + 42 + 52 + 4 * r4Gap
    var r4X = 240 - totalR4W / 2
    for (var ki = 0; ki < row4.length; ki++) {
      ;(function(btnItem, bx) {
        pressBtn({
          x: bx,
          y: row4Y,
          w: btnItem.w,
          h: 28,
          radius: 10,
          text: btnItem.label,
          textSize: 13,
          kind: 'neutral',
          color: th.textSecondary,
          onClick: btnItem.onClick
        })
      })(row4[ki], r4X)
      r4X += row4[ki].w + r4Gap
    }

    // 6 点钟圆弧微笑提交底栏（两侧上扬 y=354，主按钮落于圆底 y=362）
    pressBtn({
      x: 108,
      y: 354,
      w: 56,
      h: 34,
      radius: 17,
      text: self.state.keyPage ? 'ABC' : '123',
      textSize: 13,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() {
        var toSymbol = self.state.keyPage === 0
        self.state.keyPage = toSymbol ? 1 : 0
        self._relaunch(toSymbol ? 'slide-left' : 'slide-right')
      }
    })

    pressBtn({
      x: 170,
      y: 362,
      w: 140,
      h: 38,
      radius: 19,
      text: self.state.macroMode ? '保存宏' : '发送指令',
      textSize: 15,
      kind: 'accent',
      onClick: function() { self._submit() }
    })

    self.langBtn = pressBtn({
      x: 316,
      y: 354,
      w: 56,
      h: 34,
      radius: 17,
      text: self.state.chineseMode ? '中' : 'EN',
      textSize: 13,
      kind: self.state.chineseMode ? 'antigravity' : 'neutral',
      onClick: function() {
        self.state.chineseMode = !self.state.chineseMode
        self.state.pinyin = ''
        self.state.candidatePage = 0
        self._relaunch('silent')
      }
    })

    self._updateCandidates()
    self._cursorOn = true
    self._blinkTimer = setInterval(function() {
      self._cursorOn = !self._cursorOn
      self._refreshDisplay()
    }, 520)

    try {
      offGesture()
      onGesture({
        callback: function(e) {
          if (e === GESTURE_LEFT && self.state.keyPage === 0) {
            self.state.keyPage = 1
            self._relaunch('slide-left')
            return true
          }
          if (e === GESTURE_RIGHT && self.state.keyPage === 1) {
            self.state.keyPage = 0
            self._relaunch('slide-right')
            return true
          }
          if (e === GESTURE_UP || e === GESTURE_DOWN) {
            self._onCrownNav(e === GESTURE_UP ? -1 : 1)
            return true
          }
          return false
        }
      })
    } catch (e) {}

    self._navCleanup = onNavCrownOrKey({
      onUp: function() { self._onCrownNav(-1) },
      onDown: function() { self._onCrownNav(1) }
    })
  },

  _measureChar(ch) {
    if (!ch) return 0
    return ch.charCodeAt(0) <= 127 ? 1 : 2
  },

  _layoutContent(text) {
    var lines = ['']
    var cursorLine = 0, cursorCol = 0, vw = 0
    for (var i = 0; i < text.length; i++) {
      var ch = text[i]
      if (ch === '\n') {
        lines.push('')
        cursorLine = lines.length - 1
        cursorCol = 0
        vw = 0
        continue
      }
      var w = this._measureChar(ch)
      if (vw + w > MAX_VISUAL_WIDTH) {
        lines.push('')
        cursorLine = lines.length - 1
        cursorCol = 0
        vw = 0
      }
      lines[lines.length - 1] += ch
      cursorLine = lines.length - 1
      cursorCol = lines[lines.length - 1].length
      vw += w
    }
    return { lines: lines, cursorLine: cursorLine, cursorCol: cursorCol }
  },

  _getDisplayText() {
    var c = this.state.content
    var cur = Math.max(0, Math.min(c.length, this.state.cursor))
    var full = this._layoutContent(c)
    var prefix = this._layoutContent(c.substring(0, cur))
    var totalPages = Math.max(1, Math.ceil(full.lines.length / PREVIEW_ROWS))
    if (this.state.textPage >= totalPages) this.state.textPage = totalPages - 1
    var startLine = this.state.textPage * PREVIEW_ROWS
    var pageLines = full.lines.slice(startLine, startLine + PREVIEW_ROWS)
    while (pageLines.length < PREVIEW_ROWS) pageLines.push('')
    var localLine = Math.max(0, Math.min(PREVIEW_ROWS - 1, prefix.cursorLine - startLine))
    var localCol = Math.max(0, Math.min(pageLines[localLine].length, prefix.cursorCol))
    var out = ''
    for (var i = 0; i < PREVIEW_ROWS; i++) {
      var ln = pageLines[i]
      if (i === localLine) {
        out += ln.substring(0, localCol) + (this._cursorOn === false ? ' ' : '|') + ln.substring(localCol)
      } else {
        out += ln
      }
      if (i < PREVIEW_ROWS - 1) out += '\n'
    }
    return out
  },

  _refreshDisplay() {
    if (this.textDisplay) {
      this.textDisplay.setProperty(prop.TEXT, this._getDisplayText())
    }
  },

  _insertChar(ch) {
    var c = this.state.content
    var cur = this.state.cursor
    this.state.content = c.substring(0, cur) + ch + c.substring(cur)
    this.state.cursor = cur + ch.length
    var cursorLine = this._layoutContent(this.state.content.substring(0, this.state.cursor)).cursorLine
    this.state.textPage = Math.floor(cursorLine / PREVIEW_ROWS)
    this._refreshDisplay()
  },

  _moveCursor(d) {
    this.state.cursor = Math.max(0, Math.min(this.state.content.length, this.state.cursor + d))
    this._refreshDisplay()
  },

  _onKey(k) {
    if (this.state.chineseMode && this.state.keyPage === 0) {
      this.state.pinyin += k
      this.state.candidatePage = 0
      this._updateCandidates()
    } else {
      this._insertChar(k)
    }
  },

  _onBackspace() {
    if (this.state.pinyin.length > 0) {
      this.state.pinyin = this.state.pinyin.slice(0, -1)
      this.state.candidatePage = 0
      this._updateCandidates()
    } else if (this.state.cursor > 0) {
      var c = this.state.content
      var cur = this.state.cursor
      this.state.content = c.substring(0, cur - 1) + c.substring(cur)
      this.state.cursor = cur - 1
      this._refreshDisplay()
    }
  },

  _getCandidates() {
    var py = (this.state.pinyin || '').toLowerCase()
    if (!py) return []
    var cands = []
    var composed = composeCandidates(py)
    var firstSyl = splitSyllables(py)[0] || ''
    var firstChars = firstSyl ? getCharsByPinyin(firstSyl) : []
    var wholeChars = getCharsByPinyin(py)
    if (composed.length) {
      cands = cands.concat(composed)
      for (var i = 0; i < firstChars.length && cands.length < 12; i++) cands.push(firstChars[i])
    } else if (wholeChars.length) {
      cands = wholeChars
    } else if (firstChars.length) {
      cands = firstChars
    }
    return cands
  },

  _updateCandidates() {
    var all = this._getCandidates()
    this.state.candidates = all
    var maxPage = Math.max(0, Math.ceil(all.length / 4) - 1)
    if (this.state.candidatePage > maxPage) this.state.candidatePage = maxPage
    var start = this.state.candidatePage * 4
    for (var i = 0; i < 4; i++) {
      var idx = start + i
      try {
        this.candidateBtns[i].setProperty(prop.TEXT, idx < all.length ? all[idx] : '')
      } catch (e) {}
    }
    if (this.pinyinText) {
      var segs = splitSyllables((this.state.pinyin || '').toLowerCase()).join(' ')
      var pageHint = all.length > 4 ? ' ' + (this.state.candidatePage + 1) + '/' + (maxPage + 1) : ''
      try { this.pinyinText.setProperty(prop.TEXT, segs + pageHint) } catch (e) {}
    }
  },

  _changeCandidatePage(dir) {
    var maxPage = Math.max(0, Math.ceil(this.state.candidates.length / 4) - 1)
    this.state.candidatePage = Math.max(0, Math.min(maxPage, this.state.candidatePage + dir))
    this._updateCandidates()
  },

  _selectCandidate(idx) {
    var actual = this.state.candidatePage * 4 + idx
    if (actual < this.state.candidates.length) {
      this._insertChar(this.state.candidates[actual])
      this.state.pinyin = ''
      this.state.candidatePage = 0
      this._updateCandidates()
    }
  },

  _onCrownNav(dir) {
    if (this.state.pinyin && this.state.candidates.length > 4) {
      this._changeCandidatePage(dir)
    } else {
      this._moveCursor(dir > 0 ? 1 : -1)
    }
  },

  _relaunch(motionKind) {
    replace({
      url: 'page/prompt',
      params: JSON.stringify({
        sessionId: this.state.sessionId,
        engine: this.state.engine,
        macroMode: this.state.macroMode,
        content: this.state.content,
        pinyin: this.state.pinyin,
        cursor: this.state.cursor,
        candidatePage: this.state.candidatePage,
        textPage: this.state.textPage,
        keyPage: this.state.keyPage,
        chineseMode: this.state.chineseMode
      }),
      anim: false,
      motion: motionKind || 'silent'
    })
  },

  _submit() {
    var text = this.state.content.trim()
    if (!text) {
      if (this.pinyinText) {
        try { this.pinyinText.setProperty(prop.TEXT, '请先输入指令内容') } catch (e) {}
      }
      return
    }
    if (this.state.macroMode) {
      var shortLabel = text.length > 8 ? text.substring(0, 8) : text
      bridge.addMacro(this.state.engine, shortLabel, text)
      back({ motion: 'approve-pass' })
      return
    }
    bridge.dispatchPrompt(this.state.engine, text, this.state.sessionId)
    back({ motion: 'approve-pass' })
  },

  onDestroy() {
    if (this._blinkTimer) {
      clearInterval(this._blinkTimer)
      this._blinkTimer = null
    }
    try { if (this._navCleanup) this._navCleanup() } catch (e) {}
    try { offGesture() } catch (e) {}
  }
})
