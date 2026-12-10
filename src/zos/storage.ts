const STORAGE_PREFIX = 'zeppos_1121556_';
const SEED_FLAG_KEY = 'zeppos_1121556__seeded_v1';

const memoryStore = new Map<string, string>();

function hasBrowserStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export const localStorage = {
  getItem(key: string): string | null {
    const fullKey = STORAGE_PREFIX + String(key);
    if (hasBrowserStorage()) {
      return window.localStorage.getItem(fullKey);
    }
    return memoryStore.get(fullKey) ?? null;
  },

  setItem(key: string, value: string): void {
    const fullKey = STORAGE_PREFIX + String(key);
    const strVal = String(value);
    if (hasBrowserStorage()) {
      window.localStorage.setItem(fullKey, strVal);
    } else {
      memoryStore.set(fullKey, strVal);
    }
  },

  removeItem(key: string): void {
    const fullKey = STORAGE_PREFIX + String(key);
    if (hasBrowserStorage()) {
      window.localStorage.removeItem(fullKey);
    } else {
      memoryStore.delete(fullKey);
    }
  },

  clear(): void {
    if (hasBrowserStorage()) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX) && k !== SEED_FLAG_KEY) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } else {
      memoryStore.clear();
    }
  },
};

export class LocalStorage {
  constructor(private readonly path = '') {}

  getItem<T>(key: string, defaultValue?: T): T | undefined {
    const raw = localStorage.getItem(`${this.path}:${key}`);
    return raw === null ? defaultValue : JSON.parse(raw) as T;
  }

  setItem(key: string, value: unknown): void {
    localStorage.setItem(`${this.path}:${key}`, JSON.stringify(value));
  }

  removeItem(key: string): boolean {
    const fullKey = `${this.path}:${key}`;
    const present = localStorage.getItem(fullKey) !== null;
    localStorage.removeItem(fullKey);
    return present;
  }
}

/**
 * Seeds two realistic starter notes on the very first launch so the watch screen
 * immediately demonstrates pinned badges, categories, reader pagination, and search.
 * Subsequent reloads or user clear-all actions are respected without re-seeding.
 */
export function ensureDemoSeed(): void {
  if (!hasBrowserStorage()) return;
  if (window.localStorage.getItem(SEED_FLAG_KEY)) return;

  const existing = localStorage.getItem('rn_notes_v1');
  if (!existing) {
    const now = Date.now();
    const initialNotes = [
      {
        id: 'seed_hike_1',
        title: '周末徒步装备清单',
        content:
          '冲锋衣、头灯、备用电池、登山杖、急救包、电解质水 1.5L、离线轨迹已导入 T-Rex 3 手表。出发前检查气压计高度校准与低温续航设置。',
        category: '生活',
        pinned: true,
        important: false,
        createdAt: now - 3600 * 1000 * 2,
        updatedAt: now - 1800 * 1000,
      },
      {
        id: 'seed_tips_2',
        title: '按键与手势速查',
        content:
          'T-Rex 3 左侧 UP/DOWN 物理键可直接上下翻页或移动编辑器光标；左右滑动切换页面或符号键盘；点新建支持完整拼音选词输入。',
        category: '学习',
        pinned: false,
        important: false,
        createdAt: now - 3600 * 1000 * 5,
        updatedAt: now - 3600 * 1000 * 3,
      },
    ];
    localStorage.setItem('rn_notes_v1', JSON.stringify(initialNotes));
  }
  window.localStorage.setItem(SEED_FLAG_KEY, '1');
}
