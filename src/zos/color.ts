export type SwipeDirection = 'up' | 'down' | 'left' | 'right' | null;

/**
 * Converts a Zepp OS 24-bit integer color (e.g. 0xffb347) and optional 0..255 alpha
 * into a browser CSS rgb() or rgba() color string.
 */
export function zosColorToCss(
  color: number | string | undefined | null,
  alpha?: number | null
): string {
  if (typeof color === 'string' && color.startsWith('#')) {
    return color;
  }
  const num = typeof color === 'number' && Number.isFinite(color) ? Math.max(0, Math.floor(color)) : 0;
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;

  if (alpha !== undefined && alpha !== null && Number.isFinite(alpha)) {
    const clampedAlpha = Math.max(0, Math.min(255, alpha)) / 255;
    return `rgba(${r}, ${g}, ${b}, ${Number(clampedAlpha.toFixed(3))})`;
  }
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Classifies a pointer drag vector (dx, dy) into a Zepp OS touch gesture direction.
 */
export function classifySwipeGesture(
  dx: number,
  dy: number,
  thresholdPx = 34
): SwipeDirection {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) < thresholdPx) {
    return null;
  }
  if (absX >= absY) {
    return dx < 0 ? 'left' : 'right';
  }
  return dy < 0 ? 'up' : 'down';
}

/**
 * Deep-clones plain state values for fresh Zepp OS Page() instances while preserving
 * primitive values, arrays, and nested plain objects.
 */
export function clonePageState<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => clonePageState(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = typeof v === 'function' ? v : clonePageState(v);
  }
  return out as T;
}
