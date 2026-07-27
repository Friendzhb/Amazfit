export function formatTime(timestamp) {
  var d = new Date(timestamp)
  var month = (d.getMonth() + 1).toString()
  var day = d.getDate().toString()
  var hour = d.getHours().toString()
  var min = d.getMinutes().toString()
  if (month.length < 2) month = '0' + month
  if (day.length < 2) day = '0' + day
  if (hour.length < 2) hour = '0' + hour
  if (min.length < 2) min = '0' + min
  return month + '/' + day + ' ' + hour + ':' + min
}

export function formatShortTime(timestamp) {
  var now = Date.now()
  var diff = now - timestamp

  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前'
  if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前'
  if (diff < 604800000) return Math.floor(diff / 86400000) + '天前'

  var d = new Date(timestamp)
  var month = (d.getMonth() + 1).toString()
  var day = d.getDate().toString()
  if (month.length < 2) month = '0' + month
  if (day.length < 2) day = '0' + day
  return month + '/' + day
}

export function getTimestamp() {
  return Date.now()
}
