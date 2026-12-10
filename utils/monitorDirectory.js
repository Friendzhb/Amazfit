export function parseSelection(params) {
  if (params && typeof params === 'object') return params
  try { return JSON.parse(params) || {} } catch (e) { return {} }
}

export function sessionName(session) {
  return (session.title || '').trim() || '会话 ' + String(session.id || '').slice(-6)
}

export function sessionButtonLabel(session, width, history) {
  if (history && !(session.title || '').trim() && session.project) return shortDirectory(session.project, width)
  var name = sessionName(session).replace(/\s+/g, ' ')
  var lines = wrapWatchText(name, width)
  return lines.length > 1 ? wrapWatchText(lines[0], width - 2)[0] + '…' : name
}

export function sessionState(session) {
  var names = { open: '已打开', running: '进行中', activity: '进行中', idle: '等待下一轮',
    ended: '本轮结束', failed: '本轮失败', interrupted: '已中断' }
  return names[session.state] || session.phase || '状态待同步'
}

export function directoryEntries(sessions, selection) {
  if (selection.history) return sessions.filter(function(s) { return !s.open })
  if (typeof selection.project === 'string') {
    return sessions.filter(function(s) { return s.open && (s.project || '') === selection.project })
  }
  var groups = Object.create(null)
  sessions.forEach(function(s) {
    if (!s.open) return
    var path = s.project || ''
    var group = groups[path]
    if (!group) group = groups[path] = { id: 'dir:' + path, path: path, count: 0, running: 0 }
    group.count++
    if (s.status === 'running' || s.state === 'running') group.running++
  })
  return Object.keys(groups).sort(function(a, b) {
    if (!a || !b) return a ? -1 : b ? 1 : 0
    return a < b ? -1 : a > b ? 1 : 0
  }).map(function(path) { return groups[path] })
}

// Keep the same rows under the user's finger when incoming heartbeats reorder the feed.
export function orderedEntries(previous, next) {
  var byId = Object.create(null)
  next.forEach(function(row) { byId[row.id] = row })
  var kept = []
  previous.forEach(function(row) {
    if (byId[row.id]) { kept.push(byId[row.id]); delete byId[row.id] }
  })
  return kept.concat(next.filter(function(row) { return !!byId[row.id] }))
}

function charWidth(c) {
  if (c === ' ') return 0.7
  if (/[MW@%]/.test(c) || c.charCodeAt(0) > 255) return 2
  return 1.2
}

export function wrapWatchText(value, width) {
  var lines = []
  var line = ''
  var used = 0
  Array.from(value || '').forEach(function(c) {
    var size = charWidth(c)
    if (used + size > width && line) { lines.push(line); line = ''; used = 0 }
    line += c
    used += size
  })
  if (line) lines.push(line)
  return lines
}

export function shortDirectory(path, width) {
  if (!path || !path.trim()) return '目录未上报'
  if (wrapWatchText(path, width).length <= 1) return path
  var tail = Array.from(path)
  var end = ''
  var room = width - 2
  while (tail.length && charWidth(tail[tail.length - 1]) <= room) {
    var c = tail.pop()
    end = c + end
    room -= charWidth(c)
  }
  return '…' + end
}
