import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT, VIBRATOR_SCENE_DURATION } from '@zos/sensor'
import { bridge } from './bridge'

var _sharedVibrator = null
var _tickStopTimer = null
var _lastTickTs = 0

function getVibrator() {
  if (_sharedVibrator) return _sharedVibrator
  try {
    _sharedVibrator = new Vibrator()
    return _sharedVibrator
  } catch (e) {
    return null
  }
}

function isHapticEnabled() {
  try {
    var gw = bridge.getGateway()
    return !gw || gw.autoVibrate !== false
  } catch (e) {
    return true
  }
}

// 表冠单格棘轮轻振：短促清脆的 18~22ms 线性马达微脉冲，契合 Zepp OS 表冠物理刻度手感
export function hapticCrownTick(dotIndex, totalDots) {
  if (!isHapticEnabled()) return false
  var now = Date.now()
  if (now - _lastTickTs < 36) return false
  _lastTickTs = now

  var v = getVibrator()
  if (!v) return false

  if (_tickStopTimer) {
    clearTimeout(_tickStopTimer)
    _tickStopTimer = null
  }

  try {
    v.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    if (typeof v.triggerCrownDetent === 'function') {
      v.triggerCrownDetent({
        kind: 'tick',
        dotIndex: dotIndex != null ? dotIndex : undefined,
        totalDots: totalDots != null ? totalDots : undefined,
        durationMs: 18
      })
      return true
    }
    v.start()
    _tickStopTimer = setTimeout(function() {
      try { v.stop() } catch (e) {}
      _tickStopTimer = null
    }, 20)
    return true
  } catch (e) {
    return false
  }
}

// 表冠触顶 / 触底限位阻尼反馈：32ms 闷振双脉冲回弹
export function hapticBoundaryStop(edge, dotIndex, totalDots) {
  if (!isHapticEnabled()) return false
  var now = Date.now()
  if (now - _lastTickTs < 75) return false
  _lastTickTs = now

  var v = getVibrator()
  if (!v) return false

  if (_tickStopTimer) {
    clearTimeout(_tickStopTimer)
    _tickStopTimer = null
  }

  try {
    v.setMode(VIBRATOR_SCENE_DURATION || VIBRATOR_SCENE_SHORT_LIGHT)
    if (typeof v.triggerCrownDetent === 'function') {
      v.triggerCrownDetent({
        kind: 'boundary',
        edge: edge || 'top',
        dotIndex: dotIndex != null ? dotIndex : undefined,
        totalDots: totalDots != null ? totalDots : undefined,
        durationMs: 32
      })
      return true
    }
    v.start()
    _tickStopTimer = setTimeout(function() {
      try { v.stop() } catch (e) {}
      _tickStopTimer = null
    }, 34)
    return true
  } catch (e) {
    return false
  }
}
