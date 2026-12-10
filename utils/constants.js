// 配色系统 —— 环间智控 (RingPilot) T-Rex 3 战术暗色/浅色主题
// 深色 AMOLED：像素级纯黑熄屏底色 (0x000000) + 曜石暗灰悬浮面板 + 战术琥珀主色 + Codex翠绿 / Claude暖橙 / Antigravity天青 三引擎色标
export const THEMES = {
  dark: {
    bg: 0x000000,
    surface: 0x141518,
    surfaceAlt: 0x1e2026,
    trackBg: 0x0e0f12,
    hairline: 0x23252c,
    text: 0xfafafa,
    textNarration: 0xe4e4e7,
    textSecondary: 0xa1a1aa,
    accent: 0xf59e0b,
    accentPress: 0xd97706,
    codex: 0x34d399,       // Codex 引擎标识色（翠绿）
    claude: 0xfb923c,      // Claude 引擎标识色（暖珊瑚橙）
    antigravity: 0x38bdf8, // Antigravity 引擎标识色（天青）
    approval: 0xf87171,    // 待审批高优警示红
    keyboardKey: 0x1a1c21,
    keyboardKeyText: 0xf4f4f5,
    pin: 0xf59e0b,
    important: 0xf87171,
    success: 0x34d399,
    border: 0x2c2f38,
    cardBg: 0x141518,
    scrim: 0x000000
  },
  light: {
    bg: 0xf1f5f9,
    surface: 0xffffff,
    surfaceAlt: 0xe2e8f0,
    trackBg: 0xe2e8f0,
    hairline: 0xd5dee9,
    text: 0x0f172a,
    textNarration: 0x1e293b,
    textSecondary: 0x475569,
    accent: 0xb45309,
    accentPress: 0x92400e,
    codex: 0x047857,
    claude: 0xc2410c,
    antigravity: 0x0369a1,
    approval: 0xb91c1c,
    keyboardKey: 0xe2e8f0,
    keyboardKeyText: 0x0f172a,
    pin: 0xb45309,
    important: 0xb91c1c,
    success: 0x047857,
    border: 0xcbd5e1,
    cardBg: 0xffffff,
    scrim: 0x0f172a
  }
}

export const SCREEN = {
  width: 480,
  height: 480,
  centerX: 240,
  centerY: 240,
  radius: 240
}

export const SAFE = {
  top: { maxW: 280, x: 100 },
  mid: { margin: 56, x: 56, w: 368 },
  bottom: { y: 402, h: 32, maxTotalW: 268, startX: 106 }
}
