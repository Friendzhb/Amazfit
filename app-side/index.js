import { hm } from '@zos/app-side'
import { localStorage } from '@zos/storage'

hm({
  onCreate() {
    console.log('App-side onCreate')
    // 启动时检查设置页遗留的标志位
    processPendingFlags()
  },

  onDestroy() {
    console.log('App-side onDestroy')
  },

  onMessage(msg) {
    console.log('App-side received:', msg)

    if (msg && msg.action === 'export') {
      // 导出所有便签
      var notes = []
      try {
        var d = localStorage.getItem('rn_notes_v1')
        if (d) notes = JSON.parse(d)
      } catch (e) {}
      return { action: 'export_response', data: JSON.stringify(notes) }
    }

    if (msg && msg.action === 'backup') {
      var backup = localStorage.getItem('rn_notes_v1') || '[]'
      return { action: 'backup_response', data: backup }
    }

    if (msg && msg.action === 'import' && msg.data) {
      // 导入便签
      try {
        var imported = JSON.parse(msg.data)
        if (Array.isArray(imported)) {
          localStorage.setItem('rn_notes_v1', JSON.stringify(imported))
          return { action: 'import_response', success: true, count: imported.length }
        }
      } catch (e) {}
      return { action: 'import_response', success: false }
    }

    if (msg && msg.action === 'clearNotes') {
      localStorage.setItem('rn_notes_v1', JSON.stringify([]))
      return { action: 'clearNotes', success: true }
    }

    // 新增：客户端主动检查设置页遗留的操作标志
    if (msg && msg.action === 'check_flags') {
      processPendingFlags()
      return { action: 'check_flags_done' }
    }

    return { action: 'unknown' }
  }
})

/**
 * 检查并处理设置页面（setting/index.js）留下的操作标志
 * 设置页的按钮设了 rn_clear_flag / rn_export_flag，
 * 但此前没有任何模块实际响应它们。
 */
function processPendingFlags() {
  // 处理清空标志
  try {
    var clearFlag = localStorage.getItem('rn_clear_flag')
    if (clearFlag === '1') {
      localStorage.setItem('rn_notes_v1', JSON.stringify([]))
      localStorage.removeItem('rn_clear_flag')
      console.log('App-side: notes cleared via rn_clear_flag')
    }
  } catch (e) {}

  // 处理导出标志（需要配合手机端消息回传数据）
  try {
    var exportFlag = localStorage.getItem('rn_export_flag')
    if (exportFlag === '1') {
      // 将数据存到暂存区，供手机端 Zepp APP 读取
      var notes = localStorage.getItem('rn_notes_v1') || '[]'
      localStorage.setItem('rn_export_data', notes)
      localStorage.removeItem('rn_export_flag')
      localStorage.removeItem('rn_backup_flag')
      console.log('App-side: export data staged via rn_export_flag')
    }
  } catch (e) {}
}
