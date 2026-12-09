import { createWidget, widget, align } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace, push } from '@zos/router'
import { storage } from '../utils/storage'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import { theme, titleBar, confirmOverlay, pressBtn, truncate } from '../utils/ui'

Page({
  build() {
    var th = theme()
    keepAwake()

    var gw = bridge.getGateway()
    var isLan = gw.mode === 'lan_direct'
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('终端设置', { size: 20, y: 24, x: 140, w: 200 })

    // 纺锤形五档圆弧包络设置行：赤道位（第 3/4 行）加宽至 368px，顶部与底部自然内收
    var rows = [
      {
        x: 84,
        y: 80,
        w: 312,
        label: isLan ? '局域网地址' : '云中继地址',
        btnText: truncate(gw.host + ':' + gw.port, 14),
        btnW: 152,
        btnKind: 'neutral',
        btnColor: th.accent,
        textSize: 12,
        onClick: function() { push({ url: 'page/lan-config', anim: true }) }
      },
      {
        x: 68,
        y: 128,
        w: 344,
        label: '审批震动唤醒',
        btnText: gw.autoVibrate ? '已开启' : '已静音',
        btnW: 136,
        btnKind: gw.autoVibrate ? 'codex' : 'neutral',
        textSize: 13,
        onClick: function() {
          var nextGw = bridge.getGateway()
          nextGw.autoVibrate = !nextGw.autoVibrate
          bridge.saveGateway(nextGw)
          replace({ url: 'page/settings', anim: false, motion: 'silent' })
        }
      },
      {
        x: 56,
        y: 176,
        w: 368,
        label: '显示主题',
        btnText: storage.getTheme() === 'light' ? '浅色高反差' : 'AMOLED 深色',
        btnW: 144,
        btnKind: 'neutral',
        textSize: 13,
        onClick: function() {
          var cur = storage.getTheme() || 'dark'
          storage.setTheme(cur === 'dark' ? 'light' : 'dark')
          replace({ url: 'page/settings', anim: false, motion: 'silent' })
        }
      },
      {
        x: 56,
        y: 224,
        w: 368,
        label: '远控统计',
        btnText: '查看数据',
        btnW: 144,
        btnKind: 'neutral',
        textSize: 13,
        onClick: function() { push({ url: 'page/stats', anim: true }) }
      },
      {
        x: 68,
        y: 272,
        w: 344,
        label: '桥接架构',
        btnText: '连接指南',
        btnW: 136,
        btnKind: 'neutral',
        textSize: 13,
        onClick: function() { push({ url: 'page/about', anim: true }) }
      }
    ]

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i]
      createWidget(widget.FILL_RECT, {
        x: px(r.x),
        y: px(r.y),
        w: px(r.w),
        h: px(40),
        radius: px(16),
        color: th.surface
      })
      createWidget(widget.TEXT, {
        x: px(r.x + 16),
        y: px(r.y),
        w: px(r.w - r.btnW - 28),
        h: px(40),
        text_size: px(15),
        color: th.text,
        align_h: align.LEFT,
        align_v: align.CENTER_V,
        text: r.label
      })
      pressBtn({
        x: r.x + r.w - r.btnW - 6,
        y: r.y + 4,
        w: r.btnW,
        h: 32,
        radius: 13,
        text: r.btnText,
        textSize: r.textSize,
        kind: r.btnKind,
        color: r.btnColor,
        onClick: r.onClick
      })
    }

    // 6 点钟圆底双键（x=114..366, 圆角 18）
    pressBtn({
      x: 114,
      y: 344,
      w: 120,
      h: 36,
      radius: 18,
      text: '重置会话',
      textSize: 13,
      kind: 'danger',
      onClick: function() {
        confirmOverlay({
          title: '重置本地状态',
          message: '恢复默认会话与宏预设',
          confirmText: '确认重置',
          onConfirm: function() {
            bridge.resetAllData()
            back({ motion: 'pop' })
          },
          onCancel: function() {
            replace({ url: 'page/settings', anim: false, motion: 'silent' })
          }
        })
      }
    })

    pressBtn({
      x: 246,
      y: 344,
      w: 120,
      h: 36,
      radius: 18,
      text: '返回主页',
      textSize: 13,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() { back() }
    })
  },

  onDestroy() {}
})
