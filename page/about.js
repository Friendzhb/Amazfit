import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace } from '@zos/router'
import { theme, pressBtn } from '../utils/ui'
import { keepAwake } from '../utils/display'

Page({
  state: { tab: 'github' },

  onInit(params) {
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      if (p.tab === 'ifdian') this.state.tab = 'ifdian'
    }
  },

  build() {
    var self = this
    var th = theme()
    var isIfdian = self.state.tab === 'ifdian'
    keepAwake()

    // 背景
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    // 标题
    createWidget(widget.TEXT, {
      x: px(80), y: px(36), w: px(320), h: px(34),
      text_size: px(20), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V,
      text: isIfdian ? '赞赏支持' : '开源项目'
    })

    // Tab 切换：开源项目 / 赞赏支持（BUTTON 方案，稳定可靠）
    pressBtn({ x: 80, y: 74, w: 150, h: 30, radius: 8, text: '开源项目', textSize: 14, kind: isIfdian ? 'neutral' : 'accent', color: isIfdian ? th.textSecondary : 0xffffff, onClick: function() {
      if (self.state.tab !== 'github') replace({ url: 'page/about', params: JSON.stringify({ tab: 'github' }), anim: false })
    } })
    pressBtn({ x: 250, y: 74, w: 150, h: 30, radius: 8, text: '赞赏支持', textSize: 14, kind: isIfdian ? 'accent' : 'neutral', color: isIfdian ? 0xffffff : th.textSecondary, onClick: function() {
      if (self.state.tab !== 'ifdian') replace({ url: 'page/about', params: JSON.stringify({ tab: 'ifdian' }), anim: false })
    } })

    // 二维码（黑白 QR 需要浅色底板才能扫）
    createWidget(widget.FILL_RECT, { x: px(118), y: px(114), w: px(244), h: px(244), radius: px(16), color: 0xffffff })
    createWidget(widget.IMG, {
      x: px(124), y: px(120), w: px(232), h: px(232),
      src: isIfdian ? 'ifdian_qr.png' : 'github_qr.png'
    })

    // 提示
    createWidget(widget.TEXT, {
      x: px(60), y: px(372), w: px(360), h: px(28),
      text_size: px(15), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V,
      text: isIfdian ? '扫码赞赏支持开发者' : '扫码访问 GitHub 仓库'
    })

    // 返回
    pressBtn({ x: 180, y: 408, w: 120, h: 32, radius: 8, text: '返回', textSize: 15, kind: 'neutral', onClick: function() { back() } })
  },

  onDestroy() {}
})
