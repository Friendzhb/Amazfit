import { createWidget, widget, text_style, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, push, replace } from '@zos/router'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { bridge } from '../utils/bridge'
import { storage } from '../utils/storage'
import { keepAwake } from '../utils/display'
import {
  theme,
  radialPageArc,
  bezelKeyArcs,
  engineColor,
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
import { stepListOffset } from '../utils/scrollMath'
import { hapticCrownTick } from '../utils/haptics'
import { buildSessionWorkflow } from '../utils/messageFormat'

var BODY_FONT_SIZES = [12, 13, 15]
var TITLE_FONT_SIZES = [13, 14, 16]

Page({
  state: { sessionId: '', step: -1, fontLevel: 1, from: '' },

  onInit(params) {
    var savedIdx = storage.getLogFontIdx()
    this.state.fontLevel = Math.max(0, Math.min(BODY_FONT_SIZES.length - 1, isNaN(savedIdx) ? 1 : savedIdx))
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      this.state.sessionId = p.id || ''
      if (p.from) this.state.from = String(p.from)
      if (p.step !== undefined && p.step !== null) {
        var parsedStep = parseInt(p.step, 10)
        if (!isNaN(parsedStep)) this.state.step = parsedStep
      } else if (p.offset !== undefined && p.offset !== null) {
        var parsedOff = parseInt(p.offset, 10)
        if (!isNaN(parsedOff)) this.state.step = parsedOff
      }
      if (p.fontIdx !== undefined) {
        var sf = parseInt(p.fontIdx, 10)
        if (!isNaN(sf) && sf >= 0 && sf < BODY_FONT_SIZES.length) {
          this.state.fontLevel = sf
        }
      }
    }
  },

  build() {
    var self = this
    var th = theme()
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
        text: '暂无流程记录'
      })
      pressBtn({ x: 180, y: 380, w: 120, h: 38, radius: 19, text: '返回', textSize: 15, kind: 'accent', onClick: function() { back() } })
      return
    }

    var workflow = buildSessionWorkflow(s)
    var steps = workflow.steps
    var total = Math.max(1, steps.length)
    var stepIdx = self.state.step >= 0 ? Math.min(total - 1, self.state.step) : workflow.focusedStepIdx
    self.state.step = stepIdx
    var curStep = steps[stepIdx]

    var engCol = engineColor(s.engine, s.status)
    var stepAccent = curStep.stageKey === 'approval'
      ? th.approval
      : curStep.stageKey === 'done'
        ? th.codex
        : engCol
    var bodySize = BODY_FONT_SIZES[self.state.fontLevel] || 13
    var titleSize = TITLE_FONT_SIZES[self.state.fontLevel] || 14

    // 3 点钟步骤进度光弧 + 9 点钟 UP/DOWN 按键提示弧
    radialPageArc({
      current: stepIdx,
      total: total,
      r: 230,
      color: stepAccent
    })
    bezelKeyArcs({
      canUp: stepIdx > 0,
      canDown: stepIdx < total - 1,
      r: 230,
      color: stepAccent
    })

    // 顶部会话与流程步骤计数（严格收束于顶部圆弦内 x=144..336, r <= 226）
    createWidget(widget.TEXT, {
      x: px(144),
      y: px(36),
      w: px(192),
      h: px(18),
      text_size: px(11),
      color: stepAccent,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: engineLabel(s.engine) + ' · 格式化流程 ' + curStep.no + '/' + (total < 10 ? '0' + total : total)
    })

    var cleanSessionTitle = (s.title || '').replace(/^(Antigravity|Claude|Codex|反重力)[：:\s]*/i, '')
    createWidget(widget.TEXT, {
      x: px(112),
      y: px(56),
      w: px(256),
      h: px(22),
      text_size: px(16),
      color: th.text,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: truncate(cleanSessionTitle || s.title, 14)
    })

    // 横向步骤流水线切换轨（x=86..394, y=82..106, r <= 216）：直观展示完整流程节点并支持点按直达
    createWidget(widget.FILL_RECT, {
      x: px(86),
      y: px(82),
      w: px(308),
      h: px(24),
      radius: px(12),
      color: th.trackBg || th.surface
    })

    var maxTabs = Math.min(4, total)
    var tabStart = 0
    if (total > maxTabs) {
      tabStart = Math.max(0, Math.min(total - maxTabs, stepIdx - 1))
    }
    var innerW = 304
    var tabGap = 2
    var tabW = Math.floor((innerW - (maxTabs - 1) * tabGap) / maxTabs)
    for (var ti = 0; ti < maxTabs; ti++) {
      ;(function(targetIdx, slotPos) {
        var stItem = steps[targetIdx]
        var isCur = targetIdx === stepIdx
        var shortPhase = stItem.phase.substring(0, 2)
        var tabKind = isCur
          ? (stItem.stageKey === 'approval' ? 'danger' : engineKind(s.engine))
          : 'ghost'
        pressBtn({
          x: 88 + slotPos * (tabW + tabGap),
          y: 84,
          w: tabW,
          h: 20,
          radius: 10,
          text: stItem.no + ' ' + shortPhase,
          textSize: 11,
          kind: tabKind,
          normal_color: isCur ? undefined : (th.trackBg || th.surface),
          color: isCur ? undefined : th.textSecondary,
          tabGroup: 'logs-step',
          tabActive: isCur,
          onClick: function() {
            if (isCur) return
            hapticCrownTick()
            replace({
              url: 'page/logs',
              params: JSON.stringify({
                id: s.id,
                step: targetIdx,
                fontIdx: self.state.fontLevel,
                from: self.state.from
              }),
              anim: false,
              motion: targetIdx > stepIdx ? 'tab-right' : 'tab-left'
            })
          }
        })
      })(tabStart + ti, ti)
    }

    // 赤道格式化流程详情舱外框保持静止（x=50..430, y=112..354, radius=22, r <= 221），仅舱内步骤条目逐条切换
    createWidget(widget.FILL_RECT, {
      x: px(50),
      y: px(112),
      w: px(380),
      h: px(242),
      radius: px(22),
      color: th.surface
    })

    beginScrollZone({ top: 116, bottom: 350 })
    setScrollItemKey('flow_step_' + stepIdx)

    // 1. 步骤阶段与状态行
    uiWidget(widget.TEXT, {
      x: px(68),
      y: px(120),
      w: px(196),
      h: px(20),
      text_size: px(12),
      color: stepAccent,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text: '步骤 ' + curStep.no + ' · ' + curStep.phase
    })

    var statusCol = curStep.status === 'pending'
      ? th.approval
      : curStep.status === 'done'
        ? th.codex
        : curStep.status === 'blocked'
          ? th.approval
          : th.accent
    uiWidget(widget.TEXT, {
      x: px(264),
      y: px(120),
      w: px(148),
      h: px(20),
      text_size: px(11),
      color: statusCol,
      align_h: align.RIGHT,
      align_v: align.CENTER_V,
      text: curStep.statusLabel + ' · ' + curStep.time
    })

    uiWidget(widget.FILL_RECT, {
      x: px(68),
      y: px(144),
      w: px(344),
      h: px(1),
      color: th.hairline || th.surfaceAlt
    })

    // 2. [动作] 结构化标题
    uiWidget(widget.TEXT, {
      x: px(68),
      y: px(151),
      w: px(36),
      h: px(22),
      text_size: px(11),
      color: th.textSecondary,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text: '动作'
    })
    uiWidget(widget.TEXT, {
      x: px(108),
      y: px(151),
      w: px(304),
      h: px(22),
      text_size: px(titleSize),
      color: th.text,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text_style: text_style.ELLIPSIS,
      text: truncate(curStep.title, 21)
    })

    // 3. [详情] 分点格式化执行要点
    uiWidget(widget.TEXT, {
      x: px(68),
      y: px(179),
      w: px(36),
      h: px(20),
      text_size: px(11),
      color: th.textSecondary,
      align_h: align.LEFT,
      align_v: align.TOP,
      text: '流程'
    })

    var formattedBullets = []
    var maxClauses = Math.min(3, curStep.clauses.length)
    for (var ci = 0; ci < maxClauses; ci++) {
      formattedBullets.push((ci + 1) + ') ' + truncate(curStep.clauses[ci], 23))
    }
    uiWidget(widget.TEXT, {
      x: px(108),
      y: px(178),
      w: px(304),
      h: px(72),
      text_size: px(bodySize),
      color: th.textNarration || th.text,
      align_h: align.LEFT,
      align_v: align.TOP,
      text_style: text_style.WRAP,
      text: formattedBullets.join('\n')
    })

    uiWidget(widget.FILL_RECT, {
      x: px(68),
      y: px(254),
      w: px(344),
      h: px(1),
      color: th.hairline || th.surfaceAlt
    })

    // 4. [命令 / 目标] 结构化代码与文件盒
    var hasCmd = Boolean(curStep.command)
    uiWidget(widget.TEXT, {
      x: px(68),
      y: px(264),
      w: px(36),
      h: px(20),
      text_size: px(11),
      color: th.textSecondary,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text: hasCmd ? '命令' : '目标'
    })
    uiWidget(widget.FILL_RECT, {
      x: px(106),
      y: px(261),
      w: px(306),
      h: px(44),
      radius: px(10),
      color: th.trackBg || th.surfaceAlt
    })
    uiWidget(widget.TEXT, {
      x: px(116),
      y: px(265),
      w: px(286),
      h: px(36),
      text_size: px(11),
      color: hasCmd ? th.accent : engCol,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text_style: text_style.WRAP,
      text: truncate(hasCmd ? ('$ ' + curStep.command) : curStep.target, 44)
    })

    // 5. [校验] 结果与行数指标
    uiWidget(widget.TEXT, {
      x: px(68),
      y: px(315),
      w: px(36),
      h: px(22),
      text_size: px(11),
      color: th.textSecondary,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text: '校验'
    })
    uiWidget(widget.TEXT, {
      x: px(108),
      y: px(315),
      w: px(304),
      h: px(22),
      text_size: px(12),
      color: curStep.status === 'pending' ? th.approval : th.codex,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text_style: text_style.ELLIPSIS,
      text: truncate(curStep.verification, 26)
    })
    endScrollZone()

    function stepFlow(delta) {
      var stepped = stepListOffset(stepIdx, delta, total, 1, false)
      if (stepped.changed) {
        hapticCrownTick()
        replace({
          url: 'page/logs',
          params: JSON.stringify({
            id: s.id,
            step: stepped.nextOffset,
            fontIdx: self.state.fontLevel,
            from: self.state.from
          }),
          anim: false,
          motion: stepped.motion
        })
      }
    }

    // 6 点钟圆弧阶梯五键导航栏（x=98..382, y=366..377, 四角圆心距 <= 205px）
    var btnW = 52
    var gap = 6
    var sx = 240 - (5 * btnW + 4 * gap) / 2
    var btnYs = [366, 373, 377, 373, 366]
    var isPendingApproval = s.status === 'waiting_approval' && s.pendingApproval

    pressBtn({
      x: sx,
      y: btnYs[0],
      w: btnW,
      h: 30,
      radius: 15,
      text: '返回',
      textSize: 12,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textSecondary,
      onClick: function() { back() }
    })
    pressBtn({
      x: sx + (btnW + gap),
      y: btnYs[1],
      w: btnW,
      h: 30,
      radius: 15,
      text: '上步',
      textSize: 12,
      kind: 'neutral',
      normal_color: th.surface,
      color: stepIdx > 0 ? th.text : th.textSecondary,
      onClick: function() { stepFlow(-1) }
    })
    pressBtn({
      x: sx + 2 * (btnW + gap),
      y: btnYs[2],
      w: btnW,
      h: 30,
      radius: 15,
      text: '下步',
      textSize: 12,
      kind: 'neutral',
      normal_color: th.surface,
      color: stepIdx < total - 1 ? th.text : th.textSecondary,
      onClick: function() { stepFlow(1) }
    })
    pressBtn({
      x: sx + 3 * (btnW + gap),
      y: btnYs[3],
      w: btnW,
      h: 30,
      radius: 15,
      text: isPendingApproval ? '审批' : '操作',
      textSize: 12,
      kind: isPendingApproval ? 'danger' : 'neutral',
      normal_color: isPendingApproval ? undefined : th.surface,
      color: isPendingApproval ? 0xffffff : th.accent,
      onClick: function() {
        if (isPendingApproval) {
          push({ url: 'page/approval', params: JSON.stringify({ id: s.id }), anim: true })
        } else if (self.state.from === 'session') {
          back()
        } else {
          push({ url: 'page/session', params: JSON.stringify({ id: s.id }), anim: true })
        }
      }
    })
    pressBtn({
      x: sx + 4 * (btnW + gap),
      y: btnYs[4],
      w: btnW,
      h: 30,
      radius: 15,
      text: '字号',
      textSize: 12,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textSecondary,
      onClick: function() {
        var nf = (self.state.fontLevel + 1) % BODY_FONT_SIZES.length
        storage.setLogFontIdx(nf)
        replace({
          url: 'page/logs',
          params: JSON.stringify({
            id: s.id,
            step: stepIdx,
            fontIdx: nf,
            from: self.state.from
          }),
          anim: false,
          motion: 'silent'
        })
      }
    })

    // 触控手势与表冠/实体键：上下或左右滑动均顺畅切换流程步骤，在首步右滑返回上一页
    try {
      offGesture()
      onGesture({
        callback: function(e) {
          if (e === GESTURE_UP || e === GESTURE_LEFT) {
            if (stepIdx < total - 1) {
              stepFlow(1)
              return true
            }
            return e === GESTURE_UP
          }
          if (e === GESTURE_DOWN) {
            stepFlow(-1)
            return true
          }
          if (e === GESTURE_RIGHT) {
            if (stepIdx > 0) {
              stepFlow(-1)
              return true
            }
            return false
          }
          return false
        }
      })
    } catch (e) {}

    self._navCleanup = onNavCrownOrKey({
      onUp: function() { stepFlow(-1) },
      onDown: function() { stepFlow(1) }
    })

    self._unsub = bridge.subscribe(function() {
      var refreshed = bridge.getSessionById(self.state.sessionId)
      var nextWf = refreshed ? buildSessionWorkflow(refreshed) : null
      var latestIdx = nextWf ? Math.max(0, nextWf.totalSteps - 1) : 0
      replace({
        url: 'page/logs',
        params: JSON.stringify({
          id: s.id,
          step: latestIdx,
          fontIdx: self.state.fontLevel,
          from: self.state.from
        }),
        anim: false,
        motion: 'silent'
      })
    })
  },

  onDestroy() {
    try { if (this._navCleanup) this._navCleanup() } catch (e) {}
    try { if (this._unsub) this._unsub() } catch (e) {}
    try { offGesture() } catch (e) {}
  }
})
