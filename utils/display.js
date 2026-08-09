import { setPageBrightTime, setWakeUpRelaunch } from '@zos/display'

// 只真正调用一次系统接口：这些原生调用在部分设备上较慢，
// 而每个页面 build 都会调 keepAwake()。应用进程内首次设置后，
// 保持亮屏 + 熄屏唤醒重开的策略已生效，后续页面直接跳过。
var _awakeApplied = false

// 保持亮屏 + 熄屏后唤醒重开到原页面，避免自动退出
export function keepAwake() {
  if (_awakeApplied) return
  _awakeApplied = true
  try {
    // 亮屏时长设为最大值（约24天），实际由系统兜底
    setPageBrightTime({ brightTime: 2147483000 })
  } catch (e) {}
  try {
    setWakeUpRelaunch({ relaunch: true })
  } catch (e) {}
}
