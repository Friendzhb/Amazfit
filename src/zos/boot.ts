import { restoreAlarmsOnBoot } from './alarm';
import {
  getZeppApp,
  launchDefaultPage,
  push as zosPush,
  registerZeppApp,
  registerZeppPage,
  setCapturingPageUrl,
  type ZeppAppConfig,
  type ZeppPageConfig,
} from './router';
import { emitSimulatorHaptic } from './sensor';
import {
  createStudioWatchMonitor,
  type StudioWatchMonitor,
} from '../workbench/watchMonitorBridge';
import { keepAwake } from '../../utils/display.js';
import { bridge } from '../../utils/bridge.js';

declare global {
  function App(config: ZeppAppConfig): void;
  function Page(config: ZeppPageConfig): void;
  function getApp(): ZeppAppConfig | null;
}

let globalsInstalled = false;
let modulesLoaded = false;
let studioMonitorInstance: StudioWatchMonitor | null = null;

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
  ['page/monitor-home', () => import('../../page/monitor-home.js')],
  ['page/monitor-project', () => import('../../page/monitor-project.js')],
  ['page/session', () => import('../../page/session.js')],
  ['page/monitor-settings', () => import('../../page/monitor-settings.js')],
  ['page/approval', () => import('../../page/approval.js')],
  ['page/prompt', () => import('../../page/prompt.js')],
  ['page/macros', () => import('../../page/macros.js')],
  ['page/logs', () => import('../../page/logs.js')],
  ['page/lan-config', () => import('../../page/lan-config.js')],
  ['page/settings', () => import('../../page/settings.js')],
  ['page/stats', () => import('../../page/stats.js')],
  ['page/about', () => import('../../page/about.js')],
  ['page/home', () => import('../../page/home.js')],
];

export async function bootZeppApplication(): Promise<void> {
  installZeppGlobals();

  if (!studioMonitorInstance) {
    studioMonitorInstance = createStudioWatchMonitor();
  }

  if (!modulesLoaded) {
    registerZeppApp({
      globalData: {
        theme: 'dark',
        monitor: studioMonitorInstance,
        createMonitor: () => studioMonitorInstance,
      },
      onCreate() {
        keepAwake();
        bridge.initBle((evt: { type?: string; session?: { id?: string } } | null) => {
          if (!evt) return;
          if (evt.type === 'PUSH_APPROVAL' && evt.session?.id) {
            const targetId = evt.session.id;
            setTimeout(() => {
              zosPush({
                url: 'page/approval',
                params: JSON.stringify({ id: targetId }),
                anim: true,
              });
            }, 0);
          } else if (evt.type === 'PUSH_NARRATION') {
            const gw = bridge.getGateway() as { autoVibrate?: boolean } | null;
            if (!gw || gw.autoVibrate !== false) {
              emitSimulatorHaptic({ kind: 'tick', durationMs: 22 });
            }
          }
        });
      },
      onDestroy() {
        studioMonitorInstance?.close();
      },
    });

    for (const [route, loader] of PAGE_LOADERS) {
      setCapturingPageUrl(route);
      await loader();
    }
    setCapturingPageUrl(null);
    modulesLoaded = true;
  }

  restoreAlarmsOnBoot();
  getZeppApp()?.onCreate?.(undefined);
  launchDefaultPage('page/monitor-home');
}
