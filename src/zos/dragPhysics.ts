export type DragAxis = 'none' | 'y' | 'x';

export interface DragTrackerState {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
  anchorX: number;
  anchorY: number;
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
}

export interface DragEndOutcome {
  wasDrag: boolean;
  finalGesture: 'up' | 'down' | 'left' | 'right' | null;
}

export const DRAG_LOCK_PX = 7;
export const ITEM_STEP_PX = 52;
export const SWIPE_COMMIT_PX = 28;
export const HORIZONTAL_SWIPE_PX = 40;

export function createDragTracker(): DragTrackerState {
  return {
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    anchorX: 0,
    anchorY: 0,
    axis: 'none',
    didDrag: false,
    stepsEmitted: 0,
    liveOffsetX: 0,
    liveOffsetY: 0,
  };
}

export function dampDragOffset(rawPx: number, maxVisualPx = 28): number {
  if (rawPx === 0) return 0;
  const sign = rawPx >= 0 ? 1 : -1;
  const abs = Math.abs(rawPx);
  const damped = maxVisualPx * (1 - Math.exp(-abs / 46));
  return Math.round(sign * damped * 10) / 10;
}

export function beginDrag(
  tracker: DragTrackerState,
  pointerId: number,
  clientX: number,
  clientY: number
): void {
  tracker.active = true;
  tracker.pointerId = pointerId;
  tracker.startX = clientX;
  tracker.startY = clientY;
  tracker.anchorX = clientX;
  tracker.anchorY = clientY;
  tracker.axis = 'none';
  tracker.didDrag = false;
  tracker.stepsEmitted = 0;
  tracker.liveOffsetX = 0;
  tracker.liveOffsetY = 0;
}

export function updateDrag(
  tracker: DragTrackerState,
  clientX: number,
  clientY: number
): DragMoveOutcome {
  if (!tracker.active) {
    return {
      axis: 'none',
      didDrag: false,
      verticalSteps: [],
      liveOffsetX: 0,
      liveOffsetY: 0,
    };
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
      };
    }
    tracker.axis = Math.abs(totalDy) >= Math.abs(totalDx) * 0.92 ? 'y' : 'x';
    tracker.didDrag = true;
  }

  const verticalSteps: number[] = [];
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
    tracker.liveOffsetY = dampDragOffset(dyFromAnchor, 28);
    tracker.liveOffsetX = 0;
  } else {
    const dxFromAnchor = clientX - tracker.anchorX;
    tracker.liveOffsetX = dampDragOffset(dxFromAnchor, 24);
    tracker.liveOffsetY = 0;
  }

  return {
    axis: tracker.axis,
    didDrag: tracker.didDrag,
    verticalSteps,
    liveOffsetX: tracker.liveOffsetX,
    liveOffsetY: tracker.liveOffsetY,
  };
}

export function finishDrag(
  tracker: DragTrackerState,
  clientX: number,
  clientY: number
): DragEndOutcome {
  if (!tracker.active) {
    return { wasDrag: false, finalGesture: null };
  }

  const wasDrag = tracker.didDrag;
  const axis = tracker.axis;
  const remDx = clientX - tracker.anchorX;
  const remDy = clientY - tracker.anchorY;
  const stepsEmitted = tracker.stepsEmitted;

  tracker.active = false;
  tracker.pointerId = -1;
  tracker.liveOffsetX = 0;
  tracker.liveOffsetY = 0;

  if (!wasDrag) {
    return { wasDrag: false, finalGesture: null };
  }

  if (axis === 'y') {
    // If user performed a quick short flick (>= 28px) that didn't yet cross a 52px continuous notch, emit 1 step
    if (stepsEmitted === 0 && Math.abs(remDy) >= SWIPE_COMMIT_PX) {
      return {
        wasDrag: true,
        finalGesture: remDy < 0 ? 'up' : 'down',
      };
    }
    return { wasDrag: true, finalGesture: null };
  }

  if (axis === 'x' && Math.abs(remDx) >= HORIZONTAL_SWIPE_PX) {
    return {
      wasDrag: true,
      finalGesture: remDx < 0 ? 'left' : 'right',
    };
  }

  return { wasDrag: true, finalGesture: null };
}
