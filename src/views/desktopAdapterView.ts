import desktopAgentCode from '../../desktop-agent/agent.mjs?raw';
import cliPushCode from '../../desktop-agent/cli-push.mjs?raw';
import streamParserCode from '../../desktop-agent/streamParser.mjs?raw';
import monitorCode from '../../desktop-agent/monitor.mjs?raw';
import desktopEnvCode from '../../desktop-agent/.env.example?raw';
import desktopReadme from '../../desktop-agent/README.md?raw';
import startShCode from '../../desktop-agent/start-macos-linux.sh?raw';
import startCmdCode from '../../desktop-agent/start-windows.cmd?raw';
import appSideCode from '../../app-side/index.js?raw';
import appSettingCode from '../../setting/index.js?raw';
import { downloadTextArtifact, escapeHtml } from '../workbench/domHelpers';

interface DesktopArtifactFile {
  key: string;
  label: string;
  path: string;
  downloadName: string;
  code: string;
}

const DESKTOP_FILES: DesktopArtifactFile[] = [
  {
    key: 'agent',
    label: 'agent.mjs',
    path: 'desktop-agent/agent.mjs',
    downloadName: 'agent.mjs',
    code: desktopAgentCode,
  },
  {
    key: 'clipush',
    label: 'cli-push.mjs',
    path: 'desktop-agent/cli-push.mjs',
    downloadName: 'cli-push.mjs',
    code: cliPushCode,
  },
  {
    key: 'parser',
    label: 'streamParser.mjs',
    path: 'desktop-agent/streamParser.mjs',
    downloadName: 'streamParser.mjs',
    code: streamParserCode,
  },
  {
    key: 'monitor',
    label: 'monitor.mjs',
    path: 'desktop-agent/monitor.mjs',
    downloadName: 'monitor.mjs',
    code: monitorCode,
  },
  {
    key: 'env',
    label: '.env.example',
    path: 'desktop-agent/.env.example',
    downloadName: '.env.example',
    code: desktopEnvCode,
  },
  {
    key: 'setup',
    label: 'README.md',
    path: 'desktop-agent/README.md',
    downloadName: 'README.md',
    code: desktopReadme,
  },
  {
    key: 'macos',
    label: 'start-macos-linux.sh',
    path: 'desktop-agent/start-macos-linux.sh',
    downloadName: 'start-macos-linux.sh',
    code: startShCode,
  },
  {
    key: 'windows',
    label: 'start-windows.cmd',
    path: 'desktop-agent/start-windows.cmd',
    downloadName: 'start-windows.cmd',
    code: startCmdCode,
  },
  {
    key: 'appside',
    label: 'app-side/index.js',
    path: 'app-side/index.js',
    downloadName: 'app-side-index.js',
    code: appSideCode,
  },
  {
    key: 'appsetting',
    label: 'setting/index.js',
    path: 'setting/index.js',
    downloadName: 'setting-index.js',
    code: appSettingCode,
  },
];

let activeDesktopKey = 'agent';
let copyFeedback = '';

export function renderDesktopAdapterView(rightPanelEl: HTMLElement): void {
  const currentFile =
    DESKTOP_FILES.find((f) => f.key === activeDesktopKey) || DESKTOP_FILES[0];

  rightPanelEl.innerHTML = `
    <div class="panel-enter bg-[#0d121b] border border-slate-800/85 rounded-xl p-5 flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-xl font-bold text-slate-100">桌面监控代理</h1>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">
            在 macOS、Windows 或 Linux 上采集 Codex 终端、Claude Code 和 Antigravity 桌面客户端的会话进度。桌面代理负责把项目 Hooks 入队的事件发布到中继。
          </p>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            id="copy-desktop-file-btn"
            class="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            ${copyFeedback || `复制 ${currentFile.label}`}
          </button>
          <button
            type="button"
            id="download-desktop-file-btn"
            class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            下载 ${currentFile.label}
          </button>
        </div>
      </div>

      <div class="divide-y divide-slate-800/80 border-y border-slate-800/80 text-xs">
        <div class="py-3">
          <div class="font-semibold text-slate-200">启动桌面监控代理</div>
          <pre class="mt-1.5 bg-[#070a10] rounded-lg p-3 font-mono text-amber-300 overflow-x-auto studio-scroll">cd desktop-agent && cp .env.example .env
# 填写 RELAY_URL 和 RELAY_PUBLISH_TOKEN
node agent.mjs</pre>
        </div>
        <div class="py-3">
          <div class="font-semibold text-slate-200">配置三个客户端的项目 Hooks</div>
          <p class="mt-1.5 text-slate-300">README.md 提供 Codex 终端、Claude Code 和 Antigravity 桌面客户端的配置示例。</p>
        </div>
      </div>

      <div>
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="text-xs font-semibold text-slate-300 font-mono">${escapeHtml(currentFile.path)}</span>
          <div class="flex items-center gap-1 p-0.5 bg-[#080b11] border border-slate-800/80 rounded-lg overflow-x-auto studio-scroll">
            ${DESKTOP_FILES.map(
              (f) => `
              <button
                type="button"
                data-desktop-file="${escapeHtml(f.key)}"
                class="desktop-file-tab px-2.5 py-1 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  f.key === currentFile.key
                    ? 'bg-slate-800 text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }"
              >
                ${escapeHtml(f.label)}
              </button>
            `
            ).join('')}
          </div>
        </div>
        <pre class="bg-[#070a10] rounded-lg p-4 text-xs font-mono text-slate-200 overflow-x-auto max-h-80 overflow-y-auto studio-scroll">${escapeHtml(
          currentFile.code
        )}</pre>
      </div>
    </div>
  `;

  rightPanelEl.querySelectorAll<HTMLButtonElement>('.desktop-file-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.desktopFile;
      if (next && next !== activeDesktopKey) {
        activeDesktopKey = next;
        copyFeedback = '';
        renderDesktopAdapterView(rightPanelEl);
      }
    });
  });

  document.getElementById('copy-desktop-file-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentFile.code);
      copyFeedback = '已复制到剪贴板';
      renderDesktopAdapterView(rightPanelEl);
      setTimeout(() => {
        copyFeedback = '';
      }, 2000);
    } catch {
      copyFeedback = '请手动全选复制';
      renderDesktopAdapterView(rightPanelEl);
    }
  });

  document.getElementById('download-desktop-file-btn')?.addEventListener('click', () => {
    downloadTextArtifact(currentFile.downloadName, currentFile.code);
  });
}
