import { clonePageState } from './color';

export type ZosMotionKind =
  | 'none'
  | 'silent'
  | 'push'
  | 'pop'
  | 'replace'
  | 'slide-left'
  | 'slide-right'
  | 'roll-up'
  | 'roll-down'
  | 'tab-left'
  | 'tab-right'
  | 'approve-pass'
  | 'approve-block';

export interface ZeppPageConfig {
  state?: Record<string, unknown>;
  onInit?: (params?: string) => void;
  build?: () => void;
  onDestroy?: () => void;
  [key: string]: unknown;
}

export interface ZeppAppConfig {
  globalData?: Record<string, unknown>;
  onCreate?: (params?: string) => void;
  onDestroy?: () => void;
  [key: string]: unknown;
}

export interface RouteEntry {
  url: string;
  params?: string;
}

export interface RouteNavOptions {
  url: string;
  params?: string;
  anim?: boolean;
  motion?: ZosMotionKind;
}

type RouteListener = (stack: readonly RouteEntry[]) => void;

const pageRegistry = new Map<string, ZeppPageConfig>();
let appInstance: ZeppAppConfig | null = null;
let capturingPageUrl: string | null = null;

let historyStack: RouteEntry[] = [];
let activePageInstance: ZeppPageConfig | null = null;
let clearScreenHook: (() => void) | null = null;
let resetInteractionHook: (() => void) | null = null;
let transitionHintHook: ((kind: ZosMotionKind) => void) | null = null;
let postBuildHook: (() => void) | null = null;
const routeListeners = new Set<RouteListener>();

let routeRenderCount = 0;
let inPlaceMutationCount = 0;
let defaultRootUrl = 'page/home';
let recentInputMotion: { kind: ZosMotionKind; at: number } | null = null;
let pendingBackMotion: ZosMotionKind | null = null;

export function normalizeRouteUrl(rawUrl: string): string {
  return String(rawUrl || defaultRootUrl)
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.js$/, '');
}

export function registerClearScreenHook(fn: () => void): void {
  clearScreenHook = fn;
}

export function registerResetInteractionHook(fn: () => void): void {
  resetInteractionHook = fn;
}

export function registerTransitionHintHook(fn: (kind: ZosMotionKind) => void): void {
  transitionHintHook = fn;
}

export function registerPostBuildHook(fn: () => void): void {
  postBuildHook = fn;
}

export function recordRecentInputMotion(kind: ZosMotionKind): void {
  recentInputMotion = { kind, at: Date.now() };
}

export function peekRecentInputMotion(maxAgeMs = 180): ZosMotionKind | null {
  if (!recentInputMotion) return null;
  return Date.now() - recentInputMotion.at <= maxAgeMs ? recentInputMotion.kind : null;
}

export function consumeRecentInputMotion(maxAgeMs = 160): ZosMotionKind | null {
  if (!recentInputMotion) return null;
  const age = Date.now() - recentInputMotion.at;
  const kind = recentInputMotion.kind;
  recentInputMotion = null;
  return age <= maxAgeMs ? kind : null;
}

export function setNextBackMotion(kind: ZosMotionKind): void {
  pendingBackMotion = kind;
}

export function getRouteRenderCount(): number {
  return routeRenderCount;
}

export function notifyInPlaceScreenMutation(): void {
  inPlaceMutationCount += 1;
}

export function getScreenActivityCount(): number {
  return routeRenderCount + inPlaceMutationCount;
}

export function setCapturingPageUrl(url: string | null): void {
  capturingPageUrl = url ? normalizeRouteUrl(url) : null;
}

export function registerZeppApp(config: ZeppAppConfig): void {
  appInstance = config;
}

export function registerZeppPage(config: ZeppPageConfig): void {
  if (capturingPageUrl) {
    pageRegistry.set(capturingPageUrl, config);
  }
}

export function registerZeppPageAt(url: string, config: ZeppPageConfig): void {
  pageRegistry.set(normalizeRouteUrl(url), config);
}

export function getZeppApp(): ZeppAppConfig | null {
  return appInstance;
}

export function onRouteChange(listener: RouteListener): () => void {
  routeListeners.add(listener);
  listener(historyStack);
  return () => routeListeners.delete(listener);
}

function notifyRouteListeners(): void {
  const snapshot = historyStack.slice();
  for (const listener of routeListeners) {
    listener(snapshot);
  }
}

function destroyActivePage(): void {
  if (activePageInstance) {
    try {
      activePageInstance.onDestroy?.();
    } catch (err) {
      console.warn('[ZeppOS] Page onDestroy error:', err);
    }
    activePageInstance = null;
  }
  resetInteractionHook?.();
  clearScreenHook?.();
}

function mountTopPage(): void {
  const top = historyStack[historyStack.length - 1];
  if (!top) return;

  const template = pageRegistry.get(top.url);
  if (!template) {
    console.error(`[ZeppOS] Unregistered page route: ${top.url}`);
    return;
  }

  const instance: ZeppPageConfig = {};
  for (const [key, value] of Object.entries(template)) {
    if (key === 'state' && value && typeof value === 'object') {
      instance.state = clonePageState(value as Record<string, unknown>);
    } else {
      instance[key] = value;
    }
  }
  if (!instance.state) {
    instance.state = {};
  }

  routeRenderCount += 1;
  activePageInstance = instance;
  instance.onInit?.(top.params);
  instance.build?.();
  postBuildHook?.();
  notifyRouteListeners();
}

export function launchDefaultPage(url = defaultRootUrl, params?: string): void {
  recentInputMotion = null;
  pendingBackMotion = null;
  const targetUrl = normalizeRouteUrl(url);
  defaultRootUrl = targetUrl;
  const hasExisting = historyStack.length > 0;
  const currentTop = historyStack[historyStack.length - 1];
  const kind: ZosMotionKind =
    !hasExisting ? 'none' : currentTop && currentTop.url !== targetUrl ? 'pop' : 'none';
  transitionHintHook?.(kind);
  destroyActivePage();
  historyStack = [{ url: targetUrl, params }];
  mountTopPage();
}

export function push(opts: RouteNavOptions | string): void {
  const animate = typeof opts === 'string' ? true : opts.anim !== false;
  const explicitMotion = typeof opts === 'object' ? opts.motion : undefined;
  const normalized =
    typeof opts === 'string'
      ? { url: normalizeRouteUrl(opts), params: undefined }
      : {
          url: normalizeRouteUrl(opts.url),
          params: opts.params !== undefined ? String(opts.params) : undefined,
        };

  consumeRecentInputMotion(0);
  const motion: ZosMotionKind = explicitMotion || (animate ? 'push' : 'none');
  transitionHintHook?.(motion);
  destroyActivePage();
  historyStack.push(normalized);
  mountTopPage();
}

export function replace(opts: RouteNavOptions | string): void {
  const explicitMotion = typeof opts === 'object' ? opts.motion : undefined;
  const normalized =
    typeof opts === 'string'
      ? { url: normalizeRouteUrl(opts), params: undefined }
      : {
          url: normalizeRouteUrl(opts.url),
          params: opts.params !== undefined ? String(opts.params) : undefined,
        };

  const prevTop = historyStack[historyStack.length - 1];
  const sameUrl = Boolean(prevTop && prevTop.url === normalized.url);
  const inferredInput = consumeRecentInputMotion(160);
  const motion: ZosMotionKind =
    explicitMotion || inferredInput || (sameUrl ? 'silent' : 'replace');

  transitionHintHook?.(motion);
  destroyActivePage();
  if (historyStack.length === 0) {
    historyStack.push(normalized);
  } else {
    historyStack[historyStack.length - 1] = normalized;
  }
  mountTopPage();
}

export function back(opts?: { motion?: ZosMotionKind }): void {
  const customMotion = opts?.motion || pendingBackMotion;
  pendingBackMotion = null;
  consumeRecentInputMotion(0);

  if (historyStack.length > 1) {
    transitionHintHook?.(customMotion || 'pop');
    destroyActivePage();
    historyStack.pop();
    mountTopPage();
    return;
  }
  const current = historyStack[0];
  if (current && current.url !== defaultRootUrl) {
    replace({ url: defaultRootUrl, motion: customMotion || 'pop' });
  }
}

export function getRouteStack(): readonly RouteEntry[] {
  return historyStack;
}

export function rebuildCurrentPage(): void {
  if (historyStack.length === 0) return;
  transitionHintHook?.('silent');
  destroyActivePage();
  mountTopPage();
}

export function resetRouterForTests(): void {
  transitionHintHook?.('none');
  destroyActivePage();
  historyStack = [];
  defaultRootUrl = 'page/home';
  inPlaceMutationCount = 0;
  recentInputMotion = null;
  pendingBackMotion = null;
  pageRegistry.clear();
}
