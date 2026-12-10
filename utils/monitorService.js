import { getAllAppServices } from '@zos/app-service'
import { LocalStorage } from '@zos/storage'
import { watchAppData } from './watchAppData'

export function backgroundRunning() {
  try {
    var files = getAllAppServices()
    if (!Array.isArray(files)) return null
    return files.some(function(file) {
      return typeof file === 'string' && /(?:^|\/)monitor(?:\.js)?(?:\.bin)?$/.test(file)
    })
  } catch (e) { return null }
}

export function serviceFailure(code) {
  var causes = { 1: '服务路径无效', 2: '服务状态冲突', 3: '系统后台权限未开启', 4: '手表内存不足',
    5: '系统不支持后台服务', 6: '系统已禁用后台服务', 7: '系统后台服务已占用' }
  return causes[code] || '后台服务启动失败'
}

// The alarm, the persistent service and the page can have different JS lifetimes.
export function serviceRecord(key) {
  var data = watchAppData()
  var memory = data && data[key]
  var disk
  try { disk = new LocalStorage('ringpilot-' + key).getItem('record') } catch (e) {}
  return memory && (!disk || memory.at >= disk.at) ? memory : disk
}

export function saveServiceRecord(key, record) {
  var data = watchAppData()
  if (data) data[key] = record
  try { new LocalStorage('ringpilot-' + key).setItem('record', record) } catch (e) {}
}
