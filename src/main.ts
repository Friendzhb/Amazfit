import './style.css';
import { bootZeppApplication } from './zos/boot';
import {
  beginDrag,
  createDragTracker,
  finishDrag,
  getLastReleaseVelocity,
  updateDrag,
} from './zos/dragPhysics';
import {
  dispatchCrown,
  dispatchHardwareKey,
  dispatchTouchGesture,
  GESTURE_DOWN,
  GESTURE_LEFT,
  GESTURE_RIGHT,
  GESTURE_UP,
  KEY_BACK,
  KEY_DOWN,
  KEY_HOME,
  KEY_UP,
} from './zos/interaction';
import {
  getRouteStack,
  launchDefaultPage,
  onRouteChange,
  push as zosPush,
  rebuildCurrentPage,
} from './zos/router';
import { emitSimulatorHaptic, onHapticEvent } from './zos/sensor';
import {
  emitZosTouchRipple,
  mountZosScreenRoot,
  releaseScrollPlaneDragOffset,
  setScrollPlaneDragOffset,
  setSwipeReleaseVelocity,
} from './zos/ui';
import { getActiveTarget, setActiveTarget, type WatchTargetSpec } from './zos/utils';
import {
  getPipelineTelemetry,
  getPushWaitState,
  initWorkbenchBridge,
  onPacketPulse,
  simulateIncomingApproval,
  subscribeWorkbench,
} from './workbench/lanSimulator';
import {
  animateSegmentedIndicatorFlip,
  captureSegmentedIndicatorSpan,
  renderRingSpinnerSvg,
} from './workbench/domHelpers';
import { renderWatchDockSectionHtml } from './workbench/watchDock';
import {
  getSelectedWorkbenchSessionId,
  renderWorkbenchView,
} from './views/workbenchView';
import { renderServerDeployView } from './views/serverDeployView';
import { renderDesktopAdapterView } from './views/desktopAdapterView';
import { renderWatchBuildView } from './views/watchBuildView';
import {
  computeStudioWatchTilt,
  computeTabDirection,
  computeTopologyHopSequence,
  type TabMotionDirection,
} from './workbench/motionState';
import { resolveHapticVisualSpec } from './workbench/hapticProfile';
import {
  computeWatchStageScale,
  resolveWatchScreenAperture,
} from './workbench/watchViewportGeometry';
import { bridge } from '../utils/bridge.js';

type ActiveTab = 'workbench' | 'relay' | 'daemon' | 'deploy';
const NAV_TAB_ORDER: readonly ActiveTab[] = ['workbench', 'relay', 'daemon', 'deploy'];

let activeTab: ActiveTab = 'workbench';
let lastRenderedTab: ActiveTab | null = null;

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app mount container');
}

appRoot.innerHTML = `
  <div class="min-h-screen studio-canvas-bg text-zinc-100 flex flex-col">
    <!-- Top Bar Contract: 3 zones separated by gap-8 on desktop -->
    <header class="md:sticky md:top-0 z-30 apple-header-glass">
      <div class="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 md:py-0 md:h-14 flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 gap-x-4 md:gap-8">
        <a href="#top" id="brand-home-link" class="font-display text-lg font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
          环间智控 Studio
        </a>

        <nav aria-label="主导航" class="order-3 md:order-2 w-full md:w-auto pt-1.5 md:pt-0 border-t md:border-t-0 border-white/[0.07] flex items-center gap-5 md:gap-7 text-xs sm:text-sm font-semibold text-zinc-400 overflow-x-auto studio-scroll">
          <button type="button" data-tab="workbench" data-label="AI 中文播报台" aria-current="page" class="nav-tab-btn relative py-1.5 text-zinc-100 border-b-2 border-transparent transition-colors focus-visible:outline-none focus-visible:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer">
            <span>AI 中文播报台</span>
            <span data-flip-group="top-nav" class="ui-nav-active-bar"></span>
          </button>
          <button type="button" data-tab="relay" data-label="云服务器部署" class="nav-tab-btn relative py-1.5 hover:text-zinc-100 border-b-2 border-transparent transition-colors focus-visible:outline-none focus-visible:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer">
            <span>云服务器部署</span>
          </button>
          <button type="button" data-tab="daemon" data-label="电脑端适配" class="nav-tab-btn relative py-1.5 hover:text-zinc-100 border-b-2 border-transparent transition-colors focus-visible:outline-none focus-visible:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer">
            <span>电脑端适配</span>
          </button>
          <button type="button" data-tab="deploy" data-label="真机编译安装" class="nav-tab-btn relative py-1.5 hover:text-zinc-100 border-b-2 border-transparent transition-colors focus-visible:outline-none focus-visible:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer">
            <span>真机编译安装</span>
          </button>
        </nav>

        <div class="order-2 md:order-3 flex items-center shrink-0">
          <button
            type="button"
            id="top-push-approval-btn"
            class="apple-btn-primary ui-press px-3.5 sm:px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            推送审批到手表
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-3.5 grid grid-cols-1 lg:grid-cols-[472px_minmax(0,1fr)] xl:grid-cols-[524px_minmax(0,1fr)] gap-4 xl:gap-5 items-start">
      ${renderWatchDockSectionHtml()}
      <section id="right-panel-container" aria-label="云服务器中继与电脑端适配面板" class="min-w-0 flex flex-col gap-3.5"></section>
    </main>
  </div>
`;

const screenEl = document.getElementById('zos-screen') as HTMLElement;
const stageViewportEl = document.getElementById('watch-stage-viewport') as HTMLElement | null;
const watchCasingEl = document.getElementById('watch-casing') as HTMLElement;
const watchGlassDeadbandEl = document.getElementById('watch-glass-deadband') as SVGCircleElement | null;
const watchActiveRimEl = document.getElementById('watch-active-rim') as SVGCircleElement | null;
const watchHapticHaloEl = document.getElementById('watch-haptic-halo') as HTMLElement | null;
const watchHapticWaveEl = document.getElementById('watch-haptic-wave') as HTMLElement | null;
const routeReadoutEl = document.getElementById('watch-route-readout') as HTMLElement;
const hapticReadoutEl = document.getElementById('watch-haptic-readout') as HTMLElement;
const topologyBarEl = document.getElementById('relay-topology-bar') as HTMLElement;
const topologyRelayLabelEl = document.getElementById('topology-relay-label') as HTMLElement;
const topologyRelaySpinnerEl = document.getElementById('topology-relay-spinner') as HTMLElement;
const topologyBleReadoutEl = document.getElementById('topology-ble-readout') as HTMLElement;
const topologyWatchLabelEl = document.getElementById('topology-watch-label') as HTMLElement | null;
const rightPanelEl = document.getElementById('right-panel-container') as HTMLElement;

function syncWatchStageFit(): void {
  if (!stageViewportEl) return;
  const width = stageViewportEl.clientWidth;
  if (width <= 0) return;
  const plan = computeWatchStageScale(width);
  stageViewportEl.style.setProperty('--watch-stage-scale', String(plan.scale));
  stageViewportEl.style.setProperty('--watch-stage-height', `${plan.stageHeightPx}px`);
  stageViewportEl.dataset.watchScale = String(plan.scale);
}

function syncWatchTargetAperture(): void {
  const target = getActiveTarget();
  const aperture = resolveWatchScreenAperture(target.resolution);
  screenEl.classList.toggle('zos-target-gtr4', aperture.resolution !== 480);
  screenEl.style.setProperty('--watch-screen-res-scale', String(aperture.scale));
  screenEl.dataset.watchResolution = `${aperture.resolution}x${aperture.resolution}`;
  if (watchGlassDeadbandEl) {
    watchGlassDeadbandEl.setAttribute('r', String(aperture.glassDeadbandMidRadiusPx));
    watchGlassDeadbandEl.setAttribute('stroke-width', String(aperture.glassDeadbandStrokeWidthPx));
  }
  if (watchActiveRimEl) {
    watchActiveRimEl.setAttribute('r', String(aperture.activeRadiusPx + 0.5));
  }
}

syncWatchStageFit();
syncWatchTargetAperture();
if (stageViewportEl && typeof ResizeObserver === 'function') {
  const stageRo = new ResizeObserver(() => {
    syncWatchStageFit();
  });
  stageRo.observe(stageViewportEl);
}
window.addEventListener('resize', syncWatchStageFit, { passive: true });

mountZosScreenRoot(screenEl);
initWorkbenchBridge();

let pulseTimer: ReturnType<typeof setTimeout> | null = null;
let hopTimers: Array<ReturnType<typeof setTimeout>> = [];
onPacketPulse((direction) => {
  topologyBarEl.classList.remove('relay-hop-active', 'relay-hop-inbound', 'relay-hop-outbound');
  void topologyBarEl.offsetWidth;
  const isOutbound = direction === 'outbound';
  const dirClass = isOutbound ? 'relay-hop-outbound' : 'relay-hop-inbound';
  topologyBarEl.classList.add(dirClass);

  for (const t of hopTimers) clearTimeout(t);
  hopTimers = [];
  const hopNodes = topologyBarEl.querySelectorAll<HTMLElement>('[data-hop-node]');
  hopNodes.forEach((node) => node.classList.remove('hop-node-pulse'));
  const delays = computeTopologyHopSequence(isOutbound ? 'outbound' : 'inbound', hopNodes.length, 80);
  hopNodes.forEach((node, idx) => {
    const delayMs = delays[idx] ?? 0;
    hopTimers.push(
      setTimeout(() => {
        node.classList.remove('hop-node-pulse');
        void node.offsetWidth;
        node.classList.add('hop-node-pulse');
      }, delayMs)
    );
    hopTimers.push(
      setTimeout(() => {
        node.classList.remove('hop-node-pulse');
      }, delayMs + 240)
    );
  });

  if (pulseTimer) clearTimeout(pulseTimer);
  pulseTimer = setTimeout(() => {
    topologyBarEl.classList.remove('relay-hop-active', 'relay-hop-inbound', 'relay-hop-outbound');
  }, 540);
});

function bindSideButtonBezelMark(btnId: string, bezelMarkKey: string, onClick: () => void): void {
  const btnEl = document.getElementById(btnId);
  const markEl = document.querySelector<SVGElement>(`[data-bezel-mark="${bezelMarkKey}"]`);
  if (!btnEl) return;
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  const setLit = (lit: boolean): void => {
    if (!markEl) return;
    markEl.classList.toggle('bezel-mark-lit', lit);
  };
  btnEl.addEventListener('pointerenter', () => setLit(true));
  btnEl.addEventListener('pointerleave', () => {
    if (!flashTimer) setLit(false);
  });
  btnEl.addEventListener('click', () => {
    setLit(true);
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashTimer = null;
      if (!btnEl.matches(':hover')) setLit(false);
    }, 210);
    onClick();
  });
}

bindSideButtonBezelMark('hw-btn-up', 'up', () => {
  dispatchHardwareKey(KEY_UP);
});
bindSideButtonBezelMark('hw-btn-down', 'down', () => {
  dispatchHardwareKey(KEY_DOWN);
});
bindSideButtonBezelMark('hw-btn-home', 'sel', () => {
  dispatchHardwareKey(KEY_HOME);
  launchDefaultPage('page/monitor-home');
});
bindSideButtonBezelMark('hw-btn-back', 'back', () => {
  dispatchHardwareKey(KEY_BACK);
});

document.getElementById('top-push-approval-btn')?.addEventListener('click', () => {
  simulateIncomingApproval('antigravity');
});

document.getElementById('brand-home-link')?.addEventListener('click', (e) => {
  e.preventDefault();
  activeTab = 'workbench';
  syncNavTabs();
  renderRightPanel();
});

let activeWatchJumpKey = 'home';

function syncWatchJumpButtons(currentRoute: string): void {
  const activeKey =
    currentRoute === 'page/session' || currentRoute === 'page/logs'
      ? 'session'
      : currentRoute === 'page/approval'
        ? 'approval'
        : currentRoute === 'page/monitor-settings' || currentRoute === 'page/settings'
          ? 'settings'
          : 'home';

  const changed = activeKey !== activeWatchJumpKey;
  if (changed) {
    captureSegmentedIndicatorSpan('watch-jump', document);
  }
  activeWatchJumpKey = activeKey;

  document.querySelectorAll<HTMLButtonElement>('.watch-jump-btn').forEach((btn) => {
    const isAct = btn.dataset.watchJump === activeKey;
    const label = btn.dataset.label || btn.textContent?.trim() || '';
    btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    btn.className = isAct
      ? 'watch-jump-btn relative overflow-hidden ui-press w-full px-2 py-1.5 rounded-[8px] text-xs font-semibold text-white text-center whitespace-nowrap cursor-pointer'
      : 'watch-jump-btn relative overflow-hidden ui-press w-full px-2 py-1.5 rounded-[8px] text-xs font-medium text-zinc-400 hover:text-zinc-100 text-center whitespace-nowrap cursor-pointer';
    btn.innerHTML = isAct
      ? `<span data-flip-group="watch-jump" class="ui-seg-active-pill apple-seg-platter"></span><span class="relative z-10">${label}</span>`
      : `<span class="relative z-10">${label}</span>`;
  });

  if (changed) {
    animateSegmentedIndicatorFlip('watch-jump', document, 185);
  }
}

document.querySelectorAll<HTMLButtonElement>('.watch-jump-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dest = btn.dataset.watchJump;
    const stack = getRouteStack();
    const topRoute = stack[stack.length - 1]?.url || 'page/monitor-home';
    const sessions = bridge.getSessions() as Array<{ id: string }>;
    const targetId = getSelectedWorkbenchSessionId() || sessions[0]?.id || '';
    if (dest === 'home') {
      launchDefaultPage('page/monitor-home');
    } else if (dest === 'session') {
      if (topRoute !== 'page/monitor-home') launchDefaultPage('page/monitor-home');
      if (targetId) {
        zosPush({ url: 'page/session', params: JSON.stringify({ id: targetId }), anim: true });
      }
    } else if (dest === 'approval') {
      const pending = bridge.getPendingApprovals() as Array<{ id: string }>;
      if (topRoute !== 'page/monitor-home') launchDefaultPage('page/monitor-home');
      zosPush({
        url: 'page/approval',
        params: JSON.stringify({ id: pending[0]?.id || targetId }),
        anim: true,
      });
    } else if (dest === 'settings') {
      if (topRoute !== 'page/monitor-home') launchDefaultPage('page/monitor-home');
      zosPush({
        url: 'page/monitor-settings',
        anim: true,
      });
    }
  });
});

const deviceSelect = document.getElementById('target-device-select') as HTMLSelectElement;
let targetMorphTimer: ReturnType<typeof setTimeout> | null = null;
deviceSelect?.addEventListener('change', () => {
  const nextId = deviceSelect.value as WatchTargetSpec['id'];
  setActiveTarget(nextId);
  syncWatchTargetAperture();
  watchCasingEl.classList.remove('watch-target-morph');
  void watchCasingEl.offsetWidth;
  watchCasingEl.classList.add('watch-target-morph');
  if (targetMorphTimer) clearTimeout(targetMorphTimer);
  targetMorphTimer = setTimeout(() => {
    watchCasingEl.classList.remove('watch-target-morph');
  }, 200);
  rebuildCurrentPage();
  updateRouteReadout();
});

const dragTracker = createDragTracker();
let suppressClickUntilTs = 0;

screenEl.addEventListener(
  'click',
  (e) => {
    if (Date.now() < suppressClickUntilTs) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickUntilTs = 0;
    }
  },
  true
);

function resetStudioWatchTilt(): void {
  watchCasingEl.style.setProperty('--watch-tilt-x', '0deg');
  watchCasingEl.style.setProperty('--watch-tilt-y', '0deg');
  screenEl.style.setProperty('--glass-sheen-x', '34%');
  screenEl.style.setProperty('--glass-sheen-y', '26%');
}

watchCasingEl.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || dragTracker.active) return;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const rect = watchCasingEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  const tilt = computeStudioWatchTilt(nx, ny, 1.6);
  watchCasingEl.style.setProperty('--watch-tilt-x', `${tilt.rotateXDeg}deg`);
  watchCasingEl.style.setProperty('--watch-tilt-y', `${tilt.rotateYDeg}deg`);
  screenEl.style.setProperty('--glass-sheen-x', `${tilt.sheenXPercent}%`);
  screenEl.style.setProperty('--glass-sheen-y', `${tilt.sheenYPercent}%`);
});

watchCasingEl.addEventListener('pointerleave', () => {
  resetStudioWatchTilt();
});

screenEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  resetStudioWatchTilt();
  emitZosTouchRipple(e.clientX, e.clientY);
  beginDrag(dragTracker, e.pointerId, e.clientX, e.clientY);
});

window.addEventListener('pointermove', (e) => {
  if (!dragTracker.active || e.pointerId !== dragTracker.pointerId) return;
  const move = updateDrag(dragTracker, e.clientX, e.clientY);
  if (!move.didDrag) return;

  screenEl.classList.add('zos-dragging');
  if (move.armedJustNow) {
    emitSimulatorHaptic({ kind: 'tick', durationMs: 14 });
  }
  if (move.verticalSteps.length > 0) {
    for (const step of move.verticalSteps) {
      dispatchTouchGesture(step > 0 ? GESTURE_UP : GESTURE_DOWN);
    }
  }
  setScrollPlaneDragOffset(move.liveOffsetX, move.liveOffsetY, {
    canPopBack: getRouteStack().length > 1,
  });
});

function handlePointerEnd(e: PointerEvent, cancelled = false): void {
  if (!dragTracker.active || e.pointerId !== dragTracker.pointerId) return;
  screenEl.classList.remove('zos-dragging');
  const res = finishDrag(dragTracker, e.clientX, e.clientY);
  const releaseVelocity = getLastReleaseVelocity(dragTracker);
  if (res.wasDrag) {
    suppressClickUntilTs = Date.now() + 260;
  }
  if (cancelled) {
    releaseScrollPlaneDragOffset(true);
    return;
  }
  if (res.finalGesture) {
    setSwipeReleaseVelocity(releaseVelocity);
    // Dispatch discrete swipe before clearing residual offset so FLIP / circular carousel picks up seamlessly from finger pose
    if (res.finalGesture === 'left') {
      dispatchTouchGesture(GESTURE_LEFT);
    } else if (res.finalGesture === 'right') {
      dispatchTouchGesture(GESTURE_RIGHT);
    } else if (res.finalGesture === 'up') {
      dispatchTouchGesture(GESTURE_UP);
    } else if (res.finalGesture === 'down') {
      dispatchTouchGesture(GESTURE_DOWN);
    }
    releaseScrollPlaneDragOffset(true);
  } else {
    releaseScrollPlaneDragOffset(true);
  }
}

window.addEventListener('pointerup', (e) => handlePointerEnd(e, false));
window.addEventListener('pointercancel', (e) => handlePointerEnd(e, true));

let crownWheelLockTs = 0;
screenEl.addEventListener(
  'wheel',
  (e) => {
    if (Math.abs(e.deltaY) < 6) return;
    const now = Date.now();
    if (now - crownWheelLockTs < 105) return;
    crownWheelLockTs = now;
    dispatchCrown(e.deltaY > 0 ? 15 : -15);
  },
  { passive: true }
);

function updateRouteReadout(): void {
  const stack = getRouteStack();
  const top = stack[stack.length - 1]?.url || 'page/monitor-home';
  document.body.setAttribute('data-zos-route', top);
  syncWatchJumpButtons(top);

  const target = getActiveTarget();
  const shortName = target.label.replace(/^Amazfit\s+/i, '');
  routeReadoutEl.textContent = `${shortName} · ${target.resolution}×${target.resolution} · ${top}`;
  if (topologyWatchLabelEl) {
    topologyWatchLabelEl.textContent = shortName;
  }

  const gw = bridge.getGateway() as { mode?: string; host: string; port: number };
  const waitState = getPushWaitState();
  const telemetry = getPipelineTelemetry();
  const baseLabel =
    gw.mode === 'lan_direct'
      ? `LAN :${gw.port} · Δrev#${telemetry.rev}`
      : `云中继 :${gw.port} · Δrev#${telemetry.rev}`;
  topologyRelayLabelEl.textContent = waitState.inFlight ? `${baseLabel} · 推送中` : baseLabel;
  topologyRelayLabelEl.title = `${gw.host}:${gw.port}`;
  if (topologyBleReadoutEl) {
    topologyBleReadoutEl.textContent = `${telemetry.mtu}B MTU · 免热点 · ${telemetry.totalFrames}帧 / ${telemetry.totalBytes}B`;
  }
  if (topologyRelaySpinnerEl) {
    topologyRelaySpinnerEl.innerHTML =
      waitState.inFlight || waitState.streaming
        ? renderRingSpinnerSvg('w-3.5 h-3.5', waitState.inFlight ? 'text-amber-300' : 'text-sky-300')
        : '';
  }
}

onRouteChange(() => {
  updateRouteReadout();
  if (activeTab === 'workbench') {
    renderWorkbenchView(rightPanelEl, { animateEntrance: false });
  }
});

const CASING_HAPTIC_CLASSES = [
  'zos-vibrating',
  'zos-haptic-tick',
  'zos-haptic-swipe-left',
  'zos-haptic-swipe-right',
  'zos-haptic-boundary',
  'zos-haptic-confirm',
  'zos-haptic-reject',
] as const;

const HALO_HAPTIC_CLASSES = [
  'halo-pulse-tick',
  'halo-pulse-swipe',
  'halo-pulse-boundary',
  'halo-pulse-confirm',
  'halo-pulse-reject',
  'halo-pulse-alert',
] as const;

let casingHapticTimer: ReturnType<typeof setTimeout> | null = null;
let waveDecayTimer: ReturnType<typeof setTimeout> | null = null;
let readoutSettleTimer: ReturnType<typeof setTimeout> | null = null;

onHapticEvent((evt) => {
  if (casingHapticTimer) {
    clearTimeout(casingHapticTimer);
    casingHapticTimer = null;
  }
  if (waveDecayTimer) {
    clearTimeout(waveDecayTimer);
    waveDecayTimer = null;
  }
  if (readoutSettleTimer) {
    clearTimeout(readoutSettleTimer);
    readoutSettleTimer = null;
  }

  const spec = resolveHapticVisualSpec(evt);
  watchCasingEl.classList.remove(...CASING_HAPTIC_CLASSES);
  watchHapticHaloEl?.classList.remove(...HALO_HAPTIC_CLASSES);

  if (watchHapticWaveEl) {
    watchHapticWaveEl.className = 'haptic-wave haptic-wave-idle';
    void watchHapticWaveEl.offsetWidth;
    watchHapticWaveEl.className = `haptic-wave haptic-wave-${spec.kind}`;
    watchHapticWaveEl.setAttribute('data-haptic-kind', spec.kind);
  }

  hapticReadoutEl.textContent = spec.label;
  hapticReadoutEl.className = `font-mono tabular-nums whitespace-nowrap ${spec.textColorClass}`;

  if (spec.casingClass || spec.haloClass) {
    void watchCasingEl.offsetWidth;
    if (spec.casingClass) {
      watchCasingEl.classList.add(spec.casingClass);
    }
    if (spec.haloClass && watchHapticHaloEl) {
      watchHapticHaloEl.classList.add(spec.haloClass);
    }
    if (spec.autoClearMs > 0) {
      casingHapticTimer = setTimeout(() => {
        if (spec.casingClass) {
          watchCasingEl.classList.remove(spec.casingClass);
        }
        if (spec.haloClass && watchHapticHaloEl) {
          watchHapticHaloEl.classList.remove(spec.haloClass);
        }
      }, spec.autoClearMs);

      waveDecayTimer = setTimeout(() => {
        if (watchHapticWaveEl) {
          watchHapticWaveEl.className = 'haptic-wave haptic-wave-idle';
          watchHapticWaveEl.setAttribute('data-haptic-kind', 'idle');
        }
      }, spec.autoClearMs + 165);

      readoutSettleTimer = setTimeout(() => {
        const idleSpec = resolveHapticVisualSpec({ kind: 'idle' });
        hapticReadoutEl.textContent = idleSpec.label;
        hapticReadoutEl.className = `font-mono tabular-nums whitespace-nowrap ${idleSpec.textColorClass}`;
      }, 1600);
    }
  }
});

const HAPTIC_DEMO_SEQUENCE: ReadonlyArray<Parameters<typeof emitSimulatorHaptic>[0]> = [
  { kind: 'swipe', direction: 'left', durationMs: 24 },
  { kind: 'confirm', durationMs: 46 },
  { kind: 'boundary', edge: 'bottom', durationMs: 32 },
  { kind: 'reject', durationMs: 58 },
  { kind: 'tick', dotIndex: 4, totalDots: 9, durationMs: 18 },
];
let hapticDemoIdx = 0;
document.getElementById('watch-haptic-demo-btn')?.addEventListener('click', () => {
  const sample = HAPTIC_DEMO_SEQUENCE[hapticDemoIdx % HAPTIC_DEMO_SEQUENCE.length];
  hapticDemoIdx += 1;
  emitSimulatorHaptic(sample);
});

function syncNavTabs(): void {
  captureSegmentedIndicatorSpan('top-nav', document);
  const buttons = document.querySelectorAll<HTMLButtonElement>('.nav-tab-btn');
  buttons.forEach((btn) => {
    const isCurrent = btn.dataset.tab === activeTab;
    const label = btn.dataset.label || btn.textContent?.trim() || '';
    if (isCurrent) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
    btn.className = isCurrent
      ? 'nav-tab-btn relative py-1.5 text-zinc-100 border-b-2 border-transparent transition-colors focus-visible:outline-none focus-visible:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer'
      : 'nav-tab-btn relative py-1.5 text-zinc-400 hover:text-zinc-100 border-b-2 border-transparent transition-colors focus-visible:outline-none focus-visible:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer';
    btn.innerHTML = isCurrent
      ? `<span>${label}</span><span data-flip-group="top-nav" class="ui-nav-active-bar"></span>`
      : `<span>${label}</span>`;
  });
  animateSegmentedIndicatorFlip('top-nav', document, 188);
}

document.querySelectorAll<HTMLButtonElement>('.nav-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.tab as ActiveTab;
    if (next && next !== activeTab) {
      activeTab = next;
      syncNavTabs();
      renderRightPanel();
    }
  });
});

function resolvePanelEntranceClass(dir: TabMotionDirection, isFirstMount: boolean): string {
  if (dir === 'forward') return 'panel-enter-forward';
  if (dir === 'backward') return 'panel-enter-backward';
  return isFirstMount ? 'panel-enter' : '';
}

function renderRightPanel(): void {
  const isFirstMount = lastRenderedTab === null;
  const tabDir = computeTabDirection(NAV_TAB_ORDER, lastRenderedTab, activeTab);
  const animateEntrance = isFirstMount || tabDir !== 'none';
  const entranceClass = resolvePanelEntranceClass(tabDir, isFirstMount);
  lastRenderedTab = activeTab;

  if (activeTab === 'workbench') {
    renderWorkbenchView(rightPanelEl, { animateEntrance, entranceClass });
  } else if (activeTab === 'relay') {
    renderServerDeployView(rightPanelEl, { animateEntrance, entranceClass });
  } else if (activeTab === 'daemon') {
    renderDesktopAdapterView(rightPanelEl, { animateEntrance, entranceClass });
  } else {
    renderWatchBuildView(rightPanelEl, { animateEntrance, entranceClass });
  }
}

subscribeWorkbench(() => {
  updateRouteReadout();
  if (activeTab === 'workbench') {
    renderWorkbenchView(rightPanelEl, { animateEntrance: false });
  }
});

void bootZeppApplication().then(() => {
  document.body.dataset.zosReady = '1';
  updateRouteReadout();
  renderRightPanel();
});
