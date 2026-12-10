import { back, push } from '@zos/router'
import { engineLabel, onNavCrownOrKey } from './ui'
import { directoryEntries, orderedEntries, parseSelection, sessionButtonLabel, shortDirectory } from './monitorDirectory'
import { watchSurface, watchText, watchButton, observeWatch, linkLabel, eventStamp } from './watchView'

var ROWS = [{ x: 77, y: 119, w: 326 }, { x: 58, y: 194, w: 364 }, { x: 68, y: 269, w: 344 }]

export var monitorDirectoryPage = {
  onInit(params) { this.selection = parseSelection(params) },

  build() {
    var self = this
    var selection = this.selection || {}
    var root = !selection.history && typeof selection.project !== 'string'
    var colors = watchSurface()
    var entries = []
    var state
    var page = this.listPage || 0
    var title = root ? '项目目录' : selection.history ? '最近记录' : shortDirectory(selection.project, 20)
    watchText(112, 42, 256, 38, 29, colors.text, title)
    var summary = watchText(76, 82, 328, 32, 23, colors.textSecondary, '')
    function open(params) {
      self.listPage = page
      push({ url: 'page/monitor-project', params: JSON.stringify(params), anim: true })
    }
    function choose(index) {
      var item = entries[page * ROWS.length + index]
      if (!item) return
      if (root) open({ project: item.path })
      else {
        self.listPage = page
        push({ url: 'page/session', params: JSON.stringify({ id: item.id }), anim: true })
      }
    }
    var rows = []
    var empty = watchText(58, 176, 364, 42, 27, colors.text, '')
    var hint = watchText(60, 227, 360, 38, 22, colors.textSecondary, '')
    var prev = watchButton(108, 347, 96, 40, '上页', function() { move(-1) })
    var counter = watchText(206, 346, 68, 40, 21, colors.textSecondary, '')
    var next = watchButton(276, 347, 96, 40, '下页', function() { move(1) })
    var history
    if (root) {
      history = watchButton(117, 395, 116, 43, '最近记录', function() { open({ history: true }) })
      watchButton(247, 395, 116, 43, '设置', function() { push({ url: 'page/monitor-settings', anim: true }) })
    } else watchButton(162, 393, 156, 45, '返回', function() { back() })

    function move(by) {
      var target = Math.max(0, Math.min(Math.ceil(entries.length / ROWS.length) - 1, page + by))
      if (target !== page) { page = self.listPage = target; draw(); return true }
      return false
    }
    function draw() {
      var count = entries.length
      var pages = Math.max(1, Math.ceil(count / ROWS.length))
      page = Math.min(page, pages - 1)
      summary.text(root ? linkLabel(state) + (count ? ' · ' + count + ' 个目录' : '') :
        count + (selection.history ? ' 条近期记录' : ' 个打开的会话'))
      if (history) history.visible(state.sessions.some(function(s) { return !s.open }))
      empty.visible(!count)
      hint.visible(!count)
      if (!count) {
        empty.text(root ? '暂无打开的项目' : '这里暂时没有会话')
        hint.text(root ? (state.workerOnline ? '在电脑客户端打开一个项目' : linkLabel(state)) : '返回目录可查看其他项目')
      }
      ROWS.forEach(function(slot, i) {
        var row = rows[i]
        var item = entries[page * ROWS.length + i]
        if (!item) {
          if (row) { row.button.visible(false); row.detail.visible(false) }
          return
        }
        // wrapWatchText measures in half-em units at the button's 24 px font size.
        var width = (slot.w - 28) / 12
        var label = root ? shortDirectory(item.path, width) : sessionButtonLabel(item, width, selection.history)
        var detail = root ? item.count + ' 个会话' + (item.running ? ' · ' + item.running + ' 个进行中' : '') :
          engineLabel(item.engine) + ' · ' + (item.phase || '等待同步') + (item.updatedAt ? '  ' + eventStamp(item.updatedAt) : '')
        if (!row) {
          var onSelect = function() { choose(i) }
          rows[i] = {
            button: watchButton(slot.x, slot.y, slot.w, 45, label, onSelect),
            detail: watchText(slot.x, slot.y + 46, slot.w, 28, 22, colors.textSecondary, detail, onSelect)
          }
          return
        }
        row.button.text(label)
        row.detail.text(detail)
        row.button.visible(true)
        row.detail.visible(true)
      })
      prev.visible(page > 0)
      next.visible(page + 1 < pages)
      counter.visible(pages > 1)
      if (pages > 1) counter.text((page + 1) + '/' + pages)
    }
    this.clearMonitor = observeWatch(function(view) {
      state = view
      var anchor = page && entries[page * ROWS.length]
      entries = orderedEntries(entries, directoryEntries(view.sessions, selection))
      if (anchor) {
        var position = entries.findIndex(function(item) { return item.id === anchor.id })
        if (position >= 0) page = Math.floor(position / ROWS.length)
      }
      draw()
    })
    this.clearNavigation = onNavCrownOrKey({ enableGesture: true,
      onUp: function() { move(-1) }, onDown: function() { move(1) },
      onLeft: function() { move(1); return true },
      onRight: function() { return move(-1) || root } })
  },

  onDestroy() {
    if (this.clearMonitor) this.clearMonitor()
    if (this.clearNavigation) this.clearNavigation()
  }
}
