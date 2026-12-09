import './style.css';
import { bootZeppApplication } from './zos/boot';
import {
  beginDrag,
  createDragTracker,
  finishDrag,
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
import { onHapticEvent } from './zos/sensor';
import {
  mountZosScreenRoot,
  releaseScrollPlaneDragOffset,
  setScrollPlaneDragOffset,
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
import { renderRingSpinnerSvg } from './workbench/domHelpers';
import { renderWatchDockSectionHtml } from './workbench/watchDock';
import {
  getSelectedWorkbenchSessionId,
  renderWorkbenchView,
} from './views/workbenchView';
import { renderServerDeployView } from './views/serverDeployView';
import { renderDesktopAdapterView } from './views/desktopAdapterView';
import { renderWatchBuildView } from './views/watchBuildView';
import { bridge } from '../utils/bridge.js';

type ActiveTab = 'workbench' | 'relay' | 'daemon' | 'deploy';

let activeTab: ActiveTab = 'workbench';
let lastRenderedTab: ActiveTab | null = null;

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app mount container');
}

appRoot.innerHTML = `
  <div class="min-h-screen studio-canvas-bg text-slate-100 flex flex-col">
    <!-- Top Bar Contract: 3 zones separated by gap-8 on desktop -->
    <header class="border-b border-slate-800/85 bg-[#070a10]/95">
      <div class="max-w-[1432px] mx-auto px-4 sm:px-6 py-2.5 md:py-0 md:h-15 flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 gap-x-4 md:gap-8">
        <a href="#top" id="brand-home-link" class="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          环间智控 Studio
        </a>

        <nav aria-label="主导航" class="order-3 md:order-2 w-full md:w-auto pt-1.5 md:pt-0 border-t md:border-t-0 border-slate-800/70 flex items-center gap-5 md:gap-7 text-xs sm:text-sm font-semibold text-slate-400 overflow-x-auto studio-scroll">
          <button type="button" data-tab="workbench" class="nav-tab-btn py-1 text-slate-100 border-b-2 border-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            AI 中文播报台
          </button>
          <button type="button" data-tab="relay" class="nav-tab-btn py-1 hover:text-slate-100 border-b-2 border-transparent transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            云服务器部署
          </button>
          <button type="button" data-tab="daemon" class="nav-tab-btn py-1 hover:text-slate-100 border-b-2 border-transparent transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            电脑端适配
          </button>
          <button type="button" data-tab="deploy" class="nav-tab-btn py-1 hover:text-slate-100 border-b-2 border-transparent transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            真机编译安装
          </button>
        </nav>

        <div class="order-2 md:order-3 flex items-center shrink-0">
          <button
            type="button"
            id="top-push-approval-btn"
            class="px-3.5 sm:px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            推送审批到手表
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 max-w-[1432px] w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 xl:grid-cols-[624px_minmax(0,1fr)] gap-6 items-start">
      ${renderWatchDockSectionHtml()}
      <section id="right-panel-container" aria-label="云服务器中继与电脑端适配面板" class="min-w-0 flex flex-col gap-4"></section>
    </main>
  </div>
`;

const screenEl = document.getElementById('zos-screen') as HTMLElement;
const watchCasingEl = document.getElementById('watch-casing') as HTMLElement;
const routeReadoutEl = document.getElementById('watch-route-readout') as HTMLElement;
const hapticReadoutEl = document.getElementById('watch-haptic-readout') as HTMLElement;
const topologyBarEl = document.getElementById('relay-topology-bar') as HTMLElement;
const topologyRelayLabelEl = document.getElementById('topology-relay-label') as HTMLElement;
const topologyRelaySpinnerEl = document.getElementById('topology-relay-spinner') as HTMLElement;
const topologyBleReadoutEl = document.getElementById('topology-ble-readout') as HTMLElement;
const rightPanelEl = document.getElementById('right-panel-container') as HTMLElement;

mountZosScreenRoot(screenEl);
initWorkbenchBridge();

let pulseTimer: ReturnType<typeof setTimeout> | null = null;
onPacketPulse(() => {
  topologyBarEl.classList.remove('relay-hop-active');
  void topologyBarEl.offsetWidth;
  topologyBarEl.classList.add('relay-hop-active');
  if (pulseTimer) clearTimeout(pulseTimer);
  pulseTimer = setTimeout(() => {
    topologyBarEl.classList.remove('relay-hop-active');
  }, 540);
});

document.getElementById('hw-btn-up')?.addEventListener('click', () => {
  dispatchHardwareKey(KEY_UP);
});
document.getElementById('hw-btn-down')?.addEventListener('click', () => {
  dispatchHardwareKey(KEY_DOWN);
});
document.getElementById('hw-btn-home')?.addEventListener('click', () => {
  dispatchHardwareKey(KEY_HOME);
  launchDefaultPage('page/home');
});
document.getElementById('hw-btn-back')?.addEventListener('click', () => {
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

function syncWatchJumpButtons(currentRoute: string): void {
  const activeKey =
    currentRoute === 'page/session' || currentRoute === 'page/logs'
      ? 'session'
      : currentRoute === 'page/approval'
        ? 'approval'
        : currentRoute === 'page/prompt'
          ? 'prompt'
          : 'home';

  document.querySelectorAll<HTMLButtonElement>('.watch-jump-btn').forEach((btn) => {
    const isAct = btn.dataset.watchJump === activeKey;
    btn.className = isAct
      ? 'watch-jump-btn px-2.5 py-1 rounded-md text-xs font-semibold text-slate-100 bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'watch-jump-btn px-2.5 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  });
}

document.querySelectorAll<HTMLButtonElement>('.watch-jump-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dest = btn.dataset.watchJump;
    const stack = getRouteStack();
    const topRoute = stack[stack.length - 1]?.url || 'page/home';
    const sessions = bridge.getSessions() as Array<{ id: string }>;
    const targetId = getSelectedWorkbenchSessionId() || sessions[0]?.id || '';
    if (dest === 'home') {
      launchDefaultPage('page/home');
    } else if (dest === 'session') {
      if (topRoute !== 'page/home') launchDefaultPage('page/home');
      if (targetId) {
        zosPush({ url: 'page/session', params: JSON.stringify({ id: targetId }), anim: true });
      }
    } else if (dest === 'approval') {
      const pending = bridge.getPendingApprovals() as Array<{ id: string }>;
      if (topRoute !== 'page/home') launchDefaultPage('page/home');
      zosPush({
        url: 'page/approval',
        params: JSON.stringify({ id: pending[0]?.id || targetId }),
        anim: true,
      });
    } else if (dest === 'prompt') {
      if (topRoute !== 'page/home') launchDefaultPage('page/home');
      zosPush({
        url: 'page/prompt',
        params: JSON.stringify({ engine: 'codex' }),
        anim: true,
      });
    }
  });
});

const deviceSelect = document.getElementById('target-device-select') as HTMLSelectElement;
deviceSelect?.addEventListener('change', () => {
  const nextId = deviceSelect.value as WatchTargetSpec['id'];
  setActiveTarget(nextId);
  screenEl.classList.toggle('zos-target-gtr4', nextId === 'gtr4');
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

screenEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  beginDrag(dragTracker, e.pointerId, e.clientX, e.clientY);
});

window.addEventListener('pointermove', (e) => {
  if (!dragTracker.active || e.pointerId !== dragTracker.pointerId) return;
  const move = updateDrag(dragTracker, e.clientX, e.clientY);
  if (!move.didDrag) return;

  if (move.verticalSteps.length > 0) {
    for (const step of move.verticalSteps) {
      dispatchTouchGesture(step > 0 ? GESTURE_UP : GESTURE_DOWN);
    }
  }
  setScrollPlaneDragOffset(move.liveOffsetX, move.liveOffsetY);
});

function handlePointerEnd(e: PointerEvent, cancelled = false): void {
  if (!dragTracker.active || e.pointerId !== dragTracker.pointerId) return;
  const res = finishDrag(dragTracker, e.clientX, e.clientY);
  if (res.wasDrag) {
    suppressClickUntilTs = Date.now() + 260;
  }
  if (cancelled) {
    releaseScrollPlaneDragOffset(true);
    return;
  }
  if (res.finalGesture) {
    // Release live offset before dispatching discrete swipe so FLIP / tab transition starts cleanly from finger offset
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
  const top = stack[stack.length - 1]?.url || 'page/home';
  document.body.setAttribute('data-zos-route', top);
  syncWatchJumpButtons(top);

  const target = getActiveTarget();
  const shortName = target.label.replace(/^Amazfit\s+/i, '');
  routeReadoutEl.textContent = `${shortName} · ${target.resolution}×${target.resolution} · ${top}`;

  const gw = bridge.getGateway() as { mode?: string; host: string; port: number };
  const waitState = getPushWaitState();
  const telemetry = getPipelineTelemetry();
  const baseLabel =
    gw.mode === 'lan_direct'
      ? `LAN (${gw.host}:${gw.port} · Δrev#${telemetry.rev})`
      : `云中继 (${gw.host}:${gw.port} · Δrev#${telemetry.rev})`;
  topologyRelayLabelEl.textContent = waitState.inFlight ? `${baseLabel} · 推送中` : baseLabel;
  if (topologyBleReadoutEl) {
    topologyBleReadoutEl.textContent = `蓝牙链路：${telemetry.mtu}B MTU 分片 · 免热点 · 累计 ${telemetry.totalFrames} 帧 / ${telemetry.totalBytes}B`;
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

let casingHapticTimer: ReturnType<typeof setTimeout> | null = null;
onHapticEvent((evt) => {
  if (casingHapticTimer) {
    clearTimeout(casingHapticTimer);
    casingHapticTimer = null;
  }
  watchCasingEl.classList.remove('zos-vibrating', 'zos-haptic-tick', 'zos-haptic-boundary');

  if (evt.kind === 'alert') {
    watchCasingEl.classList.add('zos-vibrating');
    hapticReadoutEl.textContent = '马达状态：高危审批强震提醒中';
    hapticReadoutEl.className = 'font-mono tabular-nums text-amber-400 font-semibold';
  } else if (evt.kind === 'tick') {
    void watchCasingEl.offsetWidth;
    watchCasingEl.classList.add('zos-haptic-tick');
    const dotPrefix =
      typeof evt.dotIndex === 'number' && typeof evt.totalDots === 'number'
        ? `${evt.dotIndex + 1}/${evt.totalDots} · `
        : '';
    hapticReadoutEl.textContent = `马达状态：表冠刻度轻振 (${dotPrefix}${evt.durationMs ?? 18}ms)`;
    hapticReadoutEl.className = 'font-mono tabular-nums text-amber-300 font-medium';
    casingHapticTimer = setTimeout(() => {
      watchCasingEl.classList.remove('zos-haptic-tick');
    }, 90);
  } else if (evt.kind === 'boundary') {
    void watchCasingEl.offsetWidth;
    watchCasingEl.classList.add('zos-haptic-boundary');
    const edgeText =
      evt.edge === 'bottom' || evt.edge === 'down' || evt.edge === 'right' ? '触底' : '触顶';
    hapticReadoutEl.textContent = `马达状态：表冠${edgeText}阻尼 (${evt.durationMs ?? 32}ms)`;
    hapticReadoutEl.className = 'font-mono tabular-nums text-sky-300 font-medium';
    casingHapticTimer = setTimeout(() => {
      watchCasingEl.classList.remove('zos-haptic-boundary');
    }, 130);
  } else {
    hapticReadoutEl.textContent = '马达状态：静默';
    hapticReadoutEl.className = 'font-mono tabular-nums text-slate-400';
  }
});

function syncNavTabs(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.nav-tab-btn');
  buttons.forEach((btn) => {
    const isCurrent = btn.dataset.tab === activeTab;
    btn.className = isCurrent
      ? 'nav-tab-btn py-1 text-slate-100 border-b-2 border-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'nav-tab-btn py-1 text-slate-400 hover:text-slate-100 border-b-2 border-transparent transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  });
}

document.querySelectorAll<HTMLButtonElement>('.nav-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.tab as ActiveTab;
    if (next) {
      activeTab = next;
      syncNavTabs();
      renderRightPanel();
    }
  });
});

function renderRightPanel(): void {
  const animateEntrance = lastRenderedTab !== activeTab;
  lastRenderedTab = activeTab;
  if (activeTab === 'workbench') {
    renderWorkbenchView(rightPanelEl, { animateEntrance });
  } else if (activeTab === 'relay') {
    renderServerDeployView(rightPanelEl);
  } else if (activeTab === 'daemon') {
    renderDesktopAdapterView(rightPanelEl);
  } else {
    renderWatchBuildView(rightPanelEl);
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
