import relayServerCode from '../../relay-server/server.mjs?raw';
import relayDockerComposeCode from '../../relay-server/docker-compose.yml?raw';
import relayDockerfileCode from '../../relay-server/Dockerfile?raw';
import relaySystemdCode from '../../relay-server/ringpilot-relay.service?raw';
import {
  animateSegmentedIndicatorFlip,
  captureSegmentedIndicatorSpan,
  downloadTextArtifact,
  escapeHtml,
} from '../workbench/domHelpers';
import { computeTabDirection, type TabMotionDirection } from '../workbench/motionState';

const relayEnvExampleCode = `# RingPilot 云中继环境变量配置模板
# 复制为 .env 后，执行两次 openssl rand -hex 32 生成独立令牌
HOST=127.0.0.1
PORT=8787
RELAY_PUBLISH_TOKEN=
RELAY_READ_TOKEN=
RELAY_DATA_DIR=./data
`;

interface RelayArtifactFile {
  key: string;
  label: string;
  path: string;
  downloadName: string;
  code: string;
}

const RELAY_FILES: RelayArtifactFile[] = [
  {
    key: 'server',
    label: 'server.mjs',
    path: 'relay-server/server.mjs',
    downloadName: 'server.mjs',
    code: relayServerCode,
  },
  {
    key: 'compose',
    label: 'docker-compose.yml',
    path: 'relay-server/docker-compose.yml',
    downloadName: 'docker-compose.yml',
    code: relayDockerComposeCode,
  },
  {
    key: 'dockerfile',
    label: 'Dockerfile',
    path: 'relay-server/Dockerfile',
    downloadName: 'Dockerfile',
    code: relayDockerfileCode,
  },
  {
    key: 'systemd',
    label: 'ringpilot-relay.service',
    path: 'relay-server/ringpilot-relay.service',
    downloadName: 'ringpilot-relay.service',
    code: relaySystemdCode,
  },
  {
    key: 'env',
    label: '.env.example',
    path: 'relay-server/.env.example',
    downloadName: 'relay.env.example',
    code: relayEnvExampleCode,
  },
];

const RELAY_FILE_KEYS = RELAY_FILES.map((f) => f.key);

let activeFileKey = 'server';
let copyFeedback = '';
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

export function renderServerDeployView(
  rightPanelEl: HTMLElement,
  opts: {
    animateEntrance?: boolean;
    entranceClass?: string;
    codeTransitionDir?: TabMotionDirection;
  } = {}
): void {
  const currentFile = RELAY_FILES.find((f) => f.key === activeFileKey) || RELAY_FILES[0];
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
          <h1 class="font-display text-xl font-bold text-zinc-100">云服务器部署包 (relay-server/)</h1>
          <p class="text-xs text-zinc-400 mt-1 leading-relaxed">
            仓库已内置完整的 <code class="text-zinc-200">relay-server/</code> 独立服务端目录（零第三方依赖 Node.js 18+、Docker Compose 与 Systemd 常驻单元），支持 <code class="text-zinc-200">Codex · Claude · Antigravity</code> 增量版本号 (<code class="text-zinc-200">Δrev</code>) 推送、鉴权失败限流与可选快照持久化。
          </p>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            id="copy-relay-file-btn"
            class="apple-btn-primary ui-press px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            ${copyFeedback || `复制 ${currentFile.label}`}
          </button>
          <button
            type="button"
            id="download-relay-file-btn"
            class="apple-btn-secondary ui-press px-3.5 py-2 rounded-xl text-zinc-100 text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            下载 ${currentFile.label}
          </button>
        </div>
      </div>

      <div class="divide-y divide-white/[0.07] border-y border-white/[0.07] text-xs">
        <div class="py-3">
          <div class="font-semibold text-zinc-200">01. Docker Compose 一键容器化部署（推荐）</div>
          <pre class="mt-1.5 apple-code-well rounded-xl p-3 font-mono text-amber-300 overflow-x-auto studio-scroll">cd relay-server && cp .env.example .env
# 生成并填写独立的 RELAY_PUBLISH_TOKEN 和 RELAY_READ_TOKEN
docker compose up -d --build</pre>
        </div>
        <div class="py-3">
          <div class="font-semibold text-zinc-200">02. Node.js 原生启动或 Linux Systemd 守护运行</div>
          <pre class="mt-1.5 apple-code-well rounded-xl p-3 font-mono text-emerald-300 overflow-x-auto studio-scroll">cd relay-server
node server.mjs</pre>
        </div>
        <div class="py-3">
          <div class="font-semibold text-zinc-200">03. 存活探针与增量长轮询自检</div>
          <pre class="mt-1.5 apple-code-well rounded-xl p-3 font-mono text-sky-300 overflow-x-auto studio-scroll">curl -s https://relay.example.com/api/v1/relay/health
curl -s -H "Authorization: Bearer 你的只读令牌" "https://relay.example.com/api/v1/relay/state"</pre>
        </div>
      </div>

      <div>
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="text-xs font-semibold text-zinc-300 font-mono">${escapeHtml(currentFile.path)}</span>
          <div role="tablist" aria-label="中继服务端部署文件" class="apple-seg-track flex items-center gap-1 p-1 rounded-[11px] overflow-x-auto studio-scroll">
            ${RELAY_FILES.map(
              (f) => `
              <button
                type="button"
                role="tab"
                aria-selected="${f.key === currentFile.key ? 'true' : 'false'}"
                data-relay-file="${escapeHtml(f.key)}"
                class="relay-file-tab relative overflow-hidden ui-press px-2.5 py-1 rounded-[8px] text-xs font-mono whitespace-nowrap shrink-0 cursor-pointer ${
                  f.key === currentFile.key
                    ? 'text-amber-300 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }"
              >
                ${
                  f.key === currentFile.key
                    ? '<span data-flip-group="relay-file" class="ui-seg-active-pill apple-seg-platter"></span>'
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

  rightPanelEl.querySelectorAll<HTMLButtonElement>('.relay-file-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.relayFile;
      if (next && next !== activeFileKey) {
        captureSegmentedIndicatorSpan('relay-file', rightPanelEl);
        const dir = computeTabDirection(RELAY_FILE_KEYS, activeFileKey, next);
        activeFileKey = next;
        copyFeedback = '';
        if (copyResetTimer) {
          clearTimeout(copyResetTimer);
          copyResetTimer = null;
        }
        renderServerDeployView(rightPanelEl, {
          animateEntrance: false,
          codeTransitionDir: dir,
        });
        animateSegmentedIndicatorFlip('relay-file', rightPanelEl, 185);
      }
    });
  });

  document.getElementById('copy-relay-file-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentFile.code);
      copyFeedback = '已复制到剪贴板';
    } catch {
      copyFeedback = '请手动全选复制';
    }
    const copyBtn = document.getElementById('copy-relay-file-btn');
    if (copyBtn) copyBtn.textContent = copyFeedback;
    if (copyResetTimer) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copyFeedback = '';
      const liveBtn = document.getElementById('copy-relay-file-btn');
      if (liveBtn) liveBtn.textContent = `复制 ${currentFile.label}`;
    }, 1800);
  });

  document.getElementById('download-relay-file-btn')?.addEventListener('click', () => {
    downloadTextArtifact(currentFile.downloadName, currentFile.code);
  });
}
