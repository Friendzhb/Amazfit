export function renderWatchBuildView(
  rightPanelEl: HTMLElement,
  opts: { animateEntrance?: boolean; entranceClass?: string } = {}
): void {
  const outerAnimCls =
    opts.animateEntrance !== false ? `${opts.entranceClass || 'panel-enter'} ` : '';

  rightPanelEl.innerHTML = `
    <div class="${outerAnimCls}apple-surface rounded-2xl p-6 flex flex-col gap-5">
      <div>
        <h1 class="font-display text-xl font-bold text-zinc-100">T-Rex 3 真机编译与扫码安装</h1>
        <p class="text-sm text-zinc-400 mt-1 leading-relaxed">
          手机 Zepp App 通过 Wi-Fi 或移动网络读取中继状态，再通过低功耗蓝牙 180B 分片链路同步到华米圆形表盘，无需开启手机个人热点。
        </p>
      </div>

      <div class="divide-y divide-white/[0.07] border-y border-white/[0.07] text-sm">
        <div class="py-4">
          <h2 class="font-semibold text-zinc-100">01. 端到端进度同步链路</h2>
          <pre class="mt-2 apple-code-well rounded-xl p-3 text-xs font-mono text-sky-300 overflow-x-auto studio-scroll">客户端 Hooks → 桌面代理 → HTTPS 中继 → Zepp App → T-Rex 3</pre>
        </div>

        <div class="py-4">
          <div class="flex items-center justify-between gap-3">
            <h2 class="font-semibold text-zinc-100">02. 编译真机安装包 (.zab)</h2>
            <button
              type="button"
              data-copy-cmd="npm run build:zeus"
              class="build-copy-cmd-btn apple-btn-secondary ui-press px-3 py-1 rounded-lg text-xs font-semibold text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              复制命令
            </button>
          </div>
          <pre class="mt-2 apple-code-well rounded-xl p-3 text-xs font-mono text-amber-300 overflow-x-auto studio-scroll">npm run build:zeus</pre>
        </div>

        <div class="py-4">
          <div class="flex items-center justify-between gap-3">
            <h2 class="font-semibold text-zinc-100">03. 扫码预览与连接真机</h2>
            <button
              type="button"
              data-copy-cmd='npm run preview:zeus -- -t "Amazfit T-Rex 3"'
              class="build-copy-cmd-btn apple-btn-secondary ui-press px-3 py-1 rounded-lg text-xs font-semibold text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              复制命令
            </button>
          </div>
          <pre class="mt-2 apple-code-well rounded-xl p-3 text-xs font-mono text-emerald-300 overflow-x-auto studio-scroll">npm run preview:zeus -- -t "Amazfit T-Rex 3"</pre>
          <p class="text-xs text-zinc-400 mt-2 leading-relaxed">
            在手机 Zepp App 的 T-Rex 3 设备页打开「开发者模式 → 扫码」，扫描终端生成的二维码即可安装至手表；随后在伴生设置页填入中继地址与只读令牌。
          </p>
        </div>
      </div>
    </div>
  `;

  rightPanelEl.querySelectorAll<HTMLButtonElement>('.build-copy-cmd-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cmd = btn.dataset.copyCmd || '';
      if (!cmd) return;
      try {
        await navigator.clipboard.writeText(cmd);
        btn.textContent = '已复制';
      } catch {
        btn.textContent = '请手动复制';
      }
      setTimeout(() => {
        if (btn.isConnected) btn.textContent = '复制命令';
      }, 1600);
    });
  });
}
