export type WatchHapticKind =
  | 'idle'
  | 'tick'
  | 'swipe'
  | 'boundary'
  | 'confirm'
  | 'reject'
  | 'alert';

export interface WatchHapticInput {
  kind: WatchHapticKind;
  dotIndex?: number;
  totalDots?: number;
  edge?: string;
  direction?: 'left' | 'right' | 'up' | 'down';
  durationMs?: number;
}

export interface HapticVisualSpec {
  kind: WatchHapticKind;
  label: string;
  casingClass: string;
  haloClass: string;
  textColorClass: string;
  barScales: readonly [number, number, number, number, number, number, number];
  autoClearMs: number;
  vibratePattern: number | number[];
}

const IDLE_BARS: readonly [number, number, number, number, number, number, number] = [
  0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18,
];

/**
 * Maps a Zepp OS watch haptic event to its visual casing recoil class, concentric bezel
 * shockwave ring animation, 7-bar Linear Resonant Actuator (LRA) envelope, and Web Vibration pattern.
 */
export function resolveHapticVisualSpec(evt: WatchHapticInput): HapticVisualSpec {
  switch (evt.kind) {
    case 'tick': {
      const dotPrefix =
        typeof evt.dotIndex === 'number' && typeof evt.totalDots === 'number'
          ? `${evt.dotIndex + 1}/${evt.totalDots} · `
          : '';
      const dur = evt.durationMs ?? 18;
      return {
        kind: 'tick',
        label: `马达：表冠刻度轻振 (${dotPrefix}${dur}ms)`,
        casingClass: 'zos-haptic-tick',
        haloClass: 'halo-pulse-tick',
        textColorClass: 'text-amber-300 font-medium',
        barScales: [0.22, 0.42, 0.78, 1.0, 0.64, 0.32, 0.2],
        autoClearMs: 120,
        vibratePattern: dur,
      };
    }

    case 'swipe': {
      const dur = evt.durationMs ?? 24;
      const dirLabel =
        evt.direction === 'left'
          ? '左滑切页'
          : evt.direction === 'right'
            ? '右滑切页'
            : '滑动切页';
      const casingClass =
        evt.direction === 'right' ? 'zos-haptic-swipe-right' : 'zos-haptic-swipe-left';
      const barScales: readonly [number, number, number, number, number, number, number] =
        evt.direction === 'right'
          ? [0.24, 0.46, 0.74, 0.96, 0.82, 0.5, 0.24]
          : [0.24, 0.5, 0.82, 0.96, 0.74, 0.46, 0.24];
      return {
        kind: 'swipe',
        label: `马达：${dirLabel}振感 (${dur}ms)`,
        casingClass,
        haloClass: 'halo-pulse-swipe',
        textColorClass: 'text-cyan-300 font-medium',
        barScales,
        autoClearMs: 170,
        vibratePattern: [12, 10, 16],
      };
    }

    case 'boundary': {
      const dur = evt.durationMs ?? 32;
      const edgeText =
        evt.edge === 'left'
          ? '左缘限位'
          : evt.edge === 'right'
            ? '右缘限位'
            : evt.edge === 'bottom' || evt.edge === 'down'
              ? '触底阻尼'
              : '触顶阻尼';
      return {
        kind: 'boundary',
        label: `马达：${edgeText} (${dur}ms)`,
        casingClass: 'zos-haptic-boundary',
        haloClass: 'halo-pulse-boundary',
        textColorClass: 'text-sky-300 font-medium',
        barScales: [0.3, 0.88, 0.34, 0.76, 0.3, 0.22, 0.18],
        autoClearMs: 185,
        vibratePattern: [14, 18, 16],
      };
    }

    case 'confirm': {
      const dur = evt.durationMs ?? 46;
      return {
        kind: 'confirm',
        label: `马达：放行确认双振 (${dur}ms)`,
        casingClass: 'zos-haptic-confirm',
        haloClass: 'halo-pulse-confirm',
        textColorClass: 'text-emerald-300 font-semibold',
        barScales: [0.26, 0.68, 0.38, 0.86, 1.0, 0.54, 0.24],
        autoClearMs: 240,
        vibratePattern: [18, 22, 26],
      };
    }

    case 'reject': {
      const dur = evt.durationMs ?? 58;
      return {
        kind: 'reject',
        label: `马达：高危拦截三振 (${dur}ms)`,
        casingClass: 'zos-haptic-reject',
        haloClass: 'halo-pulse-reject',
        textColorClass: 'text-rose-300 font-semibold',
        barScales: [0.92, 0.34, 0.96, 0.34, 0.88, 0.38, 0.22],
        autoClearMs: 270,
        vibratePattern: [22, 18, 22, 18, 24],
      };
    }

    case 'alert': {
      return {
        kind: 'alert',
        label: '马达：高危审批强震提醒中',
        casingClass: 'zos-vibrating',
        haloClass: 'halo-pulse-alert',
        textColorClass: 'text-amber-400 font-semibold',
        barScales: [0.68, 0.96, 0.76, 1.0, 0.82, 0.94, 0.66],
        autoClearMs: 0,
        vibratePattern: 140,
      };
    }

    default:
      return {
        kind: 'idle',
        label: '马达状态：静默',
        casingClass: '',
        haloClass: '',
        textColorClass: 'text-slate-400',
        barScales: IDLE_BARS,
        autoClearMs: 0,
        vibratePattern: 0,
      };
  }
}

export interface CircularSwipeFollowOptions {
  hasScrollPlane: boolean;
  canPopBack: boolean;
  commitVisualPx?: number;
}

export interface CircularSwipeFollowPlan {
  target: 'scroll-plane' | 'page-stage' | 'none';
  translateX: number;
  translateY: number;
  scale: number;
  rotateDeg: number;
  rimSide: 'left' | 'right' | 'none';
  rimProgress: number;
  armed: boolean;
  showBackChevron: boolean;
}

/**
 * Computes circular-bezel-aware live drag geometry so horizontal swipes follow a natural
 * wrist arc (subtle vertical chord drop + gentle scale & radial tilt) and drive the inner
 * bezel crescent swipe indicator.
 */
export function computeCircularSwipeFollow(
  liveOffsetX: number,
  liveOffsetY: number,
  opts: CircularSwipeFollowOptions
): CircularSwipeFollowPlan {
  const dx = Math.round(liveOffsetX * 10) / 10;
  const dy = Math.round(liveOffsetY * 10) / 10;
  const commitVisualPx = opts.commitVisualPx ?? 24.5;

  if (dx === 0 && dy === 0) {
    return {
      target: 'none',
      translateX: 0,
      translateY: 0,
      scale: 1,
      rotateDeg: 0,
      rimSide: 'none',
      rimProgress: 0,
      armed: false,
      showBackChevron: false,
    };
  }

  // Full-stage circular drag-follow on subpages without an intra-page scroll plane (right-swipe pop-back & left-swipe drill-down)
  if (!opts.hasScrollPlane) {
    if (opts.canPopBack && dx > 0.4) {
      const progress = Math.min(1, Math.round((dx / commitVisualPx) * 100) / 100);
      const scale = Math.round((1 - Math.min(0.038, dx / 1350)) * 10000) / 10000;
      const arcDropY = Math.round(((dx * dx) / 1050) * 10) / 10;
      const rotateDeg = Math.round(Math.min(1.15, dx * 0.02) * 100) / 100;
      return {
        target: 'page-stage',
        translateX: dx,
        translateY: arcDropY,
        scale,
        rotateDeg,
        rimSide: 'left',
        rimProgress: progress,
        armed: progress >= 1,
        showBackChevron: true,
      };
    }
    if (dx < -0.4) {
      const dampedX = Math.round(dx * 0.82 * 10) / 10;
      const absX = Math.abs(dampedX);
      const progress = Math.min(1, Math.round((absX / commitVisualPx) * 100) / 100);
      const scale = Math.round((1 - Math.min(0.034, absX / 1450)) * 10000) / 10000;
      const arcDropY = Math.round(((dampedX * dampedX) / 1100) * 10) / 10;
      const rotateDeg = Math.round(Math.max(-1.08, dampedX * 0.019) * 100) / 100;
      return {
        target: 'page-stage',
        translateX: dampedX,
        translateY: arcDropY,
        scale,
        rotateDeg,
        rimSide: 'right',
        rimProgress: progress,
        armed: progress >= 1,
        showBackChevron: false,
      };
    }
    return {
      target: 'none',
      translateX: 0,
      translateY: 0,
      scale: 1,
      rotateDeg: 0,
      rimSide: 'none',
      rimProgress: 0,
      armed: false,
      showBackChevron: false,
    };
  }

  const absX = Math.abs(dx);
  if (absX > 0.4) {
    const progress = Math.min(1, Math.round((absX / commitVisualPx) * 100) / 100);
    const arcDropY = Math.round(((dx * dx) / 1100) * 10) / 10;
    const scale = Math.round((1 - Math.min(0.032, absX / 1550)) * 10000) / 10000;
    const rotateDeg = Math.round(Math.max(-1.05, Math.min(1.05, dx * 0.018)) * 100) / 100;
    return {
      target: 'scroll-plane',
      translateX: dx,
      translateY: Math.round((dy + arcDropY) * 10) / 10,
      scale,
      rotateDeg,
      rimSide: dx > 0 ? 'left' : 'right',
      rimProgress: progress,
      armed: progress >= 1,
      showBackChevron: opts.canPopBack && dx > 0,
    };
  }

  return {
    target: 'scroll-plane',
    translateX: 0,
    translateY: dy,
    scale: 1,
    rotateDeg: 0,
    rimSide: 'none',
    rimProgress: 0,
    armed: false,
    showBackChevron: false,
  };
}

/**
 * Scales circular carousel transition duration inversely with finger release velocity
 * so crisp flicks settle faster (down to 132ms) while gentle releases glide smoothly (190ms).
 */
export function computeSwipeTransitionDuration(
  releaseVelocityPxPerMs: number,
  baseMs = 190
): number {
  const speed = Math.max(0, Math.min(2.2, Math.abs(releaseVelocityPxPerMs || 0)));
  const reduction = Math.min(58, Math.round(speed * 38));
  return Math.max(132, baseMs - reduction);
}
