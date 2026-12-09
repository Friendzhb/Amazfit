export function buildTrexBezelSvg(): string {
  const ticks: string[] = [];
  for (let i = 0; i < 60; i++) {
    const isMajor = i % 5 === 0;
    const deg = i * 6 - 90;
    const rad = (deg * Math.PI) / 180;
    const rInner = 243.5;
    const rOuter = isMajor ? 250 : 247;
    const x1 = (268 + rInner * Math.cos(rad)).toFixed(1);
    const y1 = (268 + rInner * Math.sin(rad)).toFixed(1);
    const x2 = (268 + rOuter * Math.cos(rad)).toFixed(1);
    const y2 = (268 + rOuter * Math.sin(rad)).toFixed(1);
    const stroke = i === 0 ? '#f59e0b' : isMajor ? '#64748b' : '#283344';
    const width = isMajor ? '1.8' : '1';
    ticks.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" />`
    );
  }

  const screwCoords: Array<[number, number]> = [
    [86, 86],
    [450, 86],
    [450, 450],
    [86, 450],
  ];
  const screws = screwCoords
    .map(
      ([cx, cy]) => `
      <g>
        <circle cx="${cx}" cy="${cy}" r="7.5" fill="#0b0f17" stroke="#334155" stroke-width="1.2" />
        <circle cx="${cx}" cy="${cy}" r="4.6" fill="#1e293b" stroke="#475569" stroke-width="0.9" />
        <line x1="${cx - 2.6}" y1="${cy}" x2="${cx + 2.6}" y2="${cy}" stroke="#090d14" stroke-width="1.4" stroke-linecap="round" />
        <line x1="${cx}" y1="${cy - 2.6}" x2="${cx}" y2="${cy + 2.6}" stroke="#090d14" stroke-width="1.4" stroke-linecap="round" />
      </g>
    `
    )
    .join('');

  return `
    <svg viewBox="0 0 536 536" class="absolute inset-0 w-full h-full pointer-events-none select-none z-0" aria-hidden="true">
      <defs>
        <linearGradient id="trex-titanium-body" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#2e3b4e" />
          <stop offset="45%" stop-color="#1a2230" />
          <stop offset="100%" stop-color="#0f151f" />
        </linearGradient>
        <linearGradient id="trex-inner-lip" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0b0f17" />
          <stop offset="100%" stop-color="#17202e" />
        </linearGradient>
      </defs>

      <polygon points="176,0 360,0 382,18 154,18" fill="#101620" stroke="#263244" stroke-width="1" />
      <polygon points="154,518 382,518 360,536 176,536" fill="#0d121b" stroke="#222d3d" stroke-width="1" />

      <polygon
        points="148,6 388,6 530,148 530,388 388,530 148,530 6,388 6,148"
        fill="url(#trex-titanium-body)"
        stroke="#475569"
        stroke-width="1.6"
        stroke-linejoin="round"
      />

      <polygon
        points="154,15 382,15 521,154 521,382 382,521 154,521 15,382 15,154"
        fill="none"
        stroke="#334155"
        stroke-width="1"
        stroke-opacity="0.7"
      />

      ${screws}

      <path
        d="M 454 114 L 494 154 L 494 188"
        fill="none"
        stroke="#f59e0b"
        stroke-width="3"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.88"
      />

      <circle cx="268" cy="268" r="253" fill="url(#trex-inner-lip)" stroke="#334155" stroke-width="1.4" />
      <circle cx="268" cy="268" r="241.5" fill="#080b11" stroke="#1e293b" stroke-width="1" />

      ${ticks.join('')}

      <polygon points="268,22 263,13 273,13" fill="#f59e0b" />

      <text x="27" y="182" fill="#94a3b8" font-size="9.5" font-family="JetBrains Mono, monospace" font-weight="600" letter-spacing="1.2" transform="rotate(-90 27 182)">UP</text>
      <text x="27" y="378" fill="#94a3b8" font-size="9.5" font-family="JetBrains Mono, monospace" font-weight="600" letter-spacing="1.2" transform="rotate(-90 27 378)">DOWN</text>
      <text x="509" y="166" fill="#f59e0b" font-size="9.5" font-family="JetBrains Mono, monospace" font-weight="600" letter-spacing="1.2" transform="rotate(90 509 166)">SEL</text>
      <text x="509" y="352" fill="#94a3b8" font-size="9.5" font-family="JetBrains Mono, monospace" font-weight="600" letter-spacing="1.2" transform="rotate(90 509 352)">BACK</text>
    </svg>
  `;
}

export function renderWatchDockSectionHtml(): string {
  return `
    <section aria-label="Amazfit T-Rex 3 实时手表模拟器" class="bg-[#0d121b] border border-slate-800/85 rounded-xl p-4 flex flex-col items-center">
      <div class="w-full flex items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
        <div class="text-xs text-slate-400 font-mono tabular-nums truncate" id="watch-route-readout">
          T-Rex 3 · 480×480 · page/home
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <label for="target-device-select" class="sr-only">切换目标表型</label>
          <select
            id="target-device-select"
            class="bg-[#080b11] border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-amber-400 cursor-pointer"
          >
            <option value="trex3">T-Rex 3 (480×480 物理四键)</option>
            <option value="trex3-pro">T-Rex 3 Pro (480×480)</option>
            <option value="balance">Balance (480×480 表冠)</option>
            <option value="gtr4">GTR 4 (466×466 表冠)</option>
          </select>
        </div>
      </div>

      <div class="w-full pt-2.5 pb-1 flex items-center justify-between gap-2">
        <span class="text-[11px] text-slate-400 whitespace-nowrap shrink-0">腕端画面直达</span>
        <div class="flex items-center gap-1 p-0.5 bg-[#080b11] border border-slate-800/80 rounded-lg overflow-x-auto studio-scroll">
          <button type="button" data-watch-jump="home" class="watch-jump-btn px-2.5 py-1 rounded-md text-xs font-medium text-slate-200 bg-slate-800/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            表盘播报
          </button>
          <button type="button" data-watch-jump="session" class="watch-jump-btn px-2.5 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            AI 阅读舱
          </button>
          <button type="button" data-watch-jump="approval" class="watch-jump-btn px-2.5 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            高危审批
          </button>
          <button type="button" data-watch-jump="prompt" class="watch-jump-btn px-2.5 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
            拼音发指令
          </button>
        </div>
      </div>

      <div class="trex-stage-viewport py-2">
        <div class="trex-stage-assembly relative flex items-center justify-center shrink-0">
          <div class="flex flex-col gap-28 -mr-1.5 z-20">
            <button
              type="button"
              id="hw-btn-up"
              aria-label="手表左侧物理键 UP"
              class="hw-side-btn hw-side-btn-left w-7 h-16 rounded-l-md bg-slate-800 hover:bg-slate-700 active:bg-amber-400 active:text-slate-950 border border-slate-600/80 text-[10px] font-mono font-semibold text-slate-200 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              UP
            </button>
            <button
              type="button"
              id="hw-btn-down"
              aria-label="手表左侧物理键 DOWN"
              class="hw-side-btn hw-side-btn-left w-7 h-16 rounded-l-md bg-slate-800 hover:bg-slate-700 active:bg-amber-400 active:text-slate-950 border border-slate-600/80 text-[10px] font-mono font-semibold text-slate-200 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              DN
            </button>
          </div>

          <div id="watch-casing" class="trex-octagon-stage relative flex items-center justify-center shrink-0">
            ${buildTrexBezelSvg()}
            <div class="zos-screen-viewport z-10" id="zos-screen" data-testid="zos-watch-screen"></div>
          </div>

          <div class="flex flex-col gap-28 -ml-1.5 z-20">
            <button
              type="button"
              id="hw-btn-home"
              aria-label="手表右侧物理键主页"
              class="hw-side-btn hw-side-btn-right w-7 h-16 rounded-r-md bg-slate-800 hover:bg-slate-700 active:bg-amber-400 active:text-slate-950 border border-amber-500/70 text-[10px] font-mono font-semibold text-amber-300 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              HM
            </button>
            <button
              type="button"
              id="hw-btn-back"
              aria-label="手表右侧物理键 BACK"
              class="hw-side-btn hw-side-btn-right w-7 h-16 rounded-r-md bg-slate-800 hover:bg-slate-700 active:bg-amber-400 active:text-slate-950 border border-slate-600/80 text-[10px] font-mono font-semibold text-slate-200 flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              BK
            </button>
          </div>
        </div>
      </div>

      <div id="relay-topology-bar" class="relay-hop-track mt-1 w-full pt-3 border-t border-slate-800/80">
        <div class="relay-hop-beam" aria-hidden="true"></div>
        <div class="flex items-center justify-between gap-1.5 text-xs font-mono tabular-nums text-slate-300">
          <span class="whitespace-nowrap">电脑端</span>
          <span class="text-slate-600">⇄</span>
          <span class="inline-flex items-center gap-1.5 min-w-0">
            <span id="topology-relay-spinner" class="inline-flex items-center"></span>
            <span id="topology-relay-label" class="text-sky-300 font-semibold truncate">云中继 (:8787 · Δrev#1)</span>
          </span>
          <span class="text-slate-600">⇄</span>
          <span class="text-emerald-300 whitespace-nowrap">手机蓝牙分片</span>
          <span class="text-slate-600">⇄</span>
          <span class="text-amber-300 whitespace-nowrap">T-Rex 3</span>
        </div>
        <div class="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span id="topology-ble-readout" class="font-mono tabular-nums text-slate-400">蓝牙链路：180B MTU 分片 · 免开热点 · 累计 0 帧</span>
          <span id="watch-haptic-readout" class="font-mono tabular-nums text-slate-400">马达状态：静默</span>
        </div>
      </div>
    </section>
  `;
}
