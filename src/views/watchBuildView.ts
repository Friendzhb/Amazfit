export function renderWatchBuildView(rightPanelEl: HTMLElement): void {
  rightPanelEl.innerHTML = `
    <div class="panel-enter bg-[#0d121b] border border-slate-800/85 rounded-xl p-6 flex flex-col gap-5">
      <div>
        <h1 class="font-display text-xl font-bold text-slate-100">T-Rex 3 真机安装</h1>
        <p class="text-sm text-slate-400 mt-1 leading-relaxed">
          手机 Zepp App 通过 Wi-Fi 或移动网络读取中继状态，再用蓝牙同步到 T-Rex 3。
        </p>
      </div>

      <div class="divide-y divide-slate-800 border-y border-slate-800 text-sm">
        <div class="py-3.5">
          <h2 class="font-semibold text-slate-100">进度同步链路</h2>
          <pre class="mt-2 bg-[#070a10] rounded-lg p-3 text-xs font-mono text-sky-300 overflow-x-auto studio-scroll">客户端 Hooks → 桌面代理 → HTTPS 中继 → Zepp App → T-Rex 3</pre>
        </div>

        <div class="py-3.5">
          <h2 class="font-semibold text-slate-100">编译安装包</h2>
          <pre class="mt-2 bg-[#070a10] rounded-lg p-3 text-xs font-mono text-amber-300">npm run build:zeus</pre>
        </div>

        <div class="py-3.5">
          <h2 class="font-semibold text-slate-100">扫码预览与连接</h2>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">
            运行 <code class="text-slate-200">npm run preview:zeus -- -t "Amazfit T-Rex 3"</code>。在 Zepp 的 T-Rex 3 设备页打开「开发者模式 → 扫码」，扫描终端显示的二维码。
          </p>
        </div>
      </div>
    </div>
  `;
}
