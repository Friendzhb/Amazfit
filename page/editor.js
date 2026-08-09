import { createWidget, widget, align, text_style, prop } from '@zos/ui';
import { px } from '@zos/utils';
import { replace, back } from '@zos/router';
import { offGesture, onGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction';
import { localStorage } from '@zos/storage';
import { PINYIN_DICT, getCharsByPinyin, getPhraseByPinyin, composeCandidates, splitSyllables } from '../utils/pinyin';
import { storage } from '../utils/storage';
import { THEMES } from '../utils/constants';
import { keepAwake } from '../utils/display';
import { categoryPicker, truncate, onNavCrownOrKey } from '../utils/ui';

var PREVIEW_ROWS = 4;
var MAX_VISUAL_WIDTH = 32;
Page({
  state: {
    mode: "new",
    noteId: "",
    title: "",
    content: "",
    pinyin: "",
    cursor: 0,
    candidates: [],
    candidatePage: 0,
    textPage: 0,
    chineseMode: true,
    draftTimer: null,
    draftPending: false,
    keyPage: 0,
    renameOnly: false,
    category: "\u9ED8\u8BA4",
    pickingCategory: false,
    catMode: false,
    catRename: false,
    catFrom: ""
  },
  onInit(params) {
    this.state.cursor = this.state.content.length;
    if (params) {
      var p = typeof params === "string" ? JSON.parse(params) : params;
      this.state.mode = p.mode || "new";
      this.state.noteId = p.noteId || "";
      if (p.title !== void 0) this.state.title = p.title;
      this.state.renameOnly = !!p.renameOnly;
      if (p.content !== void 0) this.state.content = p.content;
      if (p.pinyin !== void 0) this.state.pinyin = p.pinyin || "";
      if (p.cursor !== void 0) {
        var parsedCursor = parseInt(p.cursor);
        if (!isNaN(parsedCursor)) this.state.cursor = parsedCursor;
      }
      if (p.textPage !== void 0) {
        var parsedTextPage = parseInt(p.textPage);
        if (!isNaN(parsedTextPage) && parsedTextPage >= 0) this.state.textPage = parsedTextPage;
      }
      if (p.candidatePage !== void 0) {
        var parsedCandidatePage = parseInt(p.candidatePage);
        if (!isNaN(parsedCandidatePage) && parsedCandidatePage >= 0) this.state.candidatePage = parsedCandidatePage;
      }
      var parsedKeyPage = parseInt(p.keyPage);
      this.state.keyPage = !isNaN(parsedKeyPage) && parsedKeyPage >= 0 ? parsedKeyPage : 0;
      if (p.chineseMode !== void 0) this.state.chineseMode = !!p.chineseMode;
      if (p.category) this.state.category = p.category;
      if (p.pickingCategory) this.state.pickingCategory = !!p.pickingCategory;
      if (p.catMode) this.state.catMode = !!p.catMode;
      if (p.catRename) this.state.catRename = !!p.catRename;
      if (p.catFrom) this.state.catFrom = p.catFrom;
    }
    if (this.state.renameOnly) {
      this.state.content = this.state.title || "";
      this.state.title = "";
      this.state.chineseMode = true;
      this.state.cursor = this.state.content.length;
    }
    if (this.state.mode === "new" && !this.state.catMode && !this.state.renameOnly) {
      try {
        var raw = localStorage.getItem("rn_draft");
        var draft = raw ? JSON.parse(raw) : null;
        var explicitContent = params && (typeof params === "string" ? JSON.parse(params) : params).content !== void 0;
        if (draft && draft.mode === "new" && !explicitContent && draft.ts && Date.now() - draft.ts <= 24 * 60 * 60 * 1e3 && (draft.content || draft.title)) {
          this.state.draftPending = true;
          this.state.draftData = draft;
        }
      } catch (e) {
      }
    }
    if (this.state.mode === "edit" && this.state.noteId) {
      var ex = storage.getNoteById(this.state.noteId);
      if (ex && ex.category) this.state.category = ex.category;
    }
  },
  build() {
    var self = this;
    var th = THEMES[storage.getTheme() || "dark"];
    keepAwake();
    createWidget(widget.FILL_RECT, {
      x: 0,
      y: 0,
      w: px(480),
      h: px(480),
      color: th.bg
    });
    if (self.state.draftTimer) clearInterval(self.state.draftTimer);
    if (self.state.mode === "new" && !self.state.catMode) {
      self.state.draftTimer = setInterval(function() {
        if (self.state.content.length > 0 || self.state.title.length > 0) {
          try {
            localStorage.setItem("rn_draft", JSON.stringify({
              mode: self.state.mode,
              noteId: self.state.noteId,
              title: self.state.title,
              content: self.state.content,
              pinyin: self.state.pinyin,
              cursor: self.state.cursor,
              category: self.state.category,
              ts: Date.now()
            }));
          } catch (e) {
          }
        }
      }, 1e4);
    }
    if (self.state.draftPending) {
      createWidget(widget.TEXT, { x: px(55), y: px(145), w: px(370), h: px(56), text: '发现未完成草稿，是否恢复？', text_size: px(18), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V });
      createWidget(widget.BUTTON, { x: px(105), y: px(240), w: px(120), h: px(36), radius: px(8), text: '恢复草稿', text_size: px(14), color: th.text, normal_color: th.accent, press_color: th.accentPress, click_func: function() { self._restoreDraft() } });
      createWidget(widget.BUTTON, { x: px(255), y: px(240), w: px(120), h: px(36), radius: px(8), text: '放弃草稿', text_size: px(14), color: th.text, normal_color: th.keyboardKey, press_color: th.accent, click_func: function() { self._discardDraft() } });
      return;
    }

    if (self.state.pickingCategory) {
      if (self.state.draftTimer) {
        clearInterval(self.state.draftTimer);
        self.state.draftTimer = null;
      }
      categoryPicker({
        current: self.state.category,
        onPick: function(cat) {
          self.state.category = cat;
          self.state.pickingCategory = false;
          self._relaunchEditor();
        },
        onCancel: function() {
          self.state.pickingCategory = false;
          self._relaunchEditor();
        }
      });
      return;
    }
    if (self.state.catMode) {
      self.titleDisplay = createWidget(widget.TEXT, {
        x: px(100),
        y: px(12),
        w: px(280),
        h: px(22),
        text_size: px(14),
        color: th.accent,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: self.state.catRename ? "\u91CD\u547D\u540D\u5206\u7C7B\uFF08\u8F93\u5165\u5373\u5E94\u7528\uFF09" : "\u65B0\u5EFA\u5206\u7C7B\uFF08\u8F93\u5165\u5373\u5E94\u7528\uFF09"
      });
    } else if (self.state.renameOnly) {
      self.titleDisplay = createWidget(widget.TEXT, {
        x: px(100),
        y: px(12),
        w: px(280),
        h: px(22),
        text_size: px(14),
        color: 16758605,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: "\u7F16\u8F91\u6807\u9898\uFF08\u8F93\u5165\u5373\u66FF\u6362\uFF09"
      });
    } else if (self.state.mode === "new") {
      self.titleDisplay = createWidget(widget.BUTTON, {
        x: px(100),
        y: px(10),
        w: px(280),
        h: px(26),
        radius: px(8),
        text: "\u5206\u7C7B \xB7 " + self.state.category,
        text_size: px(14),
        color: th.accent,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        press_color: th.accentPress,
        normal_color: th.keyboardKey,
        click_func: function() {
          self._openCategoryPicker();
        }
      });
    } else {
      self.titleDisplay = createWidget(widget.TEXT, {
        x: px(100),
        y: px(12),
        w: px(280),
        h: px(22),
        text_size: px(14),
        color: th.textSecondary,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: truncate(self.state.title || "\u672A\u547D\u540D\u4FBF\u7B7E", 14)
      });
    }
    self.pinyinText = createWidget(widget.TEXT, {
      x: px(100),
      y: px(44),
      w: px(280),
      h: px(20),
      text_size: px(15),
      color: th.accent,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: ""
    });
    var candidateBg = th.bg;
    var candY = 66;
    self.candidateTexts = []
    createWidget(widget.BUTTON, { x: px(52), y: candY, w: px(44), h: px(46), radius: px(8), text: '‹', text_size: px(26), color: th.textSecondary, press_color: th.accent, normal_color: th.keyboardKey, click_func: function() { self._changeCandidatePage(-1) } })
    for (var i = 0; i < 4; i++) {
      var candW = px(72), candStep = px(76), candStart = px(104)
      var cx = candStart + i * candStep
      self.candidateTexts[i] = createWidget(widget.BUTTON, {
        x: cx,
        y: candY,
        w: candW,
        h: px(46),
        radius: px(8),
        text: "",
        text_size: px(18),
        color: th.text,
        press_color: candidateBg,
        normal_color: candidateBg,
        click_func: /* @__PURE__ */ (function(idx) {
          return function() {
            self._selectCandidate(idx);
          };
        })(i)
      });
    }
    createWidget(widget.BUTTON, { x: px(396), y: candY, w: px(44), h: px(46), radius: px(8), text: '›', text_size: px(26), color: th.textSecondary, press_color: th.accent, normal_color: th.keyboardKey, click_func: function() { self._changeCandidatePage(1) } })
    self.textDisplay = createWidget(widget.TEXT, {
      x: px(80),
      y: px(116),
      w: px(320),
      h: px(104),
      text_size: px(18),
      color: th.text,
      align_h: align.LEFT,
      align_v: align.TOP,
      text_style: text_style.NONE,
      text: self._getDisplayText()
    });
    var keyKb = th.keyboardKey, keyKbText = th.keyboardKeyText;
    var keyW = px(40), keyH = px(32), gap = px(3), kbdY = px(228), rowGap = px(36);
    var keyPages = [[["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"], ["a", "s", "d", "f", "g", "h", "j", "k", "l"], ["z", "x", "c", "v", "b", "n", "m"]], [["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"], ["@", "#", "$", "%", "&", "*", "-", "+", "="], ["!", "?", ",", ".", ";", ":", "'"]]];
    var curKeys = keyPages[self.state.keyPage] || keyPages[0];
    for (var ri = 0; ri < curKeys.length; ri++) {
      var row = curKeys[ri], rowY = kbdY + ri * rowGap;
      var rw = row.length * keyW + (row.length - 1) * gap;
      var sx = px(240) - rw / 2;
      for (var ci = 0; ci < row.length; ci++) {
        createWidget(widget.BUTTON, {
          x: sx + ci * (keyW + gap),
          y: rowY,
          w: keyW,
          h: keyH,
          radius: px(6),
          text: row[ci],
          text_size: px(16),
          color: keyKbText,
          press_color: th.accent,
          normal_color: keyKb,
          click_func: /* @__PURE__ */ (function(key) {
            return function() {
              self._onKey(key);
            };
          })(row[ci])
        });
      }
    }
    var row4Y = kbdY + 3 * rowGap + px(2);
    var r4h = px(28);
    var row4 = [{
      label: "Del",
      w: 50,
      onClick: function() {
        self._onBackspace();
      }
    }, {
      label: "\u2190",
      w: 50,
      onClick: function() {
        self._moveCursor(-1);
      }
    }, {
      label: "\u7A7A\u683C",
      w: 150,
      space: true,
      onClick: function() {
        if (self.state.chineseMode && self.state.pinyin) self._selectCandidate(0);
        else self._insertChar(" ");
      }
    }, {
      label: "\u2192",
      w: 50,
      onClick: function() {
        self._moveCursor(1);
      }
    }, {
      label: "\u6362\u884C",
      w: 50,
      onClick: function() {
        self._insertChar("\n");
      }
    }];
    var r4Gap = 4, r4X = 240 - (44 * 4 + 132 + r4Gap * 4) / 2;
    for (var ki = 0; ki < row4.length; ki++) {
      (function(item, x) {
        var isSpace = !!item.space;
        createWidget(widget.BUTTON, {
          x: px(x),
          y: row4Y,
          w: px(item.w),
          h: r4h,
          radius: px(6),
          text: item.label,
          text_size: px(isSpace ? 13 : 14),
          color: isSpace ? 13421772 : th.textSecondary,
          press_color: th.accent,
          normal_color: isSpace ? 4210752 : th.keyboardKey,
          click_func: item.onClick
        });
      })(row4[ki], r4X);
      r4X += row4[ki].w + r4Gap;
    }
    var doneY = row4Y + r4h + px(8);
    createWidget(widget.BUTTON, {
      x: px(76),
      y: doneY,
      w: px(76),
      h: px(32),
      radius: px(8),
      text: self.state.keyPage ? "ABC" : "123",
      text_size: px(13),
      color: th.textSecondary,
      press_color: th.accent,
      normal_color: th.keyboardKey,
      click_func: function() {
        self._switchKeyPage();
      }
    });
    createWidget(widget.BUTTON, {
      x: px(158),
      y: doneY,
      w: px(170),
      h: px(32),
      radius: px(16),
      text: "\u5B8C\u6210",
      text_size: px(15),
      color: 16777215,
      press_color: th.accentPress,
      normal_color: th.accent,
      click_func: function() {
        self._saveNote();
      }
    });
    self.chineseToggle = createWidget(widget.BUTTON, {
      x: px(334),
      y: doneY,
      w: px(66),
      h: px(32),
      radius: px(8),
      text: self.state.chineseMode ? "\u4E2D" : "EN",
      text_size: px(13),
      color: 16777215,
      press_color: th.accent,
      normal_color: 2201331,
      click_func: function() {
        self.state.chineseMode = !self.state.chineseMode;
        self.state.pinyin = "";
        self.state.candidatePage = 0;
        self._updateCandidates();
        try {
          self.chineseToggle.setProperty(prop.TEXT, self.state.chineseMode ? "\u4E2D" : "EN");
        } catch (e) {
        }
      }
    });
    self._updateCandidates();
    self._updatePageIndicator();
    if (self._blinkTimer) clearInterval(self._blinkTimer);
    self._cursorOn = true;
    self._blinkTimer = setInterval(function() {
      self._cursorOn = !self._cursorOn;
      self._refreshDisplay();
    }, 500);
    try {
      offGesture();
      self._gestureLastTs = 0;
      onGesture({
        callback: function(e) {
          if (e === GESTURE_LEFT && self.state.keyPage === 0) {
            self._switchKeyPage();
            return true;
          }
          if (e === GESTURE_RIGHT && self.state.keyPage === 1) {
            self._switchKeyPage();
            return true;
          }
          // 上下滑触控：TREX 系列无表冠时，用触控代替表冠翻候选字/移动光标
          if (e === GESTURE_UP || e === GESTURE_DOWN) {
            var now = Date.now();
            if (now - self._gestureLastTs < 250) return true;
            self._gestureLastTs = now;
            self._onCrownNav(e === GESTURE_UP ? -1 : 1);
            return true;
          }
          return false;
        }
      });
    } catch (e) {
    }
    self._navCleanup = onNavCrownOrKey({
      threshold: 60,
      onUp: function() {
        self._onCrownNav(-1);
      },
      onDown: function() {
        self._onCrownNav(1);
      }
    });
  },
  // ----- 文本布局与显示 -----
  _layoutCache: null,
  _measureChar(ch) {
    if (!ch) return 0;
    var code = ch.charCodeAt(0);
    if (code <= 127) {
      if (/[A-ZMW@#%&]/.test(ch)) return 1.4;
      return 1;
    }
    return 2;
  },
  _layoutContent(text) {
    if (this._layoutCache && this._layoutCache.text === text) return this._layoutCache.layout;
    var lines = [""];
    var cursorLine = 0, cursorCol = 0;
    var visualWidth = 0;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === "\n") {
        lines.push("");
        cursorLine = lines.length - 1;
        cursorCol = 0;
        visualWidth = 0;
        continue;
      }
      var w = this._measureChar(ch);
      if (visualWidth + w > MAX_VISUAL_WIDTH) {
        lines.push("");
        cursorLine = lines.length - 1;
        cursorCol = 0;
        visualWidth = 0;
      }
      var cur = lines[lines.length - 1];
      cur += ch;
      lines[lines.length - 1] = cur;
      cursorLine = lines.length - 1;
      cursorCol = cur.length;
      visualWidth += w;
    }
    if (lines.length > 1 && lines[lines.length - 1] === "") {
      lines.pop();
      if (cursorLine > lines.length - 1) cursorLine = lines.length - 1;
    }
    var layout = {
      lines: lines.length ? lines : [""],
      cursorLine,
      cursorCol
    };
    this._layoutCache = {
      text,
      layout
    };
    return layout;
  },
  _getCursorLine(text, cursorPos) {
    if (cursorPos <= 0) return 0;
    return this._layoutContent(text.substring(0, cursorPos)).cursorLine;
  },
  // 仅根据 this.state.textPage 显示，不自动改 textPage（翻页由按钮/输入控制，避免手动翻页被弹回）
  _getDisplayText(layout) {
    var c = this.state.content;
    var cur = this.state.cursor;
    if (cur < 0) cur = 0;
    if (cur > c.length) cur = c.length;
    var fullLayout = layout || this._layoutContent(c);
    var totalLines = fullLayout.lines.length;
    var totalPages = Math.ceil(totalLines / PREVIEW_ROWS) || 1;
    if (this.state.textPage >= totalPages) this.state.textPage = totalPages - 1;
    if (this.state.textPage < 0) this.state.textPage = 0;
    var prefixLayout = this._layoutContent(c.substring(0, cur));
    var cursorLine = prefixLayout.cursorLine;
    var cursorCol = prefixLayout.cursorCol;
    var startLine = this.state.textPage * PREVIEW_ROWS;
    var endLine = startLine + PREVIEW_ROWS;
    var pageLines = fullLayout.lines.slice(startLine, endLine);
    while (pageLines.length < PREVIEW_ROWS) pageLines.push("");
    var localLine = cursorLine - startLine;
    if (localLine < 0) localLine = 0;
    if (localLine >= PREVIEW_ROWS) localLine = PREVIEW_ROWS - 1;
    var localCol = cursorCol;
    if (localCol < 0) localCol = 0;
    if (localCol > pageLines[localLine].length) localCol = pageLines[localLine].length;
    var out = "";
    for (var i = 0; i < PREVIEW_ROWS; i++) {
      var line = pageLines[i];
      if (i === localLine) {
        out += line.substring(0, localCol) + (this._cursorOn === false ? " " : "|") + line.substring(localCol);
      } else {
        out += line;
      }
      if (i < PREVIEW_ROWS - 1) out += "\n";
    }
    return out;
  },
  _refreshDisplay() {
    var layout = this._layoutContent(this.state.content);
    if (this.textDisplay) {
      this.textDisplay.setProperty(prop.TEXT, this._getDisplayText(layout));
    }
    this._updatePageIndicator(layout);
  },
  _updatePageIndicator(layout) {
    if (!this.pageIndicator) return;
    layout = layout || this._layoutContent(this.state.content);
    var totalPages = Math.ceil(layout.lines.length / PREVIEW_ROWS) || 1;
    this.pageIndicator.setProperty(prop.TEXT, this.state.textPage + 1 + "/" + totalPages);
  },
  // ----- 输入操作 -----
  _insertChar(ch) {
    var c = this.state.content;
    var cur = this.state.cursor;
    this.state.content = c.substring(0, cur) + ch + c.substring(cur);
    this.state.cursor = cur + ch.length;
    this._layoutCache = null;
    var cursorLine = this._getCursorLine(this.state.content, this.state.cursor);
    var cursorPage = Math.floor(cursorLine / PREVIEW_ROWS);
    if (cursorPage > this.state.textPage) {
      this.state.textPage = cursorPage;
    }
    this._refreshDisplay();
  },
  _moveCursor(d) {
    var nc = this.state.cursor + d;
    if (nc < 0) nc = 0;
    if (nc > this.state.content.length) nc = this.state.content.length;
    this.state.cursor = nc;
    this._afterCursorChange();
  },
  // 按「行」上下移动光标，精确定位到目标行并尽量保留列位置（解决固定±16跨行跳过的问题）
  _moveCursorLine(dir) {
    var c = this.state.content;
    var cur = this.state.cursor;
    var lines = this._layoutContent(c).lines;
    if (lines.length === 0) lines = [""];
    var cursorLine = this._getCursorLine(c, cur);
    var target = cursorLine + dir;
    if (target < 0) target = 0;
    if (target >= lines.length) target = lines.length - 1;
    var col = cur;
    for (var k = 0; k < cursorLine; k++) col -= lines[k].length + 1;
    if (col < 0) col = 0;
    if (col > lines[cursorLine].length) col = lines[cursorLine].length;
    var pos = 0;
    for (var i = 0; i < target; i++) pos += lines[i].length + 1;
    this.state.cursor = pos + Math.min(col, lines[target].length);
    this._afterCursorChange();
  },
  _afterCursorChange() {
    var cursorLine = this._getCursorLine(this.state.content, this.state.cursor);
    var cursorPage = Math.floor(cursorLine / PREVIEW_ROWS);
    var pageStartLine = this.state.textPage * PREVIEW_ROWS;
    var pageEndLine = pageStartLine + PREVIEW_ROWS;
    if (cursorLine < pageStartLine || cursorLine >= pageEndLine) {
      this.state.textPage = cursorPage;
    }
    this._refreshDisplay();
  },
  _nextPage() {
    var totalPages = Math.ceil(this._layoutContent(this.state.content).lines.length / PREVIEW_ROWS) || 1;
    if (this.state.textPage < totalPages - 1) {
      this.state.textPage++;
      this._refreshDisplay();
    }
  },
  _prevPage() {
    if (this.state.textPage > 0) {
      this.state.textPage--;
      this._refreshDisplay();
    }
  },
  // 表冠/方向键统一调度：有拼音时翻候选字页，无拼音时移动光标上下行
  // 由 utils/ui.js onNavCrownOrKey 在表冠设备（GTR4/Balance）和方向键设备（TREX 系列）上触发
  _onCrownNav(dir) {
    if (this.state.pinyin && this.state.candidates.length > 4) {
      var maxPage = Math.ceil(this.state.candidates.length / 4) - 1;
      if (dir > 0 && this.state.candidatePage < maxPage) {
        this.state.candidatePage++;
        this._updateCandidates();
      } else if (dir < 0 && this.state.candidatePage > 0) {
        this.state.candidatePage--;
        this._updateCandidates();
      }
    } else {
      this._moveCursorLine(dir);
    }
  },
  _onKey(k) {
    if (this.state.chineseMode) {
      this.state.pinyin += k;
      this.state.candidatePage = 0;
      this._updateCandidates();
    } else {
      this._insertChar(k);
    }
  },
  _onBackspace() {
    if (this.state.pinyin.length > 0) {
      this.state.pinyin = this.state.pinyin.slice(0, -1);
      this.state.candidatePage = 0;
      this._updateCandidates();
    } else if (this.state.cursor > 0) {
      var c = this.state.content;
      var cur = this.state.cursor;
      this.state.content = c.substring(0, cur - 1) + c.substring(cur);
      this.state.cursor = cur - 1;
      var cursorLine = this._getCursorLine(this.state.content, this.state.cursor);
      var cursorPage = Math.floor(cursorLine / PREVIEW_ROWS);
      var pageStartLine = this.state.textPage * PREVIEW_ROWS;
      if (cursorLine < pageStartLine && this.state.textPage > 0) {
        this.state.textPage = cursorPage;
      }
      this._refreshDisplay();
    }
  },
  _restoreDraft: function() {
    var draft = this.state.draftData || {};
    this.state.draftPending = false;
    this.state.title = draft.title || '';
    this.state.content = draft.content || '';
    this.state.pinyin = draft.pinyin || '';
    this.state.cursor = Math.max(0, Math.min(this.state.content.length, parseInt(draft.cursor) || this.state.content.length));
    this.state.category = draft.category || '默认';
    this.state.draftData = null;
    this._relaunchEditor();
  },

  _discardDraft: function() {
    this.state.draftPending = false;
    this.state.draftData = null;
    try { localStorage.removeItem('rn_draft'); } catch (e) {}
    this._relaunchEditor();
  },

  // ----- 候选字 -----
  // 候选缓存：同一拼音只算一次（组词+单字）
  _getCandidates: function() {
    var pinyin = (this.state.pinyin || '').toLowerCase();
    if (this._candCache && this._candCache.pinyin === pinyin) return this._candCache.chars;
    var cands = [];
    var composed = composeCandidates(pinyin);
    var firstSyl = splitSyllables(pinyin)[0] || '';
    var firstChars = firstSyl ? getCharsByPinyin(firstSyl) : [];
    var wholeChars = getCharsByPinyin(pinyin);
    if (composed.length) {
      cands = cands.concat(composed);
      for (var i = 0; i < firstChars.length && cands.length < 8; i++) cands.push(firstChars[i]);
    } else if (wholeChars.length) {
      cands = wholeChars;
    } else if (firstSyl && firstSyl !== pinyin && firstChars.length) {
      cands = firstChars;
    } else {
      cands = wholeChars;
    }
    this._candCache = { pinyin: pinyin, chars: cands };
    return cands;
  },
  _updateCandidates: function() {
    var allChars = this._getCandidates();
    this.state.candidates = allChars;
    var maxPage = Math.max(0, Math.ceil(allChars.length / 4) - 1);
    var page = this.state.candidatePage;
    if (page > maxPage) page = maxPage;
    if (page < 0) page = 0;
    this.state.candidatePage = page;
    var start = page * 4;
    for (var i = 0; i < 4; i++) {
      var idx = start + i;
      try {
        this.candidateTexts[i].setProperty(prop.TEXT, idx < allChars.length ? allChars[idx] : "");
      } catch (e) {
      }
    }
    var pageInfo = allChars.length > 4 ? ' ' + (page + 1) + '/' + (maxPage + 1) : ''
    if (this.pinyinText) {
      try {
        // 拼音条按音节分词显示（womende → wo men de）
        var displayPy = splitSyllables((this.state.pinyin || '').toLowerCase()).join(' ')
        this.pinyinText.setProperty(prop.TEXT, displayPy + pageInfo)
      } catch (e) {}
    }
  },
  _changeCandidatePage: function(dir) {
    var pinyin = (this.state.pinyin || '').toLowerCase()
    var chars = getCharsByPinyin(pinyin)
    var phrase = getPhraseByPinyin(pinyin)
    if (phrase) chars = phrase + chars
    var maxPage = Math.max(0, Math.ceil(chars.length / 4) - 1)
    var page = this.state.candidatePage + dir
    if (page < 0) page = 0
    if (page > maxPage) page = maxPage
    this.state.candidatePage = page
    this._updateCandidates()
  },
  _selectCandidate: function(idx) {
    var actualIdx = this.state.candidatePage * 4 + idx
    if (actualIdx < this.state.candidates.length) {
      this._insertChar(this.state.candidates[actualIdx])
      this.state.pinyin = ''
      this.state.candidatePage = 0
      this._updateCandidates()
    }
  },
  // ----- 键盘切换 -----
  _switchKeyPage: function() {
    var newPage = this.state.keyPage === 0 ? 1 : 0;
    replace({
      url: "page/editor",
      params: JSON.stringify({
        mode: this.state.mode,
        noteId: this.state.noteId,
        title: this.state.title,
        content: this.state.content,
        pinyin: this.state.pinyin,
        candidatePage: this.state.candidatePage,
        cursor: this.state.cursor,
        textPage: this.state.textPage,
        keyPage: newPage,
        chineseMode: this.state.chineseMode,
        renameOnly: this.state.renameOnly,
        category: this.state.category,
        catMode: this.state.catMode,
        catRename: this.state.catRename,
        catFrom: this.state.catFrom
      }),
      anim: false
    });
  },
  // ----- 分类选择（新建便签时挑选所属分类）-----
  _openCategoryPicker() {
    this.state.pickingCategory = true;
    this._relaunchEditor();
  },
  _relaunchEditor() {
    var self = this;
    replace({
      url: "page/editor",
      params: JSON.stringify({
        mode: self.state.mode,
        noteId: self.state.noteId,
        title: self.state.title,
        content: self.state.content,
        pinyin: self.state.pinyin,
        candidatePage: self.state.candidatePage,
        cursor: self.state.cursor,
        textPage: self.state.textPage,
        keyPage: self.state.keyPage,
        chineseMode: self.state.chineseMode,
        renameOnly: self.state.renameOnly,
        category: self.state.category,
        pickingCategory: self.state.pickingCategory,
        catMode: self.state.catMode,
        catRename: self.state.catRename,
        catFrom: self.state.catFrom
      }),
      anim: false
    });
  },
  // ----- 保存 -----
  _saveNote() {
    if (this.state.catMode) {
      var catName = this.state.content.trim();
      if (catName) {
        if (this.state.catRename) storage.renameCategory(this.state.catFrom, catName);
        else storage.addCategory(catName);
      }
      back();
      return;
    }
    var content = this.state.content.trim();
    if (this.state.renameOnly) {
      var newTitle = content || "\u672A\u547D\u540D\u4FBF\u7B7E";
      storage.updateNote(this.state.noteId, {
        title: newTitle
      });
      back();
      return;
    }
    if (!content) {
      back();
      return;
    }
    var title = (this.state.title || "").trim() || storage.deriveTitle(content);
    try {
      localStorage.removeItem("rn_draft");
    } catch (e) {
    }
    if (this.state.mode === "new") {
      storage.addNote({
        id: "n_" + Date.now(),
        title,
        content,
        category: this.state.category || "\u9ED8\u8BA4",
        pinned: false,
        important: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
    } else {
      storage.updateNote(this.state.noteId, {
        title,
        content,
        category: this.state.category || "\u9ED8\u8BA4"
      });
    }
    back();
  },
  onDestroy() {
    if (this.state.draftTimer) {
      clearInterval(this.state.draftTimer);
      this.state.draftTimer = null;
    }
    if (this._blinkTimer) {
      clearInterval(this._blinkTimer);
      this._blinkTimer = null;
    }
    try {
      if (this._navCleanup) this._navCleanup();
    } catch (e) {
    }
    try {
      offGesture();
    } catch (e) {
    }
  }
});
