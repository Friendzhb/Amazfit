// 配色系统 v3 ——「环」设计语言
// 近黑底（AMOLED 省电 + 强光可读）+ 暖琥珀强调（像表盘指针）+ 青色分类冷暖对比
// 浅色主题降低对比、提高明度，保留同一组语义色相
export const THEMES = {
  dark: {
    bg: 0x0a0d12,          // 近黑带蓝，比纯黑更有层次
    surface: 0x151a21,     // 卡片/面板
    text: 0xe8edf3,        // 主文字
    textSecondary: 0x8893a3, // 次级文字
    accent: 0xffb347,      // 签名：暖琥珀环弧
    accentPress: 0xff9a26, // 琥珀按压
    keyboardKey: 0x21272f, // 键盘键面
    keyboardKeyText: 0xcfd8e3, // 键面文字
    pin: 0xffb347,         // 置顶（同琥珀）
    important: 0xff5c5c,   // 重要（红）
    category: 0x4dd0e1,    // 分类（青）
    border: 0x283039,      // 分隔/描边
    cardBg: 0x151a21,
    scrim: 0x000000       // 遮罩
  },
  light: {
    bg: 0xf1f3f5,
    surface: 0xffffff,
    text: 0x1c2230,
    textSecondary: 0x5b6675,
    accent: 0xe8951f,
    accentPress: 0xc97d12,
    keyboardKey: 0xe6e9ed,
    keyboardKeyText: 0x2a313c,
    pin: 0xe8951f,
    important: 0xe5392f,
    category: 0x0097a7,
    border: 0xdfe3e8,
    cardBg: 0xffffff,
    scrim: 0x1c2230
  }
}

export const SCREEN = {
  width: 480,
  height: 480,
  centerX: 240,
  centerY: 240,
  radius: 240
}

// 圆屏安全区：圆心(240,240) r=240
// 任意 y 处的安全半宽 = sqrt(240^2 - (y-240)^2)（注意：没有 2 倍）
// 设计上统一使用三条安全带：
//   顶部标题带  y 14~52   可用宽约 280（x 100~380）
//   中部内容带  y 58~380  可用宽约 360（x 60~420）
//   底部操作带  y 388~440 可用宽约 276（x 102~378）
export const SAFE = {
  top: { maxW: 280, x: 100 },
  mid: { margin: 60, x: 60, w: 360 },
  bottom: { y: 400, h: 32, maxTotalW: 276, startX: 102 }
}

// 字号梯度（统一尺度纪律）
export const TYPE = {
  hero: 24,    // 页标题
  title: 18,   // 卡片标题
  body: 16,    // 正文
  small: 13,   // 次级
  tiny: 11     // 标注
}
