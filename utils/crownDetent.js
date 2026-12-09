// Zepp OS v3 圆屏 12 点钟 9 点表冠棘轮刻度几何与阻尼映射（纯函数，兼容 QuickJS ES5 与 Node 单测）

export function clampDotIndex(idx, count) {
  var n = Math.max(1, parseInt(count, 10) || 9)
  var v = parseInt(idx, 10)
  if (isNaN(v)) v = 0
  if (v < 0) return 0
  if (v > n - 1) return n - 1
  return v
}

export function computeDetentFocusIndex(currentStep, totalSteps, dotCount) {
  var count = Math.max(1, parseInt(dotCount, 10) || 9)
  var total = Math.max(1, parseInt(totalSteps, 10) || 1)
  if (total <= 1) {
    return Math.floor((count - 1) / 2)
  }
  var cur = parseInt(currentStep, 10)
  if (isNaN(cur) || cur < 0) cur = 0
  if (cur > total - 1) cur = total - 1
  var ratio = cur / (total - 1)
  return clampDotIndex(Math.round(ratio * (count - 1)), count)
}

export function mapDotToStepIndex(dotIndex, dotCount, totalSteps) {
  var count = Math.max(1, parseInt(dotCount, 10) || 9)
  var total = Math.max(1, parseInt(totalSteps, 10) || 1)
  if (total <= 1 || count <= 1) return 0
  var d = clampDotIndex(dotIndex, count)
  var ratio = d / (count - 1)
  var mapped = Math.round(ratio * (total - 1))
  if (mapped < 0) return 0
  if (mapped > total - 1) return total - 1
  return mapped
}

export function classifyDotSelection(dotIndex, dotCount, currentStep, totalSteps) {
  var count = Math.max(1, parseInt(dotCount, 10) || 9)
  var total = Math.max(1, parseInt(totalSteps, 10) || 1)
  var cur = Math.max(0, Math.min(total - 1, parseInt(currentStep, 10) || 0))
  var d = clampDotIndex(dotIndex, count)
  var nextStep = mapDotToStepIndex(d, count, total)

  if (total > 1 && nextStep !== cur) {
    return {
      action: 'step',
      nextStep: nextStep,
      motion: nextStep > cur ? 'roll-down' : 'roll-up',
      edge: null
    }
  }

  if (d === 0 && cur === 0) {
    return { action: 'boundary', nextStep: cur, motion: 'none', edge: 'top' }
  }
  if (d === count - 1 && cur >= total - 1) {
    return { action: 'boundary', nextStep: cur, motion: 'none', edge: 'bottom' }
  }

  return { action: 'subdetent', nextStep: cur, motion: 'none', edge: null }
}

export function blendHexColor(baseHex, targetHex, weight) {
  var w = weight < 0 ? 0 : (weight > 1 ? 1 : weight)
  var b = Number(baseHex) || 0
  var t = Number(targetHex) || 0
  var br = (b >> 16) & 0xff
  var bg = (b >> 8) & 0xff
  var bb = b & 0xff
  var tr = (t >> 16) & 0xff
  var tg = (t >> 8) & 0xff
  var tb = t & 0xff
  var r = Math.round(br + (tr - br) * w)
  var g = Math.round(bg + (tg - bg) * w)
  var bl = Math.round(bb + (tb - bb) * w)
  return ((r & 0xff) << 16) | ((g & 0xff) << 8) | (bl & 0xff)
}

export function computeCrownArcProfile(opts) {
  var o = opts || {}
  var count = Math.max(1, parseInt(o.count, 10) || 9)
  var lit = o.lit != null ? parseInt(o.lit, 10) : count
  if (isNaN(lit)) lit = count
  if (lit < 0) lit = 0
  if (lit > count) lit = count

  var cx = o.cx != null ? Number(o.cx) : 240
  var cy = o.cy != null ? Number(o.cy) : 240
  var r = o.r != null ? Number(o.r) : 224
  var startDeg = o.startDeg != null ? Number(o.startDeg) : -108
  var endDeg = o.endDeg != null ? Number(o.endDeg) : -72
  var baseSize = o.size != null ? Number(o.size) : 5
  var litColor = o.litColor != null ? Number(o.litColor) : 0xf59e0b
  var dimColor = o.dimColor != null ? Number(o.dimColor) : 0x1e293b
  var hasDetent = lit > 0 && o.interactive !== false
  var focusIndex = o.focusIndex != null
    ? clampDotIndex(o.focusIndex, count)
    : computeDetentFocusIndex(o.current != null ? o.current : 0, o.total != null ? o.total : 1, count)

  var dots = []
  for (var i = 0; i < count; i++) {
    var t = count === 1 ? 0.5 : i / (count - 1)
    var deg = startDeg + (endDeg - startDeg) * t
    var rad = deg * Math.PI / 180
    var x = cx + r * Math.cos(rad)
    var y = cy + r * Math.sin(rad)
    var isLit = i < lit
    var dist = Math.abs(i - focusIndex)
    var role = 'dim'
    var dotSize = Math.max(3.6, baseSize * 0.82)
    var color = dimColor

    if (isLit) {
      if (hasDetent && dist === 0) {
        role = 'active'
        dotSize = Math.round((baseSize * 1.68) * 10) / 10
        color = blendHexColor(litColor, 0xffffff, 0.34)
      } else if (hasDetent && dist === 1) {
        role = 'neighbor'
        dotSize = Math.round((baseSize * 1.24) * 10) / 10
        color = blendHexColor(litColor, 0xffffff, 0.12)
      } else {
        role = 'lit'
        dotSize = Math.round((baseSize * 0.94) * 10) / 10
        color = blendHexColor(litColor, dimColor, 0.24)
      }
    }

    dots.push({
      index: i,
      deg: Math.round(deg * 100) / 100,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      size: dotSize,
      isLit: isLit,
      role: role,
      distFromFocus: dist,
      color: color
    })
  }

  return {
    count: count,
    lit: lit,
    focusIndex: focusIndex,
    startDeg: startDeg,
    endDeg: endDeg,
    r: r,
    dots: dots
  }
}

export function buildDetentWaveIndices(prevIndex, nextIndex, count, fallbackDirection) {
  var n = Math.max(1, parseInt(count, 10) || 9)
  var next = clampDotIndex(nextIndex, n)
  if (prevIndex == null || isNaN(parseInt(prevIndex, 10))) {
    return [next]
  }
  var prev = clampDotIndex(prevIndex, n)
  var seq = []
  if (prev === next) {
    // 当总步数大于 9 导致相邻两步落在同一颗圆点时，仍触发局部双点棘轮微澜
    if (fallbackDirection > 0 && next > 0) {
      seq.push(next - 1)
    } else if (fallbackDirection < 0 && next < n - 1) {
      seq.push(next + 1)
    }
    seq.push(next)
    return seq
  }
  var step = next > prev ? 1 : -1
  for (var k = prev; ; k += step) {
    seq.push(k)
    if (k === next) break
  }
  return seq
}

export function hitTestCrownArcDot(logicalX, logicalY, opts) {
  var o = opts || {}
  var count = Math.max(1, parseInt(o.count, 10) || 9)
  var cx = o.cx != null ? Number(o.cx) : 240
  var cy = o.cy != null ? Number(o.cy) : 240
  var startDeg = o.startDeg != null ? Number(o.startDeg) : -108
  var endDeg = o.endDeg != null ? Number(o.endDeg) : -72
  var minR = o.minR != null ? Number(o.minR) : 196
  var maxR = o.maxR != null ? Number(o.maxR) : 242
  var maxY = o.maxY != null ? Number(o.maxY) : 35

  if (logicalY > maxY || logicalY < 0) return -1
  var dx = logicalX - cx
  var dy = logicalY - cy
  var dist = Math.sqrt(dx * dx + dy * dy)
  if (dist < minR || dist > maxR) return -1

  var deg = Math.atan2(dy, dx) * 180 / Math.PI
  var padDeg = 5.5
  if (deg < startDeg - padDeg || deg > endDeg + padDeg) return -1
  if (count <= 1) return 0

  var ratio = (deg - startDeg) / (endDeg - startDeg)
  if (ratio < 0) ratio = 0
  if (ratio > 1) ratio = 1
  return clampDotIndex(Math.round(ratio * (count - 1)), count)
}
