import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back } from '@zos/router'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import { theme, titleBar, pressBtn } from '../utils/ui'

Page({
  build() {
    var th = theme()
    keepAwake()

    var m = bridge.getMetrics()
    var gw = bridge.getGateway()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('远控统计', { size: 20, y: 24, x: 140, w: 200 })

    var rows = [
      { label: 'Codex 下发次数', val: (m.codexDispatched || 0) + ' 次', col: th.codex, x: 92, w: 296 },
      { label: 'Claude 下发次数', val: (m.claudeDispatched || 0) + ' 次', col: th.claude, x: 66, w: 348 },
      { label: 'Antigravity 下发', val: (m.antigravityDispatched || 0) + ' 次', col: th.antigravity, x: 52, w: 376 },
      { label: '腕端已批准动作', val: (m.approvedCount || 0) + ' 次', col: th.accent, x: 48, w: 384 },
      { label: '腕端已拦截动作', val: (m.rejectedCount || 0) + ' 次', col: th.approval, x: 58, w: 364 },
      { label: '链路往返延迟', val: gw.connected ? (gw.latencyMs + ' ms') : '离线', col: th.text, x: 80, w: 320 }
    ]

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]
      var y = 76 + i * 46
      createWidget(widget.FILL_RECT, {
        x: px(r.x),
        y: px(y),
        w: px(r.w),
        h: px(38),
        radius: px(15),
        color: th.surface
      })
      createWidget(widget.TEXT, {
        x: px(r.x + 18),
        y: px(y),
        w: px(r.w - 130),
        h: px(38),
        text_size: px(14),
        color: th.text,
        align_h: align.LEFT,
        align_v: align.CENTER_V,
        text: r.label
      })
      createWidget(widget.TEXT, {
        x: px(r.x + r.w - 112),
        y: px(y),
        w: px(94),
        h: px(38),
        text_size: px(14),
        color: r.col,
        align_h: align.RIGHT,
        align_v: align.CENTER_V,
        text: r.val
      })
    }

    pressBtn({
      x: 168,
      y: 378,
      w: 144,
      h: 36,
      radius: 18,
      text: '返回',
      textSize: 15,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() { back() }
    })
  },

  onDestroy() {}
})
