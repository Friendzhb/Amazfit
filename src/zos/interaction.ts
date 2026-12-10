import {
  back,
  getRouteStack,
  getScreenActivityCount,
  recordRecentInputMotion,
  registerResetInteractionHook,
} from './router';

export const KEY_UP = 1;
export const KEY_DOWN = 2;
export const KEY_SELECT = 3;
export const KEY_BACK = 4;
export const KEY_HOME = 5;

export const GESTURE_UP = 1;
export const GESTURE_DOWN = 2;
export const GESTURE_LEFT = 3;
export const GESTURE_RIGHT = 4;

export type BezelQuadrant = 'up' | 'down' | 'home' | 'back' | 'left' | 'right';
export type EdgeBounceDir = 'up' | 'down' | 'left' | 'right';

type CrownCallback = (key: number, degree: number) => void;
type KeyCallback = (key: number, action: number) => boolean | void;
type GestureCallback = (event: number) => boolean | void;
type BezelFeedbackListener = (quadrant: BezelQuadrant) => void;

let crownCb: CrownCallback | null = null;
let keyCb: KeyCallback | null = null;
let gestureCb: GestureCallback | null = null;
let edgeBounceHook: ((dir: EdgeBounceDir) => void) | null = null;
const bezelListeners = new Set<BezelFeedbackListener>();

function emitBezelFeedback(quadrant: BezelQuadrant): void {
  for (const fn of bezelListeners) {
    fn(quadrant);
  }
}

function currentRouteAllowsEdgeBounce(): boolean {
  const stack = getRouteStack();
  const topUrl = stack[stack.length - 1]?.url || '';
  return topUrl !== 'page/prompt';
}

export function onBezelInputFeedback(listener: BezelFeedbackListener): () => void {
  bezelListeners.add(listener);
  return () => bezelListeners.delete(listener);
}

export function registerEdgeBounceHook(fn: (dir: EdgeBounceDir) => void): void {
  edgeBounceHook = fn;
}

export function onDigitalCrown(opts: { callback: CrownCallback }): void {
  crownCb = opts?.callback ?? null;
}

export function offDigitalCrown(): void {
  crownCb = null;
}

export function onKey(opts: { callback: KeyCallback }): void {
  keyCb = opts?.callback ?? null;
}

export function offKey(): void {
  keyCb = null;
}

export function onGesture(opts: { callback: GestureCallback }): void {
  gestureCb = opts?.callback ?? null;
}

export function offGesture(): void {
  gestureCb = null;
}

export function dispatchCrown(degree: number): void {
  if (degree === 0) return;
  const bounceDir: EdgeBounceDir = degree > 0 ? 'down' : 'up';
  emitBezelFeedback(degree > 0 ? 'down' : 'up');
  recordRecentInputMotion(degree > 0 ? 'roll-down' : 'roll-up');

  const beforeActivity = getScreenActivityCount();
  if (crownCb) {
    crownCb(KEY_HOME, degree);
  }
  if (getScreenActivityCount() === beforeActivity && currentRouteAllowsEdgeBounce()) {
    edgeBounceHook?.(bounceDir);
  }
}

export function dispatchHardwareKey(key: number): void {
  if (key === KEY_UP) {
    emitBezelFeedback('up');
    recordRecentInputMotion('roll-up');
  } else if (key === KEY_DOWN) {
    emitBezelFeedback('down');
    recordRecentInputMotion('roll-down');
  } else if (key === KEY_BACK) {
    emitBezelFeedback('back');
  } else if (key === KEY_HOME || key === KEY_SELECT) {
    emitBezelFeedback('home');
  }

  const beforeActivity = getScreenActivityCount();
  let intercepted = false;
  if (keyCb) {
    intercepted = keyCb(key, 1) === true;
  }
  if (!intercepted && key === KEY_BACK) {
    back();
    return;
  }
  if (
    (key === KEY_UP || key === KEY_DOWN) &&
    getScreenActivityCount() === beforeActivity &&
    currentRouteAllowsEdgeBounce()
  ) {
    edgeBounceHook?.(key === KEY_UP ? 'up' : 'down');
  }
}

export function dispatchTouchGesture(gesture: number): boolean {
  if (gesture === GESTURE_LEFT) {
    emitBezelFeedback('right');
    recordRecentInputMotion('slide-left');
  } else if (gesture === GESTURE_RIGHT) {
    emitBezelFeedback('left');
    recordRecentInputMotion('slide-right');
  } else if (gesture === GESTURE_UP) {
    emitBezelFeedback('down');
    recordRecentInputMotion('roll-down');
  } else if (gesture === GESTURE_DOWN) {
    emitBezelFeedback('up');
    recordRecentInputMotion('roll-up');
  }

  const beforeActivity = getScreenActivityCount();
  if (gestureCb) {
    const handled = gestureCb(gesture);
    if (handled === true) {
      if (getScreenActivityCount() === beforeActivity && currentRouteAllowsEdgeBounce()) {
        const bounceDir: EdgeBounceDir =
          gesture === GESTURE_LEFT
            ? 'left'
            : gesture === GESTURE_RIGHT
              ? 'right'
              : gesture === GESTURE_UP
                ? 'down'
                : 'up';
        edgeBounceHook?.(bounceDir);
      }
      return true;
    }
  }

  // System right-swipe back navigation when subpages don't intercept right swipe
  if (gesture === GESTURE_RIGHT && getRouteStack().length > 1) {
    back({ motion: 'pop' });
    return true;
  }
  return false;
}

registerResetInteractionHook(() => {
  crownCb = null;
  keyCb = null;
  gestureCb = null;
});
