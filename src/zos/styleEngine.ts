let dynamicSheet: CSSStyleSheet | null = null;
const ruleMap = new Map<string, { gen: number; css: string }>();

function ensureSheet(): CSSStyleSheet | null {
  if (typeof document === 'undefined') return null;
  if (dynamicSheet) return dynamicSheet;

  if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in document) {
    dynamicSheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, dynamicSheet];
    return dynamicSheet;
  }
  return null;
}

function syncSheet(): void {
  const sheet = ensureSheet();
  if (!sheet) return;
  const rules: string[] = [];
  for (const entry of ruleMap.values()) {
    rules.push(entry.css);
  }
  sheet.replaceSync(rules.join('\n'));
}

export function setWidgetRule(key: string, cssRule: string, generation = 0): void {
  ruleMap.set(key, { gen: generation, css: cssRule });
  syncSheet();
}

export function removeWidgetRule(key: string): void {
  if (ruleMap.delete(key)) {
    syncSheet();
  }
}

export function clearWidgetRulesForGeneration(gen: number): void {
  let changed = false;
  for (const [key, entry] of ruleMap.entries()) {
    if (entry.gen === gen) {
      ruleMap.delete(key);
      changed = true;
    }
  }
  if (changed) {
    syncSheet();
  }
}

export function clearAllWidgetRules(): void {
  if (ruleMap.size === 0) return;
  ruleMap.clear();
  syncSheet();
}
