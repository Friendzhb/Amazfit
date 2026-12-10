import {
  computeSegmentedPillFlip,
  computeVerticalPlatterFlip,
  sampleDampedSpring,
  type HorizontalPillSpan,
  type VerticalPlatterSpan,
} from './motionState';

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderRingSpinnerSvg(
  sizeCls = 'w-3.5 h-3.5',
  colorCls = 'text-amber-400'
): string {
  return `<svg viewBox="0 0 24 24" fill="none" class="ui-ring-spinner ${sizeCls} ${colorCls} shrink-0" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.22" stroke-width="2.5" />
    <path d="M12 3a9 9 0 0 1 8.48 6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
    <path d="M5.64 5.64A9 9 0 0 1 12 3" stroke="currentColor" stroke-opacity="0.45" stroke-width="2.5" stroke-linecap="round" />
  </svg>`;
}

export function downloadTextArtifact(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Updates innerHTML of a container while preserving focused input/select cursor state
 * so live background push streams never interrupt user typing.
 */
export function preserveFocusedInputAcrossRender(
  container: HTMLElement,
  renderFn: () => void
): void {
  const active = document.activeElement;
  let activeId = '';
  let selStart: number | null = null;
  let selEnd: number | null = null;

  if (
    active instanceof HTMLElement &&
    active.id &&
    container.contains(active) &&
    (active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement)
  ) {
    activeId = active.id;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      try {
        selStart = active.selectionStart;
        selEnd = active.selectionEnd;
      } catch {
        selStart = null;
        selEnd = null;
      }
    }
  }

  renderFn();

  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (
      nextEl instanceof HTMLInputElement ||
      nextEl instanceof HTMLTextAreaElement ||
      nextEl instanceof HTMLSelectElement
    ) {
      nextEl.focus({ preventScroll: true });
      if (
        (nextEl instanceof HTMLInputElement || nextEl instanceof HTMLTextAreaElement) &&
        selStart !== null &&
        selEnd !== null
      ) {
        try {
          nextEl.setSelectionRange(selStart, selEnd);
        } catch {
          // Ignore input types like password/email where selectionRange may not apply
        }
      }
    }
  }
}

const lastIndicatorSpans = new Map<string, HorizontalPillSpan>();
const lastVerticalSpans = new Map<string, VerticalPlatterSpan>();

const SPRING_SAMPLE_STOPS = [0, 0.14, 0.28, 0.44, 0.62, 0.78, 0.9, 1] as const;

function isReducedMotionActive(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Records the current horizontal viewport span of an active segmented indicator before DOM mutation.
 */
export function captureSegmentedIndicatorSpan(
  groupKey: string,
  root: ParentNode | null | undefined
): void {
  if (!root) return;
  const el = root.querySelector<HTMLElement>(`[data-flip-group="${groupKey}"]`);
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width > 0) {
    lastIndicatorSpans.set(groupKey, { left: rect.left, width: rect.width });
  }
}

/**
 * Runs an Apple damped-spring compositor FLIP glide (translate3d + scaleX + subtle mid-flight cushion)
 * on the newly active indicator element (`[data-flip-group="<groupKey>"]`), keeping text unstretched.
 */
export function animateSegmentedIndicatorFlip(
  groupKey: string,
  root: ParentNode | null | undefined,
  durationMs = 188
): void {
  if (!root) return;
  const nextEl = root.querySelector<HTMLElement>(`[data-flip-group="${groupKey}"]`);
  if (!nextEl) return;
  const nextRect = nextEl.getBoundingClientRect();
  if (nextRect.width <= 0) return;

  const prev = lastIndicatorSpans.get(groupKey);
  const nextSpan: HorizontalPillSpan = { left: nextRect.left, width: nextRect.width };
  lastIndicatorSpans.set(groupKey, nextSpan);

  if (!prev || isReducedMotionActive() || typeof nextEl.animate !== 'function') {
    return;
  }

  const flip = computeSegmentedPillFlip(prev, nextSpan);
  if (!flip.shouldAnimate) return;

  const isPill = nextEl.classList.contains('ui-seg-active-pill');
  const keyframes: Keyframe[] = SPRING_SAMPLE_STOPS.map((offset) => {
    const p = sampleDampedSpring(offset, { dampingRatio: 0.83, naturalFreq: 7.5 });
    const rem = 1 - p;
    const x = Math.round(flip.dxPx * rem * 100) / 100;
    const sx = Math.round((1 + (flip.scaleX - 1) * rem) * 1000) / 1000;
    const midCompress = isPill ? 1 - Math.sin(Math.min(1, offset) * Math.PI) * 0.032 : 1;
    const sy = Math.round(midCompress * 1000) / 1000;
    return {
      offset,
      transform: `translate3d(${x}px, 0, 0) scale(${sx}, ${sy})`,
    };
  });

  nextEl.animate(keyframes, {
    duration: durationMs,
    easing: 'linear',
  });
}

/**
 * Records the vertical viewport span of an active list-row platter before DOM re-render.
 */
export function captureVerticalPlatterSpan(
  groupKey: string,
  root: ParentNode | null | undefined
): void {
  if (!root) return;
  const el = root.querySelector<HTMLElement>(`[data-vflip-group="${groupKey}"]`);
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.height > 0) {
    lastVerticalSpans.set(groupKey, { top: rect.top, height: rect.height });
  }
}

/**
 * Glides a macOS-style list selection platter vertically using Apple damped-spring physics.
 */
export function animateVerticalPlatterFlip(
  groupKey: string,
  root: ParentNode | null | undefined,
  durationMs = 190
): void {
  if (!root) return;
  const nextEl = root.querySelector<HTMLElement>(`[data-vflip-group="${groupKey}"]`);
  if (!nextEl) return;
  const nextRect = nextEl.getBoundingClientRect();
  if (nextRect.height <= 0) return;

  const prev = lastVerticalSpans.get(groupKey);
  const nextSpan: VerticalPlatterSpan = { top: nextRect.top, height: nextRect.height };
  lastVerticalSpans.set(groupKey, nextSpan);

  if (!prev || isReducedMotionActive() || typeof nextEl.animate !== 'function') {
    return;
  }

  const flip = computeVerticalPlatterFlip(prev, nextSpan);
  if (!flip.shouldAnimate) return;

  const keyframes: Keyframe[] = SPRING_SAMPLE_STOPS.map((offset) => {
    const p = sampleDampedSpring(offset, { dampingRatio: 0.85, naturalFreq: 7.4 });
    const rem = 1 - p;
    const y = Math.round(flip.dyPx * rem * 100) / 100;
    const sy = Math.round((1 + (flip.scaleY - 1) * rem) * 1000) / 1000;
    return {
      offset,
      transform: `translate3d(0, ${y}px, 0) scaleY(${sy})`,
    };
  });

  nextEl.animate(keyframes, {
    duration: durationMs,
    easing: 'linear',
  });
}

