// 配色系统 v5 ——「环」大厂风设计语言
// 深色 OLED：底色近黑 + 卡片用明显灰蓝（对比突出）+ 暖琥珀品牌强调
// 层级：bg(近黑) → surface(卡片，明显灰) → surfaceAlt(次级面板) → text(主文字)
export const THEMES = {
  dark: {
    bg: 0x0a0e14,          // 近黑（略亮，保证与卡片对比）
    surface: 0x1e2631,     // 卡片（明显灰蓝，与 bg 拉开对比）
    surfaceAlt: 0x28323f,  // 次级面板/键盘区
    text: 0xf2f5f9,        // 主文字
    textSecondary: 0x96a1b0, // 次级文字（更亮一点）
    accent: 0xffb347,      // 品牌：暖琥珀
    accentPress: 0xff9a26,
    keyboardKey: 0x28323f, // 键盘键面
    keyboardKeyText: 0xe2e9f2, // 键面文字
    pin: 0xffb347,
    important: 0xff5c5c,
    success: 0x53d769,
    category: 0x4fc3f7,
    border: 0x33404e,      // 分隔/描边（提亮）
    cardBg: 0x1e2631,
    scrim: 0x000000
  },
  light: {
    bg: 0xedeff2,
    surface: 0xffffff,
    surfaceAlt: 0xe8ebef,
    text: 0x1a202b,
    textSecondary: 0x64707f,
    accent: 0xe8951f,
    accentPress: 0xc97d12,
    keyboardKey: 0xe6e9ed,
    keyboardKeyText: 0x2a313c,
    pin: 0xe8951f,
    important: 0xe5392f,
    success: 0x2e9e5b,
    category: 0x0097a7,
    border: 0xd3d9e0,
    cardBg: 0xffffff,
    scrim: 0x1a202b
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
export const SAFE = {
  top: { maxW: 280, x: 100 },
  mid: { margin: 60, x: 60, w: 360 },
  bottom: { y: 400, h: 32, maxTotalW: 276, startX: 102 }
}

// 字号梯度
export const TYPE = {
  hero: 24,
  title: 18,
  body: 16,
  small: 13,
  tiny: 11
}
