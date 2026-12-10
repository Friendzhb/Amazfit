export type DragAxis = 'none' | 'y' | 'x';

export interface DragTrackerState {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
  anchorX: number;
  anchorY: number;
  startTs: number;
  lastX: number;
  lastY: number;
  lastTs: number;
  vxPxPerMs: number;
  vyPxPerMs: number;
  lastReleaseVelocity: number;
  commitArmed: boolean;
  axis: DragAxis;
  didDrag: boolean;
  stepsEmitted: number;
  liveOffsetX: number;
  liveOffsetY: number;
}

export interface DragMoveOutcome {
  axis: DragAxis;
  didDrag: boolean;
  verticalSteps: number[]; // +1 means GESTURE_UP (advance next item), -1 means GESTURE_DOWN (pull previous item)
  liveOffsetX: number;
  liveOffsetY: number;
  swipeProgress: number;
  armedJustNow: boolean;
}

export interface DragEndOutcome {
  wasDrag: boolean;
  finalGesture: 'up' | 'down' | 'left' | 'right' | null;
}

export const DRAG_LOCK_PX = 7;
export const ITEM_STEP_PX = 50;
export const SWIPE_COMMIT_PX = 28;
export const HORIZONTAL_SWIPE_PX = 40;
export const FLICK_VELOCITY_X_THRESHOLD = 0.45;
export const FLICK_VELOCITY_Y_THRESHOLD = 0.42;

export function createDragTracker(): DragTrackerState {
  return {
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    anchorX: 0,
    anchorY: 0,
    startTs: 0,
    lastX: 0,
    lastY: 0,
    lastTs: 0,
    vxPxPerMs: 0,
    vyPxPerMs: 0,
    lastReleaseVelocity: 0,
    commitArmed: false,
    axis: 'none',
    didDrag: false,
    stepsEmitted: 0,
    liveOffsetX: 0,
    liveOffsetY: 0,
  };
}

export function dampDragOffset(rawPx: number, maxVisualPx = 28, falloffPx = 46): number {
  if (rawPx === 0) return 0;
  const sign = rawPx >= 0 ? 1 : -1;
  const abs = Math.abs(rawPx);
  const damped = maxVisualPx * (1 - Math.exp(-abs / falloffPx));
  return Math.round(sign * damped * 10) / 10;
}

export function getLastReleaseVelocity(tracker: DragTrackerState): number {
  return tracker.lastReleaseVelocity;
}

export function beginDrag(
  tracker: DragTrackerState,
  pointerId: number,
  clientX: number,
  clientY: number,
  nowMs = Date.now()
): void {
  tracker.active = true;
  tracker.pointerId = pointerId;
  tracker.startX = clientX;
  tracker.startY = clientY;
  tracker.anchorX = clientX;
  tracker.anchorY = clientY;
  tracker.startTs = nowMs;
  tracker.lastX = clientX;
  tracker.lastY = clientY;
  tracker.lastTs = nowMs;
  tracker.vxPxPerMs = 0;
  tracker.vyPxPerMs = 0;
  tracker.lastReleaseVelocity = 0;
  tracker.commitArmed = false;
  tracker.axis = 'none';
  tracker.didDrag = false;
  tracker.stepsEmitted = 0;
  tracker.liveOffsetX = 0;
  tracker.liveOffsetY = 0;
}

export function updateDrag(
  tracker: DragTrackerState,
  clientX: number,
  clientY: number,
  nowMs = Date.now()
): DragMoveOutcome {
  if (!tracker.active) {
    return {
      axis: 'none',
      didDrag: false,
      verticalSteps: [],
      liveOffsetX: 0,
      liveOffsetY: 0,
      swipeProgress: 0,
      armedJustNow: false,
    };
  }

  const dt = nowMs - tracker.lastTs;
  if (dt >= 4 && dt <= 180) {
    const instVx = (clientX - tracker.lastX) / dt;
    const instVy = (clientY - tracker.lastY) / dt;
    tracker.vxPxPerMs =
      tracker.vxPxPerMs === 0 ? instVx : tracker.vxPxPerMs * 0.35 + instVx * 0.65;
    tracker.vyPxPerMs =
      tracker.vyPxPerMs === 0 ? instVy : tracker.vyPxPerMs * 0.35 + instVy * 0.65;
  } else if (dt > 180) {
    tracker.vxPxPerMs = 0;
    tracker.vyPxPerMs = 0;
  }
  if (dt >= 4) {
    tracker.lastX = clientX;
    tracker.lastY = clientY;
    tracker.lastTs = nowMs;
  }

  const totalDx = clientX - tracker.startX;
  const totalDy = clientY - tracker.startY;

  if (tracker.axis === 'none') {
    if (Math.hypot(totalDx, totalDy) < DRAG_LOCK_PX) {
      return {
        axis: 'none',
        didDrag: false,
        verticalSteps: [],
        liveOffsetX: 0,
        liveOffsetY: 0,
        swipeProgress: 0,
        armedJustNow: false,
      };
    }
    tracker.axis = Math.abs(totalDy) >= Math.abs(totalDx) * 0.92 ? 'y' : 'x';
    tracker.didDrag = true;
  }

  const verticalSteps: number[] = [];
  let swipeProgress = 0;
  let armedJustNow = false;

  if (tracker.axis === 'y') {
    let dyFromAnchor = clientY - tracker.anchorY;
    while (Math.abs(dyFromAnchor) >= ITEM_STEP_PX) {
      if (dyFromAnchor < 0) {
        // Finger dragged UP -> advance list to next item (+1, items shift upward one by one)
        verticalSteps.push(1);
        tracker.anchorY -= ITEM_STEP_PX;
      } else {
        // Finger dragged DOWN -> pull list downward to previous item (-1, items shift downward one by one)
        verticalSteps.push(-1);
        tracker.anchorY += ITEM_STEP_PX;
      }
      tracker.stepsEmitted += 1;
      dyFromAnchor = clientY - tracker.anchorY;
    }
    tracker.liveOffsetY = dampDragOffset(dyFromAnchor, 30, 48);
    tracker.liveOffsetX = 0;
    swipeProgress = Math.max(-1, Math.min(1, dyFromAnchor / SWIPE_COMMIT_PX));
  } else {
    const dxFromAnchor = clientX - tracker.anchorX;
    tracker.liveOffsetX = dampDragOffset(dxFromAnchor, 54, 68);
    tracker.liveOffsetY = 0;
    swipeProgress = Math.max(-1.2, Math.min(1.2, dxFromAnchor / HORIZONTAL_SWIPE_PX));
    if (!tracker.commitArmed && Math.abs(dxFromAnchor) >= HORIZONTAL_SWIPE_PX) {
      tracker.commitArmed = true;
      armedJustNow = true;
    } else if (tracker.commitArmed && Math.abs(dxFromAnchor) < HORIZONTAL_SWIPE_PX * 0.65) {
      tracker.commitArmed = false;
    }
  }

  return {
    axis: tracker.axis,
    didDrag: tracker.didDrag,
    verticalSteps,
    liveOffsetX: tracker.liveOffsetX,
    liveOffsetY: tracker.liveOffsetY,
    swipeProgress: Math.round(swipeProgress * 100) / 100,
    armedJustNow,
  };
}

export function finishDrag(
  tracker: DragTrackerState,
  clientX: number,
  clientY: number,
  nowMs = Date.now()
): DragEndOutcome {
  if (!tracker.active) {
    return { wasDrag: false, finalGesture: null };
  }

  const wasDrag = tracker.didDrag;
  const axis = tracker.axis;
  const remDx = clientX - tracker.anchorX;
  const remDy = clientY - tracker.anchorY;
  const stepsEmitted = tracker.stepsEmitted;

  const totalDt = nowMs - tracker.startTs;
  const recentDt = nowMs - tracker.lastTs;
  let vx = recentDt > 140 ? 0 : tracker.vxPxPerMs;
  let vy = recentDt > 140 ? 0 : tracker.vyPxPerMs;
  if (vx === 0 && vy === 0 && totalDt >= 8 && totalDt <= 220) {
    vx = (clientX - tracker.startX) / totalDt;
    vy = (clientY - tracker.startY) / totalDt;
  }

  tracker.lastReleaseVelocity =
    axis === 'x' ? Math.round(Math.abs(vx) * 100) / 100 : Math.round(Math.abs(vy) * 100) / 100;
  tracker.active = false;
  tracker.pointerId = -1;
  tracker.commitArmed = false;
  tracker.liveOffsetX = 0;
  tracker.liveOffsetY = 0;

  if (!wasDrag) {
    return { wasDrag: false, finalGesture: null };
  }

  const canUseVelocityFlick = totalDt >= 8 && totalDt <= 240;

  if (axis === 'y') {
    if (stepsEmitted === 0) {
      const crossedDist = Math.abs(remDy) >= SWIPE_COMMIT_PX;
      const fastFlick =
        canUseVelocityFlick &&
        Math.abs(remDy) >= 14 &&
        Math.abs(vy) >= FLICK_VELOCITY_Y_THRESHOLD &&
        Math.sign(remDy) === Math.sign(vy);
      if (crossedDist || fastFlick) {
        return {
          wasDrag: true,
          finalGesture: remDy < 0 ? 'up' : 'down',
        };
      }
    }
    return { wasDrag: true, finalGesture: null };
  }

  if (axis === 'x') {
    const crossedDist = Math.abs(remDx) >= HORIZONTAL_SWIPE_PX;
    const fastFlick =
      canUseVelocityFlick &&
      Math.abs(remDx) >= 18 &&
      Math.abs(vx) >= FLICK_VELOCITY_X_THRESHOLD &&
      Math.sign(remDx) === Math.sign(vx);
    if (crossedDist || fastFlick) {
      return {
        wasDrag: true,
        finalGesture: remDx < 0 ? 'left' : 'right',
      };
    }
  }

  return { wasDrag: true, finalGesture: null };
}
