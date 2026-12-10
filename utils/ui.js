import { createWidget, widget, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import {
  onDigitalCrown,
  offDigitalCrown,
  onKey,
  offKey,
  onGesture,
  offGesture,
  KEY_DOWN,
  KEY_UP,
  KEY_HOME,
  GESTURE_UP,
  GESTURE_DOWN,
  GESTURE_LEFT,
  GESTURE_RIGHT
} from '@zos/interaction'
import { THEMES } from './constants'
import { storage } from './storage'
import {
  chordBoxBounds,
  computeRadialArcAngles,
  safeHalfWidthAt
} from './circleMath'
import {
  blendHexColor,
  buildDetentWaveIndices,
  computeCrownArcProfile
} from './crownDetent'
import { hapticCrownTick } from './haptics'

export { chordBoxBounds, computeRadialArcAngles }

var _lastArcFocusByTag = {}

var _scrollScope = null
var _scrollItemKey = ''

export function beginScrollZone(opts) {
  var o = opts || {}
  _scrollScope = {
    top: o.top != null ? o.top : 0,
    bottom: o.bottom != null ? o.bottom : 480
  }
  _scrollItemKey = ''
}

export function setScrollItemKey(key) {
  _scrollItemKey = key != null ? String(key) : ''
}

export function endScrollZone() {
  _scrollScope = null
  _scrollItemKey = ''
}

function attachScrollMeta(params) {
  if (_scrollScope && params) {
    params.__plane = 'scroll'
    params.__planeTop = _scrollScope.top
    params.__planeBottom = _scrollScope.bottom
    if (_scrollItemKey) {
      params.__itemKey = _scrollItemKey
    }
  }
  return params
}

export function uiWidget(wType, opts) {
  var copy = {}
  if (opts) {
    for (var k in opts) {
      if (Object.prototype.hasOwnProperty.call(opts, k)) {
        copy[k] = opts[k]
      }
    }
  }
  return createWidget(wType, attachScrollMeta(copy))
}

export function theme() {
  return THEMES[storage.getTheme() || 'dark']
}

// 480x480 圆屏安全半宽：圆心(240,240) r=240
export function safeHalfWidth(y, margin) {
  if (margin != null) return safeHalfWidthAt(y, margin)
  var d = y - 240
  var s = 240 * 240 - d * d
  return s > 0 ? Math.sqrt(s) : 0
}

// 引擎与状态色点映射（统一英文名称：Codex / Claude / Antigravity）
export function engineKind(engine) {
  var e = String(engine || '').toLowerCase()
  if (e === 'claude') return 'claude'
  if (e === 'antigravity') return 'antigravity'
  return 'codex'
}

export function engineColor(engine, status) {
  var th = theme()
  if (status === 'waiting_approval' || status === 'error') return th.approval
  var k = engineKind(engine)
  if (k === 'antigravity') return th.antigravity
  if (k === 'claude') return th.claude
  return th.codex
}

export function engineLabel(engine) {
  var k = engineKind(engine)
  if (k === 'antigravity') return 'Antigravity'
  if (k === 'claude') return 'Claude'
  return 'Codex'
}

export function statusShortLabel(status) {
  if (status === 'waiting_approval') return '待审批'
  if (status === 'running') return '运行中'
  if (status === 'paused') return '已暂停'
  if (status === 'error') return '异常'
  return '空闲'
}

// 顶部 12 点钟 9 点表冠棘轮状态指示弧：映射连接状态、滚动刻度焦点、点按/擦滑寻址与线性马达轻振反馈
export function ringArc(opts) {
  opts = opts || {}
  var th = theme()
  var r = opts.r || 224
  var count = opts.count || 9
  var lit = opts.lit != null ? opts.lit : count
  var startDeg = opts.startDeg != null ? opts.startDeg : -108
  var endDeg = opts.endDeg != null ? opts.endDeg : -72
  var size = opts.size || 5
  var litColor = opts.litColor != null ? opts.litColor : th.accent
  var dimColor = opts.dimColor != null ? opts.dimColor : th.border
  var stagger = opts.stagger != null ? opts.stagger : -1
  var tag = opts.tag || 'global'
  var curStep = opts.current != null ? parseInt(opts.current, 10) || 0 : 0
  var totalSteps = opts.total != null ? Math.max(1, parseInt(opts.total, 10) || 1) : 1

  var profile = computeCrownArcProfile({
    count: count,
    lit: lit,
    r: r,
    startDeg: startDeg,
    endDeg: endDeg,
    size: size,
    litColor: litColor,
    dimColor: dimColor,
    current: curStep,
    total: totalSteps,
    focusIndex: opts.focusIndex,
    interactive: opts.detent !== false
  })

  var prevEntry = _lastArcFocusByTag[tag] || null
  var prevFocus = prevEntry ? prevEntry.focusIndex : null
  var stepDelta = prevEntry ? (curStep - prevEntry.current) : 0
  var didStepChange = prevEntry != null && (prevFocus !== profile.focusIndex || stepDelta !== 0)

  _lastArcFocusByTag[tag] = {
    focusIndex: profile.focusIndex,
    current: curStep,
    total: totalSteps
  }

  if (didStepChange && opts.haptic !== false) {
    hapticCrownTick(profile.focusIndex, profile.count)
  }

  var onSelectDot = typeof opts.onSelectDot === 'function' ? opts.onSelectDot : null
  var pressHighlight = blendHexColor(litColor, 0xffffff, 0.46)
  var widgets = []

  for (var i = 0; i < profile.dots.length; i++) {
    ;(function(d) {
      var initColor = stagger >= 0 ? dimColor : d.color
      var meta = {
        x: px(d.x - d.size / 2),
        y: px(d.y - d.size / 2),
        w: px(d.size),
        h: px(d.size),
        radius: px(d.size / 2),
        __ringDot: true,
        __ringDotIndex: d.index,
        __ringDotCount: profile.count,
        __ringFocusIndex: profile.focusIndex,
        __ringPrevFocusIndex: prevFocus,
        __ringStepDelta: stepDelta,
        __ringRole: d.role,
        __ringLitColor: litColor
      }

      var wgt
      if (onSelectDot) {
        meta.text = ''
        meta.normal_color = initColor
        meta.press_color = pressHighlight
        meta.__ariaLabel = '表冠状态刻度 ' + (d.index + 1) + '/' + profile.count
        meta.click_func = function() {
          var ratio = profile.count <= 1 ? 0 : d.index / (profile.count - 1)
          onSelectDot(d.index, ratio)
        }
        wgt = createWidget(widget.BUTTON, meta)
      } else {
        meta.color = initColor
        wgt = createWidget(widget.FILL_RECT, meta)
      }

      widgets.push({ wgt: wgt, dot: d })

      if (d.isLit && stagger >= 0) {
        setTimeout(function() {
          try {
            if (onSelectDot) wgt.setProperty(prop.MORE, { normal_color: d.color })
            else wgt.setProperty(prop.MORE, { color: d.color })
          } catch (e) {}
        }, d.index * stagger)
      }
    })(profile.dots[i])
  }

  // 真机 QuickJS 硬件帧级棘轮扫光回退（浏览器端由 Web Animations 合成器接管，避免双触发）
  if (didStepChange && widgets.length > 0 && !(widgets[0].wgt && widgets[0].wgt.__cssAnimated)) {
    var wave = buildDetentWaveIndices(prevFocus, profile.focusIndex, profile.count, stepDelta)
    if (wave.length > 1) {
      var flashCol = blendHexColor(litColor, 0xffffff, 0.5)
      for (var wi = 0; wi < wave.length - 1; wi++) {
        ;(function(dotIdx, seqIdx) {
          var entry = widgets[dotIdx]
          if (!entry || !entry.dot.isLit) return
          setTimeout(function() {
            try {
              if (onSelectDot) entry.wgt.setProperty(prop.MORE, { normal_color: flashCol })
              else entry.wgt.setProperty(prop.MORE, { color: flashCol })
            } catch (e) {}
            setTimeout(function() {
              try {
                if (onSelectDot) entry.wgt.setProperty(prop.MORE, { normal_color: entry.dot.color })
                else entry.wgt.setProperty(prop.MORE, { color: entry.dot.color })
              } catch (e) {}
            }, 34)
          }, seqIdx * 18)
        })(wave[wi], wi)
      }
    }
  }

  return profile
}

// 圆形安全区居中标题栏 + 琥珀地平线短横条
export function titleBar(text, opts) {
  opts = opts || {}
  var th = theme()
  var x = opts.x !== undefined ? opts.x : 112
  var y = opts.y !== undefined ? opts.y : 20
  var w = opts.w !== undefined ? opts.w : 256
  var size = opts.size !== undefined ? opts.size : 21
  var ul = opts.ul !== undefined ? opts.ul : 34
  var barColor = opts.barColor !== undefined ? opts.barColor : th.accent
  createWidget(widget.TEXT, {
    x: px(x),
    y: px(y),
    w: px(w),
    h: px(28),
    text_size: px(size),
    color: th.text,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
    text: text
  })
  createWidget(widget.FILL_RECT, {
    x: px(240 - ul / 2),
    y: px(y + 30),
    w: px(ul),
    h: px(3),
    radius: px(1),
    color: barColor
  })
}

// 3 点钟表圈圆周滚动/分页光弧：贴合 r=230 圆屏右缘，随 UP/DOWN 或表冠滚动实时映射游标位置
export function radialPageArc(opts) {
  var o = opts || {}
  var th = theme()
  var total = Math.max(1, parseInt(o.total, 10) || 1)
  var current = Math.max(0, Math.min(total - 1, parseInt(o.current, 10) || 0))
  var r = o.r != null ? o.r : 230
  var lw = o.lineWidth != null ? o.lineWidth : 3.4
  var startDeg = o.startDeg != null ? o.startDeg : -24
  var endDeg = o.endDeg != null ? o.endDeg : 24
  var activeCol = o.color != null ? o.color : th.accent
  var trackCol = o.trackColor != null ? o.trackColor : (th.hairline || th.surfaceAlt)
  var angles = computeRadialArcAngles(current, total, startDeg, endDeg, 9)
  var boxSize = Math.round((r + lw + 1) * 2)
  var x = Math.round(240 - boxSize / 2)
  var y = Math.round(240 - boxSize / 2)

  if (widget.ARC) {
    createWidget(widget.ARC, {
      x: px(x),
      y: px(y),
      w: px(boxSize),
      h: px(boxSize),
      start_angle: angles.trackStart,
      end_angle: angles.trackEnd,
      line_width: px(lw),
      color: trackCol,
      alpha: 155
    })
    createWidget(widget.ARC, {
      x: px(x),
      y: px(y),
      w: px(boxSize),
      h: px(boxSize),
      start_angle: angles.thumbStart,
      end_angle: angles.thumbEnd,
      line_width: px(lw + 1),
      color: activeCol,
      __radialThumb: true
    })
  } else {
    var dots = Math.min(7, Math.max(3, total))
    for (var i = 0; i < dots; i++) {
      var t = dots === 1 ? 0.5 : i / (dots - 1)
      var deg = startDeg + (endDeg - startDeg) * t
      var rad = deg * Math.PI / 180
      var dx = 240 + r * Math.cos(rad)
      var dy = 240 + r * Math.sin(rad)
      var activeDot = Math.round((current / Math.max(1, total - 1)) * (dots - 1)) === i
      var dSize = activeDot ? 6 : 4
      createWidget(widget.FILL_RECT, {
        x: px(dx - dSize / 2),
        y: px(dy - dSize / 2),
        w: px(dSize),
        h: px(dSize),
        radius: px(dSize / 2),
        color: activeDot ? activeCol : trackCol
      })
    }
  }
}

// 左侧 10 点钟 / 8 点钟物理按键联动刻度弧：对准 T-Rex 3 钛金属表圈 UP / DOWN 实体键方位
export function bezelKeyArcs(opts) {
  var o = opts || {}
  var th = theme()
  var canUp = !!o.canUp
  var canDown = !!o.canDown
  var r = o.r != null ? o.r : 230
  var lw = 2.8
  var activeCol = o.color != null ? o.color : th.accent
  var dimCol = th.hairline || th.surfaceAlt
  var boxSize = Math.round((r + lw + 1) * 2)
  var x = Math.round(240 - boxSize / 2)
  var y = Math.round(240 - boxSize / 2)

  if (widget.ARC) {
    // UP key arc (~196°..206°, i.e. -164°..-154°)
    createWidget(widget.ARC, {
      x: px(x),
      y: px(y),
      w: px(boxSize),
      h: px(boxSize),
      start_angle: -165,
      end_angle: -153,
      line_width: px(canUp ? lw + 0.6 : lw),
      color: canUp ? activeCol : dimCol,
      alpha: canUp ? 225 : 105
    })
    // DOWN key arc (~153°..165°)
    createWidget(widget.ARC, {
      x: px(x),
      y: px(y),
      w: px(boxSize),
      h: px(boxSize),
      start_angle: 153,
      end_angle: 165,
      line_width: px(canDown ? lw + 0.6 : lw),
      color: canDown ? activeCol : dimCol,
      alpha: canDown ? 225 : 105
    })
  }
}

export function engineDot(engine, status, x, y, d) {
  d = d || 10
  return uiWidget(widget.FILL_RECT, {
    x: px(x),
    y: px(y),
    w: px(d),
    h: px(d),
    radius: px(d / 2),
    color: engineColor(engine, status)
  })
}

// 平滑环形加载指示器：等待云中继 / AI 推送内容时展示（支持圆屏边缘环绕与局部环形加载）
export function waitingRing(opts) {
  var th = theme()
  var o = opts || {}
  var cx = o.cx != null ? o.cx : 240
  var cy = o.cy != null ? o.cy : 240
  var r = o.r != null ? o.r : 16
  var lw = o.lineWidth != null ? o.lineWidth : 2.5
  var ringCol = o.color != null ? o.color : th.accent
  var trackCol = o.trackColor != null ? o.trackColor : (th.hairline || th.surfaceAlt)
  var trackAlpha = o.trackAlpha != null ? o.trackAlpha : 140
  var span = o.span != null ? o.span : 104
  var boxSize = Math.round((r + lw + 1) * 2)
  var x = Math.round(cx - boxSize / 2)
  var y = Math.round(cy - boxSize / 2)
  var timer = null

  if (widget.ARC) {
    uiWidget(widget.ARC, {
      x: px(x),
      y: px(y),
      w: px(boxSize),
      h: px(boxSize),
      start_angle: 0,
      end_angle: 360,
      line_width: px(lw),
      color: trackCol,
      alpha: trackAlpha
    })
    var fgArc = uiWidget(widget.ARC, {
      x: px(x),
      y: px(y),
      w: px(boxSize),
      h: px(boxSize),
      start_angle: -90,
      end_angle: -90 + span,
      line_width: px(lw),
      color: ringCol,
      anim_spin: true
    })
    if (fgArc && !fgArc.__cssAnimated) {
      var deg = -90
      timer = setInterval(function() {
        deg = (deg + 16) % 360
        try {
          fgArc.setProperty(prop.MORE, {
            start_angle: deg,
            end_angle: deg + span
          })
        } catch (e) {}
      }, 48)
    }
  } else {
    // 兼容无 ARC 固件的 8 点环形轨道降级
    var dotCount = 8
    var dotSize = Math.max(3, Math.round(lw * 1.2))
    var dots = []
    for (var i = 0; i < dotCount; i++) {
      var a = (i / dotCount) * Math.PI * 2 - Math.PI / 2
      var dx = cx + r * Math.cos(a)
      var dy = cy + r * Math.sin(a)
      dots.push(uiWidget(widget.FILL_RECT, {
        x: px(dx - dotSize / 2),
        y: px(dy - dotSize / 2),
        w: px(dotSize),
        h: px(dotSize),
        radius: px(dotSize / 2),
        color: i < 2 ? ringCol : trackCol
      }))
    }
    var head = 0
    timer = setInterval(function() {
      head = (head + 1) % dotCount
      for (var k = 0; k < dotCount; k++) {
        var dist = (head - k + dotCount) % dotCount
        try {
          dots[k].setProperty(prop.MORE, { color: dist <= 2 ? ringCol : trackCol })
        } catch (e) {}
      }
    }, 90)
  }

  return function cleanupRing() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

// 圆屏原生进度条：底层轨道 + 彩色进度条填充（100% 兼容 T-Rex 3 QuickJS 硬件渲染）
export function progressBar(opts) {
  var th = theme()
  var o = opts || {}
  var x = o.x || 78
  var y = o.y || 200
  var w = o.w || 260
  var h = o.h || 6
  var pct = Math.max(0, Math.min(100, parseInt(o.percent) || 0))
  var fillW = pct > 0 ? Math.max(h, Math.round(w * pct / 100)) : 0
  var radius = Math.floor(h / 2)

  var track = uiWidget(widget.FILL_RECT, {
    x: px(x),
    y: px(y),
    w: px(w),
    h: px(h),
    radius: px(radius),
    color: o.trackColor != null ? o.trackColor : th.surfaceAlt
  })

  var fill = null
  if (fillW > 0) {
    fill = uiWidget(widget.FILL_RECT, {
      x: px(x),
      y: px(y),
      w: px(fillW),
      h: px(h),
      radius: px(radius),
      color: o.color != null ? o.color : th.accent,
      anim_bar: true
    })
  }
  return { track: track, fill: fill }
}

// 统一按钮工厂：严格采用自带文字或显式底色，杜绝实机 alpha:0 透明遮挡文字 bug
export function pressBtn(opts) {
  var isLight = (storage.getTheme() || 'dark') === 'light'
  var th = THEMES[isLight ? 'light' : 'dark']
  var pillFg = isLight ? 0xffffff : 0x000000
  var o = opts || {}
  var kind = o.kind || 'neutral'
  var normal, press, color, textSize

  if (kind === 'accent') {
    normal = th.accent
    press = th.accentPress
    color = pillFg
    textSize = o.textSize || 14
  } else if (kind === 'codex') {
    normal = th.codex
    press = isLight ? 0x065f46 : 0x10b981
    color = pillFg
    textSize = o.textSize || 14
  } else if (kind === 'claude') {
    normal = th.claude
    press = isLight ? 0x9a3412 : 0xf97316
    color = pillFg
    textSize = o.textSize || 14
  } else if (kind === 'antigravity') {
    normal = th.antigravity
    press = isLight ? 0x075985 : 0x0ea5e9
    color = pillFg
    textSize = o.textSize || 14
  } else if (kind === 'danger') {
    normal = isLight ? 0xb91c1c : 0x7f1d1d
    press = 0x991b1b
    color = 0xffffff
    textSize = o.textSize || 14
  } else if (kind === 'ghost') {
    normal = th.bg
    press = th.surfaceAlt
    color = th.text
    textSize = o.textSize || 14
  } else {
    normal = th.keyboardKey
    press = th.surfaceAlt
    color = th.text
    textSize = o.textSize || 14
  }

  if (o.normal_color != null) normal = o.normal_color
  else if (o.normal != null) normal = o.normal
  if (o.press_color != null) press = o.press_color
  else if (o.press != null) press = o.press
  if (o.color != null) color = o.color

  var params = {
    x: px(o.x),
    y: px(o.y),
    w: px(o.w),
    h: px(o.h),
    radius: o.radius != null ? px(o.radius) : px(8),
    text: o.text || '',
    text_size: px(textSize),
    color: color,
    press_color: press,
    normal_color: normal,
    click_func: o.onClick
  }
  if (o.alpha != null) params.alpha = o.alpha
  if (o.align_h != null) params.align_h = o.align_h
  if (o.align_v != null) params.align_v = o.align_v
  if (o.long) params.longpress_func = o.long
  if (o.release) params.release_func = o.release
  if (o.ariaLabel) params.__ariaLabel = o.ariaLabel
  if (o.tabGroup) params.__tabGroup = String(o.tabGroup)
  if (o.tabActive) params.__tabActive = true
  return uiWidget(widget.BUTTON, params)
}

// 二次确认浮层：用于终止任务、重置缓存等高风险操作
export function confirmOverlay(opts) {
  var th = theme()
  pressBtn({
    x: 0,
    y: 0,
    w: 480,
    h: 480,
    radius: 0,
    kind: 'ghost',
    normal: th.scrim,
    alpha: 185,
    text: '',
    onClick: function() { if (opts.onCancel) opts.onCancel() }
  })
  createWidget(widget.FILL_RECT, {
    x: px(60),
    y: px(156),
    w: px(360),
    h: px(168),
    radius: px(26),
    color: th.surface,
    alpha: 250
  })
  createWidget(widget.TEXT, {
    x: px(84),
    y: px(174),
    w: px(312),
    h: px(32),
    text_size: px(18),
    color: th.text,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
    text: opts.title || '确认操作'
  })
  if (opts.message) {
    createWidget(widget.TEXT, {
      x: px(84),
      y: px(212),
      w: px(312),
      h: px(36),
      text_size: px(13),
      color: th.textSecondary,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: opts.message
    })
  }
  pressBtn({
    x: 100,
    y: 266,
    w: 132,
    h: 42,
    radius: 18,
    text: opts.confirmText || '确认',
    textSize: 14,
    kind: 'danger',
    onClick: function() { if (opts.onConfirm) opts.onConfirm() }
  })
  pressBtn({
    x: 248,
    y: 266,
    w: 132,
    h: 42,
    radius: 18,
    text: '取消',
    textSize: 14,
    kind: 'neutral',
    onClick: function() { if (opts.onCancel) opts.onCancel() }
  })
}

export function truncate(text, max) {
  text = text || ''
  if (text.length > max) return text.substring(0, max) + '…'
  return text
}

// 统一导航输入：兼容 T-Rex 3 物理方向键（KEY_UP / KEY_DOWN）与 Balance/GTR4 表冠及触控手势
export function onNavCrownOrKey(opts) {
  var o = opts || {}
  var onUp = o.onUp || function() {}
  var onDown = o.onDown || function() {}
  var onLeft = typeof o.onLeft === 'function' ? o.onLeft : null
  var onRight = typeof o.onRight === 'function' ? o.onRight : null
  var throttleMs = o.throttleMs != null ? o.throttleMs : 105
  var enableGesture = o.enableGesture === true || Boolean(onLeft || onRight)
  var lastTs = 0

  try {
    onDigitalCrown({
      callback: function(key, degree) {
        if (key !== KEY_HOME) return
        var now = Date.now()
        if (now - lastTs < throttleMs) return
        lastTs = now
        if (degree > 0) onDown()
        else if (degree < 0) onUp()
      }
    })
  } catch (e) {}

  try {
    onKey({
      callback: function(key) {
        if (key === KEY_DOWN) { onDown(); return true }
        if (key === KEY_UP) { onUp(); return true }
        return false
      }
    })
  } catch (e) {}

  if (enableGesture) {
    try {
      onGesture({
        callback: function(e) {
          if (o.enableGesture === true && (e === GESTURE_UP || e === GESTURE_DOWN)) {
            var now = Date.now()
            if (now - lastTs >= throttleMs) {
              lastTs = now
              if (e === GESTURE_UP) onDown()
              else onUp()
            }
            return true
          }
          if (e === GESTURE_LEFT && onLeft) {
            return onLeft() !== false
          }
          if (e === GESTURE_RIGHT && onRight) {
            return onRight() !== false
          }
          return false
        }
      })
    } catch (e) {}
  }

  return function cleanup() {
    try { offDigitalCrown() } catch (e) {}
    try { offKey() } catch (e) {}
    if (enableGesture) { try { offGesture() } catch (e) {} }
  }
}
