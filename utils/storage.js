import { localStorage } from '@zos/storage'

var KEYS = {
  THEME: 'rp_theme_v1',
  READER_FONT: 'rp_log_font_v1'
}

export var storage = {
  getTheme: function() {
    try {
      var v = localStorage.getItem(KEYS.THEME)
      return v === 'light' || v === 'dark' ? v : 'dark'
    } catch (e) {
      return 'dark'
    }
  },

  setTheme: function(themeName) {
    try {
      localStorage.setItem(KEYS.THEME, themeName === 'light' ? 'light' : 'dark')
    } catch (e) {}
  },

  getLogFontIdx: function() {
    try {
      var raw = localStorage.getItem(KEYS.READER_FONT)
      var parsed = parseInt(raw)
      return !isNaN(parsed) && parsed >= 0 && parsed <= 6 ? parsed : 1
    } catch (e) {
      return 1
    }
  },

  setLogFontIdx: function(idx) {
    try {
      localStorage.setItem(KEYS.READER_FONT, String(idx))
    } catch (e) {}
  }
}
