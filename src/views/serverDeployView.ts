import relayServerCode from '../../relay-server/server.mjs?raw';
import relayDockerComposeCode from '../../relay-server/docker-compose.yml?raw';
import relayDockerfileCode from '../../relay-server/Dockerfile?raw';
import relaySystemdCode from '../../relay-server/ringpilot-relay.service?raw';
import relayEnvExampleCode from '../../relay-server/.env.example?raw';
import { downloadTextArtifact, escapeHtml } from '../workbench/domHelpers';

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

let activeFileKey = 'server';
let copyFeedback = '';

export function renderServerDeployView(rightPanelEl: HTMLElement): void {
  const currentFile = RELAY_FILES.find((f) => f.key === activeFileKey) || RELAY_FILES[0];

  rightPanelEl.innerHTML = `
    <div class="panel-enter bg-[#0d121b] border border-slate-800/85 rounded-xl p-5 flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="font-display text-xl font-bold text-slate-100">云服务器部署包 (relay-server/)</h1>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">
            仓库已内置完整的 <code class="text-slate-200">relay-server/</code> 独立服务端目录（零第三方依赖 Node.js 18+、Docker Compose 与 Systemd 常驻单元），支持 <code class="text-slate-200">Codex · Claude · Antigravity</code> 增量版本号 (<code class="text-slate-200">Δrev</code>) 推送、鉴权失败限流与可选快照持久化。
          </p>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            id="copy-relay-file-btn"
            class="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            ${copyFeedback || `复制 ${currentFile.label}`}
          </button>
          <button
            type="button"
            id="download-relay-file-btn"
            class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            下载 ${currentFile.label}
          </button>
        </div>
      </div>

      <div class="divide-y divide-slate-800/80 border-y border-slate-800/80 text-xs">
        <div class="py-3">
          <div class="font-semibold text-slate-200">01. Docker Compose 一键容器化部署（推荐）</div>
          <pre class="mt-1.5 bg-[#070a10] rounded-lg p-3 font-mono text-amber-300 overflow-x-auto studio-scroll">cd relay-server && cp .env.example .env
# 编辑 .env 设置高强度 RELAY_SECRET 口令后一键拉起：
docker compose up -d --build</pre>
        </div>
        <div class="py-3">
          <div class="font-semibold text-slate-200">02. Node.js 原生启动或 Linux Systemd 守护运行</div>
          <pre class="mt-1.5 bg-[#070a10] rounded-lg p-3 font-mono text-emerald-300 overflow-x-auto studio-scroll">PORT=8787 RELAY_SECRET="替换为你的高强度私密口令" RELAY_DATA_DIR=./data node relay-server/server.mjs</pre>
        </div>
        <div class="py-3">
          <div class="font-semibold text-slate-200">03. 存活探针与增量长轮询自检</div>
          <pre class="mt-1.5 bg-[#070a10] rounded-lg p-3 font-mono text-sky-300 overflow-x-auto studio-scroll">curl -s http://你的服务器IP:8787/api/v1/relay/health
curl -s -H "Authorization: Bearer 你的口令" "http://你的服务器IP:8787/api/v1/relay/state?compact=1&amp;sinceRev=0"</pre>
        </div>
      </div>

      <div>
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="text-xs font-semibold text-slate-300 font-mono">${escapeHtml(currentFile.path)}</span>
          <div class="flex items-center gap-1 p-0.5 bg-[#080b11] border border-slate-800/80 rounded-lg overflow-x-auto studio-scroll">
            ${RELAY_FILES.map(
              (f) => `
              <button
                type="button"
                data-relay-file="${escapeHtml(f.key)}"
                class="relay-file-tab px-2.5 py-1 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

  rightPanelEl.querySelectorAll<HTMLButtonElement>('.relay-file-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.relayFile;
      if (next && next !== activeFileKey) {
        activeFileKey = next;
        copyFeedback = '';
        renderServerDeployView(rightPanelEl);
      }
    });
  });

  document.getElementById('copy-relay-file-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentFile.code);
      copyFeedback = '已复制到剪贴板';
      renderServerDeployView(rightPanelEl);
      setTimeout(() => {
        copyFeedback = '';
      }, 2000);
    } catch {
      copyFeedback = '请手动全选复制';
      renderServerDeployView(rightPanelEl);
    }
  });

  document.getElementById('download-relay-file-btn')?.addEventListener('click', () => {
    downloadTextArtifact(currentFile.downloadName, currentFile.code);
  });
}
