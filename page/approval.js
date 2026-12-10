import { createWidget, widget, align, text_style } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace } from '@zos/router'
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import {
  theme,
  radialPageArc,
  bezelKeyArcs,
  engineLabel,
  pressBtn,
  truncate,
  onNavCrownOrKey,
  beginScrollZone,
  setScrollItemKey,
  endScrollZone,
  uiWidget
} from '../utils/ui'
import { hapticCrownTick } from '../utils/haptics'

function createVibrator() {
  try {
    var v = new Vibrator()
    v.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    return v
  } catch (e) {
    return null
  }
}

Page({
  state: {
    targetId: '',
    index: 0,
    vibrator: null,
    pulseTimer: null,
    vibrating: false
  },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      if (p.id) this.state.targetId = p.id
      if (p.index !== undefined) this.state.index = parseInt(p.index) || 0
    }
  },

  _startAlertVibration() {
    var gw = bridge.getGateway()
    if (!gw.autoVibrate) return
    var self = this
    self.state.vibrator = createVibrator()
    if (!self.state.vibrator) return
    self.state.vibrating = true
    var count = 0
    function tick() {
      if (!self.state.vibrating || count >= 4) {
        self._stopVibration()
        return
      }
      count++
      try { self.state.vibrator.start() } catch (e) {}
      self.state.pulseTimer = setTimeout(function() {
        try { if (self.state.vibrator) self.state.vibrator.stop() } catch (e) {}
        if (self.state.vibrating) {
          self.state.pulseTimer = setTimeout(tick, 180)
        }
      }, 180)
    }
    tick()
  },

  _stopVibration() {
    this.state.vibrating = false
    if (this.state.pulseTimer) {
      clearTimeout(this.state.pulseTimer)
      this.state.pulseTimer = null
    }
    if (this.state.vibrator) {
      try { this.state.vibrator.stop() } catch (e) {}
      this.state.vibrator = null
    }
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()

    var pending = bridge.getPendingApprovals()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    if (pending.length === 0) {
      createWidget(widget.TEXT, {
        x: px(76),
        y: px(176),
        w: px(328),
        h: px(38),
        text_size: px(25),
        color: th.codex,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: '全部审批已处理完毕'
      })
      createWidget(widget.TEXT, {
        x: px(68),
        y: px(222),
        w: px(344),
        h: px(30),
        text_size: px(19),
        color: th.textSecondary,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
        text: 'Codex · Claude · Antigravity 均正常'
      })
      pressBtn({
        x: 152,
        y: 382,
        w: 176,
        h: 45,
        radius: 18,
        text: '返回目录',
        textSize: 22,
        kind: 'accent',
        onClick: function() { back() }
      })
      return
    }

    var idx = self.state.index
    if (self.state.targetId) {
      for (var i = 0; i < pending.length; i++) {
        if (pending[i].id === self.state.targetId) {
          idx = i
          break
        }
      }
    }
    if (idx < 0 || idx >= pending.length) idx = 0
    var item = pending[idx]
    var apr = item.pendingApproval || { risk: 'SHELL', summary: '请求执行远端操作', command: '' }

    // 3 点钟审批队列游标弧 + 9 点钟 UP/DOWN 队列切换弧
    radialPageArc({
      current: idx,
      total: pending.length,
      r: 230,
      color: th.approval
    })
    if (pending.length > 1) {
      bezelKeyArcs({
        canUp: idx > 0,
        canDown: idx < pending.length - 1,
        r: 230,
        color: th.approval
      })
    }

    // 局部滚动视窗（y=34..262）：仅待审批条目信息与命令舱滚动，下方「允许执行 / 拒绝拦截 / 稍后处理」按键保持固定不动
    beginScrollZone({ top: 34, bottom: 262 })
    setScrollItemKey(item.id)

    // 顶部风险标识与队列计数（严格收于顶部圆弦内）
    uiWidget(widget.TEXT, {
      x: px(118),
      y: px(37),
      w: px(244),
      h: px(28),
      text_size: px(19),
      color: th.approval,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: engineLabel(item.engine) + ' · ' + apr.risk + ' (' + (idx + 1) + '/' + pending.length + ')'
    })

    uiWidget(widget.TEXT, {
      x: px(84),
      y: px(64),
      w: px(312),
      h: px(32),
      text_size: px(23),
      color: th.text,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: truncate(item.title, 13)
    })

    uiWidget(widget.TEXT, {
      x: px(72),
      y: px(97),
      w: px(336),
      h: px(26),
      text_size: px(18),
      color: th.textSecondary,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: truncate(apr.summary, 18)
    })

    // 赤道加宽待执行命令视窗（x=48..432, w=384, radius=22）
    uiWidget(widget.FILL_RECT, {
      x: px(48),
      y: px(126),
      w: px(384),
      h: px(132),
      radius: px(22),
      color: th.surface
    })
    uiWidget(widget.TEXT, {
      x: px(66),
      y: px(138),
      w: px(348),
      h: px(108),
      text_size: px(19),
      color: th.accent,
      align_h: align.LEFT,
      align_v: align.TOP,
      text_style: text_style.WRAP,
      text: '$ ' + apr.command
    })
    endScrollZone()

    // 批准 / 拒绝大热区圆弧双键（语义化动作过渡：放行上扬释放 / 拒绝侧向拦截）
    pressBtn({
      x: 68,
      y: 272,
      w: 164,
      h: 52,
      radius: 20,
      text: '允许执行',
      textSize: 21,
      kind: 'codex',
      onClick: function() {
        self._stopVibration()
        bridge.resolveApproval(item.id, true)
        var left = bridge.getPendingApprovals()
        if (left.length > 0) {
          replace({
            url: 'page/approval',
            params: JSON.stringify({ index: 0 }),
            anim: false,
            motion: 'approve-pass'
          })
        } else {
          back({ motion: 'approve-pass' })
        }
      }
    })

    pressBtn({
      x: 248,
      y: 272,
      w: 164,
      h: 52,
      radius: 20,
      text: '拒绝拦截',
      textSize: 21,
      kind: 'danger',
      onClick: function() {
        self._stopVibration()
        bridge.resolveApproval(item.id, false)
        var left = bridge.getPendingApprovals()
        if (left.length > 0) {
          replace({
            url: 'page/approval',
            params: JSON.stringify({ index: 0 }),
            anim: false,
            motion: 'approve-block'
          })
        } else {
          back({ motion: 'approve-block' })
        }
      }
    })

    if (pending.length > 1) {
      pressBtn({
        x: 114,
        y: 336,
        w: 252,
        h: 38,
        radius: 18,
        text: '下一条待批 (' + ((idx + 1) % pending.length + 1) + '/' + pending.length + ')',
        textSize: 18,
        kind: 'neutral',
        normal_color: th.surface,
        onClick: function() {
          self._stopVibration()
          replace({
            url: 'page/approval',
            params: JSON.stringify({ index: (idx + 1) % pending.length }),
            anim: false,
            motion: 'roll-down'
          })
        }
      })
    }

    pressBtn({
      x: 162,
      y: 384,
      w: 156,
      h: 40,
      radius: 18,
      text: '稍后处理',
      textSize: 19,
      kind: 'neutral',
      normal_color: th.surface,
      color: th.textSecondary,
      onClick: function() {
        self._stopVibration()
        back()
      }
    })

    self._startAlertVibration()

    self._navCleanup = onNavCrownOrKey({
      enableGesture: true,
      onUp: function() {
        if (pending.length > 1 && idx > 0) {
          self._stopVibration()
          hapticCrownTick()
          replace({
            url: 'page/approval',
            params: JSON.stringify({ index: idx - 1 }),
            anim: false,
            motion: 'roll-up'
          })
        }
      },
      onDown: function() {
        if (pending.length > 1 && idx < pending.length - 1) {
          self._stopVibration()
          hapticCrownTick()
          replace({
            url: 'page/approval',
            params: JSON.stringify({ index: idx + 1 }),
            anim: false,
            motion: 'roll-down'
          })
        }
      }
    })
  },

  onDestroy() {
    this._stopVibration()
    try { if (this._navCleanup) this._navCleanup() } catch (e) {}
  }
})
