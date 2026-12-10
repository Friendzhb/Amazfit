import { back } from '@zos/router'
import { engineLabel, onNavCrownOrKey } from '../utils/ui'
import { parseSelection, sessionName, sessionState, wrapWatchText } from '../utils/monitorDirectory'
import { watchSurface, watchText, watchButton, observeWatch, linkLabel, eventStamp } from '../utils/watchView'

function details(session, recent) {
  var lines = []
  function field(label, value) {
    if (value) lines = lines.concat(wrapWatchText(label + '  ' + value, 27))
  }
  field('目录', session.project || '客户端未上报')
  field('任务', sessionName(session))
  field('状态', sessionState(session))
  var last = recent[0]
  if (last) field('活动', last.text)
  else if (session.phase !== sessionState(session)) field('活动', session.phase)
  var progress = recent.find(function(item) { return /计划完成|记录至第/.test(item.text) })
  if (progress && progress !== last) field('最近进度', progress.text)
  field('更新', eventStamp(session.updatedAt))
  return lines
}

Page({
  onInit(params) { this.selection = parseSelection(params) },

  build() {
    var selection = this.selection || {}
    var colors = watchSurface()
    var header = watchText(104, 40, 272, 38, 27, colors.accent, '')
    var heading = watchText(76, 82, 328, 38, 30, colors.text, '')
    var body = [136, 170, 204, 238, 272, 306].map(function(y) {
      return watchText(62, y, 356, 34, 24, colors.text, '')
    })
    var prev = watchButton(110, 344, 88, 38, '上页', function() { move(-1) })
    var counter = watchText(198, 344, 84, 38, 21, colors.textSecondary, '')
    var next = watchButton(282, 344, 88, 38, '下页', function() { move(1) })
    var updatesTab = watchButton(100, 389, 104, 41, '进度播报', function() { select('commentary') }, 'accent')
    var activityTab = watchButton(208, 389, 104, 41, '活动记录', function() { select('activity') })
    watchButton(316, 389, 64, 41, '返回', function() { back() })
    var mode = 'overview'
    var autoShowUpdates = true
    var reading = []
    var page = 0
    var pages = 1
    var state
    var session
    function select(nextMode) {
      autoShowUpdates = false
      mode = mode === nextMode ? 'overview' : nextMode
      page = 0
      render()
    }
    function move(by) {
      var target = Math.max(0, Math.min(pages - 1, page + by))
      if (page !== target) { autoShowUpdates = false; page = target; render() }
    }
    function render() {
      var lines = []
      var recent = session && Array.isArray(session.narrations) ? session.narrations.slice().reverse() : []
      var updates = session && session.commentary || []
      if (autoShowUpdates && updates.length) mode = 'commentary'
      var commentary = mode === 'commentary'
      var activity = mode === 'activity'
      header.text(session ? engineLabel(session.engine) + (session.open ? ' · 已打开' : ' · 最近记录') : linkLabel(state))
      heading.text(commentary ? '进度播报' : activity ? '最近活动' : '任务概况')
      if (!session) lines.push(state.connection === 'connected' ? '会话已移出当前列表' : '等待会话同步')
      else if (commentary || activity) {
        // Keep the page being read in place when a newer message arrives.
        if (commentary && page === 0) reading = updates.slice().reverse()
        if (commentary) recent = reading
        recent.forEach(function(item) {
          lines = lines.concat(wrapWatchText(eventStamp(item.at) + '  ' + item.text, 27))
        })
        if (!recent.length) lines.push(commentary ? '暂无助手进度播报' : '暂未收到活动记录')
      } else lines = details(session, recent)
      pages = Math.max(1, Math.ceil(lines.length / body.length))
      page = Math.min(page, pages - 1)
      body.forEach(function(row, i) { row.text(lines[page * body.length + i] || '') })
      prev.visible(page > 0)
      next.visible(page + 1 < pages)
      counter.text(pages > 1 ? (page + 1) + '/' + pages : (activity || commentary ? recent.length + ' 条' : ''))
      updatesTab.text(commentary ? '任务概况' : '进度播报')
      activityTab.text(activity ? '任务概况' : '活动记录')
      if (updatesTab.active) updatesTab.active(!activity)
      if (activityTab.active) activityTab.active(activity)
      updatesTab.visible(!!session)
      activityTab.visible(!!session)
    }
    this.clearMonitor = observeWatch(function(view) {
      state = view
      session = view.sessions.find(function(item) { return item.id === selection.id })
      var notice = selection.notice
      if (!session && notice && notice.sessionId === selection.id) {
        session = { id: notice.sessionId, engine: notice.engine, project: notice.project, phase: notice.phase,
          updatedAt: notice.at, narrations: [{ text: notice.phase, at: notice.at }] }
      }
      render()
    })
    var modes = ['overview', 'commentary', 'activity']
    this.clearNavigation = onNavCrownOrKey({ enableGesture: true,
      onUp: function() { move(-1) }, onDown: function() { move(1) },
      onLeft: function() {
        var idx = modes.indexOf(mode)
        if (idx < modes.length - 1) {
          autoShowUpdates = false
          mode = modes[idx + 1]
          page = 0
          render()
        }
        return true
      },
      onRight: function() {
        var idx = modes.indexOf(mode)
        if (idx > 0) {
          autoShowUpdates = false
          mode = modes[idx - 1]
          page = 0
          render()
          return true
        }
        return false
      } })
  },

  onDestroy() {
    if (this.clearMonitor) this.clearMonitor()
    if (this.clearNavigation) this.clearNavigation()
  }
})
