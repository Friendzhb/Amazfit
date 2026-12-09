export interface WatchTargetSpec {
  id: 'trex3' | 'trex3-pro' | 'balance' | 'gtr4' | 'cheetahpro' | 'active2';
  label: string;
  resolution: number;
  designWidth: number;
  hasCrown: boolean;
  hasPhysicalKeys: boolean;
}

export const WATCH_TARGETS: Record<WatchTargetSpec['id'], WatchTargetSpec> = {
  trex3: {
    id: 'trex3',
    label: 'Amazfit T-Rex 3',
    resolution: 480,
    designWidth: 480,
    hasCrown: false,
    hasPhysicalKeys: true,
  },
  'trex3-pro': {
    id: 'trex3-pro',
    label: 'Amazfit T-Rex 3 Pro',
    resolution: 480,
    designWidth: 480,
    hasCrown: false,
    hasPhysicalKeys: true,
  },
  balance: {
    id: 'balance',
    label: 'Amazfit Balance',
    resolution: 480,
    designWidth: 480,
    hasCrown: true,
    hasPhysicalKeys: false,
  },
  gtr4: {
    id: 'gtr4',
    label: 'Amazfit GTR 4',
    resolution: 466,
    designWidth: 466,
    hasCrown: true,
    hasPhysicalKeys: false,
  },
  cheetahpro: {
    id: 'cheetahpro',
    label: 'Amazfit Cheetah Pro',
    resolution: 480,
    designWidth: 480,
    hasCrown: true,
    hasPhysicalKeys: true,
  },
  active2: {
    id: 'active2',
    label: 'Amazfit Active 2',
    resolution: 466,
    designWidth: 466,
    hasCrown: false,
    hasPhysicalKeys: false,
  },
};

let activeTarget: WatchTargetSpec['id'] = 'trex3';

export function getActiveTarget(): WatchTargetSpec {
  return WATCH_TARGETS[activeTarget];
}

export function setActiveTarget(id: WatchTargetSpec['id']): void {
  if (WATCH_TARGETS[id]) {
    activeTarget = id;
  }
}

/**
 * Zepp OS px() scales design coordinates into logical viewport coordinates.
 * Our simulator canvas uses the 480x480 logical coordinate space matching the app's layout math.
 */
export function px(value: number): number {
  return Math.round(Number(value) || 0);
}
