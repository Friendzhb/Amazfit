import { localStorage } from '@zos/storage'
import { cancel } from '@zos/alarm'

var KEYS = {
  NOTES: 'rn_notes_v1',
  CATEGORIES: 'rn_categories',
  SETTINGS: 'rn_settings',
  THEME: 'rn_theme'
}

export var storage = {
  getNotes: function() {
    try {
      var data = localStorage.getItem(KEYS.NOTES)
      var parsed = data ? JSON.parse(data) : []
      var notes = Array.isArray(parsed) ? parsed : []
      return this.normalizeNotes(notes)
    } catch (e) {
      return []
    }
  },

  saveNotes: function(notes) {
    try {
      if (!Array.isArray(notes)) return this.getNotes()
      var normalized = this.normalizeNotes(notes.slice(), true)
      localStorage.setItem(KEYS.NOTES, JSON.stringify(normalized))
      return normalized
    } catch (e) {
      console.log('save notes error:', e)
      return notes
    }
  },

  addNote: function(note) {
    var notes = this.getNotes()
    // 标准化字段，兼容旧便签没有 title 的情况
    if (!note.title) note.title = this.deriveTitle(note.content || '')
    notes.unshift(note)
    if (notes.length > 100) notes = notes.slice(0, 100)
    this.saveNotes(notes)
    return notes
  },

  updateNote: function(id, updates) {
    var notes = this.getNotes()
    for (var i = 0; i < notes.length; i++) {
      if (notes[i].id === id) {
        Object.assign(notes[i], updates || {}, { updatedAt: Date.now() })
        if (!notes[i].title) notes[i].title = this.deriveTitle(notes[i].content || '')
        break
      }
    }
    this.saveNotes(notes)
    return notes
  },

  deleteNote: function(id) {
    var notes = this.getNotes()
    notes = notes.filter(function(n) { return n.id !== id })
    this.saveNotes(notes)
    // 删除便签时同步取消关联系统提醒，避免便签消失后仍然弹窗。
    try {
      var raw = localStorage.getItem('rn_reminders')
      var reminders = raw ? JSON.parse(raw) : []
      if (Array.isArray(reminders)) {
        var remaining = []
        for (var i = 0; i < reminders.length; i++) {
          if (reminders[i].noteId === id) {
            if (reminders[i].alarmId) { try { cancel(reminders[i].alarmId) } catch (e) {} }
          } else remaining.push(reminders[i])
        }
        localStorage.setItem('rn_reminders', JSON.stringify(remaining))
      }
    } catch (e) {}
    return notes
  },

  getNoteById: function(id) {
    var notes = this.getNotes()
    for (var i = 0; i < notes.length; i++) {
      if (notes[i].id === id) return notes[i]
    }
    return null
  },

  getCategories: function() {
    try {
      var data = localStorage.getItem(KEYS.CATEGORIES)
      var parsed = data ? JSON.parse(data) : null
      if (Array.isArray(parsed)) {
        var clean = []
        for (var i = 0; i < parsed.length; i++) {
          if (typeof parsed[i] === 'string' && parsed[i].trim() && clean.indexOf(parsed[i].trim()) === -1) clean.push(parsed[i].trim())
        }
        if (clean.length > 0) return clean
      }
      return ['默认', '工作', '生活', '学习', '重要']
    } catch (e) {
      return ['默认', '工作', '生活', '学习', '重要']
    }
  },

  saveCategories: function(cats) {
    try {
      localStorage.setItem(KEYS.CATEGORIES, JSON.stringify(cats))
    } catch (e) {
      console.log('save categories error:', e)
    }
  },

  addCategory: function(name) {
    name = (name || '').trim()
    if (!name) return this.getCategories()
    var cats = this.getCategories()
    if (cats.indexOf(name) === -1) {
      cats.push(name)
      this.saveCategories(cats)
    }
    return cats
  },

  deleteCategory: function(name) {
    if (name === '默认') return this.getCategories()
    var cats = this.getCategories()
    cats = cats.filter(function(c) { return c !== name })
    this.saveCategories(cats)
    // 该分类下的便签归入「默认」，避免数据丢失
    var notes = this.getNotes()
    var changed = false
    for (var i = 0; i < notes.length; i++) {
      if (notes[i].category === name) { notes[i].category = '默认'; changed = true }
    }
    if (changed) this.saveNotes(notes)
    return cats
  },

  // 重命名分类并同步该分类下便签的归属（重名或默认分类不可改）
  renameCategory: function(oldName, newName) {
    if (!oldName || !newName || oldName === '默认') return this.getCategories()
    newName = (newName || '').trim()
    if (!newName || oldName === newName) return this.getCategories()
    var cats = this.getCategories()
    if (cats.indexOf(newName) !== -1) return cats // 重名忽略
    cats = cats.map(function(c) { return c === oldName ? newName : c })
    this.saveCategories(cats)
    var notes = this.getNotes()
    var changed = false
    for (var i = 0; i < notes.length; i++) {
      if (notes[i].category === oldName) { notes[i].category = newName; changed = true }
    }
    if (changed) this.saveNotes(notes)
    return cats
  },

  getSettings: function() {
    try {
      var data = localStorage.getItem(KEYS.SETTINGS)
      return data ? JSON.parse(data) : { maxNotes: 100, autoSave: true }
    } catch (e) {
      return { maxNotes: 100, autoSave: true }
    }
  },

  saveSettings: function(settings) {
    try {
      localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings))
    } catch (e) {
      console.log('save settings error:', e)
    }
  },

  getTheme: function() {
    return localStorage.getItem(KEYS.THEME) || 'dark'
  },

  deriveTitle: function(content) {
    var text = (content || '').replace(/\s+/g, ' ').trim()
    if (!text) return '未命名便签'
    return text.length > 10 ? text.substring(0, 10) : text
  },

  normalizeNotes: function(notes, skipSave) {
    if (!Array.isArray(notes)) return []
    var changed = false
    var categories = this.getCategories()
    var seenIds = {}
    for (var i = 0; i < notes.length; i++) {
      var n = notes[i] || {}
      if (!n.id || seenIds[n.id]) { n.id = 'legacy_' + i + '_' + Date.now(); changed = true }
      seenIds[n.id] = true
      if (n.content == null) { n.content = ''; changed = true }
      if (!n.category || categories.indexOf(n.category) === -1) { n.category = '默认'; changed = true }
      if (n.pinned == null) { n.pinned = false; changed = true }
      if (n.important == null) { n.important = false; changed = true }
      if (!n.createdAt) { n.createdAt = Date.now(); changed = true }
      if (!n.updatedAt) { n.updatedAt = n.createdAt; changed = true }
      if (!n.title) { n.title = this.deriveTitle(n.content || ''); changed = true }
      notes[i] = n
    }
    if (changed && !skipSave) this.saveNotes(notes)
    return notes
  },

  exportData: function() {
    return JSON.stringify({ version: 1, exportedAt: Date.now(), notes: this.getNotes(), categories: this.getCategories(), settings: this.getSettings() })
  },

  importData: function(raw, merge) {
    var parsed
    try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw } catch (e) { return { ok: false, reason: '格式错误' } }
    if (!parsed || !Array.isArray(parsed.notes)) return { ok: false, reason: '缺少便签数据' }
    var incoming = this.normalizeNotes(parsed.notes.slice(), true)
    var existing = merge ? this.getNotes() : []
    var ids = {}
    for (var i = 0; i < existing.length; i++) ids[existing[i].id] = true
    for (var j = 0; j < incoming.length; j++) {
      if (ids[incoming[j].id]) incoming[j].id = 'import_' + Date.now() + '_' + j
      ids[incoming[j].id] = true
    }
    this.saveNotes(existing.concat(incoming).slice(-100))
    if (Array.isArray(parsed.categories)) this.saveCategories(parsed.categories)
    if (parsed.settings && typeof parsed.settings === 'object') this.saveSettings(parsed.settings)
    return { ok: true, count: incoming.length }
  },

  clearAllData: function() {
    try {
      var d = localStorage.getItem('rn_reminders')
      var reminders = d ? JSON.parse(d) : []
      if (Array.isArray(reminders)) {
        for (var i = 0; i < reminders.length; i++) {
          if (reminders[i] && reminders[i].alarmId) {
            try { cancel(reminders[i].alarmId) } catch (e) {}
          }
        }
      }
    } catch (e) {}
    try { localStorage.setItem(KEYS.NOTES, JSON.stringify([])) } catch (e) {}
    try { localStorage.removeItem('rn_draft') } catch (e) {}
    try { localStorage.removeItem('rn_reminders') } catch (e) {}
    try { localStorage.removeItem('rn_export_flag') } catch (e) {}
    try { localStorage.removeItem('rn_clear_flag') } catch (e) {}
  },

  setTheme: function(theme) {
    localStorage.setItem(KEYS.THEME, theme)
  }
}
