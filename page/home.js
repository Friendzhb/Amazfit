import { createWidget, widget, text_style, align } from '@zos/ui'
import { px } from '@zos/utils'
import { push, replace } from '@zos/router'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import {
  theme,
  radialPageArc,
  bezelKeyArcs,
  waitingRing,
  engineColor,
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
import { hapticCrownTick } from '../utils/haptics'
import { formatNarrationMessage } from '../utils/messageFormat'

var FILTER_ORDER = ['all', 'codex', 'claude', 'antigravity']
var VISIBLE_SLOTS = 3

function filterIndex(key) {
  for (var i = 0; i < FILTER_ORDER.length; i++) {
    if (FILTER_ORDER[i] === key) return i
  }
  return 0
}

Page({
  state: { offset: 0, filter: 'all', sessions: [] },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.offset = resolveInitialOffset(p, VISIBLE_SLOTS)
      if (p.filter) this.state.filter = p.filter
    }
    this._reloadData()
  },

  _reloadData() {
    var list = bridge.getSessions().slice()
    list.sort(function(a, b) {
      var aw = a.status === 'waiting_approval' ? 1 : 0
      var bw = b.status === 'waiting_approval' ? 1 : 0
      if (aw !== bw) return bw - aw
      return (b.updatedAt || 0) - (a.updatedAt || 0)
    })
    this.state.sessions = list
  },

  _clearRings() {
    if (this._ringCleanups && this._ringCleanups.length) {
      for (var i = 0; i < this._ringCleanups.length; i++) {
        try { this._ringCleanups[i]() } catch (e) {}
      }
    }
    this._ringCleanups = []
  },

  build() {
    var self = this
    var th = theme()
    self._clearRings()
    self._reloadData()
    keepAwake()

    var gw = bridge.getGateway()
    var allSessions = self.state.sessions
    var pendingList = bridge.getPendingApprovals()
    var overview = bridge.getProjectOverview()
    var filter = self.state.filter || 'all'
    var curFilterIdx = filterIndex(filter)
    var anyAwaiting = bridge.isAwaitingPush()

    var view = allSessions.filter(function(s) {
      if (filter === 'codex') return s.engine === 'codex'
      if (filter === 'claude') return s.engine === 'claude'
      if (filter === 'antigravity') return s.engine === 'antigravity'
      return true
    })

    var win = clampListOffset(self.state.offset, view.length, VISIBLE_SLOTS)
    self.state.offset = win.offset

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    // 等待云中继 / AI 推送内容时：沿 480x480 圆屏内缘展示平滑环绕加载光弧
    if (anyAwaiting) {
      self._ringCleanups.push(
        waitingRing({
          cx: 240,
          cy: 240,
          r: 235,
          lineWidth: 2.5,
          span: 78,
          trackAlpha: 52,
          color: th.accent
        })
      )
    }

    // 3 点钟圆周逐条游标光弧 + 9 点钟物理 UP/DOWN 联动刻度弧
    var filterAccent = filter !== 'all' ? engineColor(filter) : th.accent
    var arcColor = !gw.connected ? th.border : (pendingList.length > 0 ? th.approval : filterAccent)
    radialPageArc({
      current: win.offset,
      total: win.totalSteps,
      r: 230,
      color: arcColor
    })
    bezelKeyArcs({
      canUp: win.canUp,
      canDown: win.canDown,
      r: 230,
      color: th.accent
    })

    // 顶部云服务器中继 / 局域网链路胶囊（严格收束在 y=36 顶部弦宽安全区 x=136..344）
    var isRelay = gw.mode !== 'lan_direct'
    var modePrefix = !gw.connected ? '离线·' : (isRelay ? '云中继·' : '局域网·')
    var hostShort = truncate(gw.host, 11)
    var nodeTail = gw.connected ? ('·' + gw.latencyMs + 'ms') : ''
    pressBtn({
      x: 136,
      y: 36,
      w: 208,
      h: 22,
      radius: 11,
      text: modePrefix + hostShort + nodeTail,
      textSize: 11,
      kind: 'ghost',
      color: !gw.connected ? th.approval : th.textSecondary,
      onClick: function() {
        push({ url: 'page/lan-config', anim: true })
      }
    })

    // 标题行：严格贴合 y=62 圆弧包络（x=98..378, r <= 220px）
    createWidget(widget.TEXT, {
      x: px(98),
      y: px(62),
      w: px(88),
      h: px(30),
      text_size: px(19),
      color: th.text,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text: '环间智控'
    })

    var realStateText = anyAwaiting
      ? '接收推送…'
      : overview.pendingCount > 0
        ? (overview.runningCount + '播报·' + overview.pendingCount + '待批')
        : (overview.totalNarrations + '条播报')
    createWidget(widget.TEXT, {
      x: px(186),
      y: px(65),
      w: px(92),
      h: px(24),
      text_size: px(11),
      color: (anyAwaiting || pendingList.length > 0) ? th.accent : th.textSecondary,
      align_h: align.RIGHT,
      align_v: align.CENTER_V,
      text: realStateText
    })

    pressBtn({
      x: 284,
      y: 62,
      w: 94,
      h: 30,
      radius: 15,
      text: '发指令',
      textSize: 13,
      kind: 'accent',
      onClick: function() {
        var defaultEngine = filter === 'all' ? 'codex' : filter
        push({
          url: 'page/prompt',
          params: JSON.stringify({ engine: defaultEngine }),
          anim: true
        })
      }
    })

    // 居中对称四分段引擎筛选槽（全部 / Codex / Claude / Antigravity, y=98..124, x=74..406, r <= 214px）
    createWidget(widget.FILL_RECT, {
      x: px(74),
      y: px(98),
      w: px(332),
      h: px(26),
      radius: px(13),
      color: th.trackBg || th.surface
    })
    var filters = [
      { key: 'all', label: '全部', kind: 'accent', x: 76, w: 58 },
      { key: 'codex', label: 'Codex', kind: 'codex', x: 136, w: 74 },
      { key: 'claude', label: 'Claude', kind: 'claude', x: 212, w: 76 },
      { key: 'antigravity', label: 'Antigravity', kind: 'antigravity', x: 290, w: 114 }
    ]
    for (var fi = 0; fi < filters.length; fi++) {
      ;(function(f, idx) {
        var active = filter === f.key
        pressBtn({
          x: f.x,
          y: 100,
          w: f.w,
          h: 22,
          radius: 11,
          text: f.label,
          textSize: 12,
          kind: active ? f.kind : 'ghost',
          normal_color: active ? undefined : (th.trackBg || th.surface),
          color: active ? undefined : th.textSecondary,
          tabGroup: 'home-filter',
          tabActive: active,
          onClick: function() {
            if (active) return
            var dirMotion = idx > curFilterIdx ? 'tab-right' : 'tab-left'
            replace({
              url: 'page/home',
              params: JSON.stringify({ offset: 0, filter: f.key }),
              anim: false,
              motion: dirMotion
            })
          }
        })
      })(filters[fi], fi)
    }

    // 局部滚动视窗（y=128..348）：固定顶栏与 6 点钟底栏不动，会话卡片沿圆弧纺锤槽位逐条步进
    beginScrollZone({ top: 128, bottom: 348 })
    if (view.length === 0) {
      setScrollItemKey('empty_' + filter)
      self._ringCleanups.push(
        waitingRing({
          cx: 240,
          cy: 196,
          r: 15,
          lineWidth: 2.6,
          color: th.accent
        })
      )
      uiWidget(widget.TEXT, {
        x: px(70),
        y: px(226),
        w: px(340),
        h: px(34),
        text_size: px(14),
        color: th.textSecondary,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: '正在等待云端推送会话 · 或点右上发指令'
      })
      endScrollZone()
    } else {
      var slotGeoms = [
        { x: 58, y: 132, w: 358, h: 65, r: 18, line1Chars: 19, line2Chars: 24, titleChars: 10 },
        { x: 42, y: 203, w: 386, h: 68, r: 20, line1Chars: 22, line2Chars: 27, titleChars: 12 },
        { x: 58, y: 277, w: 358, h: 65, r: 18, line1Chars: 19, line2Chars: 24, titleChars: 10 }
      ]
      for (var i = 0; i < VISIBLE_SLOTS; i++) {
        var session = view[win.start + i]
        if (!session) continue
        setScrollItemKey(session.id)
        var g = slotGeoms[i]
        var isApproval = session.status === 'waiting_approval'
        var isRowInFlight = bridge.isAwaitingPush(session.id)
        var showRowRing = isRowInFlight || (session.status === 'running' && !isApproval)
        var rawTitle = (session.title || '').replace(/^(Antigravity|Claude|Codex|反重力)[：:\s]*/i, '')
        var maxTitleChars = session.engine === 'antigravity'
          ? (showRowRing ? (g.titleChars - 4) : (g.titleChars - 3))
          : (showRowRing ? (g.titleChars - 1) : g.titleChars)
        var titleStr = engineLabel(session.engine) + ' · ' + truncate(rawTitle || '实时任务', Math.max(5, maxTitleChars))
        var timeOrTag = isRowInFlight
          ? '推送中'
          : isApproval
            ? '待审批'
            : (session.latestTime || session.phase || '刚刚')
        var latestNarrObj = (Array.isArray(session.narrations) && session.narrations.length > 0)
          ? session.narrations[session.narrations.length - 1]
          : { time: session.latestTime || '刚刚', text: session.latestNarration || '' }
        var fmtMsg = formatNarrationMessage(latestNarrObj, session, { isLatest: true })
        var line1Str = truncate(fmtMsg.stageLabel + ' · ' + fmtMsg.headline, g.line1Chars)
        var line2Str = truncate(fmtMsg.verification, g.line2Chars - 7) + ' · ' + fmtMsg.stepCount + '步流程 ›'
        var tagCol = isRowInFlight ? th.accent : engineColor(session.engine, session.status)

        // 单层圆弧包络可点按消息卡：点按消息主体直接进入格式化详细流程页
        pressBtn({
          x: g.x,
          y: g.y,
          w: g.w,
          h: g.h,
          radius: g.r,
          text: '',
          ariaLabel: '查看详细流程 ' + titleStr,
          kind: 'neutral',
          normal_color: th.surface,
          press_color: th.surfaceAlt,
          onClick: (function(s) {
            return function() {
              var lastStep = (Array.isArray(s.narrations) && s.narrations.length > 0) ? (s.narrations.length - 1) : 0
              push({
                url: 'page/logs',
                params: JSON.stringify({ id: s.id, step: lastStep, from: 'home' }),
                anim: true
              })
            }
          })(session)
        })

        var textColW = g.w - 78
        pressBtn({
          x: g.x + 14,
          y: g.y + 5,
          w: showRowRing ? (textColW - 76) : (textColW - 58),
          h: 20,
          radius: 6,
          text: titleStr,
          textSize: 13,
          color: isApproval ? th.approval : th.text,
          kind: 'ghost',
          normal_color: th.surface,
          align_h: align.LEFT,
          align_v: align.CENTER_V,
          onClick: (function(s) {
            return function() {
              push({ url: 'page/session', params: JSON.stringify({ id: s.id }), anim: true })
            }
          })(session)
        })

        if (showRowRing) {
          self._ringCleanups.push(
            waitingRing({
              cx: g.x + textColW - 52,
              cy: g.y + 15,
              r: 5,
              lineWidth: 1.8,
              color: tagCol
            })
          )
        }

        uiWidget(widget.TEXT, {
          x: px(g.x + textColW - 43),
          y: px(g.y + 6),
          w: px(52),
          h: px(18),
          text_size: px(11),
          color: tagCol,
          align_h: align.RIGHT,
          align_v: align.CENTER_V,
          text: timeOrTag
        })

        uiWidget(widget.TEXT, {
          x: px(g.x + 14),
          y: px(g.y + 25),
          w: px(textColW - 2),
          h: px(18),
          text_size: px(12),
          color: th.textNarration || th.text,
          align_h: align.LEFT,
          align_v: align.CENTER_V,
          text_style: text_style.ELLIPSIS,
          text: line1Str
        })

        uiWidget(widget.TEXT, {
          x: px(g.x + 14),
          y: px(g.y + 44),
          w: px(textColW - 2),
          h: px(16),
          text_size: px(11),
          color: th.textSecondary,
          align_h: align.LEFT,
          align_v: align.CENTER_V,
          text_style: text_style.ELLIPSIS,
          text: line2Str
        })

        pressBtn({
          x: g.x + g.w - 58,
          y: g.y + Math.round((g.h - 44) / 2),
          w: 50,
          h: 44,
          radius: 14,
          text: isApproval ? '审批' : '流程',
          textSize: 12,
          kind: isApproval ? 'danger' : 'neutral',
          normal_color: isApproval ? undefined : (th.surfaceAlt || th.keyboardKey),
          onClick: (function(s, needApprove) {
            return function() {
              if (needApprove) {
                push({ url: 'page/approval', params: JSON.stringify({ id: s.id }), anim: true })
              } else {
                var lastStep = (Array.isArray(s.narrations) && s.narrations.length > 0) ? (s.narrations.length - 1) : 0
                push({
                  url: 'page/logs',
                  params: JSON.stringify({ id: s.id, step: lastStep, from: 'home' }),
                  anim: true
                })
              }
            }
          })(session, isApproval)
        })
      }
      endScrollZone()

      if (win.hasOverflow) {
        pressBtn({
          x: 184,
          y: 350,
          w: 112,
          h: 20,
          radius: 10,
          text: win.rangeLabel,
          textSize: 11,
          color: th.textSecondary,
          kind: 'ghost',
          onClick: function() {
            var stepped = stepListOffset(win.offset, 1, view.length, VISIBLE_SLOTS, true)
            if (stepped.changed) {
              replace({
                url: 'page/home',
                params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
                anim: false,
                motion: stepped.motion
              })
            }
          }
        })
      }
    }

    // 6 点钟方向圆弧微笑底栏（两侧上扬 y=378，中键落于圆底 y=388，四角圆心距 <= 210px）
    pressBtn({
      x: 108,
      y: 378,
      w: 80,
      h: 34,
      radius: 17,
      text: '快捷宏',
      textSize: 13,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textSecondary,
      onClick: function() {
        push({ url: 'page/macros', anim: true })
      }
    })
    pressBtn({
      x: 196,
      y: 388,
      w: 88,
      h: 36,
      radius: 18,
      text: pendingList.length > 0 ? ('审批 ' + pendingList.length) : '审批',
      textSize: 13,
      kind: pendingList.length > 0 ? 'danger' : 'neutral',
      normal_color: pendingList.length > 0 ? undefined : th.surface,
      color: pendingList.length > 0 ? 0xffffff : th.textSecondary,
      onClick: function() {
        var targetId = pendingList.length > 0 ? pendingList[0].id : ''
        push({ url: 'page/approval', params: JSON.stringify({ id: targetId }), anim: true })
      }
    })
    pressBtn({
      x: 292,
      y: 378,
      w: 80,
      h: 34,
      radius: 17,
      text: '设置',
      textSize: 13,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textSecondary,
      onClick: function() {
        push({ url: 'page/settings', anim: true })
      }
    })

    // 触控手势与操作方向严格对齐：上下拖拽逐条滚动（每次 1 条），左右滑横向切筛选标签
    try {
      offGesture()
      self._gestureLastTs = 0
      onGesture({
        callback: function(e) {
          var now = Date.now()
          if (e === GESTURE_UP || e === GESTURE_DOWN) {
            if (now - self._gestureLastTs >= 65 && win.hasOverflow) {
              var delta = e === GESTURE_UP ? 1 : -1
              var stepped = stepListOffset(win.offset, delta, view.length, VISIBLE_SLOTS, false)
              if (stepped.changed) {
                self._gestureLastTs = now
                replace({
                  url: 'page/home',
                  params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
                  anim: false,
                  motion: stepped.motion
                })
              }
            }
            return true
          }
          if (e === GESTURE_LEFT || e === GESTURE_RIGHT) {
            if (now - self._gestureLastTs >= 180) {
              self._gestureLastTs = now
              if (e === GESTURE_LEFT && curFilterIdx < FILTER_ORDER.length - 1) {
                replace({
                  url: 'page/home',
                  params: JSON.stringify({ offset: 0, filter: FILTER_ORDER[curFilterIdx + 1] }),
                  anim: false,
                  motion: 'tab-right'
                })
              } else if (e === GESTURE_RIGHT && curFilterIdx > 0) {
                replace({
                  url: 'page/home',
                  params: JSON.stringify({ offset: 0, filter: FILTER_ORDER[curFilterIdx - 1] }),
                  anim: false,
                  motion: 'tab-left'
                })
              }
            }
            return true
          }
          return false
        }
      })
    } catch (e) {}

    // T-Rex 3 物理 UP/DOWN 键与表冠：每次滚动 1 条条目（触底/触顶仅局部列表弹性回弹）
    self._navCleanup = onNavCrownOrKey({
      onUp: function() {
        var stepped = stepListOffset(win.offset, -1, view.length, VISIBLE_SLOTS, false)
        if (stepped.changed) {
          hapticCrownTick()
          replace({
            url: 'page/home',
            params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
            anim: false,
            motion: 'roll-up'
          })
        }
      },
      onDown: function() {
        var stepped = stepListOffset(win.offset, 1, view.length, VISIBLE_SLOTS, false)
        if (stepped.changed) {
          hapticCrownTick()
          replace({
            url: 'page/home',
            params: JSON.stringify({ offset: stepped.nextOffset, filter: filter }),
            anim: false,
            motion: 'roll-down'
          })
        }
      }
    })

    // 实时云中继推送到达：采用原位静默同步（silent），不打断阅读焦点
    self._unsub = bridge.subscribe(function(evt) {
      if (evt && evt.type !== 'PUSH_APPROVAL') {
        replace({
          url: 'page/home',
          params: JSON.stringify({ offset: self.state.offset, filter: filter }),
          anim: false,
          motion: 'silent'
        })
      }
    })
  },

  onDestroy() {
    this._clearRings()
    try { if (this._navCleanup) this._navCleanup() } catch (e) {}
    try { if (this._unsub) this._unsub() } catch (e) {}
    try { offGesture() } catch (e) {}
  }
})
