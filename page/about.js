import { createWidget, widget, align, text_style } from '@zos/ui'
import { px } from '@zos/utils'
import { back } from '@zos/router'
import { keepAwake } from '../utils/display'
import { theme, titleBar, pressBtn } from '../utils/ui'

Page({
  build() {
    var th = theme()
    keepAwake()

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('免热点蓝牙架构', { size: 19, y: 24, x: 140, w: 200 })

    createWidget(widget.FILL_RECT, {
      x: px(74),
      y: px(78),
      w: px(332),
      h: px(276),
      radius: px(24),
      color: th.surface
    })

    var guideText =
      '1. 免开热点 4 跳蓝牙链路\n' +
      'T-Rex 3 (180B 分片) ⇄ 手机 Zepp ⇄ relay-server :8787 ⇄ desktop-agent\n\n' +
      '2. 电脑端三引擎适配\n' +
      'Codex · Claude · Antigravity\n' +
      'node desktop-agent/agent.mjs\n\n' +
      '3. 圆屏与实体键操作\n' +
      '左侧 UP/DOWN 滚轮翻阅，左右滑切标签，右侧 BACK 或右滑返回。'

    createWidget(widget.TEXT, {
      x: px(92),
      y: px(96),
      w: px(296),
      h: px(242),
      text_size: px(14),
      color: th.text,
      align_h: align.LEFT,
      align_v: align.TOP,
      text_style: text_style.WRAP,
      text: guideText
    })

    pressBtn({
      x: 168,
      y: 376,
      w: 144,
      h: 36,
      radius: 18,
      text: '返回',
      textSize: 15,
      kind: 'accent',
      onClick: function() { back() }
    })
  },

  onDestroy() {}
})
