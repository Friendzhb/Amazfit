// 480x480 圆形表盘几何包络与径向弧度纯算法模块（兼容 Zepp OS QuickJS ES5 与 Node 单测）

export var WATCH_CENTER_X = 240
export var WATCH_CENTER_Y = 240
export var WATCH_RADIUS = 240

// 计算给定 y 坐标在扣除表圈安全边距 margin 后的安全半宽
export function safeHalfWidthAt(y, margin) {
  var m = margin != null ? margin : 16
  var r = WATCH_RADIUS - m
  if (r <= 0) return 0
  var dy = Math.abs(y - WATCH_CENTER_Y)
  var sq = r * r - dy * dy
  return sq > 0 ? Math.floor(Math.sqrt(sq)) : 0
}

// 计算矩形区域 [y .. y+h] 在圆形安全半径 (240 - margin) 内的水平边界，确保四个角均不越界
export function chordBoxBounds(y, h, margin) {
  var boxH = Math.max(0, h || 0)
  var m = margin != null ? margin : 16
  var r = WATCH_RADIUS - m
  var topDy = Math.abs(y - WATCH_CENTER_Y)
  var botDy = Math.abs(y + boxH - WATCH_CENTER_Y)
  var farDy = topDy > botDy ? topDy : botDy
  var sq = r * r - farDy * farDy
  var halfW = sq > 0 ? Math.floor(Math.sqrt(sq)) : 0
  return {
    minX: WATCH_CENTER_X - halfW,
    maxX: WATCH_CENTER_X + halfW,
    width: halfW * 2,
    halfWidth: halfW
  }
}

// 校验带圆角 radius 的控件四角圆弧是否全部落在圆形表盘 maxRadius 半径内
export function isRoundedRectInsideCircle(x, y, w, h, cornerRadius, maxRadius) {
  var limitR = maxRadius != null ? maxRadius : 228
  var cr = Math.max(0, Math.min(cornerRadius || 0, Math.min(w, h) / 2))
  var insetX0 = x + cr
  var insetX1 = x + w - cr
  var insetY0 = y + cr
  var insetY1 = y + h - cr
  var corners = [
    [insetX0, insetY0],
    [insetX1, insetY0],
    [insetX0, insetY1],
    [insetX1, insetY1]
  ]
  for (var i = 0; i < corners.length; i++) {
    var dx = corners[i][0] - WATCH_CENTER_X
    var dy = corners[i][1] - WATCH_CENTER_Y
    var dist = Math.sqrt(dx * dx + dy * dy) + cr
    if (dist > limitR + 0.5) {
      return false
    }
  }
  return true
}

// 计算 3 点钟方向圆周分页/滚动光弧的轨道角与当前游标角（顺时针随 index 向下滑动）
export function computeRadialArcAngles(index, total, trackStartDeg, trackEndDeg, minThumbSpan) {
  var startDeg = trackStartDeg != null ? trackStartDeg : -24
  var endDeg = trackEndDeg != null ? trackEndDeg : 24
  var minSpan = minThumbSpan != null ? minThumbSpan : 9
  var span = endDeg - startDeg
  var count = Math.max(1, parseInt(total, 10) || 1)
  var cur = Math.max(0, Math.min(count - 1, parseInt(index, 10) || 0))

  if (count <= 1) {
    var mid = (startDeg + endDeg) / 2
    var focalHalf = Math.min(span / 2, 7)
    return {
      trackStart: startDeg,
      trackEnd: endDeg,
      thumbStart: Number((mid - focalHalf).toFixed(2)),
      thumbEnd: Number((mid + focalHalf).toFixed(2))
    }
  }

  var rawThumbSpan = span / count
  var thumbSpan = Math.max(minSpan, Math.min(span * 0.58, rawThumbSpan))
  var travel = Math.max(0, span - thumbSpan)
  var progress = cur / (count - 1)
  var thumbStart = startDeg + travel * progress
  var thumbEnd = thumbStart + thumbSpan

  return {
    trackStart: startDeg,
    trackEnd: endDeg,
    thumbStart: Number(thumbStart.toFixed(2)),
    thumbEnd: Number(thumbEnd.toFixed(2))
  }
}
