export const TREX3_VIEWPORT_SPEC = {
  physicalCaseMm: 48.5,
  physicalDisplayMm: 38.1,
  logicalScreenPx: 480,
  logicalRadiusPx: 240,
  casingSizePx: 612,
  casingCenterPx: 306,
  octagonOuterApothemPx: 298,
  octagonInnerApothemPx: 289,
  innerChamferOuterRadiusPx: 264,
  chapterRingOuterRadiusPx: 256,
  chapterRingInnerRadiusPx: 240,
  screwOrbitRadiusPx: 276.5,
  screwOuterRadiusPx: 7.2,
  bezelLabelOrbitRadiusPx: 276.5,
  assemblyPhysicalWidthPx: 644,
  assemblyPhysicalHeightPx: 612,
  assemblyEnvelopeWidthPx: 660,
  assemblyEnvelopeHeightPx: 634,
} as const;

const TAN_PI_OVER_8 = Math.SQRT2 - 1;

/**
 * Returns the 8 vertices of a mathematically exact regular octagon centered at (center, center)
 * whose cardinal flat edges AND 45-degree diagonal edges all sit at perpendicular distance `apothem`.
 */
export function computeRegularOctagonPoints(
  center: number,
  apothem: number
): Array<[number, number]> {
  const halfFlat = Number((apothem * TAN_PI_OVER_8).toFixed(2));
  const minEdge = Number((center - apothem).toFixed(2));
  const maxEdge = Number((center + apothem).toFixed(2));
  const cMinus = Number((center - halfFlat).toFixed(2));
  const cPlus = Number((center + halfFlat).toFixed(2));

  return [
    [cMinus, minEdge],
    [cPlus, minEdge],
    [maxEdge, cMinus],
    [maxEdge, cPlus],
    [cPlus, maxEdge],
    [cMinus, maxEdge],
    [minEdge, cPlus],
    [minEdge, cMinus],
  ];
}

export function formatPolygonPoints(points: ReadonlyArray< readonly [number, number]>): string {
  return points.map(([x, y]) => `${x},${y}`).join(' ');
}

export interface WatchScreenAperture {
  resolution: number;
  scale: number;
  activeRadiusPx: number;
  glassDeadbandStrokeWidthPx: number;
  glassDeadbandMidRadiusPx: number;
}

/**
 * Computes the exact circular display scale and sapphire glass black-matrix aperture ring
 * for 480x480 (T-Rex 3 / Pro / Balance) and 466x466 (GTR 4 / Active 2) targets so switching
 * resolutions preserves a flush, gap-free circular bezel opening.
 */
export function resolveWatchScreenAperture(resolution: number): WatchScreenAperture {
  const safeRes = Number.isFinite(resolution) && resolution > 0 ? Math.round(resolution) : 480;
  const baseScreen = TREX3_VIEWPORT_SPEC.logicalScreenPx;
  const scale = Number((safeRes / baseScreen).toFixed(6));
  const activeRadiusPx = Number(((baseScreen * scale) / 2).toFixed(2));
  const outerGlassR = TREX3_VIEWPORT_SPEC.chapterRingOuterRadiusPx;
  const strokeW = Math.max(2, Number((outerGlassR - activeRadiusPx).toFixed(2)));
  const midR = Number(((outerGlassR + activeRadiusPx) / 2).toFixed(2));

  return {
    resolution: safeRes,
    scale,
    activeRadiusPx,
    glassDeadbandStrokeWidthPx: strokeW,
    glassDeadbandMidRadiusPx: midR,
  };
}

export interface WatchStageFitPlan {
  scale: number;
  stageHeightPx: number;
  renderedDialPx: number;
  renderedCasingPx: number;
}

/**
 * Computes responsive scale and stage height from the available Watch Dock container width
 * so the 612x612 T-Rex 3 bezel, 480x480 circular screen, side hardware keys, and haptic halo
 * never overflow or clip at any desktop, split-screen, tablet, or mobile width.
 */
export function computeWatchStageScale(
  availableWidthPx: number,
  opts?: { minScale?: number; maxScale?: number }
): WatchStageFitPlan {
  const minScale = opts?.minScale ?? 0.42;
  const maxScale = opts?.maxScale ?? 0.92;
  const safeWidth = Number.isFinite(availableWidthPx) && availableWidthPx > 0 ? availableWidthPx : 496;
  const rawScale = safeWidth / TREX3_VIEWPORT_SPEC.assemblyEnvelopeWidthPx;
  const clamped = Math.max(minScale, Math.min(maxScale, rawScale));
  const scale = Math.round(clamped * 10000) / 10000;
  const stageHeightPx = Math.ceil(TREX3_VIEWPORT_SPEC.assemblyEnvelopeHeightPx * scale);
  const renderedDialPx = Math.round(TREX3_VIEWPORT_SPEC.logicalScreenPx * scale * 10) / 10;
  const renderedCasingPx = Math.round(TREX3_VIEWPORT_SPEC.casingSizePx * scale * 10) / 10;

  return {
    scale,
    stageHeightPx,
    renderedDialPx,
    renderedCasingPx,
  };
}

export interface ContentBandClipWindow {
  topPx: number;
  bottomPx: number;
  bottomInsetPx: number;
}

/**
 * Computes the vertical clipping window for the middle scrollable content band [115..346]
 * inside the 480x480 circular viewport so vertical drag/roll transitions never overlap
 * the fixed top title/summary or fixed bottom pagination/tab buttons.
 */
export function computeContentBandClipWindow(
  minWidgetY: number,
  maxWidgetBottom: number,
  screenHeight = 480
): ContentBandClipWindow {
  const topPx = Math.max(115, Math.min(180, Math.floor(minWidgetY) - 4));
  const bottomPx = Math.min(346, Math.max(topPx + 40, Math.ceil(maxWidgetBottom) + 3));
  const bottomInsetPx = Math.max(0, screenHeight - bottomPx);
  return {
    topPx,
    bottomPx,
    bottomInsetPx,
  };
}
