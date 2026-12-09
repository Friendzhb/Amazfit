// 圆屏逐条滚动视窗纯函数（兼容 Zepp OS v3 QuickJS ES5 与 Node 单测）

export function resolveInitialOffset(paramsObj, visibleSlots) {
  if (!paramsObj) return 0
  if (paramsObj.offset !== undefined && paramsObj.offset !== null) {
    var parsedOffset = parseInt(paramsObj.offset, 10)
    return isNaN(parsedOffset) || parsedOffset < 0 ? 0 : parsedOffset
  }
  if (paramsObj.page !== undefined && paramsObj.page !== null) {
    var parsedPage = parseInt(paramsObj.page, 10)
    if (isNaN(parsedPage) || parsedPage <= 0) return 0
    // 兼容旧版 page 参数：若传入 page=1 则映射为逐条偏移或对应起始项
    var slots = Math.max(1, parseInt(visibleSlots, 10) || 1)
    return parsedPage * slots
  }
  return 0
}

export function clampListOffset(rawOffset, totalItems, visibleSlots) {
  var total = Math.max(0, parseInt(totalItems, 10) || 0)
  var slots = Math.max(1, parseInt(visibleSlots, 10) || 1)
  var maxOffset = Math.max(0, total - slots)
  var parsed = parseInt(rawOffset, 10)
  if (isNaN(parsed) || parsed < 0) parsed = 0
  var offset = Math.min(parsed, maxOffset)
  var shownCount = Math.min(total, slots)
  var start = offset
  var end = Math.min(total, offset + shownCount)
  var rangeLabel = total === 0
    ? '0 / 0'
    : shownCount <= 1
      ? ((offset + 1) + ' / ' + total)
      : ((start + 1) + '-' + end + ' / ' + total)

  return {
    offset: offset,
    maxOffset: maxOffset,
    totalSteps: maxOffset + 1,
    start: start,
    end: end,
    canUp: offset > 0,
    canDown: offset < maxOffset,
    hasOverflow: total > slots,
    rangeLabel: rangeLabel
  }
}

export function stepListOffset(currentOffset, delta, totalItems, visibleSlots, wrap) {
  var info = clampListOffset(currentOffset, totalItems, visibleSlots)
  if (!info.hasOverflow) {
    return { changed: false, nextOffset: 0, motion: 'silent' }
  }
  var step = delta > 0 ? 1 : -1
  var candidate = info.offset + step
  if (candidate < 0) {
    if (wrap) {
      return { changed: info.maxOffset !== info.offset, nextOffset: info.maxOffset, motion: 'roll-down' }
    }
    return { changed: false, nextOffset: 0, motion: 'roll-up' }
  }
  if (candidate > info.maxOffset) {
    if (wrap) {
      return { changed: info.offset !== 0, nextOffset: 0, motion: 'roll-up' }
    }
    return { changed: false, nextOffset: info.maxOffset, motion: 'roll-down' }
  }
  return {
    changed: true,
    nextOffset: candidate,
    motion: step > 0 ? 'roll-down' : 'roll-up'
  }
}
