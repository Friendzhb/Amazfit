export function renderWatchBuildView(rightPanelEl: HTMLElement): void {
  rightPanelEl.innerHTML = `
    <div class="panel-enter bg-[#0d121b] border border-slate-800/85 rounded-xl p-6 flex flex-col gap-5">
      <div>
        <h1 class="font-display text-xl font-bold text-slate-100">华米 Amazfit T-Rex 3 免热点 4 跳蓝牙架构与真机安装</h1>
        <p class="text-sm text-slate-400 mt-1 leading-relaxed">
          T-Rex 3 机身 Wi-Fi 仅供固件升级与离线音乐同步，小程序<strong class="text-slate-200">全程无需开启手机个人热点</strong>。系统通过 180B 二进制蓝牙分片、云服务器 <code class="text-slate-200">relay-server</code> 增量长轮询与电脑端 <code class="text-slate-200">desktop-agent</code> 120ms 防抖直推，实现低功耗毫秒级推表。
        </p>
      </div>

      <div class="divide-y divide-slate-800 border-y border-slate-800 text-sm">
        <div class="py-3.5">
          <h2 class="font-semibold text-slate-100">01. 免热点 4 跳蓝牙与云端增量架构</h2>
          <pre class="mt-2 bg-[#070a10] rounded-lg p-3 text-xs font-mono text-sky-300 overflow-x-auto studio-scroll">T-Rex 3 (@zos/ble · 180B 二进制分片 + 断连离线发件箱 + seq 去重)
  ⇄ 手机 Zepp App 伴侣服务 (app-side/index.js · 分片无损重组 + sinceRev 增量长轮询 + 指数退避)
  ⇄ 云服务器中继 (relay-server/server.mjs · Δrev 环形缓冲 + compact=1 腕端瘦身 + 秒级命令唤醒)
  ⇄ 电脑端适配守护 (desktop-agent/agent.mjs · Codex / Claude / Antigravity + 127.0.0.1:8788 控制台)</pre>
        </div>

        <div class="py-3.5">
          <h2 class="font-semibold text-slate-100">02. 编译生成 6 款圆形表型真机 .zab 安装包</h2>
          <p class="text-xs text-slate-400 mt-1">在仓库根目录执行原生编译，自动把 10 个圆屏手表页面、<code class="text-slate-200">utils/bleCodec.js</code>、手机伴侣服务 <code class="text-slate-200">app-side/index.js</code> 与手机应用设置页 <code class="text-slate-200">setting/index.js</code> 一并打包至 <code class="text-slate-200">dist/</code>：</p>
          <pre class="mt-2 bg-[#070a10] rounded-lg p-3 text-xs font-mono text-amber-300">npm run build:zeus</pre>
        </div>

        <div class="py-3.5">
          <h2 class="font-semibold text-slate-100">03. 手机 Zepp App 扫码安装与连接配置</h2>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">
            开启手机 Zepp App 开发者模式，运行 <code class="text-slate-200">npx zeus preview</code> 扫码安装到 T-Rex 3；在手机 Zepp App 应用设置页（<code class="text-slate-200">setting/index.js</code>）填入你的云服务器地址、端口与 <code class="text-slate-200">RELAY_SECRET</code> 口令即可自动热重载并跨网收发播报与审批，全程保持日常蓝牙连接即可。
          </p>
        </div>
      </div>
    </div>
  `;
}
