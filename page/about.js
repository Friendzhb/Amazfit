import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back } from '@zos/router'
import { theme, pressBtn } from '../utils/ui'
import { keepAwake } from '../utils/display'

Page({
  build() {
    var th = theme()
    keepAwake()

    // 背景
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    // 标题
    createWidget(widget.TEXT, {
      x: px(80), y: px(44), w: px(320), h: px(36),
      text_size: px(20), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V,
      text: '开源项目'
    })

    // 二维码：GitHub 仓库地址。
    // 资源在 assets/common/github_qr.png，尺寸 240×240（widget.IMG 不缩放，图片必须按显示尺寸生成）。
    // 构建会把 assets/common/* 拍平到包内 /assets/ 根，且 widget.IMG 的 src 相对 /assets/ 解析
    //（官方模板：src:'food/x.png' → /assets/food/x.png），所以 src 写 'github_qr.png'，不带 'assets/' 前缀。
    // 控件 w/h 与图片同尺寸 240，480 屏水平居中 → x=(480-240)/2=120。
    createWidget(widget.IMG, {
      x: px(120), y: px(100), w: px(240), h: px(240),
      src: 'github_qr.png'
    })

    // 提示
    createWidget(widget.TEXT, {
      x: px(60), y: px(372), w: px(360), h: px(28),
      text_size: px(15), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V,
      text: '扫码访问 GitHub 仓库'
    })

    // 返回
    pressBtn({ x: 180, y: 408, w: 120, h: 32, radius: 8, text: '返回', textSize: 15, kind: 'neutral', onClick: function() { back() } })
  },

  onDestroy() {}
})
