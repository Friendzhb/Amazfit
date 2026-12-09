import { restoreAlarmsOnBoot } from './alarm';
import {
  getZeppApp,
  launchDefaultPage,
  registerZeppApp,
  registerZeppPage,
  setCapturingPageUrl,
  type ZeppAppConfig,
  type ZeppPageConfig,
} from './router';

declare global {
  function App(config: ZeppAppConfig): void;
  function Page(config: ZeppPageConfig): void;
  function getApp(): ZeppAppConfig | null;
}

let globalsInstalled = false;
let modulesLoaded = false;

export function installZeppGlobals(): void {
  if (globalsInstalled) return;
  globalsInstalled = true;
  const g = globalThis as unknown as Record<string, unknown>;
  g.App = (config: ZeppAppConfig) => {
    registerZeppApp(config);
  };
  g.Page = (config: ZeppPageConfig) => {
    registerZeppPage(config);
  };
  g.getApp = () => getZeppApp();
}

const PAGE_LOADERS: Array<[string, () => Promise<unknown>]> = [
  ['page/home', () => import('../../page/home.js')],
  ['page/session', () => import('../../page/session.js')],
  ['page/approval', () => import('../../page/approval.js')],
  ['page/prompt', () => import('../../page/prompt.js')],
  ['page/macros', () => import('../../page/macros.js')],
  ['page/logs', () => import('../../page/logs.js')],
  ['page/lan-config', () => import('../../page/lan-config.js')],
  ['page/settings', () => import('../../page/settings.js')],
  ['page/stats', () => import('../../page/stats.js')],
  ['page/about', () => import('../../page/about.js')],
];

export async function bootZeppApplication(): Promise<void> {
  installZeppGlobals();

  if (!modulesLoaded) {
    await import('../../app.js');
    for (const [route, loader] of PAGE_LOADERS) {
      setCapturingPageUrl(route);
      await loader();
    }
    setCapturingPageUrl(null);
    modulesLoaded = true;
  }

  restoreAlarmsOnBoot();
  getZeppApp()?.onCreate?.(undefined);
  launchDefaultPage('page/home');
}
