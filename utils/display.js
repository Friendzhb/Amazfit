import { setPageBrightTime, setWakeUpRelaunch } from '@zos/display'

// 保持亮屏 + 熄屏后唤醒重开到原页面，避免自动退出
export function keepAwake() {
  try {
    // 亮屏时长设为最大值（约24天），实际由系统兜底
    setPageBrightTime({ brightTime: 2147483000 })
  } catch (e) {}
  try {
    setWakeUpRelaunch({ relaunch: true })
  } catch (e) {}
}
