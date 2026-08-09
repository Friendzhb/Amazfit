import { createWidget, widget, align, prop } from '@zos/ui'
import { px } from '@zos/utils'
import { onDigitalCrown, offDigitalCrown, onKey, offKey, onGesture, offGesture, KEY_DOWN, KEY_UP, KEY_HOME, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { THEMES } from './constants'
import { storage } from './storage'

// 当前主题（深/浅色自动读取）
export function theme() {
  return THEMES[storage.getTheme() || 'dark']
}

// 圆屏安全区：圆心(240,240) r=240
// 任意 y 处的安全半宽 = sqrt(240^2 - (y-240)^2)（注意：没有 2 倍）
export function safeHalfWidth(y) {
  var d = y - 240
  var s = 240 * 240 - d * d
  return s > 0 ? Math.sqrt(s) : 0
}

// 分类配色：默认分类映射到固定色相，自定义分类按索引循环取色
export var CATEGORY_COLORS = {
  '默认': 0x9e9e9e,
  '工作': 0x4fc3f7,
  '生活': 0x81c784,
  '学习': 0xffb347,
  '重要': 0xff5c5c
}

var FALLBACK = [0x4fc3f7, 0x81c784, 0xffb347, 0xba68c8, 0xff8a65, 0x4dd0e1, 0xf06292, 0xaed581]

export function categoryColor(name, cats) {
  if (name && CATEGORY_COLORS[name] !== undefined) return CATEGORY_COLORS[name]
  var list = cats || storage.getCategories()
  var idx = list.indexOf(name)
  if (idx < 0) idx = 0
  return FALLBACK[idx % FALLBACK.length]
}

// 签名元素：顶部环弧
// 沿圆屏上缘排出的小弧点，整体是品牌标记；lit 段数可表达「便签数量/饱和度」
// 确定性逐点入场：先全部 dim 创建，再以 setTimeout 逐个点亮 lit 段
// （即便某设备不支持 setProperty 更新颜色，也只会停留 dim，不会破坏布局）
export function ringArc(opts) {
  opts = opts || {}
  var th = theme()
  var cx = 240, cy = 240, r = opts.r || 204
  var count = opts.count || 11
  var lit = opts.lit != null ? opts.lit : count
  var startDeg = opts.startDeg != null ? opts.startDeg : -126
  var endDeg = opts.endDeg != null ? opts.endDeg : -54
  var size = opts.size || 7
  var litColor = opts.litColor || th.accent
  var dimColor = opts.dimColor || th.border
  var stagger = opts.stagger != null ? opts.stagger : 24
  for (var i = 0; i < count; i++) {
    var t = count === 1 ? 0.5 : i / (count - 1)
    var deg = startDeg + (endDeg - startDeg) * t
    var rad = deg * Math.PI / 180
    var x = cx + r * Math.cos(rad)
    var y = cy + r * Math.sin(rad)
    var isLit = i < lit
    var finalColor = isLit ? litColor : dimColor
    var w = createWidget(widget.FILL_RECT, {
      x: px(x - size / 2), y: px(y - size / 2), w: px(size), h: px(size),
      radius: px(size / 2), color: dimColor
    })
    if (isLit && stagger >= 0) {
      (function(wgt) {
        setTimeout(function() { try { wgt.setProperty(prop.MORE, { color: finalColor }) } catch (e) {} }, i * stagger)
      })(w)
    } else if (isLit) {
      try { w.setProperty(prop.MORE, { color: finalColor }) } catch (e) {}
    }
  }
}

// 标题栏（签名视觉的延续）：居中标题 + 一道琥珀短下划线，给圆形 UI 一个稳定的「地平线」
export function titleBar(text, opts) {
  opts = opts || {}
  var th = theme()
  var x = opts.x !== undefined ? opts.x : 100
  var y = opts.y !== undefined ? opts.y : 16
  var w = opts.w !== undefined ? opts.w : 280
  var size = opts.size !== undefined ? opts.size : 22
  var ul = opts.ul !== undefined ? opts.ul : 32
  createWidget(widget.TEXT, {
    x: px(x), y: px(y), w: px(w), h: px(28),
    text_size: px(size), color: th.text,
    align_h: align.CENTER_H, align_v: align.CENTER_V,
    text: text
  })
  createWidget(widget.FILL_RECT, {
    x: px(240 - ul / 2), y: px(y + 30), w: px(ul), h: px(3),
    radius: px(1), color: th.accent
  })
}

// 分类色点：列表/标题前的细小圆点，编码所属分类（签名视觉）
export function catDot(name, x, y, d) {
  d = d || 10
  return createWidget(widget.FILL_RECT, {
    x: px(x), y: px(y), w: px(d), h: px(d),
    radius: px(d / 2), color: categoryColor(name)
  })
}

// 统一按钮工厂：保证全局一致的按压反馈与配色
// kind: accent(主行动) | neutral(次行动) | danger(危险) | ghost(扁平隐形:与底色同色,自带文字承担显示)
// ghost 用于「整行点击进详情」：放弃 alpha:0 透明叠层（实机不透明会盖住下层 TEXT），
// 改为 BUTTON 自带 text 显示标题/预览，normal_color=th.bg 与底色融合，按压有反馈
// 遮罩场景请传 normal(th.scrim) + alpha
export function pressBtn(opts) {
  var th = theme()
  var o = opts || {}
  var kind = o.kind || 'neutral'
  var normal, press, color, textSize
  if (kind === 'accent') { normal = th.accent; press = th.accentPress; color = 0xffffff; textSize = o.textSize || 14 }
  else if (kind === 'danger') { normal = 0x000000; press = 0x551111; color = 0xff5c5c; textSize = o.textSize || 14 }
  else if (kind === 'ghost') { normal = o.normal != null ? o.normal : th.bg; press = o.press || 0x333333; color = o.color || th.text; textSize = o.textSize || 14 }
  else { normal = th.keyboardKey; press = 0x333333; color = o.color || th.text; textSize = o.textSize || 14 }

  var params = {
    x: px(o.x), y: px(o.y), w: px(o.w), h: px(o.h), radius: o.radius != null ? px(o.radius) : px(8),
    text: o.text || '', text_size: px(textSize),
    color: color, press_color: press, normal_color: normal,
    click_func: o.onClick
  }
  if (o.alpha != null) params.alpha = o.alpha
  if (o.align_h != null) params.align_h = o.align_h
  if (o.align_v != null) params.align_v = o.align_v
  if (o.long) params.longpress_func = o.long
  if (o.release) params.release_func = o.release
  return createWidget(widget.BUTTON, params)
}

// 分类选择浮层：居中面板 + 分类列表 + 取消
// opts: { current, onPick(cat), onCancel() }
export function categoryPicker(opts) {
  var th = theme()
  var cats = storage.getCategories()
  if (cats.length > 6) cats = cats.slice(0, 6)
  var panelY = 92
  var panelH = 48 + cats.length * 42 + 40

  pressBtn({ x: 0, y: 0, w: 480, h: 480, kind: 'ghost', normal: th.scrim, alpha: 180, text: '', onClick: function() { if (opts.onCancel) opts.onCancel() } })
  createWidget(widget.FILL_RECT, { x: px(60), y: px(panelY), w: px(360), h: px(panelH), radius: px(16), color: th.surface, alpha: 245 })
  createWidget(widget.TEXT, { x: px(60), y: px(panelY + 10), w: px(360), h: px(28), text_size: px(16), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: '选择分类' })
  for (var i = 0; i < cats.length; i++) {
    var cy = panelY + 46 + i * 42
    var isCur = cats[i] === opts.current
    pressBtn({
      x: 90, y: cy, w: 300, h: 38, radius: 10, text: cats[i] + (isCur ? '  ✓' : ''),
      kind: isCur ? 'accent' : 'neutral', textSize: 15,
      onClick: (function(c) { return function() { opts.onPick(c) } })(cats[i])
    })
  }
  pressBtn({ x: 90, y: panelY + panelH - 40, w: 300, h: 36, radius: 10, text: '取消', textSize: 14, kind: 'neutral', color: th.textSecondary, onClick: function() { if (opts.onCancel) opts.onCancel() } })
}

// 二次确认浮层：用于清空数据等破坏性操作
// opts: { title, message, confirmText, onConfirm(), onCancel() }
export function confirmOverlay(opts) {
  var th = theme()
  pressBtn({ x: 0, y: 0, w: 480, h: 480, kind: 'ghost', normal: th.scrim, alpha: 180, text: '', onClick: function() { if (opts.onCancel) opts.onCancel() } })
  createWidget(widget.FILL_RECT, { x: px(70), y: px(165), w: px(340), h: px(150), radius: px(16), color: th.surface, alpha: 245 })
  createWidget(widget.TEXT, { x: px(90), y: px(180), w: px(300), h: px(36), text_size: px(16), color: th.text, align_h: align.CENTER_H, align_v: align.CENTER_V, text: opts.title || '确认' })
  if (opts.message) {
    createWidget(widget.TEXT, { x: px(90), y: px(222), w: px(300), h: px(32), text_size: px(13), color: th.textSecondary, align_h: align.CENTER_H, align_v: align.CENTER_V, text: opts.message })
  }
  pressBtn({ x: 110, y: 268, w: 120, h: 36, radius: 10, text: opts.confirmText || '确认', textSize: 14, kind: 'danger', onClick: function() { if (opts.onConfirm) opts.onConfirm() } })
  pressBtn({ x: 250, y: 268, w: 120, h: 36, radius: 10, text: '取消', textSize: 14, kind: 'neutral', onClick: function() { if (opts.onCancel) opts.onCancel() } })
}

// 截断文本到指定可见长度（中文按字计）
export function truncate(text, max) {
  text = text || ''
  if (text.length > max) return text.substring(0, max) + '…'
  return text
}

// 统一导航输入：表冠设备（GTR4/Balance）走 onDigitalCrown，多键设备（TREX 系列，无表冠）走 onKey
// 调用方只关心「向上/向下」两个语义动作，由本 helper 屏蔽设备差异
// 返回 cleanup 函数，在 onDestroy 调用释放两种监听
// 双注册互不冲突：表冠设备不会触发 KEY_DOWN/UP，多键设备不会触发 digital crown
// 物理键按 KEY_HOME/BACK 等按键保留系统默认返回行为（不拦截）
//
// 规范写法依据：Zepp 官方示例 on_digital_crown.js + GTR4 实机验证过的社区项目
// （zeppos-scrolling-lib / zeppos-calc-app）均用 `key === KEY_HOME` 过滤表冠事件，
// 用 Math.sign(degree) 判方向。旧实现用阈值累加 + 150ms 节流，阈值累加在 GTR4 上
// 会导致 degree 永远累不够而「用不了」；现改为：KEY_HOME 判断 + 方向直接响应 + 轻量节流。
// 节流默认 300ms：reader/home 的翻页走 replace() 重建整页，无节流会连续触发卡顿；
// editor 的光标移动轻量，300ms 也不会显得迟钝。调用方可通过 throttleMs 覆盖。
export function onNavCrownOrKey(opts) {
  var o = opts || {}
  var onUp = o.onUp || function() {}
  var onDown = o.onDown || function() {}
  var throttleMs = o.throttleMs != null ? o.throttleMs : 300
  var enableGesture = o.enableGesture === true
  var lastTs = 0

  // 表冠（GTR4/Balance 等）：KEY_HOME 事件 + degree 方向，带节流防 replace 连发
  try {
    onDigitalCrown({
      callback: function(key, degree) {
        if (key !== KEY_HOME) return
        var now = Date.now()
        if (now - lastTs < throttleMs) return
        lastTs = now
        if (degree > 0) onDown()
        else if (degree < 0) onUp()
      }
    })
  } catch (e) {}

  // 物理方向键（TREX 系列等无表冠设备）：不节流，按键本身有物理间隔
  try {
    onKey({
      callback: function(key, degree) {
        if (key === KEY_DOWN) { onDown(); return true }
        if (key === KEY_UP) { onUp(); return true }
        // KEY_HOME/BACK 等不拦截，保留系统默认返回行为
        return false
      }
    })
  } catch (e) {}

  // 触控手势（仅 enableGesture=true 时注册）：上下滑 = 上/下翻页，与表冠/方向键统一语义
  // 注意：Zepp OS 的 onGesture 是单回调，后注册覆盖前注册。页面若已有自己的 onGesture
  //（如 editor.js 处理左右滑切键盘页、reminder.js 处理上下滑切单位），就不要传 enableGesture，
  // 改在自己的 onGesture 回调里补 GESTURE_UP/DOWN，否则会互相覆盖。
  if (enableGesture) {
    try {
      onGesture({
        callback: function(e) {
          // 上下滑手势必须始终 return true（拦截），否则节流窗口内的手势会被系统接管
          //（首页上滑=返回桌面/退出应用）。节流只决定是否执行翻页，不决定是否拦截。
          if (e === GESTURE_UP || e === GESTURE_DOWN) {
            var now = Date.now()
            if (now - lastTs >= throttleMs) {
              lastTs = now
              if (e === GESTURE_UP) onUp()
              else onDown()
            }
            return true
          }
          return false
        }
      })
    } catch (e) {}
  }

  return function cleanup() {
    try { offDigitalCrown() } catch (e) {}
    try { offKey() } catch (e) {}
    if (enableGesture) { try { offGesture() } catch (e) {} }
  }
}
