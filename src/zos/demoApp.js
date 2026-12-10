import { push } from '@zos/router'
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'
import { keepAwake } from '../../utils/display'
import { bridge } from '../../utils/bridge'

function tapWristOnce() {
  var gw = bridge.getGateway()
  if (!gw || !gw.autoVibrate) return
  try {
    var v = new Vibrator()
    v.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    v.start()
    setTimeout(function() {
      try { v.stop() } catch (e) {}
    }, 95)
  } catch (e) {}
}

App({
  globalData: {
    theme: 'dark'
  },

  onCreate(params) {
    keepAwake()

    // 初始化手表 BLE 通道：
    // 1. 收到高危审批时自动跳转审批强震页；
    // 2. 收到 Codex / 反重力输出的中文动态播报时，轻震手腕一次提示抬腕阅读。
    bridge.initBle(function(evt) {
      if (!evt) return
      if (evt.type === 'PUSH_APPROVAL' && evt.session) {
        setTimeout(function() {
          push({
            url: 'page/approval',
            params: JSON.stringify({ id: evt.session.id }),
            anim: false
          })
        }, 0)
      } else if (evt.type === 'PUSH_NARRATION') {
        tapWristOnce()
      }
    })

    if (params) {
      var payload = params
      if (typeof params === 'string') {
        try { payload = JSON.parse(params) } catch (e) { payload = null }
      }
      if (payload && payload.sessionId) {
        setTimeout(function() {
          push({
            url: 'page/approval',
            params: JSON.stringify({ id: payload.sessionId }),
            anim: false
          })
        }, 0)
      }
    }
  },

  onDestroy() {}
})
