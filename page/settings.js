import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace, push } from '@zos/router'
import { storage } from '../utils/storage'
import { keepAwake } from '../utils/display'
import { theme, titleBar, confirmOverlay, pressBtn } from '../utils/ui'

Page({
  build() {
    var th = theme()
    keepAwake()
    var notes = storage.getNotes()

    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })

    titleBar('设置', { size: 26 })

    // 便签总数
    createWidget(widget.TEXT, { x: px(100), y: px(96), w: px(140), h: px(36), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: '便签总数' })
    createWidget(widget.TEXT, { x: px(250), y: px(96), w: px(120), h: px(36), text_size: px(16), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: notes.length + ' 条' })

    // 清空数据（二次确认）
    createWidget(widget.TEXT, { x: px(100), y: px(152), w: px(140), h: px(36), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: '清空数据' })
    pressBtn({ x: 250, y: 152, w: 120, h: 36, radius: 8, text: '清空所有', textSize: 14, kind: 'danger', onClick: function() {
      confirmOverlay({
        title: '清空所有便签',
        message: '此操作不可撤销',
        confirmText: '确认清空',
        onConfirm: function() { storage.clearAllData(); back() },
        onCancel: function() { replace({ url: 'page/settings', anim: false }) }
      })
    } })

    // 主题切换（深色 / 浅色）
    createWidget(widget.TEXT, { x: px(100), y: px(208), w: px(140), h: px(36), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: '主题' })
    pressBtn({ x: 250, y: 208, w: 120, h: 36, radius: 8, text: (storage.getTheme() === 'light' ? '浅色' : '深色'), textSize: 14, kind: 'neutral', onClick: function() {
      var cur = storage.getTheme() || 'dark'
      storage.setTheme(cur === 'dark' ? 'light' : 'dark')
      replace({ url: 'page/settings', anim: false })
    } })

    // 提醒管理
    createWidget(widget.TEXT, { x: px(100), y: px(246), w: px(140), h: px(36), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: '提醒管理' })
    pressBtn({ x: 250, y: 246, w: 120, h: 36, radius: 8, text: '打开', textSize: 14, kind: 'neutral', onClick: function() { push({ url: 'page/alarm-list', anim: true }) } })

    // 关于 / 开源项目（二维码入口）
    createWidget(widget.TEXT, { x: px(100), y: px(288), w: px(140), h: px(36), text_size: px(18), color: th.text, align_h: align.LEFT, align_v: align.CENTER_V, text: '开源项目' })
    pressBtn({ x: 250, y: 288, w: 120, h: 36, radius: 8, text: '二维码', textSize: 14, kind: 'neutral', onClick: function() { push({ url: 'page/about', anim: false }) } })

    // 使用统计
    pressBtn({ x: 100, y: 332, w: 120, h: 36, radius: 8, text: '使用统计', textSize: 14, kind: 'neutral', onClick: function() { push({ url: 'page/stats', anim: true }) } })
    pressBtn({ x: 250, y: 332, w: 120, h: 36, radius: 8, text: '返回', textSize: 14, kind: 'neutral', color: th.textSecondary, onClick: function() { back() } })

    // 版本
  },

  onDestroy() {}
})
