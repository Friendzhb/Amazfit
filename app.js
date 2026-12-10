import { createWatchMonitor } from './utils/watchMonitor'

App({
  globalData: { monitor: null, createMonitor: createWatchMonitor },

  onDestroy() {
    if (this.globalData.monitor) this.globalData.monitor.close()
    this.globalData.monitor = null
  }
})
