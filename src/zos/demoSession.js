import { createWidget, widget, text_style, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, push, replace } from '@zos/router'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { bridge } from '../../utils/bridge'
import { keepAwake } from '../../utils/display'
import {
  theme,
  radialPageArc,
  bezelKeyArcs,
  waitingRing,
  engineColor,
  engineKind,
  engineLabel,
  pressBtn,
  truncate,
  onNavCrownOrKey,
  confirmOverlay,
  beginScrollZone,
  setScrollItemKey,
  endScrollZone,
  uiWidget
} from '../../utils/ui'
import { clampListOffset, stepListOffset } from '../../utils/scrollMath'
import { hapticCrownTick } from '../../utils/haptics'
import { buildSessionWorkflow, formatNarrationMessage } from '../../utils/messageFormat'

Page({
  state: { sessionId: '', tab: 'live', cursor: 0 },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.sessionId = p.id || ''
      if (p.tab === 'diff' || p.tab === 'live') this.state.tab = p.tab
      if (p.cursor !== undefined) this.state.cursor = parseInt(p.cursor) || 0
    }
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
    keepAwake()

    var s = bridge.getSessionById(self.state.sessionId)
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    if (!s) {
      createWidget(widget.TEXT, {
        x: px(120),
        y: px(200),
        w: px(240),
        h: px(36),
        text_size: px(18),
        color: th.text,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: '项目会话不存在'
      })
      pressBtn({ x: 180, y: 380, w: 120, h: 38, radius: 19, text: '返回', textSize: 15, kind: 'accent', onClick: function() { back() } })
      return
    }

    var engCol = engineColor(s.engine, s.status)
    var isWaiting = s.status === 'waiting_approval' && s.pendingApproval
    var isRunning = s.status === 'running'
    var sessionInFlight = bridge.isAwaitingPush(s.id)
    var curTab = self.state.tab || 'live'
    var narrations = Array.isArray(s.narrations) && s.narrations.length > 0
      ? s.narrations.slice().reverse()
      : [{ time: s.latestTime || '刚刚', text: s.latestNarration || '等待 AI 输出中文动态...' }]

    var files = Array.isArray(s.changedFiles) ? s.changedFiles : []
    var diffVisibleSlots = 4
    var maxCursor = curTab === 'live'
      ? Math.max(0, narrations.length - 1)
      : Math.max(0, files.length - diffVisibleSlots)
    var cursor = Math.min(Math.max(0, self.state.cursor || 0), maxCursor)
    var diffWin = clampListOffset(cursor, files.length, diffVisibleSlots)

    if (sessionInFlight) {
      self._ringCleanups.push(
        waitingRing({
          cx: 240,
          cy: 240,
          r: 235,
          lineWidth: 2.5,
          span: 78,
          trackAlpha: 52,
          color: engCol
        })
      )
    }

    // 3 点钟历史播报/文件游标弧 + 9 点钟 UP/DOWN 按键弧
    radialPageArc({
      current: curTab === 'live' ? cursor : diffWin.offset,
      total: curTab === 'live' ? narrations.length : diffWin.totalSteps,
      r: 230,
      color: engCol
    })
    bezelKeyArcs({
      canUp: cursor > 0,
      canDown: cursor < maxCursor,
      r: 230,
      color: engCol
    })

    // 顶部引擎与真实 Git 行数（严格收束在 y=36 弦宽内 x=136..344）
    createWidget(widget.TEXT, {
      x: px(136),
      y: px(36),
      w: px(208),
      h: px(18),
      text_size: px(11),
      color: engCol,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: engineLabel(s.engine) + ' · ' + (sessionInFlight ? '推送中' : (s.phase || '播报中')) + ' · +' + (s.diffAdd || 0) + '/-' + (s.diffDel || 0)
    })

    createWidget(widget.TEXT, {
      x: px(106),
      y: px(57),
      w: px(268),
      h: px(24),
      text_size: px(17),
      color: th.text,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: truncate(s.title, 14)
    })

    createWidget(widget.TEXT, {
      x: px(90),
      y: px(81),
      w: px(300),
      h: px(17),
      text_size: px(11),
      color: th.textSecondary,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: truncate((s.relayNode || s.workspace) + ' · ' + (s.branch || 'main'), 30)
    })

    // 一体化圆弧分段切换槽：AI 实时播报 / 改动文件（y=102..130, radius=14）
    createWidget(widget.FILL_RECT, {
      x: px(92),
      y: px(102),
      w: px(296),
      h: px(28),
      radius: px(14),
      color: th.trackBg || th.surface
    })
    pressBtn({
      x: 94,
      y: 104,
      w: 144,
      h: 24,
      radius: 12,
      text: 'AI 实时播报 (' + narrations.length + ')',
      textSize: 12,
      kind: curTab === 'live' ? engineKind(s.engine) : 'ghost',
      normal_color: curTab === 'live' ? undefined : (th.trackBg || th.surface),
      color: curTab === 'live' ? undefined : th.textSecondary,
      onClick: function() {
        if (curTab === 'live') return
        replace({
          url: 'page/session',
          params: JSON.stringify({ id: s.id, tab: 'live', cursor: 0 }),
          anim: false,
          motion: 'tab-left'
        })
      }
    })
    pressBtn({
      x: 242,
      y: 104,
      w: 144,
      h: 24,
      radius: 12,
      text: '改动文件',
      textSize: 12,
      kind: curTab === 'diff' ? engineKind(s.engine) : 'ghost',
      normal_color: curTab === 'diff' ? undefined : (th.trackBg || th.surface),
      color: curTab === 'diff' ? undefined : th.textSecondary,
      onClick: function() {
        if (curTab === 'diff') return
        replace({
          url: 'page/session',
          params: JSON.stringify({ id: s.id, tab: 'diff', cursor: 0 }),
          anim: false,
          motion: 'tab-right'
        })
      }
    })

    var workflow = buildSessionWorkflow(s)
    var activeChronoStep = curTab === 'live'
      ? Math.max(0, Math.min(workflow.totalSteps - 1, narrations.length >= 2 ? (narrations.length - 1 - cursor) : (workflow.totalSteps - 1)))
      : (workflow.totalSteps - 1)

    function openDetailedFlow() {
      push({
        url: 'page/logs',
        params: JSON.stringify({ id: s.id, step: activeChronoStep, from: 'session' }),
        anim: true
      })
    }

    // 赤道加宽阅读舱外框（x=46..428, w=382, y=135..297, radius=22）：点击阅读舱直接进入当前消息的格式化详细流程
    if (curTab === 'live') {
      pressBtn({
        x: 46,
        y: 135,
        w: 382,
        h: 162,
        radius: 22,
        text: '',
        ariaLabel: '点按查看当前消息的格式化详细流程',
        kind: 'neutral',
        normal_color: th.surface,
        press_color: th.surfaceAlt,
        onClick: openDetailedFlow
      })
    } else {
      createWidget(widget.FILL_RECT, {
        x: px(46),
        y: px(135),
        w: px(382),
        h: px(162),
        radius: px(22),
        color: th.surface
      })
    }

    beginScrollZone({ top: 139, bottom: 293 })
    if (curTab === 'live') {
      setScrollItemKey('live_' + cursor)
      var currentMsg = narrations[cursor]
      var fmt = formatNarrationMessage(currentMsg, s, { isLatest: cursor === 0 })

      if (s.awaitingFirstPush && sessionInFlight && cursor === 0) {
        self._ringCleanups.push(
          waitingRing({
            cx: 237,
            cy: 176,
            r: 16,
            lineWidth: 2.8,
            color: engCol
          })
        )
        uiWidget(widget.TEXT, {
          x: px(64),
          y: px(206),
          w: px(346),
          h: px(22),
          text_size: px(14),
          color: th.text,
          align_h: align.CENTER_H,
          align_v: align.CENTER_V,
          text: '指令已送达 · 正在等待 AI 推送中文进展…'
        })
        uiWidget(widget.TEXT, {
          x: px(68),
          y: px(233),
          w: px(338),
          h: px(42),
          text_size: px(11),
          color: th.textSecondary,
          align_h: align.CENTER_H,
          align_v: align.TOP,
          text_style: text_style.WRAP,
          text: truncate(fmt.headline + ' · 点按查看流程 ›', 46)
        })
      } else {
        var showCabinRing = cursor === 0 && (sessionInFlight || (isRunning && !isWaiting))
        if (showCabinRing) {
          self._ringCleanups.push(
            waitingRing({
              cx: 72,
              cy: 152,
              r: 5.5,
              lineWidth: 1.9,
              color: sessionInFlight ? th.accent : engCol
            })
          )
        }

        uiWidget(widget.TEXT, {
          x: px(showCabinRing ? 85 : 64),
          y: px(143),
          w: px(showCabinRing ? 202 : 218),
          h: px(18),
          text_size: px(11),
          color: sessionInFlight ? th.accent : (fmt.stageKey === 'approval' ? th.approval : engCol),
          align_h: align.LEFT,
          align_v: align.CENTER_V,
          text: (sessionInFlight ? '接收推送 · ' : (fmt.stageLabel + ' · ')) + (fmt.time || '')
        })

        uiWidget(widget.TEXT, {
          x: px(290),
          y: px(143),
          w: px(120),
          h: px(18),
          text_size: px(11),
          color: th.textSecondary,
          align_h: align.RIGHT,
          align_v: align.CENTER_V,
          text: '消息 ' + (cursor + 1) + '/' + narrations.length + ' · UP/DN'
        })

        uiWidget(widget.TEXT, {
          x: px(64),
          y: px(164),
          w: px(346),
          h: px(22),
          text_size: px(14),
          color: th.text,
          align_h: align.LEFT,
          align_v: align.CENTER_V,
          text_style: text_style.ELLIPSIS,
          text: truncate(fmt.headline, 23)
        })

        var bulletLines = []
        for (var bi = 0; bi < Math.min(2, fmt.clauses.length); bi++) {
          bulletLines.push((bi + 1) + '. ' + truncate(fmt.clauses[bi], 24))
        }
        uiWidget(widget.TEXT, {
          x: px(64),
          y: px(189),
          w: px(346),
          h: px(52),
          text_size: px(12),
          color: th.textNarration || th.text,
          align_h: align.LEFT,
          align_v: align.TOP,
          text_style: text_style.WRAP,
          text: bulletLines.join('\n')
        })

        uiWidget(widget.FILL_RECT, {
          x: px(64),
          y: px(246),
          w: px(346),
          h: px(1),
          color: th.hairline || th.surfaceAlt
        })

        uiWidget(widget.TEXT, {
          x: px(64),
          y: px(254),
          w: px(236),
          h: px(28),
          text_size: px(11),
          color: th.textSecondary,
          align_h: align.LEFT,
          align_v: align.CENTER_V,
          text_style: text_style.ELLIPSIS,
          text: truncate((fmt.command ? ('$ ' + fmt.command) : fmt.target), 25)
        })

        uiWidget(widget.TEXT, {
          x: px(302),
          y: px(254),
          w: px(108),
          h: px(28),
          text_size: px(11),
          color: th.accent,
          align_h: align.RIGHT,
          align_v: align.CENTER_V,
          text: '详细流程 (' + workflow.totalSteps + '步) ›'
        })
      }
    } else {
      if (files.length > 0) {
        for (var fi = 0; fi < diffVisibleSlots; fi++) {
          var fItem = files[diffWin.start + fi]
          if (!fItem) break
          setScrollItemKey('file_' + (diffWin.start + fi) + '_' + fItem.path)
          var fy = 148 + fi * 34
          uiWidget(widget.TEXT, {
            x: px(64),
            y: px(fy),
            w: px(250),
            h: px(26),
            text_size: px(13),
            color: th.textNarration || th.text,
            align_h: align.LEFT,
            align_v: align.CENTER_V,
            text_style: text_style.ELLIPSIS,
            text: truncate(fItem.path, 25)
          })
          uiWidget(widget.TEXT, {
            x: px(316),
            y: px(fy),
            w: px(94),
            h: px(26),
            text_size: px(12),
            color: engCol,
            align_h: align.RIGHT,
            align_v: align.CENTER_V,
            text: '+' + fItem.add + ' / -' + fItem.del
          })
        }
      } else {
        setScrollItemKey('diff_empty')
        uiWidget(widget.TEXT, {
          x: px(64),
          y: px(198),
          w: px(346),
          h: px(32),
          text_size: px(13),
          color: th.textSecondary,
          align_h: align.CENTER_H,
          align_v: align.CENTER_V,
          text: '当前工作区尚无未提交的 Git 文件改动'
        })
      }
    }
    endScrollZone()

    // 阶梯内收圆弦按键矩阵：随 y 向下逐层向圆心收缩（w: 162 -> 146 -> 114）
    if (isWaiting) {
      pressBtn({
        x: 72,
        y: 304,
        w: 162,
        h: 36,
        radius: 14,
        text: '批准执行',
        textSize: 15,
        kind: 'codex',
        onClick: function() {
          bridge.resolveApproval(s.id, true)
          replace({
            url: 'page/session',
            params: JSON.stringify({ id: s.id, tab: 'live', cursor: 0 }),
            anim: false,
            motion: 'approve-pass'
          })
        }
      })
      pressBtn({
        x: 246,
        y: 304,
        w: 162,
        h: 36,
        radius: 14,
        text: '拒绝拦截',
        textSize: 15,
        kind: 'danger',
        onClick: function() {
          bridge.resolveApproval(s.id, false)
          replace({
            url: 'page/session',
            params: JSON.stringify({ id: s.id, tab: 'live', cursor: 0 }),
            anim: false,
            motion: 'approve-block'
          })
        }
      })
    } else {
      pressBtn({
        x: 72,
        y: 304,
        w: 162,
        h: 36,
        radius: 14,
        text: isRunning ? '暂停任务' : '继续运行',
        textSize: 14,
        kind: 'accent',
        onClick: function() {
          bridge.controlSession(s.id, isRunning ? 'pause' : 'resume')
          replace({
            url: 'page/session',
            params: JSON.stringify({ id: s.id, tab: curTab, cursor: 0 }),
            anim: false,
            motion: 'silent'
          })
        }
      })
      pressBtn({
        x: 246,
        y: 304,
        w: 162,
        h: 36,
        radius: 14,
        text: '追加指令',
        textSize: 14,
        kind: 'neutral',
        normal_color: th.surface,
        color: th.antigravity,
        onClick: function() {
          push({
            url: 'page/prompt',
            params: JSON.stringify({ sessionId: s.id, engine: s.engine }),
            anim: true
          })
        }
      })
    }

    pressBtn({
      x: 88,
      y: 346,
      w: 146,
      h: 34,
      radius: 14,
      text: '详细流程 (' + workflow.totalSteps + ')',
      textSize: 13,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textNarration || th.text,
      onClick: openDetailedFlow
    })

    pressBtn({
      x: 246,
      y: 346,
      w: 146,
      h: 34,
      radius: 14,
      text: '跑单元测试',
      textSize: 13,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textNarration || th.text,
      onClick: function() {
        bridge.controlSession(s.id, 'run_tests')
        replace({
          url: 'page/session',
          params: JSON.stringify({ id: s.id, tab: 'live', cursor: 0 }),
          anim: false,
          motion: 'silent'
        })
      }
    })

    // 6 点钟圆底双键（x=120..360，圆角半径 16，距离表圈留足 26px 安全余量）
    pressBtn({
      x: 120,
      y: 386,
      w: 114,
      h: 32,
      radius: 16,
      text: '返回',
      textSize: 13,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textSecondary,
      onClick: function() { back() }
    })

    pressBtn({
      x: 246,
      y: 386,
      w: 114,
      h: 32,
      radius: 16,
      text: '终止轮次',
      textSize: 13,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.approval,
      onClick: function() {
        confirmOverlay({
          title: '终止当前任务',
          message: '将停止远端正在运行的命令',
          confirmText: '确认终止',
          onConfirm: function() {
            bridge.controlSession(s.id, 'stop')
            replace({
              url: 'page/session',
              params: JSON.stringify({ id: s.id, tab: curTab, cursor: 0 }),
              anim: false,
              motion: 'approve-block'
            })
          },
          onCancel: function() {
            replace({
              url: 'page/session',
              params: JSON.stringify({ id: s.id, tab: curTab, cursor: cursor }),
              anim: false,
              motion: 'silent'
            })
          }
        })
      }
    })

    function stepCabinCursor(delta) {
      var totalLen = curTab === 'live' ? narrations.length : files.length
      var slots = curTab === 'live' ? 1 : diffVisibleSlots
      var stepped = stepListOffset(cursor, delta, totalLen, slots, false)
      if (stepped.changed) {
        hapticCrownTick()
        replace({
          url: 'page/session',
          params: JSON.stringify({ id: s.id, tab: curTab, cursor: stepped.nextOffset }),
          anim: false,
          motion: stepped.motion
        })
      }
    }

    // 触控手势适配操作逻辑：左右滑仅切换阅读舱内标签内容（在首标签右滑则自然返回主表盘）
    try {
      offGesture()
      onGesture({
        callback: function(e) {
          if (e === GESTURE_LEFT && curTab === 'live') {
            replace({
              url: 'page/session',
              params: JSON.stringify({ id: s.id, tab: 'diff', cursor: 0 }),
              anim: false,
              motion: 'tab-right'
            })
            return true
          }
          if (e === GESTURE_RIGHT && curTab === 'diff') {
            replace({
              url: 'page/session',
              params: JSON.stringify({ id: s.id, tab: 'live', cursor: 0 }),
              anim: false,
              motion: 'tab-left'
            })
            return true
          }
          if (e === GESTURE_UP) {
            stepCabinCursor(1)
            return true
          }
          if (e === GESTURE_DOWN) {
            stepCabinCursor(-1)
            return true
          }
          return false
        }
      })
    } catch (e) {}

    // 侧键 UP/DOWN 与表冠上下滚轮：仅滚动阅读舱内每条历史中文播报或改动文件
    self._navCleanup = onNavCrownOrKey({
      onUp: function() { stepCabinCursor(-1) },
      onDown: function() { stepCabinCursor(1) }
    })

    // 收到新的 AI 中文播报或推送状态更新时静默原位刷新
    self._unsub = bridge.subscribe(function() {
      replace({
        url: 'page/session',
        params: JSON.stringify({ id: s.id, tab: curTab, cursor: 0 }),
        anim: false,
        motion: 'silent'
      })
    })
  },

  onDestroy() {
    this._clearRings()
    try { if (this._navCleanup) this._navCleanup() } catch (e) {}
    try { if (this._unsub) this._unsub() } catch (e) {}
    try { offGesture() } catch (e) {}
  }
})
