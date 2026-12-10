import {
  TREX3_VIEWPORT_SPEC,
  computeRegularOctagonPoints,
  formatPolygonPoints,
  resolveWatchScreenAperture,
} from './watchViewportGeometry';

export function buildTrexBezelSvg(): string {
  const c = TREX3_VIEWPORT_SPEC.casingCenterPx;
  const outerOct = formatPolygonPoints(
    computeRegularOctagonPoints(c, TREX3_VIEWPORT_SPEC.octagonOuterApothemPx)
  );
  const innerOct = formatPolygonPoints(
    computeRegularOctagonPoints(c, TREX3_VIEWPORT_SPEC.octagonInnerApothemPx)
  );
  const defaultAperture = resolveWatchScreenAperture(480);

  const ticks: string[] = [];
  for (let i = 0; i < 60; i++) {
    const isCardinal = i % 15 === 0;
    const isMajor = i % 5 === 0;
    const deg = i * 6 - 90;
    const rad = (deg * Math.PI) / 180;
    const rInner = isMajor ? 243.2 : 244.8;
    const rOuter = isCardinal ? 253.2 : isMajor ? 251.8 : 249.4;
    const x1 = (c + rInner * Math.cos(rad)).toFixed(1);
    const y1 = (c + rInner * Math.sin(rad)).toFixed(1);
    const x2 = (c + rOuter * Math.cos(rad)).toFixed(1);
    const y2 = (c + rOuter * Math.sin(rad)).toFixed(1);
    const stroke =
      i === 0 ? '#f59e0b' : isCardinal ? '#e4e4e7' : isMajor ? '#71717a' : '#2e3038';
    const width = isCardinal ? '2.1' : isMajor ? '1.55' : '0.95';
    ticks.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" />`
    );
  }

  const screwAnglesDeg = [-135, -45, 45, 135];
  const screws = screwAnglesDeg
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const cx = Number((c + TREX3_VIEWPORT_SPEC.screwOrbitRadiusPx * Math.cos(rad)).toFixed(1));
      const cy = Number((c + TREX3_VIEWPORT_SPEC.screwOrbitRadiusPx * Math.sin(rad)).toFixed(1));
      return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="${TREX3_VIEWPORT_SPEC.screwOuterRadiusPx}" fill="#0c0d10" stroke="#42454f" stroke-width="1.2" />
        <circle cx="${cx}" cy="${cy}" r="4.7" fill="#272930" stroke="#71717a" stroke-width="0.85" />
        <line x1="${(cx - 2.6).toFixed(1)}" y1="${cy}" x2="${(cx + 2.6).toFixed(1)}" y2="${cy}" stroke="#090a0d" stroke-width="1.4" stroke-linecap="round" />
        <line x1="${cx}" y1="${(cy - 2.6).toFixed(1)}" x2="${cx}" y2="${(cy + 2.6).toFixed(1)}" stroke="#090a0d" stroke-width="1.4" stroke-linecap="round" />
      </g>
    `;
    })
    .join('');

  const bezelLabels: Array<{ key: string; text: string; deg: number; rot: number; fill: string }> = [
    { key: 'up', text: 'UP', deg: -156, rot: -66, fill: '#a1a1aa' },
    { key: 'down', text: 'DOWN', deg: 156, rot: 66, fill: '#a1a1aa' },
    { key: 'sel', text: 'SEL', deg: -24, rot: 66, fill: '#f59e0b' },
    { key: 'back', text: 'BACK', deg: 24, rot: -66, fill: '#a1a1aa' },
  ];
  const engravedLabels = bezelLabels
    .map(({ key, text, deg, rot, fill }) => {
      const rad = (deg * Math.PI) / 180;
      const lx = (c + TREX3_VIEWPORT_SPEC.bezelLabelOrbitRadiusPx * Math.cos(rad)).toFixed(1);
      const ly = (c + TREX3_VIEWPORT_SPEC.bezelLabelOrbitRadiusPx * Math.sin(rad)).toFixed(1);
      return `<text data-bezel-mark="${key}" class="trex-bezel-mark" x="${lx}" y="${ly}" fill="${fill}" font-size="10.5" font-family="JetBrains Mono, monospace" font-weight="600" letter-spacing="1.4" text-anchor="middle" dominant-baseline="central" transform="rotate(${rot} ${lx} ${ly})">${text}</text>`;
    })
    .join('');

  return `
    <svg viewBox="0 0 612 612" class="trex-bezel-svg absolute inset-0 w-full h-full pointer-events-none select-none z-0" aria-hidden="true">
      <defs>
        <linearGradient id="trex-titanium-body" x1="10%" y1="0%" x2="90%" y2="100%">
          <stop offset="0%" stop-color="#555964" />
          <stop offset="32%" stop-color="#2c2f38" />
          <stop offset="72%" stop-color="#1a1c22" />
          <stop offset="100%" stop-color="#111216" />
        </linearGradient>
        <linearGradient id="trex-titanium-face" x1="16%" y1="4%" x2="84%" y2="96%">
          <stop offset="0%" stop-color="#3c404a" />
          <stop offset="46%" stop-color="#22242b" />
          <stop offset="100%" stop-color="#14161b" />
        </linearGradient>
        <linearGradient id="trex-titanium-rim-spec" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.34)" />
          <stop offset="45%" stop-color="rgba(255,255,255,0.08)" />
          <stop offset="100%" stop-color="rgba(255,255,255,0.04)" />
        </linearGradient>
        <linearGradient id="trex-inner-chamfer" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stop-color="#0b0c0f" />
          <stop offset="48%" stop-color="#2c303a" />
          <stop offset="100%" stop-color="#0e1014" />
        </linearGradient>
      </defs>

      <!-- Top & Bottom Integrated Natural Titanium Strap Lugs -->
      <polygon points="198,0 414,0 434,12 178,12" fill="#17191f" stroke="#373a44" stroke-width="1.1" />
      <line x1="214" y1="5.5" x2="398" y2="5.5" stroke="#2d3039" stroke-width="1.4" stroke-linecap="round" />
      <polygon points="178,600 434,600 414,612 198,612" fill="#111318" stroke="#282b33" stroke-width="1.1" />
      <line x1="214" y1="606.5" x2="398" y2="606.5" stroke="#22252d" stroke-width="1.4" stroke-linecap="round" />

      <!-- Outer Regular Octagonal Natural Titanium Case & Brushed Bezel Facet -->
      <polygon
        points="${outerOct}"
        fill="url(#trex-titanium-body)"
        stroke="url(#trex-titanium-rim-spec)"
        stroke-width="1.75"
        stroke-linejoin="round"
      />
      <polygon
        points="${innerOct}"
        fill="url(#trex-titanium-face)"
        stroke="rgba(255,255,255,0.11)"
        stroke-width="1.15"
        stroke-linejoin="round"
      />

      <!-- Signature Action/SEL Guard Titanium Accent Bridge -->
      <path
        d="M 538 118 L 591 171 L 591 224"
        fill="none"
        stroke="#f59e0b"
        stroke-width="3.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.9"
      />

      <!-- Precision Diamond-Cut Inner Titanium Chamfer Ring (r=256..264) & Pure Black AMOLED Sapphire Aperture -->
      <circle cx="${c}" cy="${c}" r="264" fill="#000000" stroke="rgba(255,255,255,0.16)" stroke-width="1.25" />
      <circle cx="${c}" cy="${c}" r="260" fill="none" stroke="url(#trex-inner-chamfer)" stroke-width="7.5" />
      <circle cx="${c}" cy="${c}" r="256" fill="#000000" stroke="#22242c" stroke-width="1" />
      <circle
        id="watch-glass-deadband"
        cx="${c}"
        cy="${c}"
        r="${defaultAperture.glassDeadbandMidRadiusPx}"
        fill="none"
        stroke="#000000"
        stroke-width="${defaultAperture.glassDeadbandStrokeWidthPx}"
      />
      <circle
        id="watch-active-rim"
        cx="${c}"
        cy="${c}"
        r="${defaultAperture.activeRadiusPx + 0.5}"
        fill="none"
        stroke="rgba(255,255,255,0.065)"
        stroke-width="1"
      />

      <!-- 60-Minute Recessed Chapter Ring & 12-o'clock Precision Index -->
      ${ticks.join('')}
      <polygon points="${c},49.5 ${c - 5.2},39.5 ${c + 5.2},39.5" fill="#f59e0b" />

      <!-- 4 Corner Machined Screws & Engraved Bezel Function Markings -->
      ${screws}
      ${engravedLabels}
    </svg>
  `;
}

export function renderWatchDockSectionHtml(): string {
  return `
    <section aria-label="Amazfit T-Rex 3 实时手表模拟器" class="apple-surface rounded-2xl p-4 sm:p-5 flex flex-col items-center lg:sticky lg:top-[68px]">
      <div class="w-full flex items-center justify-between gap-2.5 pb-2.5 border-b border-white/[0.07]">
        <div class="text-xs text-zinc-300 font-mono tabular-nums truncate" id="watch-route-readout">
          T-Rex 3 · 480×480 · page/monitor-home
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <label for="target-device-select" class="sr-only">切换目标表型</label>
          <select
            id="target-device-select"
            class="apple-input rounded-lg px-2.5 py-1 text-xs text-zinc-200 transition-colors focus:outline-none cursor-pointer"
          >
            <option value="trex3">T-Rex 3 · 物理四键</option>
            <option value="trex3-pro">T-Rex 3 Pro · 钛金版</option>
            <option value="balance">Balance · 数码表冠</option>
            <option value="gtr4">GTR 4 · 466×466</option>
          </select>
        </div>
      </div>

      <div class="w-full pt-2.5 pb-1">
        <div role="group" aria-label="腕端页面快捷切换" class="apple-seg-track w-full grid grid-cols-4 items-center gap-1 p-1 rounded-[11px]">
          <button type="button" data-watch-jump="home" data-label="项目目录" aria-pressed="true" class="watch-jump-btn relative overflow-hidden ui-press w-full px-2 py-1.5 rounded-[8px] text-xs font-semibold text-white text-center whitespace-nowrap cursor-pointer">
            <span data-flip-group="watch-jump" class="ui-seg-active-pill apple-seg-platter"></span>
            <span class="relative z-10">项目目录</span>
          </button>
          <button type="button" data-watch-jump="session" data-label="进度播报" aria-pressed="false" class="watch-jump-btn relative overflow-hidden ui-press w-full px-2 py-1.5 rounded-[8px] text-xs font-medium text-zinc-400 hover:text-zinc-100 text-center whitespace-nowrap cursor-pointer">
            <span class="relative z-10">进度播报</span>
          </button>
          <button type="button" data-watch-jump="approval" data-label="高危审批" aria-pressed="false" class="watch-jump-btn relative overflow-hidden ui-press w-full px-2 py-1.5 rounded-[8px] text-xs font-medium text-zinc-400 hover:text-zinc-100 text-center whitespace-nowrap cursor-pointer">
            <span class="relative z-10">高危审批</span>
          </button>
          <button type="button" data-watch-jump="settings" data-label="连接设置" aria-pressed="false" class="watch-jump-btn relative overflow-hidden ui-press w-full px-2 py-1.5 rounded-[8px] text-xs font-medium text-zinc-400 hover:text-zinc-100 text-center whitespace-nowrap cursor-pointer">
            <span class="relative z-10">连接设置</span>
          </button>
        </div>
      </div>

      <div id="watch-stage-viewport" data-testid="watch-stage-viewport" class="trex-stage-viewport my-1">
        <div class="watch-studio-spotlight" aria-hidden="true"></div>
        <div id="watch-stage-assembly" class="trex-stage-assembly">
          <div class="flex flex-col gap-[148px] -mr-3 z-20">
            <button
              type="button"
              id="hw-btn-up"
              aria-label="手表左侧物理键 UP"
              class="hw-side-btn hw-side-btn-left w-7 h-16 rounded-l-lg bg-[#23252c] hover:bg-[#2d3039] active:bg-amber-400 active:text-zinc-950 border border-white/15 text-[10px] font-mono font-semibold text-zinc-200 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              UP
            </button>
            <button
              type="button"
              id="hw-btn-down"
              aria-label="手表左侧物理键 DOWN"
              class="hw-side-btn hw-side-btn-left w-7 h-16 rounded-l-lg bg-[#23252c] hover:bg-[#2d3039] active:bg-amber-400 active:text-zinc-950 border border-white/15 text-[10px] font-mono font-semibold text-zinc-200 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              DN
            </button>
          </div>

          <div id="watch-casing" class="trex-octagon-stage relative flex items-center justify-center shrink-0">
            <div id="watch-haptic-halo" class="watch-haptic-halo" aria-hidden="true">
              <span class="watch-haptic-ring watch-haptic-ring-1"></span>
              <span class="watch-haptic-ring watch-haptic-ring-2"></span>
            </div>
            ${buildTrexBezelSvg()}
            <div class="zos-screen-viewport z-10" id="zos-screen" data-testid="zos-watch-screen"></div>
          </div>

          <div class="flex flex-col gap-[148px] -ml-3 z-20">
            <button
              type="button"
              id="hw-btn-home"
              aria-label="手表右侧物理键主页"
              class="hw-side-btn hw-side-btn-right w-7 h-16 rounded-r-lg bg-[#272420] hover:bg-[#332e26] active:bg-amber-400 active:text-zinc-950 border border-amber-400/55 text-[10px] font-mono font-semibold text-amber-300 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              HM
            </button>
            <button
              type="button"
              id="hw-btn-back"
              aria-label="手表右侧物理键 BACK"
              class="hw-side-btn hw-side-btn-right w-7 h-16 rounded-r-lg bg-[#23252c] hover:bg-[#2d3039] active:bg-amber-400 active:text-zinc-950 border border-white/15 text-[10px] font-mono font-semibold text-zinc-200 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              BK
            </button>
          </div>
        </div>
      </div>

      <div id="relay-topology-bar" class="relay-hop-track mt-1 w-full pt-3 border-t border-white/[0.07]">
        <div class="relay-hop-beam" aria-hidden="true"></div>
        <div class="flex items-center justify-between gap-1.5 text-xs font-mono tabular-nums text-zinc-300">
          <span data-hop-node="0" class="hop-node-item whitespace-nowrap">电脑端</span>
          <span class="text-zinc-600">⇄</span>
          <span data-hop-node="1" class="hop-node-item gap-1.5 min-w-0">
            <span id="topology-relay-spinner" class="inline-flex items-center"></span>
            <span id="topology-relay-label" class="text-sky-300 font-semibold truncate">云中继 :8787 · Δrev#1</span>
          </span>
          <span class="text-zinc-600">⇄</span>
          <span data-hop-node="2" class="hop-node-item text-emerald-300 whitespace-nowrap">手机蓝牙</span>
          <span class="text-zinc-600">⇄</span>
          <span id="topology-watch-label" data-hop-node="3" class="hop-node-item text-amber-300 whitespace-nowrap">T-Rex 3</span>
        </div>
        <div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span id="topology-ble-readout" class="font-mono tabular-nums text-zinc-400 truncate">180B MTU · 免热点 · 0帧 / 0B</span>
          <div class="flex items-center gap-2 shrink-0">
            <div id="watch-haptic-wave" class="haptic-wave haptic-wave-idle" aria-hidden="true">
              <span class="haptic-wave-bar"></span>
              <span class="haptic-wave-bar"></span>
              <span class="haptic-wave-bar"></span>
              <span class="haptic-wave-bar"></span>
              <span class="haptic-wave-bar"></span>
              <span class="haptic-wave-bar"></span>
              <span class="haptic-wave-bar"></span>
            </div>
            <span id="watch-haptic-readout" class="font-mono tabular-nums text-zinc-400 whitespace-nowrap">马达状态：静默</span>
            <button
              type="button"
              id="watch-haptic-demo-btn"
              aria-label="体验表盘震动反馈"
              class="apple-btn-secondary ui-press px-2.5 py-0.5 rounded-md text-[11px] font-medium text-zinc-200 hover:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              试振
            </button>
          </div>
        </div>
      </div>
    </section>
  `;
}

