export type TabMotionDirection = 'forward' | 'backward' | 'none';

export type WorkbenchSessionListMotion = 'filter-glide' | 'none';

export type WorkbenchDetailPaneMotion =
  | 'inspector-drill-in'
  | 'inspector-drill-out'
  | 'session-switch'
  | 'step-focus-shift'
  | 'none';

export type WorkbenchEngineKey = 'codex' | 'claude' | 'antigravity';

export interface WorkbenchMotionSnapshot {
  filter: string;
  selectedSessionId: string;
  isInspecting: boolean;
  inspectedStepIdx: number;
  latestNarrationSignature: string;
  topTrafficId: string;
  engineHeadlines: Record<WorkbenchEngineKey, string>;
}

export interface WorkbenchMotionPlan {
  sessionListMotion: WorkbenchSessionListMotion;
  detailPaneMotion: WorkbenchDetailPaneMotion;
  freshTimelineSignature: string | null;
  freshTrafficId: string | null;
  updatedEngines: WorkbenchEngineKey[];
}

/**
 * Determines directional slide intent when switching across ordered tabs or segmented controls.
 */
export function computeTabDirection<T extends string>(
  order: readonly T[],
  prevKey: T | null | undefined,
  nextKey: T
): TabMotionDirection {
  if (!prevKey || prevKey === nextKey) return 'none';
  const prevIdx = order.indexOf(prevKey);
  const nextIdx = order.indexOf(nextKey);
  if (prevIdx < 0 || nextIdx < 0 || prevIdx === nextIdx) return 'none';
  return nextIdx > prevIdx ? 'forward' : 'backward';
}

/**
 * Computes targeted sub-pane animation intents between two consecutive workbench renders
 * so background streaming updates only animate newly arrived items instead of flashing static UI.
 */
export function diffWorkbenchMotion(
  prev: WorkbenchMotionSnapshot | null,
  next: WorkbenchMotionSnapshot
): WorkbenchMotionPlan {
  if (!prev) {
    return {
      sessionListMotion: 'none',
      detailPaneMotion: 'none',
      freshTimelineSignature: null,
      freshTrafficId: null,
      updatedEngines: [],
    };
  }

  const filterChanged = prev.filter !== next.filter;
  const sessionChanged =
    Boolean(prev.selectedSessionId) &&
    Boolean(next.selectedSessionId) &&
    prev.selectedSessionId !== next.selectedSessionId;

  const sessionListMotion: WorkbenchSessionListMotion = filterChanged ? 'filter-glide' : 'none';

  let detailPaneMotion: WorkbenchDetailPaneMotion = 'none';
  if (!sessionChanged && !prev.isInspecting && next.isInspecting) {
    detailPaneMotion = 'inspector-drill-in';
  } else if (!sessionChanged && prev.isInspecting && !next.isInspecting) {
    detailPaneMotion = 'inspector-drill-out';
  } else if (sessionChanged) {
    detailPaneMotion = 'session-switch';
  } else if (
    prev.isInspecting &&
    next.isInspecting &&
    prev.inspectedStepIdx !== next.inspectedStepIdx
  ) {
    detailPaneMotion = 'step-focus-shift';
  }

  const freshTimelineSignature =
    !sessionChanged &&
    !next.isInspecting &&
    Boolean(next.latestNarrationSignature) &&
    Boolean(prev.latestNarrationSignature) &&
    prev.latestNarrationSignature !== next.latestNarrationSignature
      ? next.latestNarrationSignature
      : null;

  const freshTrafficId =
    Boolean(next.topTrafficId) && prev.topTrafficId !== next.topTrafficId
      ? next.topTrafficId
      : null;

  const updatedEngines: WorkbenchEngineKey[] = [];
  const engines: WorkbenchEngineKey[] = ['codex', 'claude', 'antigravity'];
  for (const eng of engines) {
    if (
      prev.engineHeadlines[eng] &&
      next.engineHeadlines[eng] &&
      prev.engineHeadlines[eng] !== next.engineHeadlines[eng]
    ) {
      updatedEngines.push(eng);
    }
  }

  return {
    sessionListMotion,
    detailPaneMotion,
    freshTimelineSignature,
    freshTrafficId,
    updatedEngines,
  };
}

/**
 * Computes the compositor-safe angular offset (in degrees) needed to animate a circular
 * bezel thumb arc from its previous angle range to its new angle range around (240, 240).
 * Clamps extreme jumps and returns 0 when stationary.
 */
export function computeRadialThumbRotationDelta(
  prevMidDeg: number | null,
  nextStartDeg: number,
  nextEndDeg: number,
  maxAbsDeg = 54
): { nextMidDeg: number; fromRotateDeg: number } {
  const nextMidDeg = (nextStartDeg + nextEndDeg) / 2;
  if (prevMidDeg === null || !Number.isFinite(prevMidDeg) || !Number.isFinite(nextMidDeg)) {
    return { nextMidDeg, fromRotateDeg: 0 };
  }
  const rawDelta = prevMidDeg - nextMidDeg;
  if (Math.abs(rawDelta) < 0.35) {
    return { nextMidDeg, fromRotateDeg: 0 };
  }
  const clamped = Math.max(-maxAbsDeg, Math.min(maxAbsDeg, rawDelta));
  return {
    nextMidDeg,
    fromRotateDeg: Math.round(clamped * 100) / 100,
  };
}

export interface HorizontalPillSpan {
  left: number;
  width: number;
}

export interface SegmentedPillFlipPlan {
  shouldAnimate: boolean;
  dxPx: number;
  scaleX: number;
}

/**
 * Computes center-origin compositor FLIP parameters (translate3d X + scaleX) so an active
 * pill background or nav underline glides smoothly from the previous control to the new control
 * without stretching text labels.
 */
export function computeSegmentedPillFlip(
  prev: HorizontalPillSpan | null | undefined,
  next: HorizontalPillSpan
): SegmentedPillFlipPlan {
  if (
    !prev ||
    !Number.isFinite(prev.left) ||
    !Number.isFinite(prev.width) ||
    !Number.isFinite(next.left) ||
    !Number.isFinite(next.width) ||
    prev.width <= 0 ||
    next.width <= 0
  ) {
    return { shouldAnimate: false, dxPx: 0, scaleX: 1 };
  }

  const prevCenter = prev.left + prev.width / 2;
  const nextCenter = next.left + next.width / 2;
  const dxPx = Math.round((prevCenter - nextCenter) * 100) / 100;
  const rawScaleX = prev.width / Math.max(1, next.width);
  const scaleX = Math.round(Math.max(0.28, Math.min(3.2, rawScaleX)) * 1000) / 1000;

  if (Math.abs(dxPx) < 1 && Math.abs(scaleX - 1) < 0.02) {
    return { shouldAnimate: false, dxPx: 0, scaleX: 1 };
  }

  return {
    shouldAnimate: true,
    dxPx,
    scaleX,
  };
}

export type InPlaceBandMotionKind =
  | 'roll-down'
  | 'roll-up'
  | 'slide-left'
  | 'slide-right'
  | 'tab-left'
  | 'tab-right';

export interface InPlaceBandTransitionSpec {
  isHorizontal: boolean;
  moveRightToLeft: boolean;
  durationMs: number;
  enterX: number;
  enterY: number;
  enterScale: number;
  enterRotateDeg: number;
  exitX: number;
  exitY: number;
  exitScale: number;
  exitRotateDeg: number;
  startX: number;
  startY: number;
  staggerStepMs: number;
  maxStaggerItems: number;
}

/**
 * Computes coordinated outgoing + incoming dual-layer compositor keyframes for in-place
 * circular watch screen mutations (pagination rolls and horizontal tab/mode glides).
 */
export function computeInPlaceBandTransitionSpec(
  motion: InPlaceBandMotionKind,
  startDragX = 0,
  startDragY = 0,
  releaseVelocityPxPerMs = 0
): InPlaceBandTransitionSpec {
  const isHorizontal =
    motion === 'slide-left' ||
    motion === 'slide-right' ||
    motion === 'tab-left' ||
    motion === 'tab-right';
  const moveRightToLeft = motion === 'slide-left' || motion === 'tab-right';
  const speed = Math.max(0, Math.min(2.2, Math.abs(releaseVelocityPxPerMs || 0)));
  const baseMs = isHorizontal ? 184 : 176;
  const durationMs = Math.max(132, baseMs - Math.min(52, Math.round(speed * 34)));

  if (isHorizontal) {
    const enterX = moveRightToLeft
      ? Math.max(38, Math.round(78 + startDragX * 0.45))
      : Math.min(-38, Math.round(-78 + startDragX * 0.45));
    const exitX = moveRightToLeft ? -74 : 74;
    return {
      isHorizontal: true,
      moveRightToLeft,
      durationMs,
      enterX,
      enterY: 4,
      enterScale: 0.966,
      enterRotateDeg: moveRightToLeft ? 0.9 : -0.9,
      exitX,
      exitY: 4,
      exitScale: 0.962,
      exitRotateDeg: moveRightToLeft ? -0.85 : 0.85,
      startX: Math.round(startDragX * 10) / 10,
      startY: Math.round(startDragY * 10) / 10,
      staggerStepMs: 12,
      maxStaggerItems: 6,
    };
  }

  const rollDown = motion === 'roll-down';
  const baseY = rollDown ? 46 : -46;
  const enterY = rollDown
    ? Math.max(24, Math.round(baseY + startDragY * 0.35))
    : Math.min(-24, Math.round(baseY + startDragY * 0.35));
  const exitY = rollDown ? -44 : 44;

  return {
    isHorizontal: false,
    moveRightToLeft: false,
    durationMs,
    enterX: 0,
    enterY,
    enterScale: 0.972,
    enterRotateDeg: 0,
    exitX: 0,
    exitY,
    exitScale: 0.968,
    exitRotateDeg: 0,
    startX: 0,
    startY: Math.round(startDragY * 10) / 10,
    staggerStepMs: 15,
    maxStaggerItems: 6,
  };
}

/**
 * Parses standalone watch pagination counter strings such as "1/2" or "2/3" while ignoring
 * timestamps, Git diff ratios ("+142/-38"), or prose labels.
 */
export function parseWatchPaginationCounter(
  rawText: string
): { current: number; total: number } | null {
  const trimmed = String(rawText || '').trim();
  const match = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(trimmed);
  if (!match) return null;
  const pageOneBased = parseInt(match[1], 10);
  const total = parseInt(match[2], 10);
  if (!Number.isFinite(pageOneBased) || !Number.isFinite(total)) return null;
  if (total < 2 || pageOneBased < 1 || pageOneBased > total) return null;
  return { current: pageOneBased - 1, total };
}

/**
 * Computes sequential per-node illumination delays across the 4-hop topology bar
 * (0: PC, 1: Cloud Relay, 2: Phone BLE Chunking, 3: T-Rex 3 Watch).
 */
export function computeTopologyHopSequence(
  direction: 'inbound' | 'outbound',
  nodeCount = 4,
  stepDelayMs = 80
): number[] {
  const count = Math.max(1, Math.floor(nodeCount));
  const step = Math.max(0, Math.round(stepDelayMs));
  return Array.from({ length: count }, (_, idx) =>
    direction === 'outbound' ? (count - 1 - idx) * step : idx * step
  );
}

export interface AppleSpringOptions {
  /** Damping ratio (zeta): ~0.82-0.88 gives Apple's signature fluid response with subtle cushion */
  dampingRatio?: number;
  /** Undamped natural angular frequency across normalized [0..1] duration */
  naturalFreq?: number;
  /** Normalized initial velocity */
  initialVelocity?: number;
}

/**
 * Evaluates a physically modeled underdamped / critically damped Apple-style spring at normalized
 * time t in [0, 1], guaranteeing exact boundary conditions f(0) = 0 and f(1) = 1.
 */
export function sampleDampedSpring(tRaw: number, opts: AppleSpringOptions = {}): number {
  const t = Math.max(0, Math.min(1, Number(tRaw) || 0));
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const zeta = Math.max(0.45, Math.min(1.2, opts.dampingRatio ?? 0.84));
  const omega0 = Math.max(4, Math.min(18, opts.naturalFreq ?? 7.4));
  const v0 = Math.max(-4, Math.min(6, opts.initialVelocity ?? 0));

  const evalRaw = (tau: number): number => {
    const decay = Math.exp(-zeta * omega0 * tau);
    if (zeta < 0.999) {
      const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
      const cosTerm = Math.cos(omegaD * tau);
      const sinTerm = ((zeta * omega0 - v0) / omegaD) * Math.sin(omegaD * tau);
      return 1 - decay * (cosTerm + sinTerm);
    }
    return 1 - decay * (1 + (omega0 - v0) * tau);
  };

  const endVal = evalRaw(1);
  const norm = Math.abs(endVal) > 0.0001 ? evalRaw(t) / endVal : t;
  return Math.round(norm * 10000) / 10000;
}

export interface VerticalPlatterSpan {
  top: number;
  height: number;
}

export interface VerticalPlatterFlipPlan {
  shouldAnimate: boolean;
  dyPx: number;
  scaleY: number;
}

/**
 * Computes center-origin vertical FLIP parameters (translate3d Y + scaleY) so macOS-style list
 * selection platters glide fluidly between rows without moving or distorting row typography.
 */
export function computeVerticalPlatterFlip(
  prev: VerticalPlatterSpan | null | undefined,
  next: VerticalPlatterSpan
): VerticalPlatterFlipPlan {
  if (
    !prev ||
    !Number.isFinite(prev.top) ||
    !Number.isFinite(prev.height) ||
    !Number.isFinite(next.top) ||
    !Number.isFinite(next.height) ||
    prev.height <= 0 ||
    next.height <= 0
  ) {
    return { shouldAnimate: false, dyPx: 0, scaleY: 1 };
  }

  const prevCenter = prev.top + prev.height / 2;
  const nextCenter = next.top + next.height / 2;
  const dyPx = Math.round((prevCenter - nextCenter) * 100) / 100;
  const rawScaleY = prev.height / Math.max(1, next.height);
  const scaleY = Math.round(Math.max(0.45, Math.min(2.2, rawScaleY)) * 1000) / 1000;

  if (Math.abs(dyPx) < 1.5 && Math.abs(scaleY - 1) < 0.02) {
    return { shouldAnimate: false, dyPx: 0, scaleY: 1 };
  }

  return {
    shouldAnimate: true,
    dyPx,
    scaleY,
  };
}

export interface StudioWatchTiltSpec {
  rotateXDeg: number;
  rotateYDeg: number;
  sheenXPercent: number;
  sheenYPercent: number;
}

/**
 * Maps normalized pointer coordinates (-1..+1 from watch center) to subtle Apple Watch Studio
 * titanium perspective micro-tilt (clamped strictly <= maxDeg so circular hit-testing remains exact)
 * and sapphire crystal anti-reflective sheen coordinates.
 */
export function computeStudioWatchTilt(
  normXRaw: number,
  normYRaw: number,
  maxDeg = 1.6
): StudioWatchTiltSpec {
  const nx = Math.max(-1, Math.min(1, Number(normXRaw) || 0));
  const ny = Math.max(-1, Math.min(1, Number(normYRaw) || 0));
  const limit = Math.max(0, Math.min(3, maxDeg));

  const rotateYDeg = Math.round(nx * limit * 100) / 100 || 0;
  const rotateXDeg = Math.round(-ny * limit * 100) / 100 || 0;
  const sheenXPercent = Math.round((34 - nx * 18) * 10) / 10;
  const sheenYPercent = Math.round((26 - ny * 16) * 10) / 10;

  return {
    rotateXDeg,
    rotateYDeg,
    sheenXPercent,
    sheenYPercent,
  };
}


