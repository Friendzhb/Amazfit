import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, push, replace } from '@zos/router'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import {
  theme,
  titleBar,
  radialPageArc,
  bezelKeyArcs,
  engineDot,
  engineKind,
  engineLabel,
  pressBtn,
  truncate,
  onNavCrownOrKey,
  beginScrollZone,
  setScrollItemKey,
  endScrollZone,
  uiWidget
} from '../utils/ui'
import {
  resolveInitialOffset,
  clampListOffset,
  stepListOffset
} from '../utils/scrollMath'

var TAB_ORDER = ['all', 'codex', 'claude', 'antigravity']
var VISIBLE_SLOTS = 4

function tabIdx(key) {
  for (var i = 0; i < TAB_ORDER.length; i++) {
    if (TAB_ORDER[i] === key) return i
  }
  return 0
}

Page({
  state: { offset: 0, filter: 'all', toast: '' },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.offset = resolveInitialOffset(p, VISIBLE_SLOTS)
      if (p.filter) this.state.filter = p.filter
      if (p.toast) this.state.toast = p.toast
    }
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()

    var filter = self.state.filter || 'all'
    var curIdx = tabIdx(filter)
    var macros = bridge.getMacros().filter(function(m) {
      if (filter === 'codex') return m.engine === 'codex'
      if (filter === 'claude') return m.engine === 'claude'
      if (filter === 'antigravity') return m.engine === 'antigravity'
      return true
    })

    var win = clampListOffset(self.state.offset, macros.length, VISIBLE_SLOTS)
    self.state.offset = win.offset

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('快捷战术宏', { size: 19, y: 24, x: 138, w: 204 })

    radialPageArc({
      current: win.offset,
      total: win.totalSteps,
      r: 230,
      color: th.accent
    })
    bezelKeyArcs({
      canUp: win.canUp,
      canDown: win.canDown,
      r: 230,
      color: th.accent
    })

    // 引擎过滤四分段槽（y=66..90, x=90..390, 圆心距 <= 225px）
    var tabs = [
      { key: 'all', label: '全部', kind: 'accent', x: 90, w: 50 },
      { key: 'codex', label: 'Codex', kind: 'codex', x: 143, w: 68 },
      { key: 'claude', label: 'Claude', kind: 'claude', x: 214, w: 70 },
      { key: 'antigravity', label: 'Antigravity', kind: 'antigravity', x: 287, w: 103 }
    ]
    for (var ti = 0; ti < tabs.length; ti++) {
      ;(function(t, idx) {
        var isAct = filter === t.key
        pressBtn({
          x: t.x,
          y: 66,
          w: t.w,
          h: 24,
          radius: 12,
          text: t.label,
          textSize: 12,
          kind: isAct ? t.kind : 'neutral',
          onClick: function() {
            if (isAct) return
            replace({
              url: 'page/macros',
              params: JSON.stringify({ offset: 0, filter: t.key }),
              anim: false,
              motion: idx > curIdx ? 'tab-right' : 'tab-left'
            })
          }
        })
      })(tabs[ti], ti)
    }

    if (self.state.toast) {
      createWidget(widget.TEXT, {
        x: px(84),
        y: px(94),
        w: px(312),
        h: px(18),
        text_size: px(12),
        color: th.codex,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: self.state.toast
      })
    }

    // 局部滚动视窗（y=112..330）：固定顶栏与底栏不动，快捷宏沿四槽纺锤曲线逐条步进
    var rowSpecs = [
      { x: 65, y: 116, w: 346, r: 16, chars: 11 },
      { x: 49, y: 170, w: 378, r: 18, chars: 13 },
      { x: 49, y: 224, w: 378, r: 18, chars: 13 },
      { x: 65, y: 278, w: 346, r: 16, chars: 11 }
    ]

    beginScrollZone({ top: 112, bottom: 330 })
    for (var i = 0; i < VISIBLE_SLOTS; i++) {
      var item = macros[win.start + i]
      if (!item) break
      setScrollItemKey(item.id)
      var sp = rowSpecs[i]

      uiWidget(widget.FILL_RECT, {
        x: px(sp.x),
        y: px(sp.y),
        w: px(sp.w),
        h: px(46),
        radius: px(sp.r),
        color: th.surface
      })
      engineDot(item.engine, 'running', sp.x + 14, sp.y + 18, 10)

      var labelChars = item.engine === 'antigravity' ? Math.max(6, sp.chars - 3) : sp.chars
      pressBtn({
        x: sp.x + 32,
        y: sp.y + 4,
        w: sp.w - 114,
        h: 38,
        radius: 10,
        text: engineLabel(item.engine) + ' · ' + truncate(item.label, labelChars),
        textSize: 13,
        kind: 'ghost',
        normal_color: th.surface,
        align_h: align.LEFT,
        align_v: align.CENTER_V,
        onClick: (function(mc) {
          return function() {
            bridge.dispatchPrompt(mc.engine, mc.prompt, '')
            replace({
              url: 'page/macros',
              params: JSON.stringify({
                offset: self.state.offset,
                filter: filter,
                toast: '已发送：' + mc.label
              }),
              anim: false,
              motion: 'silent'
            })
          }
        })(item)
      })

      pressBtn({
        x: sp.x + sp.w - 74,
        y: sp.y + 7,
        w: 66,
        h: 32,
        radius: 12,
        text: '发送',
        textSize: 13,
        kind: engineKind(item.engine),
        onClick: (function(mc) {
          return function() {
            bridge.dispatchPrompt(mc.engine, mc.prompt, '')
            back({ motion: 'approve-pass' })
          }
        })(item)
      })
    }
    endScrollZone()

    if (win.hasOverflow) {
      pressBtn({
        x: 184,
        y: 336,
        w: 112,
        h: 22,
        radius: 11,
        text: win.rangeLabel,
        textSize: 12,
        kind: 'ghost',
        color: th.textSecondary,
        onClick: function() {
          var stepped = stepListOffset(win.offset, 1, macros.length, VISIBLE_SLOTS, true)
          if (stepped.changed) {
            replace({
              url: 'page/macros',
              params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
              anim: false,
              motion: stepped.motion
            })
          }
        }
      })
    }

    // 6 点钟圆底双键
    pressBtn({
      x: 118,
      y: 382,
      w: 118,
      h: 34,
      radius: 17,
      text: '新建宏',
      textSize: 14,
      kind: 'accent',
      onClick: function() {
        push({
          url: 'page/prompt',
          params: JSON.stringify({
            engine: filter === 'all' ? 'codex' : filter,
            macroMode: true
          }),
          anim: true
        })
      }
    })
    pressBtn({
      x: 244,
      y: 382,
      w: 118,
      h: 34,
      radius: 17,
      text: '返回',
      textSize: 14,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() { back() }
    })

    try {
      offGesture()
      onGesture({
        callback: function(e) {
          if (e === GESTURE_LEFT && curIdx < TAB_ORDER.length - 1) {
            replace({
              url: 'page/macros',
              params: JSON.stringify({ offset: 0, filter: TAB_ORDER[curIdx + 1] }),
              anim: false,
              motion: 'tab-right'
            })
            return true
          }
          if (e === GESTURE_RIGHT && curIdx > 0) {
            replace({
              url: 'page/macros',
              params: JSON.stringify({ offset: 0, filter: TAB_ORDER[curIdx - 1] }),
              anim: false,
              motion: 'tab-left'
            })
            return true
          }
          if (e === GESTURE_UP || e === GESTURE_DOWN) {
            var delta = e === GESTURE_UP ? 1 : -1
            var stepped = stepListOffset(win.offset, delta, macros.length, VISIBLE_SLOTS, false)
            if (stepped.changed) {
              replace({
                url: 'page/macros',
                params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
                anim: false,
                motion: stepped.motion
              })
            }
            return true
          }
          return false
        }
      })
    } catch (e) {}

    self._navCleanup = onNavCrownOrKey({
      onUp: function() {
        var stepped = stepListOffset(win.offset, -1, macros.length, VISIBLE_SLOTS, false)
        if (stepped.changed) {
          replace({
            url: 'page/macros',
            params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
            anim: false,
            motion: 'roll-up'
          })
        }
      },
      onDown: function() {
        var stepped = stepListOffset(win.offset, 1, macros.length, VISIBLE_SLOTS, false)
        if (stepped.changed) {
          replace({
            url: 'page/macros',
            params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
            anim: false,
            motion: 'roll-down'
          })
        }
      }
    })
  },

  onDestroy() {
    try { if (this._navCleanup) this._navCleanup() } catch (e) {}
    try { offGesture() } catch (e) {}
  }
})
