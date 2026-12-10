export function watchAppData() {
  try {
    var app = getApp()
    return app && ((app._options && app._options.globalData) || app.globalData)
  } catch (e) { return null }
}
