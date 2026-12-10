import desktopAgentCode from '../../desktop-agent/agent.mjs?raw';
import cliPushCode from '../../desktop-agent/cli-push.mjs?raw';
import streamParserCode from '../../desktop-agent/streamParser.mjs?raw';
import monitorCode from '../../desktop-agent/monitor.mjs?raw';
import desktopReadme from '../../desktop-agent/README.md?raw';
import startShCode from '../../desktop-agent/start-macos-linux.sh?raw';
import startCmdCode from '../../desktop-agent/start-windows.cmd?raw';
import appSideCode from '../../app-side/index.js?raw';
import appSettingCode from '../../setting/index.js?raw';
import {
  animateSegmentedIndicatorFlip,
  captureSegmentedIndicatorSpan,
  downloadTextArtifact,
  escapeHtml,
} from '../workbench/domHelpers';
import { computeTabDirection, type TabMotionDirection } from '../workbench/motionState';

const desktopEnvCode = `# RingPilot 桌面监控代理环境变量配置模板
# 复制为 .env 后填写云中继地址与发布令牌
RELAY_URL=https://relay.example.com
RELAY_PUBLISH_TOKEN=
NODE_ID=workstation-main
MONITOR_COMMENTARY=true
`;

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

const DESKTOP_FILE_KEYS = DESKTOP_FILES.map((f) => f.key);

let activeDesktopKey = 'agent';
let copyFeedback = '';
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

export function renderDesktopAdapterView(
  rightPanelEl: HTMLElement,
  opts: {
    animateEntrance?: boolean;
    entranceClass?: string;
    codeTransitionDir?: TabMotionDirection;
  } = {}
): void {
  const currentFile =
    DESKTOP_FILES.find((f) => f.key === activeDesktopKey) || DESKTOP_FILES[0];
  const outerAnimCls =
    opts.animateEntrance !== false ? `${opts.entranceClass || 'panel-enter'} ` : '';
  const codeAnimCls =
    opts.codeTransitionDir === 'forward'
      ? 'code-enter-forward '
      : opts.codeTransitionDir === 'backward'
        ? 'code-enter-backward '
        : '';

  rightPanelEl.innerHTML = `
    <div class="${outerAnimCls}apple-surface rounded-2xl p-5 flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-xl font-bold text-zinc-100">桌面监控代理</h1>
          <p class="text-xs text-zinc-400 mt-1 leading-relaxed">
            在 macOS、Windows 或 Linux 上采集 Codex 终端、Claude Code 和 Antigravity 桌面客户端的会话进度。桌面代理负责把项目 Hooks 入队的事件发布到中继。
          </p>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            id="copy-desktop-file-btn"
            class="apple-btn-primary ui-press px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            ${copyFeedback || `复制 ${currentFile.label}`}
          </button>
          <button
            type="button"
            id="download-desktop-file-btn"
            class="apple-btn-secondary ui-press px-3.5 py-2 rounded-xl text-zinc-100 text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            下载 ${currentFile.label}
          </button>
        </div>
      </div>

      <div class="divide-y divide-white/[0.07] border-y border-white/[0.07] text-xs">
        <div class="py-3">
          <div class="font-semibold text-zinc-200">01. 启动桌面监控代理</div>
          <pre class="mt-1.5 apple-code-well rounded-xl p-3 font-mono text-amber-300 overflow-x-auto studio-scroll">cd desktop-agent && cp .env.example .env
# 填写 RELAY_URL 和 RELAY_PUBLISH_TOKEN
node agent.mjs</pre>
        </div>
        <div class="py-3">
          <div class="font-semibold text-zinc-200">02. 配置三个客户端的项目 Hooks</div>
          <p class="mt-1.5 text-zinc-300 leading-relaxed">README.md 提供 Codex 终端、Claude Code 和 Antigravity 桌面客户端的配置示例。</p>
        </div>
      </div>

      <div>
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="text-xs font-semibold text-zinc-300 font-mono">${escapeHtml(currentFile.path)}</span>
          <div role="tablist" aria-label="桌面监控代理文件" class="apple-seg-track flex items-center gap-1 p-1 rounded-[11px] overflow-x-auto studio-scroll">
            ${DESKTOP_FILES.map(
              (f) => `
              <button
                type="button"
                role="tab"
                aria-selected="${f.key === currentFile.key ? 'true' : 'false'}"
                data-desktop-file="${escapeHtml(f.key)}"
                class="desktop-file-tab relative overflow-hidden ui-press px-2.5 py-1 rounded-[8px] text-xs font-mono whitespace-nowrap shrink-0 cursor-pointer ${
                  f.key === currentFile.key
                    ? 'text-amber-300 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }"
              >
                ${
                  f.key === currentFile.key
                    ? '<span data-flip-group="desktop-file" class="ui-seg-active-pill apple-seg-platter"></span>'
                    : ''
                }
                <span class="relative z-10">${escapeHtml(f.label)}</span>
              </button>
            `
            ).join('')}
          </div>
        </div>
        <pre class="${codeAnimCls}apple-code-well rounded-xl p-4 text-xs font-mono text-zinc-200 leading-relaxed overflow-x-auto max-h-80 overflow-y-auto studio-scroll">${escapeHtml(
          currentFile.code
        )}</pre>
      </div>
    </div>
  `;

  rightPanelEl.querySelectorAll<HTMLButtonElement>('.desktop-file-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.desktopFile;
      if (next && next !== activeDesktopKey) {
        captureSegmentedIndicatorSpan('desktop-file', rightPanelEl);
        const dir = computeTabDirection(DESKTOP_FILE_KEYS, activeDesktopKey, next);
        activeDesktopKey = next;
        copyFeedback = '';
        if (copyResetTimer) {
          clearTimeout(copyResetTimer);
          copyResetTimer = null;
        }
        renderDesktopAdapterView(rightPanelEl, {
          animateEntrance: false,
          codeTransitionDir: dir,
        });
        animateSegmentedIndicatorFlip('desktop-file', rightPanelEl, 185);
      }
    });
  });

  document.getElementById('copy-desktop-file-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentFile.code);
      copyFeedback = '已复制到剪贴板';
    } catch {
      copyFeedback = '请手动全选复制';
    }
    const copyBtn = document.getElementById('copy-desktop-file-btn');
    if (copyBtn) copyBtn.textContent = copyFeedback;
    if (copyResetTimer) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copyFeedback = '';
      const liveBtn = document.getElementById('copy-desktop-file-btn');
      if (liveBtn) liveBtn.textContent = `复制 ${currentFile.label}`;
    }, 1800);
  });

  document.getElementById('download-desktop-file-btn')?.addEventListener('click', () => {
    downloadTextArtifact(currentFile.downloadName, currentFile.code);
  });
}
