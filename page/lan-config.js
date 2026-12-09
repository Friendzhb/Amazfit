import { createWidget, widget, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { back, replace } from '@zos/router'
import { bridge } from '../utils/bridge'
import { keepAwake } from '../utils/display'
import { theme, titleBar, pressBtn } from '../utils/ui'

Page({
  state: { input: '', mode: 'cloud_relay', feedback: '' },

  onInit(params) {
    var gw = bridge.getGateway()
    this.state.input = gw.host + ':' + gw.port
    this.state.mode = gw.mode || 'cloud_relay'
    if (params) {
      var p = typeof params === 'string' ? JSON.parse(params) : params
      if (p.input !== undefined) this.state.input = p.input
      if (p.mode !== undefined) this.state.mode = p.mode
      if (p.feedback !== undefined) this.state.feedback = p.feedback
    }
  },

  build() {
    var self = this
    var th = theme()
    keepAwake()

    var gw = bridge.getGateway()
    createWidget(widget.FILL_RECT, { x: 0, y: 0, w: px(480), h: px(480), color: th.bg })
    titleBar('云中继与网关', { size: 19, y: 24, x: 140, w: 200 })

    // 云服务器转发 vs 局域网直连（严格收于 y=64 弦宽内 x=100..380，零越界裁切）
    var profiles = gw.profiles || []
    for (var pi = 0; pi < profiles.length && pi < 2; pi++) {
      ;(function(prof, idx) {
        var active = self.state.mode === prof.mode && gw.host === prof.host
        pressBtn({
          x: 100 + idx * 144,
          y: 64,
          w: 136,
          h: 28,
          radius: 14,
          text: prof.name,
          textSize: 12,
          kind: active ? (prof.mode === 'cloud_relay' ? 'antigravity' : 'codex') : 'neutral',
          onClick: function() {
            var res = bridge.updateEndpoint(prof.host, prof.port, prof.mode)
            replace({
              url: 'page/lan-config',
              params: JSON.stringify({
                input: prof.host + ':' + prof.port,
                mode: prof.mode,
                feedback: res.ok ? ('已切换至 ' + prof.name) : res.reason
              }),
              anim: false,
              motion: 'silent'
            })
          }
        })
      })(profiles[pi], pi)
    }

    // 地址输入框（y=100..140, x=74..406, radius=16）
    createWidget(widget.FILL_RECT, {
      x: px(74),
      y: px(100),
      w: px(332),
      h: px(40),
      radius: px(16),
      color: th.surface
    })
    self.addrText = createWidget(widget.TEXT, {
      x: px(90),
      y: px(103),
      w: px(250),
      h: px(34),
      text_size: px(16),
      color: th.accent,
      align_h: align.LEFT,
      align_v: align.CENTER_V,
      text: self.state.input
    })
    pressBtn({
      x: 346,
      y: 104,
      w: 54,
      h: 32,
      radius: 12,
      text: '退格',
      textSize: 12,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() {
        if (self.state.input.length > 0) {
          self.state.input = self.state.input.slice(0, -1)
          try { self.addrText.setProperty(prop.TEXT, self.state.input) } catch (e) {}
        }
      }
    })

    // 赤道区宽热区数字小键盘（y=150..286）
    var keys = [
      ['1', '2', '3', '.'],
      ['4', '5', '6', ':'],
      ['7', '8', '9', '0']
    ]
    var keyW = 78, keyH = 40, gapX = 8, gapY = 7, startX = 72, startY = 150
    for (var r = 0; r < keys.length; r++) {
      for (var c = 0; c < keys[r].length; c++) {
        ;(function(k, x, y) {
          pressBtn({
            x: x,
            y: y,
            w: keyW,
            h: keyH,
            radius: 13,
            text: k,
            textSize: 18,
            kind: 'neutral',
            onClick: function() {
              if (self.state.input.length < 28) {
                self.state.input += k
                try { self.addrText.setProperty(prop.TEXT, self.state.input) } catch (e) {}
              }
            }
          })
        })(keys[r][c], startX + c * (keyW + gapX), startY + r * (keyH + gapY))
      }
    }

    var bleStats = bridge.getBleStats()
    var frameCount = (bleStats.txFrames || 0) + (bleStats.rxFrames || 0)
    var modeHint = self.state.mode === 'cloud_relay' ? '蓝牙180B分片→手机4G→云中继' : '蓝牙180B分片→手机WiFi→电脑'
    var statusInfo = self.state.feedback || (gw.connected ? (modeHint + ' · ' + gw.latencyMs + 'ms · ' + frameCount + '帧') : '请保持手机蓝牙连接 Zepp App')
    createWidget(widget.TEXT, {
      x: px(68),
      y: px(294),
      w: px(344),
      h: px(22),
      text_size: px(11),
      color: gw.connected ? (self.state.mode === 'cloud_relay' ? th.antigravity : th.codex) : th.approval,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
      text: statusInfo
    })

    pressBtn({
      x: 104,
      y: 326,
      w: 272,
      h: 40,
      radius: 20,
      text: '保存并测速连接',
      textSize: 15,
      kind: 'accent',
      onClick: function() {
        var parts = self.state.input.split(':')
        var host = parts[0] || ''
        var port = parts[1] ? parseInt(parts[1]) : 8787
        var res = bridge.updateEndpoint(host, port, self.state.mode)
        if (res.ok) {
          bridge.pullRemoteState()
        }
        replace({
          url: 'page/lan-config',
          params: JSON.stringify({
            input: res.ok ? (res.gateway.host + ':' + res.gateway.port) : self.state.input,
            mode: self.state.mode,
            feedback: res.ok ? ('蓝牙通道已连通 ' + res.gateway.host + ':' + res.gateway.port) : res.reason
          }),
          anim: false,
          motion: 'silent'
        })
      }
    })

    pressBtn({
      x: 168,
      y: 378,
      w: 144,
      h: 34,
      radius: 17,
      text: '返回',
      textSize: 14,
      kind: 'neutral',
      color: th.textSecondary,
      onClick: function() { back() }
    })
  },

  onDestroy() {}
})
