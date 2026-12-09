import { zosColorToCss } from './color';
import {
  onBezelInputFeedback,
  registerEdgeBounceHook,
  type BezelQuadrant,
  type EdgeBounceDir,
} from './interaction';
import {
  registerClearScreenHook,
  registerPostBuildHook,
  registerTransitionHintHook,
  type ZosMotionKind,
} from './router';
import {
  clearAllWidgetRules,
  clearWidgetRulesForGeneration,
  removeWidgetRule,
  setWidgetRule,
} from './styleEngine';
import { emitSimulatorCrownDetent } from './sensor';
import { getActiveTarget } from './utils';
import {
  buildDetentWaveIndices,
  hitTestCrownArcDot,
} from '../../utils/crownDetent.js';

const assetUrlModules =
  typeof import.meta !== 'undefined' && typeof import.meta.glob === 'function'
    ? (import.meta.glob('../../assets/*/*.png', {
        eager: true,
        query: '?url',
        import: 'default',
      }) as Record<string, string>)
    : {};

export const widget = {
  FILL_RECT: 1,
  TEXT: 2,
  BUTTON: 3,
  IMG: 4,
  CYCLE_IMAGE_TEXT_LIST: 5,
  STROKE_RECT: 6,
  ARC: 7,
} as const;

export const align = {
  LEFT: 1,
  RIGHT: 2,
  CENTER_H: 4,
  TOP: 8,
  BOTTOM: 16,
  CENTER_V: 32,
} as const;

export const text_style = {
  NONE: 0,
  WRAP: 1,
  ELLIPSIS: 2,
} as const;

export const prop = {
  MORE: 1,
  TEXT: 2,
  VISIBLE: 3,
  LIST_TOP: 4,
  ITEM_MORE: 5,
} as const;

export interface ZosWidgetHandle {
  __id: number;
  __el: HTMLElement | null;
  __cssAnimated?: boolean;
  setProperty: (propKey: number, value: unknown) => void;
}

export type ZosTransitionKind = ZosMotionKind;

interface LogicalBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface ScrollItemEntry {
  key: string;
  el: HTMLElement;
  cls: string;
  bounds: LogicalBounds | null;
}

interface StageScrollContext {
  gen: number;
  planeEl: HTMLElement;
  trackEl: HTMLElement;
  planeCls: string;
  clipTop: number;
  clipBottom: number;
  items: Map<string, ScrollItemEntry>;
}

interface RingDotRecord {
  index: number;
  count: number;
  focusIndex: number;
  prevFocusIndex: number | null;
  stepDelta: number;
  role: string;
  el: HTMLElement;
}

let screenRoot: HTMLElement | null = null;
let activeStageEl: HTMLElement | null = null;
let activeScrollCtx: StageScrollContext | null = null;
let activeRingDots: RingDotRecord[] = [];
let pendingIntraTransition: {
  motion: ZosTransitionKind;
  prevScrollCtx: StageScrollContext | null;
  prevGen: number;
  prevDragX: number;
  prevDragY: number;
} | null = null;
let pendingStageMotion: ZosTransitionKind = 'none';

let outgoingStageRecord: {
  el: HTMLElement;
  gen: number;
  timer: ReturnType<typeof setTimeout>;
} | null = null;
let outgoingScrollRecord: {
  el: HTMLElement;
  gen: number;
  timer: ReturnType<typeof setTimeout>;
} | null = null;

let glassOverlayEl: HTMLElement | null = null;
let bezelPulseEl: HTMLElement | null = null;
let bezelPulseTimer: ReturnType<typeof setTimeout> | null = null;
let edgeBounceTimer: ReturnType<typeof setTimeout> | null = null;
let nextTransitionKind: ZosTransitionKind = 'none';
let widgetSeq = 0;
let itemSeq = 0;
let activeGeneration = 0;

let liveDragX = 0;
let liveDragY = 0;
let suppressNextEdgeBounceUntil = 0;

function isReducedMotionPreferred(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function isIntraPageScopedMotion(kind: ZosTransitionKind): boolean {
  return (
    kind === 'roll-up' ||
    kind === 'roll-down' ||
    kind === 'tab-left' ||
    kind === 'tab-right' ||
    kind === 'slide-left' ||
    kind === 'slide-right'
  );
}

export function setNextPageTransition(kind: ZosTransitionKind): void {
  nextTransitionKind = kind;
}

function enterClassForStageMotion(kind: ZosTransitionKind): string {
  // Intra-page scrolling and tab glides NEVER move the whole .zos-page-stage!
  if (isIntraPageScopedMotion(kind)) return '';
  switch (kind) {
    case 'push':
      return ' zos-enter-push';
    case 'pop':
      return ' zos-enter-pop';
    case 'approve-pass':
      return ' zos-enter-approve-pass';
    case 'approve-block':
      return ' zos-enter-approve-block';
    case 'replace':
      return ' zos-anim-replace';
    case 'silent':
      return ' zos-enter-silent';
    default:
      return '';
  }
}

function leaveClassForStageMotion(kind: ZosTransitionKind): string {
  if (isIntraPageScopedMotion(kind)) return '';
  switch (kind) {
    case 'push':
      return 'zos-leave-push';
    case 'pop':
      return 'zos-leave-pop';
    case 'approve-pass':
      return 'zos-leave-approve-pass';
    case 'approve-block':
      return 'zos-leave-approve-block';
    case 'replace':
      return 'zos-leave-replace';
    default:
      return '';
  }
}

function ensureChromeOverlays(): void {
  if (!screenRoot || typeof document === 'undefined') return;
  if (!bezelPulseEl || bezelPulseEl.parentNode !== screenRoot) {
    bezelPulseEl = document.createElement('div');
    bezelPulseEl.className = 'zos-bezel-pulse';
    bezelPulseEl.setAttribute('aria-hidden', 'true');
    screenRoot.appendChild(bezelPulseEl);
  }
  if (!glassOverlayEl || glassOverlayEl.parentNode !== screenRoot) {
    glassOverlayEl = document.createElement('div');
    glassOverlayEl.className = 'zos-screen-glass';
    glassOverlayEl.setAttribute('aria-hidden', 'true');
    screenRoot.appendChild(glassOverlayEl);
  }
}

function flushOutgoingStage(): void {
  if (!outgoingStageRecord) return;
  clearTimeout(outgoingStageRecord.timer);
  if (outgoingStageRecord.el.parentNode) {
    outgoingStageRecord.el.parentNode.removeChild(outgoingStageRecord.el);
  }
  clearWidgetRulesForGeneration(outgoingStageRecord.gen);
  outgoingStageRecord = null;
}

function flushOutgoingScroll(): void {
  if (!outgoingScrollRecord) return;
  clearTimeout(outgoingScrollRecord.timer);
  if (outgoingScrollRecord.el.parentNode) {
    outgoingScrollRecord.el.parentNode.removeChild(outgoingScrollRecord.el);
  }
  clearWidgetRulesForGeneration(outgoingScrollRecord.gen);
  outgoingScrollRecord = null;
}

function ensureStageContainer(): HTMLElement | null {
  if (!screenRoot || typeof document === 'undefined') return null;
  ensureChromeOverlays();
  if (!activeStageEl) {
    const stage = document.createElement('div');
    const animCls = enterClassForStageMotion(pendingStageMotion);
    stage.className = `zos-page-stage zos-stage-active${animCls}`;
    stage.setAttribute('data-motion', pendingStageMotion);
    if (bezelPulseEl && bezelPulseEl.parentNode === screenRoot) {
      screenRoot.insertBefore(stage, bezelPulseEl);
    } else {
      screenRoot.appendChild(stage);
    }
    activeStageEl = stage;
  }
  return activeStageEl;
}

function ensureScrollPlaneForActiveStage(
  clipTopRaw?: unknown,
  clipBottomRaw?: unknown
): StageScrollContext | null {
  const stage = ensureStageContainer();
  if (!stage || typeof document === 'undefined') return null;

  const topVal = Number(clipTopRaw);
  const bottomVal = Number(clipBottomRaw);

  if (!activeScrollCtx) {
    const gen = activeGeneration;
    const planeCls = `zos-plane-${gen}`;
    const planeEl = document.createElement('div');
    planeEl.className = `zos-scroll-plane ${planeCls}`;
    const trackEl = document.createElement('div');
    trackEl.className = 'zos-scroll-plane-track';
    planeEl.appendChild(trackEl);
    stage.appendChild(planeEl);

    const clipTop = Number.isFinite(topVal) ? Math.max(0, Math.round(topVal)) : 0;
    const clipBottom = Number.isFinite(bottomVal) ? Math.min(480, Math.round(bottomVal)) : 480;
    setWidgetRule(
      planeCls,
      `.${planeCls}{clip-path:inset(${clipTop}px 0px ${Math.max(0, 480 - clipBottom)}px 0px);}`,
      gen
    );

    activeScrollCtx = {
      gen,
      planeEl,
      trackEl,
      planeCls,
      clipTop,
      clipBottom,
      items: new Map(),
    };
  } else if (Number.isFinite(topVal) || Number.isFinite(bottomVal)) {
    let changed = false;
    if (Number.isFinite(topVal)) {
      const nextTop = Math.max(0, Math.round(topVal));
      if (nextTop < activeScrollCtx.clipTop || activeScrollCtx.clipTop === 0) {
        activeScrollCtx.clipTop = nextTop;
        changed = true;
      }
    }
    if (Number.isFinite(bottomVal)) {
      const nextBottom = Math.min(480, Math.round(bottomVal));
      if (nextBottom > activeScrollCtx.clipBottom || activeScrollCtx.clipBottom === 480) {
        activeScrollCtx.clipBottom = nextBottom;
        changed = true;
      }
    }
    if (changed) {
      setWidgetRule(
        activeScrollCtx.planeCls,
        `.${activeScrollCtx.planeCls}{clip-path:inset(${activeScrollCtx.clipTop}px 0px ${Math.max(0, 480 - activeScrollCtx.clipBottom)}px 0px);}`,
        activeScrollCtx.gen
      );
    }
  }

  return activeScrollCtx;
}

function resolveMountParent(opts: Record<string, unknown>): HTMLElement | null {
  if (opts.__plane !== 'scroll') {
    return ensureStageContainer();
  }
  const scrollCtx = ensureScrollPlaneForActiveStage(opts.__planeTop, opts.__planeBottom);
  if (!scrollCtx || typeof document === 'undefined') return ensureStageContainer();

  const rawKey = opts.__itemKey;
  if (rawKey === undefined || rawKey === null || rawKey === '') {
    return scrollCtx.trackEl;
  }

  const key = String(rawKey);
  let entry = scrollCtx.items.get(key);
  if (!entry) {
    const itemCls = `zos-item-${scrollCtx.gen}-${++itemSeq}`;
    const itemEl = document.createElement('div');
    itemEl.className = `zos-scroll-item ${itemCls}`;
    itemEl.setAttribute('data-item-key', key);
    scrollCtx.trackEl.appendChild(itemEl);
    entry = { key, el: itemEl, cls: itemCls, bounds: null };
    scrollCtx.items.set(key, entry);
  }

  const x = Math.round(Number(opts.x) || 0);
  const y = Math.round(Number(opts.y) || 0);
  const w = Math.max(0, Math.round(Number(opts.w) || 0));
  const h = Math.max(0, Math.round(Number(opts.h) || 0));
  if (w > 0 && h > 0 && w < 440 && h < 440) {
    if (!entry.bounds) {
      entry.bounds = { minX: x, minY: y, maxX: x + w, maxY: y + h };
    } else {
      entry.bounds.minX = Math.min(entry.bounds.minX, x);
      entry.bounds.minY = Math.min(entry.bounds.minY, y);
      entry.bounds.maxX = Math.max(entry.bounds.maxX, x + w);
      entry.bounds.maxY = Math.max(entry.bounds.maxY, y + h);
    }
    const cy = Math.round((entry.bounds.minY + entry.bounds.maxY) / 2);
    setWidgetRule(
      entry.cls,
      `.${entry.cls}{transform-origin:240px ${cy}px;}`,
      scrollCtx.gen
    );
  }

  return entry.el;
}

export function setScrollPlaneDragOffset(dx: number, dy: number): void {
  if (!activeScrollCtx) return;
  liveDragX = Math.round(dx * 10) / 10;
  liveDragY = Math.round(dy * 10) / 10;
  if (liveDragX === 0 && liveDragY === 0) {
    removeWidgetRule('zos-live-drag');
    return;
  }
  setWidgetRule(
    'zos-live-drag',
    `.zos-stage-active .zos-scroll-plane-track{transform:translate3d(${liveDragX}px,${liveDragY}px,0);}`,
    activeGeneration
  );
}

export function releaseScrollPlaneDragOffset(suppressBounce = false): void {
  const prevX = liveDragX;
  const prevY = liveDragY;
  liveDragX = 0;
  liveDragY = 0;
  removeWidgetRule('zos-live-drag');

  if (suppressBounce && (Math.abs(prevX) > 1 || Math.abs(prevY) > 1)) {
    suppressNextEdgeBounceUntil = Date.now() + 90;
  }

  if (
    activeScrollCtx &&
    (Math.abs(prevX) >= 0.5 || Math.abs(prevY) >= 0.5) &&
    !isReducedMotionPreferred() &&
    typeof activeScrollCtx.trackEl.animate === 'function'
  ) {
    activeScrollCtx.trackEl.animate(
      [
        { transform: `translate3d(${prevX}px, ${prevY}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      {
        duration: 155,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    );
  }
}

export function mountZosScreenRoot(el: HTMLElement | null): void {
  flushOutgoingStage();
  flushOutgoingScroll();
  pendingIntraTransition = null;
  screenRoot = el;
  activeStageEl = null;
  activeScrollCtx = null;
  activeRingDots = [];
  glassOverlayEl = null;
  bezelPulseEl = null;
  liveDragX = 0;
  liveDragY = 0;
  clearAllWidgetRules();
  if (screenRoot) {
    screenRoot.replaceChildren();
    ensureChromeOverlays();
  }
}

export function clearScreenWidgets(): void {
  const prevGen = activeGeneration;
  const prevStage = activeStageEl;
  const prevScrollCtx = activeScrollCtx;
  const motion = nextTransitionKind;

  const capturedDragX = liveDragX;
  const capturedDragY = liveDragY;
  liveDragX = 0;
  liveDragY = 0;
  removeWidgetRule('zos-live-drag');

  activeGeneration += 1;
  activeStageEl = null;
  activeScrollCtx = null;
  activeRingDots = [];
  pendingStageMotion = motion;
  nextTransitionKind = 'none';

  if (!screenRoot || typeof document === 'undefined') {
    pendingIntraTransition = null;
    clearAllWidgetRules();
    return;
  }

  flushOutgoingStage();
  flushOutgoingScroll();
  ensureChromeOverlays();

  // Intra-page scroll or tab switch: keep page chrome stationary, animate ONLY .zos-scroll-plane
  if (prevStage && isIntraPageScopedMotion(motion)) {
    if (prevStage.parentNode) {
      prevStage.parentNode.removeChild(prevStage);
    }
    if (prevScrollCtx) {
      pendingIntraTransition = {
        motion,
        prevScrollCtx,
        prevGen,
        prevDragX: capturedDragX,
        prevDragY: capturedDragY,
      };
    } else {
      pendingIntraTransition = null;
      clearWidgetRulesForGeneration(prevGen);
    }
    return;
  }

  pendingIntraTransition = null;
  const leaveCls = leaveClassForStageMotion(motion);
  if (prevStage && leaveCls && prevStage.parentNode === screenRoot) {
    prevStage.className = `zos-page-stage zos-stage-outgoing ${leaveCls}`;
    prevStage.setAttribute('aria-hidden', 'true');
    (prevStage as HTMLElement & { inert?: boolean }).inert = true;
    const timer = setTimeout(() => {
      if (outgoingStageRecord && outgoingStageRecord.gen === prevGen) {
        if (prevStage.parentNode) {
          prevStage.parentNode.removeChild(prevStage);
        }
        clearWidgetRulesForGeneration(prevGen);
        outgoingStageRecord = null;
      }
    }, 215);
    outgoingStageRecord = { el: prevStage, gen: prevGen, timer };
  } else {
    if (prevStage && prevStage.parentNode) {
      prevStage.parentNode.removeChild(prevStage);
    }
    clearWidgetRulesForGeneration(prevGen);
  }
}

function animateActiveCrownArcWave(motion: ZosTransitionKind): void {
  if (activeRingDots.length === 0 || isReducedMotionPreferred()) return;
  const first = activeRingDots[0];
  const prevFocus = first.prevFocusIndex;
  const currFocus = first.focusIndex;
  const count = first.count || activeRingDots.length;
  const dirHint =
    first.stepDelta !== 0
      ? first.stepDelta
      : motion === 'roll-down' || motion === 'tab-right' || motion === 'slide-left'
        ? 1
        : motion === 'roll-up' || motion === 'tab-left' || motion === 'slide-right'
          ? -1
          : 0;

  if (prevFocus === null) return;
  if (prevFocus === currFocus && first.stepDelta === 0 && !isIntraPageScopedMotion(motion)) {
    return;
  }

  const wave = buildDetentWaveIndices(prevFocus, currFocus, count, dirHint);
  const byIdx = new Map<number, RingDotRecord>();
  for (const rec of activeRingDots) {
    byIdx.set(rec.index, rec);
  }

  wave.forEach((dotIdx: number, stepOrder: number) => {
    const rec = byIdx.get(dotIdx);
    if (!rec || typeof rec.el.animate !== 'function') return;
    const isLandingFocus = dotIdx === currFocus && stepOrder === wave.length - 1;
    rec.el.animate(
      isLandingFocus
        ? [
            { transform: 'scale(0.76)', opacity: 0.8 },
            { transform: 'scale(1.38)', opacity: 1, offset: 0.52 },
            { transform: 'scale(1)', opacity: 1 },
          ]
        : [
            { transform: 'scale(1)', opacity: 0.78 },
            { transform: 'scale(1.34)', opacity: 1, offset: 0.45 },
            { transform: 'scale(1)', opacity: 1 },
          ],
      {
        duration: isLandingFocus ? 175 : 140,
        delay: Math.min(110, stepOrder * 18),
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    );
  });
}

export function pulseRingArcBoundary(dir: EdgeBounceDir): void {
  const isStartEdge = dir === 'up' || dir === 'left';
  const hasDots = activeRingDots.length > 0;
  const count = hasDots ? activeRingDots[0].count || activeRingDots.length : 0;
  emitSimulatorCrownDetent({
    kind: 'boundary',
    edge: isStartEdge ? 'top' : 'bottom',
    dotIndex: hasDots ? (isStartEdge ? 0 : count - 1) : undefined,
    totalDots: hasDots ? count : undefined,
    durationMs: 32,
  });

  if (!hasDots || isReducedMotionPreferred()) return;
  const pushX = isStartEdge ? -3.4 : 3.4;
  const targetIndices = isStartEdge
    ? [0, 1, 2]
    : [count - 1, count - 2, count - 3];

  targetIndices.forEach((idx, rank) => {
    const rec = activeRingDots.find((d) => d.index === idx);
    if (!rec || typeof rec.el.animate !== 'function') return;
    const factor = 1 - rank * 0.28;
    rec.el.animate(
      [
        { transform: 'translate3d(0, 0, 0) scale(1)' },
        {
          transform: `translate3d(${(pushX * factor).toFixed(1)}px, 0.6px, 0) scale(${(0.82 + rank * 0.05).toFixed(2)})`,
          offset: 0.38,
        },
        {
          transform: `translate3d(${(-pushX * 0.32 * factor).toFixed(1)}px, 0, 0) scale(1.12)`,
          offset: 0.74,
        },
        { transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      {
        duration: 180,
        delay: rank * 14,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    );
  });
}

export function probeRingArcDotAtPoint(
  clientX: number,
  clientY: number,
  wideScrub = false
): number {
  if (!screenRoot || activeRingDots.length === 0) return -1;
  const rect = screenRoot.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return -1;
  const lx = ((clientX - rect.left) / rect.width) * 480;
  const ly = ((clientY - rect.top) / rect.height) * 480;
  const count = activeRingDots[0].count || 9;
  return hitTestCrownArcDot(lx, ly, {
    count,
    minR: wideScrub ? 168 : 196,
    maxR: wideScrub ? 258 : 242,
    maxY: wideScrub ? 64 : 35,
  });
}

export function activateRingArcDot(dotIndex: number): boolean {
  const rec = activeRingDots.find((d) => d.index === dotIndex);
  if (!rec) return false;
  if (rec.el instanceof HTMLButtonElement && !rec.el.disabled) {
    rec.el.click();
    return true;
  }
  return false;
}

function finalizeStageTransition(): void {
  const pending = pendingIntraTransition;
  const appliedStageMotion = pending ? pending.motion : pendingStageMotion;
  pendingIntraTransition = null;
  pendingStageMotion = 'none';

  animateActiveCrownArcWave(appliedStageMotion);

  if (!pending) return;
  const { motion, prevScrollCtx, prevGen, prevDragX, prevDragY } = pending;
  if (isIntraPageScopedMotion(motion)) {
    emitSimulatorCrownDetent({ kind: 'tick', durationMs: 18 });
  }
  const currScrollCtx = activeScrollCtx;

  if (!prevScrollCtx || !currScrollCtx || isReducedMotionPreferred() || typeof document === 'undefined') {
    clearWidgetRulesForGeneration(prevGen);
    return;
  }

  // Vertical item-by-item slot scrolling (roll-down: items shift up; roll-up: items shift down one by one)
  if (motion === 'roll-down' || motion === 'roll-up') {
    const stepPitch = 64;
    const enterBaseY = motion === 'roll-down' ? stepPitch : -stepPitch;
    const exitTargetY = motion === 'roll-down' ? -stepPitch : stepPitch;

    if (currScrollCtx.items.size > 0 || prevScrollCtx.items.size > 0) {
      for (const [key, currEntry] of currScrollCtx.items.entries()) {
        if (typeof currEntry.el.animate !== 'function') continue;
        const prevEntry = prevScrollCtx.items.get(key);

        if (prevEntry && prevEntry.bounds && currEntry.bounds) {
          // Continuing item: FLIP smoothly from its previous slot (+ any live finger offset) into its new slot!
          const prevW = Math.max(1, prevEntry.bounds.maxX - prevEntry.bounds.minX);
          const currW = Math.max(1, currEntry.bounds.maxX - currEntry.bounds.minX);
          const dy = Math.round(prevEntry.bounds.minY + prevDragY - currEntry.bounds.minY);
          const scaleX = Math.max(0.85, Math.min(1.18, prevW / currW));

          if (Math.abs(dy) >= 1 || Math.abs(scaleX - 1) >= 0.005) {
            currEntry.el.animate(
              [
                {
                  transform: `translate3d(0, ${dy}px, 0) scaleX(${scaleX.toFixed(4)})`,
                },
                {
                  transform: 'translate3d(0, 0, 0) scaleX(1)',
                },
              ],
              {
                duration: 190,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              }
            );
          }
        } else {
          // Newly entering item at top/bottom slot
          const startY = Math.round(enterBaseY + prevDragY * 0.35);
          currEntry.el.animate(
            [
              {
                opacity: 0.08,
                transform: `translate3d(0, ${startY}px, 0) scale(0.95)`,
              },
              {
                opacity: 1,
                transform: 'translate3d(0, 0, 0) scale(1)',
              },
            ],
            {
              duration: 190,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }
          );
        }
      }

      // Mount only exiting items into an inert outgoing layer inside the clipped scroll plane
      const exitingEntries: ScrollItemEntry[] = [];
      for (const [key, prevEntry] of prevScrollCtx.items.entries()) {
        if (!currScrollCtx.items.has(key)) {
          exitingEntries.push(prevEntry);
        }
      }

      if (exitingEntries.length > 0) {
        const outLayer = document.createElement('div');
        outLayer.className = 'zos-scroll-outgoing-layer';
        outLayer.setAttribute('aria-hidden', 'true');
        (outLayer as HTMLElement & { inert?: boolean }).inert = true;

        for (const ex of exitingEntries) {
          outLayer.appendChild(ex.el);
          if (typeof ex.el.animate === 'function') {
            ex.el.animate(
              [
                {
                  opacity: 1,
                  transform: `translate3d(0, ${prevDragY}px, 0) scale(1)`,
                },
                {
                  opacity: 0,
                  transform: `translate3d(0, ${exitTargetY}px, 0) scale(0.95)`,
                },
              ],
              {
                duration: 175,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'forwards',
              }
            );
          }
        }

        currScrollCtx.planeEl.insertBefore(outLayer, currScrollCtx.trackEl);
        const timer = setTimeout(() => {
          if (outgoingScrollRecord && outgoingScrollRecord.gen === prevGen) {
            if (outLayer.parentNode) {
              outLayer.parentNode.removeChild(outLayer);
            }
            clearWidgetRulesForGeneration(prevGen);
            outgoingScrollRecord = null;
          }
        }, 185);
        outgoingScrollRecord = { el: outLayer, gen: prevGen, timer };
        return;
      }

      clearWidgetRulesForGeneration(prevGen);
      return;
    }

    // Unkeyed scroll-plane vertical roll fallback
    if (typeof currScrollCtx.trackEl.animate === 'function') {
      currScrollCtx.trackEl.animate(
        [
          { opacity: 0.15, transform: `translate3d(0, ${enterBaseY}px, 0)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }
    clearWidgetRulesForGeneration(prevGen);
    return;
  }

  // Horizontal tab / page glide scoped strictly to .zos-scroll-plane
  if (
    motion === 'tab-left' ||
    motion === 'tab-right' ||
    motion === 'slide-left' ||
    motion === 'slide-right'
  ) {
    const moveRightToLeft = motion === 'tab-right' || motion === 'slide-left';
    const enterX = moveRightToLeft ? 42 : -42;
    const exitX = moveRightToLeft ? -42 : 42;

    if (typeof currScrollCtx.trackEl.animate === 'function') {
      currScrollCtx.trackEl.animate(
        [
          { opacity: 0.16, transform: `translate3d(${enterX}px, 0, 0)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 165, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    const outTrack = prevScrollCtx.trackEl;
    outTrack.className = 'zos-scroll-outgoing-layer';
    outTrack.setAttribute('aria-hidden', 'true');
    (outTrack as HTMLElement & { inert?: boolean }).inert = true;
    currScrollCtx.planeEl.insertBefore(outTrack, currScrollCtx.trackEl);

    if (typeof outTrack.animate === 'function') {
      outTrack.animate(
        [
          { opacity: 1, transform: `translate3d(${prevDragX}px, 0, 0)` },
          { opacity: 0, transform: `translate3d(${exitX}px, 0, 0)` },
        ],
        { duration: 155, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
      );
    }

    const timer = setTimeout(() => {
      if (outgoingScrollRecord && outgoingScrollRecord.gen === prevGen) {
        if (outTrack.parentNode) {
          outTrack.parentNode.removeChild(outTrack);
        }
        clearWidgetRulesForGeneration(prevGen);
        outgoingScrollRecord = null;
      }
    }, 165);
    outgoingScrollRecord = { el: outTrack, gen: prevGen, timer };
    return;
  }

  clearWidgetRulesForGeneration(prevGen);
}

export function triggerStageEdgeBounce(dir: EdgeBounceDir): void {
  if (Date.now() < suppressNextEdgeBounceUntil) return;
  pulseRingArcBoundary(dir);
  // Bounce ONLY the scrollable content track, never the fixed header/tabs/bottom dock!
  const targetEl = activeScrollCtx?.trackEl;
  if (!targetEl) return;

  const cls = `zos-bounce-${dir}`;
  targetEl.classList.remove(
    'zos-bounce-up',
    'zos-bounce-down',
    'zos-bounce-left',
    'zos-bounce-right'
  );
  void targetEl.offsetWidth;
  targetEl.classList.add(cls);
  if (edgeBounceTimer) clearTimeout(edgeBounceTimer);
  edgeBounceTimer = setTimeout(() => {
    targetEl.classList.remove(cls);
  }, 185);
}

function pulseBezelQuadrant(quadrant: BezelQuadrant): void {
  if (!bezelPulseEl) return;
  bezelPulseEl.className = 'zos-bezel-pulse';
  void bezelPulseEl.offsetWidth;
  bezelPulseEl.className = `zos-bezel-pulse zos-bezel-pulse-${quadrant}`;
  if (bezelPulseTimer) clearTimeout(bezelPulseTimer);
  bezelPulseTimer = setTimeout(() => {
    if (bezelPulseEl) bezelPulseEl.className = 'zos-bezel-pulse';
  }, 240);
}

registerClearScreenHook(clearScreenWidgets);
registerTransitionHintHook(setNextPageTransition);
registerPostBuildHook(finalizeStageTransition);
registerEdgeBounceHook(triggerStageEdgeBounce);
onBezelInputFeedback(pulseBezelQuadrant);

function resolveAssetUrl(rawSrc: string): string {
  const clean = String(rawSrc || '').replace(/^\/+/, '');
  const targetId = getActiveTarget().id;
  const targetKey = `../../assets/${targetId}/${clean}`;
  if (assetUrlModules[targetKey]) {
    return assetUrlModules[targetKey];
  }
  const commonKey = `../../assets/common/${clean}`;
  if (assetUrlModules[commonKey]) {
    return assetUrlModules[commonKey];
  }
  return `/assets/${targetId}/${clean}`;
}

function horizontalAlignCss(alignH?: number): { justify: string; textAlign: string } {
  if (alignH === align.LEFT) return { justify: 'flex-start', textAlign: 'left' };
  if (alignH === align.RIGHT) return { justify: 'flex-end', textAlign: 'right' };
  return { justify: 'center', textAlign: 'center' };
}

function verticalAlignCss(alignV?: number): string {
  if (alignV === align.TOP) return 'flex-start';
  if (alignV === align.BOTTOM) return 'flex-end';
  return 'center';
}

function boxRule(opts: Record<string, unknown>): string {
  if (opts.__ringDot) {
    const x = (Number(opts.x) || 0).toFixed(1);
    const y = (Number(opts.y) || 0).toFixed(1);
    const w = Math.max(0, Number(opts.w) || 0).toFixed(1);
    const h = Math.max(0, Number(opts.h) || 0).toFixed(1);
    const radius = Math.max(0, Number(opts.radius) || 0).toFixed(1);
    return `left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${radius}px;`;
  }
  const x = Math.round(Number(opts.x) || 0);
  const y = Math.round(Number(opts.y) || 0);
  const w = Math.max(0, Math.round(Number(opts.w) || 0));
  const h = Math.max(0, Math.round(Number(opts.h) || 0));
  const radius = Math.max(0, Math.round(Number(opts.radius) || 0));
  return `left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${radius}px;`;
}

function registerRingDotElement(state: Record<string, unknown>, el: HTMLElement): void {
  if (!state.__ringDot) return;
  const idx = Number(state.__ringDotIndex) || 0;
  el.setAttribute('data-ring-dot', String(idx));
  el.setAttribute('data-ring-role', String(state.__ringRole || 'lit'));
  activeRingDots.push({
    index: idx,
    count: Number(state.__ringDotCount) || 9,
    focusIndex: Number(state.__ringFocusIndex) || 0,
    prevFocusIndex:
      state.__ringPrevFocusIndex !== null && state.__ringPrevFocusIndex !== undefined
        ? Number(state.__ringPrevFocusIndex)
        : null,
    stepDelta: Number(state.__ringStepDelta) || 0,
    role: String(state.__ringRole || 'lit'),
    el,
  });
}

export function createWidget(
  widgetType: number,
  initialOpts: Record<string, unknown> = {}
): ZosWidgetHandle {
  const id = ++widgetSeq;
  const gen = activeGeneration;
  const cls = `zos-w-${id}`;
  const state: Record<string, unknown> = { ...initialOpts };

  const targetContainer = resolveMountParent(state);
  if (!targetContainer || typeof document === 'undefined') {
    return {
      __id: id,
      __el: null,
      setProperty(propKey: number, value: unknown) {
        if (propKey === prop.TEXT) state.text = String(value ?? '');
        else if (propKey === prop.MORE && value && typeof value === 'object') {
          Object.assign(state, value as Record<string, unknown>);
        }
      },
    };
  }

  if (widgetType === widget.FILL_RECT || widgetType === widget.STROKE_RECT) {
    const el = document.createElement('div');
    const animBarCls = state.anim_bar ? ' zos-bar-fill' : '';
    const ringDotCls = state.__ringDot ? ' zos-ring-dot' : '';
    el.className = `zos-widget ${cls}${animBarCls}${ringDotCls}`;
    registerRingDotElement(state, el);

    const applyRectStyle = () => {
      if (gen !== activeGeneration) return;
      const bg =
        widgetType === widget.STROKE_RECT
          ? 'transparent'
          : zosColorToCss(state.color as number, state.alpha as number | undefined);
      const border =
        widgetType === widget.STROKE_RECT
          ? `border:${Math.max(1, Number(state.line_width) || 1)}px solid ${zosColorToCss(state.color as number)};`
          : '';
      const activeGlow =
        state.__ringDot && state.__ringRole === 'active'
          ? `box-shadow:0 0 7px ${zosColorToCss((state.__ringLitColor as number) ?? (state.color as number), 145)};`
          : '';
      const rawColor = Number(state.color);
      if (
        screenRoot &&
        widgetType === widget.FILL_RECT &&
        Number(state.x || 0) === 0 &&
        Number(state.y || 0) === 0 &&
        Number(state.w || 0) >= 450 &&
        Number(state.h || 0) >= 450 &&
        Number.isFinite(rawColor)
      ) {
        const r = (rawColor >> 16) & 0xff;
        const g = (rawColor >> 8) & 0xff;
        const b = rawColor & 0xff;
        const isLightCanvas = r * 0.299 + g * 0.587 + b * 0.114 > 140;
        screenRoot.classList.toggle('zos-viewport-light', isLightCanvas);
      }
      setWidgetRule(
        cls,
        `.${cls}{${boxRule(state)}background-color:${bg};${border}${activeGlow}pointer-events:none;}`,
        gen
      );
    };

    applyRectStyle();
    targetContainer.appendChild(el);

    return {
      __id: id,
      __el: el,
      __cssAnimated: Boolean(state.__ringDot),
      setProperty(propKey: number, value: unknown) {
        if (gen !== activeGeneration) return;
        if (propKey === prop.MORE && value && typeof value === 'object') {
          Object.assign(state, value as Record<string, unknown>);
          applyRectStyle();
        }
      },
    };
  }

  if (widgetType === widget.TEXT) {
    const el = document.createElement('div');
    el.className = `zos-widget ${cls}`;
    el.textContent = state.text !== undefined ? String(state.text) : '';

    const applyTextStyle = () => {
      if (gen !== activeGeneration) return;
      const { justify, textAlign } = horizontalAlignCss(
        (state.align_h as number | undefined) ?? align.LEFT
      );
      const alignItems = verticalAlignCss(
        (state.align_v as number | undefined) ?? align.TOP
      );
      const fontSize = Math.max(10, Math.round(Number(state.text_size) || 16));
      const color = zosColorToCss(
        (state.color as number | undefined) ?? 0xf2f5f9,
        state.alpha as number | undefined
      );
      const tStyle = state.text_style as number | undefined;
      let wrapRule = 'white-space:pre;overflow:hidden;';
      if (tStyle === text_style.WRAP) {
        wrapRule = 'white-space:pre-wrap;word-break:break-word;overflow:hidden;';
      } else if (tStyle === text_style.ELLIPSIS) {
        wrapRule = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      }
      setWidgetRule(
        cls,
        `.${cls}{${boxRule(state)}display:flex;justify-content:${justify};align-items:${alignItems};text-align:${textAlign};font-size:${fontSize}px;color:${color};${wrapRule}pointer-events:none;}`,
        gen
      );
    };

    applyTextStyle();
    targetContainer.appendChild(el);

    return {
      __id: id,
      __el: el,
      setProperty(propKey: number, value: unknown) {
        if (gen !== activeGeneration) return;
        if (propKey === prop.TEXT) {
          state.text = value !== undefined && value !== null ? String(value) : '';
          el.textContent = String(state.text);
        } else if (propKey === prop.MORE && value && typeof value === 'object') {
          Object.assign(state, value as Record<string, unknown>);
          if (state.text !== undefined) el.textContent = String(state.text);
          applyTextStyle();
        }
      },
    };
  }

  if (widgetType === widget.BUTTON) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isRingDot = Boolean(state.__ringDot);
    btn.className = `zos-widget zos-btn ${cls}${isRingDot ? ' zos-ring-dot' : ''}`;
    registerRingDotElement(state, btn);

    const syncButtonTextAndA11y = () => {
      const txt = state.text !== undefined && state.text !== null ? String(state.text) : '';
      const customAria =
        state.__ariaLabel !== undefined && state.__ariaLabel !== null
          ? String(state.__ariaLabel)
          : '';
      btn.textContent = txt;
      const w = Number(state.w) || 0;
      const h = Number(state.h) || 0;
      if (!txt) {
        if (customAria) {
          const hasClick = typeof (state.click_func || state.onClick) === 'function';
          btn.disabled = !hasClick;
          btn.removeAttribute('aria-hidden');
          btn.setAttribute('aria-label', customAria);
        } else if (w >= 400 && h >= 400) {
          btn.disabled = false;
          btn.removeAttribute('aria-hidden');
          btn.setAttribute('aria-label', '关闭弹窗');
        } else {
          btn.disabled = true;
          btn.setAttribute('aria-hidden', 'true');
        }
      } else {
        btn.disabled = false;
        btn.removeAttribute('aria-hidden');
        if (customAria) btn.setAttribute('aria-label', customAria);
        else btn.removeAttribute('aria-label');
      }
    };

    const applyButtonStyle = () => {
      if (gen !== activeGeneration) return;
      const { justify, textAlign } = horizontalAlignCss(
        (state.align_h as number | undefined) ?? align.CENTER_H
      );
      const alignItems = verticalAlignCss(
        (state.align_v as number | undefined) ?? align.CENTER_V
      );
      const fontSize = Math.max(10, Math.round(Number(state.text_size) || 14));
      const fgColor = zosColorToCss((state.color as number | undefined) ?? 0xf2f5f9);
      const rawNormal =
        state.normal_color !== undefined
          ? (state.normal_color as number)
          : state.normal !== undefined
            ? (state.normal as number)
            : 0x28323f;
      const rawPress =
        state.press_color !== undefined
          ? (state.press_color as number)
          : state.press !== undefined
            ? (state.press as number)
            : 0x333333;
      const normalBg = zosColorToCss(rawNormal, state.alpha as number | undefined);
      const pressBg = zosColorToCss(rawPress, state.alpha as number | undefined);
      const overflowRule = isRingDot ? 'overflow:visible;' : 'overflow:hidden;text-overflow:ellipsis;';
      const activeGlow =
        isRingDot && state.__ringRole === 'active'
          ? `box-shadow:0 0 7px ${zosColorToCss((state.__ringLitColor as number) ?? rawNormal, 155)};`
          : '';

      setWidgetRule(
        cls,
        `.${cls}{${boxRule(state)}display:flex;justify-content:${justify};align-items:${alignItems};text-align:${textAlign};font-size:${fontSize}px;font-weight:500;color:${fgColor};background-color:${normalBg};white-space:nowrap;${overflowRule}${activeGlow}}` +
          `.${cls}:not(:disabled):hover{filter:brightness(1.12);}` +
          `.${cls}:not(:disabled):active{background-color:${pressBg};transform:scale(${isRingDot ? '0.88' : '0.96'});}` +
          `.${cls}:disabled{cursor:default;pointer-events:none;}`,
        gen
      );
    };

    syncButtonTextAndA11y();
    applyButtonStyle();

    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const beforeGen = activeGeneration;
      const fn = (state.click_func || state.onClick) as (() => void) | undefined;
      if (typeof fn === 'function') {
        fn();
      }
      if (isRingDot && activeGeneration === beforeGen && !isReducedMotionPreferred()) {
        const dotIdx = Number(state.__ringDotIndex) || 0;
        const count = Number(state.__ringDotCount) || 9;
        if (dotIdx === 0) {
          pulseRingArcBoundary('up');
        } else if (dotIdx === count - 1) {
          pulseRingArcBoundary('down');
        } else if (typeof btn.animate === 'function') {
          btn.animate(
            [
              { transform: 'scale(0.84)', opacity: 0.85 },
              { transform: 'scale(1.36)', opacity: 1, offset: 0.48 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            { duration: 135, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
      }
    });

    if (typeof state.longpress_func === 'function') {
      let pressTimer: ReturnType<typeof setTimeout> | null = null;
      btn.addEventListener('pointerdown', () => {
        pressTimer = setTimeout(() => {
          (state.longpress_func as () => void)();
        }, 500);
      });
      const cancelLongPress = () => {
        if (pressTimer) {
          clearTimeout(pressTimer);
          pressTimer = null;
        }
      };
      btn.addEventListener('pointerup', cancelLongPress);
      btn.addEventListener('pointerleave', cancelLongPress);
    }

    if (typeof state.release_func === 'function') {
      btn.addEventListener('pointerup', () => {
        (state.release_func as () => void)();
      });
    }

    targetContainer.appendChild(btn);

    return {
      __id: id,
      __el: btn,
      __cssAnimated: isRingDot,
      setProperty(propKey: number, value: unknown) {
        if (gen !== activeGeneration) return;
        if (propKey === prop.TEXT) {
          state.text = value !== undefined && value !== null ? String(value) : '';
          syncButtonTextAndA11y();
        } else if (propKey === prop.MORE && value && typeof value === 'object') {
          Object.assign(state, value as Record<string, unknown>);
          syncButtonTextAndA11y();
          applyButtonStyle();
        }
      },
    };
  }

  if (widgetType === widget.IMG) {
    const img = document.createElement('img');
    img.className = `zos-widget ${cls}`;
    img.alt = String(state.src || 'QR code');
    img.draggable = false;
    img.src = resolveAssetUrl(String(state.src || ''));

    setWidgetRule(
      cls,
      `.${cls}{${boxRule(state)}object-fit:contain;pointer-events:none;}`,
      gen
    );
    targetContainer.appendChild(img);

    return {
      __id: id,
      __el: img,
      setProperty(propKey: number, value: unknown) {
        if (gen !== activeGeneration) return;
        if (propKey === prop.MORE && value && typeof value === 'object') {
          Object.assign(state, value as Record<string, unknown>);
          if (state.src) img.src = resolveAssetUrl(String(state.src));
        }
      },
    };
  }

  if (widgetType === widget.CYCLE_IMAGE_TEXT_LIST) {
    const container = document.createElement('div');
    container.className = `zos-widget zos-wheel ${cls}`;

    const dataArray = Array.isArray(state.data_array)
      ? (state.data_array as Array<{ text?: string }>)
      : [];
    const dataSize = Math.max(1, Number(state.data_size) || dataArray.length || 1);
    const bgColor = zosColorToCss((state.item_bg_color as number | undefined) ?? 0x28323f);
    const baseTextColor = zosColorToCss(
      (state.item_text_color as number | undefined) ?? 0x96a1b0
    );
    let focusedIdx = Math.min(1, dataSize - 1);
    const itemStyles = new Map<number, { color?: string; fontSize?: number }>();

    setWidgetRule(
      cls,
      `.${cls}{${boxRule({ ...state, radius: 10 })}background-color:${bgColor};display:flex;flex-direction:column;justify-content:space-between;align-items:stretch;overflow:hidden;padding:4px 0;}` +
        `.${cls}-row{flex:1;display:flex;align-items:center;justify-content:center;cursor:pointer;background:transparent;border:0;color:${baseTextColor};font-size:18px;font-family:inherit;}` +
        `.${cls}-row-focus{color:#ffb347;font-size:28px;font-weight:700;background-color:rgba(255,179,71,0.1);}`,
      gen
    );

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    const currBtn = document.createElement('button');
    currBtn.type = 'button';
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';

    container.append(prevBtn, currBtn, nextBtn);
    targetContainer.appendChild(container);

    const handle: ZosWidgetHandle = {
      __id: id,
      __el: container,
      setProperty(propKey: number, value: unknown) {
        if (gen !== activeGeneration) return;
        if (propKey === prop.LIST_TOP && value && typeof value === 'object') {
          const topIdx = Number((value as { index?: number }).index) || 0;
          focusedIdx = (topIdx + 1) % dataSize;
          renderWheel();
        } else if (propKey === prop.ITEM_MORE && value && typeof value === 'object') {
          const v = value as {
            index?: number;
            item_text_color?: number;
            item_text_size?: number;
          };
          if (typeof v.index === 'number') {
            itemStyles.set(v.index, {
              color:
                v.item_text_color !== undefined ? zosColorToCss(v.item_text_color) : undefined,
              fontSize: v.item_text_size,
            });
          }
          renderWheel();
        }
      },
    };

    function renderWheel(): void {
      const prevIdx = (focusedIdx - 1 + dataSize) % dataSize;
      const nextIdx = (focusedIdx + 1) % dataSize;

      const prevText = dataArray[prevIdx]?.text ?? '';
      const currText = dataArray[focusedIdx]?.text ?? '';
      const nextText = dataArray[nextIdx]?.text ?? '';

      prevBtn.className = `${cls}-row`;
      prevBtn.textContent = prevText;
      prevBtn.setAttribute('aria-label', `滚轮上一项 ${prevText}`);

      currBtn.className = `${cls}-row ${cls}-row-focus`;
      currBtn.textContent = currText;
      currBtn.setAttribute('aria-label', `当前选中 ${currText}`);

      nextBtn.className = `${cls}-row`;
      nextBtn.textContent = nextText;
      nextBtn.setAttribute('aria-label', `滚轮下一项 ${nextText}`);
    }

    function stepWheel(delta: number): void {
      const oldIdx = focusedIdx;
      focusedIdx = (focusedIdx + delta + dataSize) % dataSize;
      const onFocusChange = state.item_focus_change_func as
        | ((list: ZosWidgetHandle, index: number, focused: boolean) => void)
        | undefined;
      if (typeof onFocusChange === 'function') {
        onFocusChange(handle, oldIdx, false);
        onFocusChange(handle, focusedIdx, true);
      }
      renderWheel();
    }

    prevBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stepWheel(-1);
    });
    currBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stepWheel(0);
    });
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stepWheel(1);
    });

    let wheelLock = 0;
    container.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - wheelLock < 90) return;
        wheelLock = now;
        stepWheel(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false }
    );

    renderWheel();
    return handle;
  }

  if (widgetType === widget.ARC) {
    const wrap = document.createElement('div');
    const isSpin = Boolean(state.anim_spin);
    wrap.className = `zos-widget ${cls}${isSpin ? ' zos-ring-spin' : ''}`;

    const describeArcPath = (
      cx: number,
      cy: number,
      r: number,
      startDeg: number,
      endDeg: number
    ): string => {
      const span = endDeg - startDeg;
      if (Math.abs(span) >= 359.9) {
        return `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy}`;
      }
      const sRad = (startDeg * Math.PI) / 180;
      const eRad = (endDeg * Math.PI) / 180;
      const x1 = (cx + r * Math.cos(sRad)).toFixed(2);
      const y1 = (cy + r * Math.sin(sRad)).toFixed(2);
      const x2 = (cx + r * Math.cos(eRad)).toFixed(2);
      const y2 = (cy + r * Math.sin(eRad)).toFixed(2);
      const largeArc = Math.abs(span) > 180 ? 1 : 0;
      const sweep = span >= 0 ? 1 : 0;
      return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} ${sweep} ${x2} ${y2}`;
    };

    const renderArcSvg = () => {
      if (gen !== activeGeneration) return;
      const w = Math.max(4, Math.round(Number(state.w) || 24));
      const h = Math.max(4, Math.round(Number(state.h) || 24));
      const lw = Math.max(1, Number(state.line_width) || 2.5);
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.max(1, Math.min(cx, cy) - lw / 2 - 0.5);
      const startDeg = Number(state.start_angle ?? -90);
      const endDeg = Number(state.end_angle ?? 20);
      const stroke = zosColorToCss(
        (state.color as number | undefined) ?? 0xf59e0b,
        state.alpha as number | undefined
      );

      setWidgetRule(cls, `.${cls}{${boxRule({ ...state, radius: 0 })}pointer-events:none;}`, gen);

      const mainPath = describeArcPath(cx, cy, r, startDeg, endDeg);
      const tailSpan = endDeg - startDeg;
      const showTail = Boolean(state.anim_spin) && Math.abs(tailSpan) < 300;
      const tailPath = showTail
        ? describeArcPath(cx, cy, r, startDeg - 78, startDeg)
        : '';

      wrap.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
          ${
            tailPath
              ? `<path d="${tailPath}" fill="none" stroke="${stroke}" stroke-opacity="0.28" stroke-width="${lw}" stroke-linecap="round" />`
              : ''
          }
          <path d="${mainPath}" fill="none" stroke="${stroke}" stroke-width="${lw}" stroke-linecap="round" />
        </svg>
      `;
    };

    renderArcSvg();
    targetContainer.appendChild(wrap);

    return {
      __id: id,
      __el: wrap,
      __cssAnimated: isSpin,
      setProperty(propKey: number, value: unknown) {
        if (gen !== activeGeneration) return;
        if (propKey === prop.MORE && value && typeof value === 'object') {
          Object.assign(state, value as Record<string, unknown>);
          renderArcSvg();
        }
      },
    };
  }

  const fallback = document.createElement('div');
  fallback.className = `zos-widget ${cls}`;
  targetContainer.appendChild(fallback);
  return {
    __id: id,
    __el: fallback,
    setProperty() {},
  };
}

export function deleteWidget(wgt: ZosWidgetHandle | null | undefined): void {
  if (!wgt) return;
  removeWidgetRule(`zos-w-${wgt.__id}`);
  if (wgt.__el && wgt.__el.parentNode) {
    wgt.__el.parentNode.removeChild(wgt.__el);
  }
}
