import { launchDefaultPage, push as zosPush, rebuildCurrentPage } from '../zos/router';
import {
  claimOrAuthRelayPasscode,
  getPipelineTelemetry,
  getPushWaitState,
  getRelayAuthStatus,
  getTrafficHistory,
  getTransportMode,
  isAutoStreaming,
  pushLiveNarrationToWatch,
  setTransportMode,
  simulateIncomingApproval,
  toggleAutoNarrationStream,
} from '../workbench/lanSimulator';
import {
  escapeHtml,
  preserveFocusedInputAcrossRender,
  renderRingSpinnerSvg,
} from '../workbench/domHelpers';
import { bridge } from '../../utils/bridge.js';
import {
  buildSessionWorkflow,
  formatNarrationMessage,
} from '../../utils/messageFormat.js';

export type ConsoleEngineFilter = 'all' | 'codex' | 'claude' | 'antigravity';

interface NarrationEntry {
  time: string;
  text: string;
}

interface ChangedFileEntry {
  path: string;
  add: number;
  del: number;
}

interface WatchSessionRecord {
  id: string;
  engine: 'codex' | 'claude' | 'antigravity';
  project?: string;
  branch?: string;
  relayNode?: string;
  title: string;
  workspace: string;
  modelOrMode: string;
  status: string;
  phase?: string;
  latestTime?: string;
  latestNarration?: string;
  narrations?: NarrationEntry[];
  diffAdd: number;
  diffDel: number;
  changedFiles?: ChangedFileEntry[];
  pendingApproval: {
    risk: string;
    summary: string;
    command: string;
  } | null;
  logs: string[];
}

interface FormattedMessageView {
  time: string;
  text: string;
  stageKey: string;
  stageLabel: string;
  headline: string;
  clauses: string[];
  target: string;
  command: string;
  verification: string;
  stepCount: number;
}

interface WorkflowStepView {
  index: number;
  no: string;
  time: string;
  stageKey: string;
  phase: string;
  status: string;
  statusLabel: string;
  isFocused: boolean;
  title: string;
  clauses: string[];
  text: string;
  target: string;
  command: string;
  verification: string;
}

interface SessionWorkflowView {
  sessionId: string;
  title: string;
  engine: 'codex' | 'claude' | 'antigravity';
  branch: string;
  relayNode: string;
  diffAdd: number;
  diffDel: number;
  totalSteps: number;
  focusedStepIdx: number;
  steps: WorkflowStepView[];
}

let consoleEngineFilter: ConsoleEngineFilter = 'all';
let selectedSessionId = '';
let inspectedWorkflowStep: { sessionId: string; stepIdx: number } | null = null;
let customNarrationDraft = '';
let customNarrationValidationMsg = '';
let pcPromptDraft = '';
let pcPromptValidationMsg = '';
let pcPromptEngine: 'codex' | 'claude' | 'antigravity' = 'codex';
let relayPasscodeInput = '';

function openWatchWorkflowAtStep(sessionId: string, stepIdx: number): void {
  if (!sessionId) return;
  launchDefaultPage('page/home');
  zosPush({
    url: 'page/logs',
    params: JSON.stringify({ id: sessionId, step: stepIdx, from: 'home' }),
    anim: true,
  });
}

export function getSelectedWorkbenchSessionId(): string {
  return selectedSessionId;
}

export function renderWorkbenchView(
  rightPanelEl: HTMLElement,
  opts: { animateEntrance?: boolean } = {}
): void {
  const enterCls = opts.animateEntrance ? 'panel-enter ' : '';

  preserveFocusedInputAcrossRender(rightPanelEl, () => {
    const gw = bridge.getGateway() as {
      mode?: string;
      host: string;
      port: number;
      connected: boolean;
      activeNodes?: number;
      latencyMs: number;
    };
    const allSessions = bridge.getSessions() as WatchSessionRecord[];
    const overview = bridge.getProjectOverview() as {
      totalCount: number;
      runningCount: number;
      pendingCount: number;
      totalNarrations: number;
      codex: {
        count: number;
        running: number;
        diffAdd: number;
        diffDel: number;
        pending: number;
        latestNarration: string;
      };
      claude: {
        count: number;
        running: number;
        diffAdd: number;
        diffDel: number;
        pending: number;
        latestNarration: string;
      };
      antigravity: {
        count: number;
        running: number;
        diffAdd: number;
        diffDel: number;
        pending: number;
        latestNarration: string;
      };
    };
    const mode = getTransportMode();
    const authState = getRelayAuthStatus();
    const traffic = getTrafficHistory();
    const streaming = isAutoStreaming();
    const waitState = getPushWaitState();

    const filteredSessions = allSessions.filter((s) => {
      if (consoleEngineFilter === 'codex') return s.engine === 'codex';
      if (consoleEngineFilter === 'claude') return s.engine === 'claude';
      if (consoleEngineFilter === 'antigravity') return s.engine === 'antigravity';
      return true;
    });

    if (!selectedSessionId || !filteredSessions.some((s) => s.id === selectedSessionId)) {
      selectedSessionId = filteredSessions[0]?.id || allSessions[0]?.id || '';
    }
    const activeSession =
      filteredSessions.find((s) => s.id === selectedSessionId) ||
      allSessions.find((s) => s.id === selectedSessionId) ||
      null;

    const isCustomPushBusy = waitState.inFlight && waitState.source === 'custom';
    const isNextPushBusy = waitState.inFlight && waitState.source === 'next';
    const isActiveSessionInFlight = Boolean(
      activeSession &&
        (bridge.isAwaitingPush(activeSession.id) ||
          (waitState.inFlight && (!waitState.sessionId || waitState.sessionId === activeSession.id)))
    );
    const isActiveSessionListening = Boolean(
      activeSession &&
        (isActiveSessionInFlight ||
          (activeSession.status === 'running' && !activeSession.pendingApproval) ||
          streaming)
    );

    const latestSessionByEngine = (eng: 'codex' | 'claude' | 'antigravity'): WatchSessionRecord | null =>
      allSessions.find((s) => s.engine === eng) || null;

    const renderEngineBroadcastCell = (
      eng: 'codex' | 'claude' | 'antigravity',
      label: string,
      accentClass: string,
      stats: { count: number; diffAdd: number; diffDel: number; latestNarration: string },
      borderClass: string
    ): string => {
      const engSession = latestSessionByEngine(eng);
      const fmt = (
        engSession
          ? formatNarrationMessage(
              engSession.narrations && engSession.narrations.length > 0
                ? engSession.narrations[engSession.narrations.length - 1]
                : engSession.latestNarration || stats.latestNarration,
              engSession,
              { isLatest: true }
            )
          : formatNarrationMessage(stats.latestNarration, { engine: eng }, { isLatest: true })
      ) as FormattedMessageView;

      return `
        <button
          type="button"
          data-open-engine-flow="${eng}"
          class="px-3 py-2.5 min-w-0 overflow-hidden text-left hover:bg-slate-800/30 transition-colors cursor-pointer ${borderClass}"
        >
          <div class="flex items-baseline justify-between gap-1.5 min-w-0">
            <span class="text-xs font-semibold ${accentClass} truncate">${label} · ${escapeHtml(fmt.stageLabel)}</span>
            <span class="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
              ${stats.count}会话 · +${stats.diffAdd}/-${stats.diffDel}
            </span>
          </div>
          <div class="mt-1 text-xs font-medium text-slate-100 truncate">
            ${escapeHtml(fmt.headline)}
          </div>
          <div class="mt-0.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
            <span class="truncate">${escapeHtml(fmt.verification)}</span>
            <span class="text-amber-300/90 shrink-0 whitespace-nowrap">${fmt.stepCount}步流程 ›</span>
          </div>
        </button>
      `;
    };

    const activeWorkflow = activeSession
      ? (buildSessionWorkflow(activeSession) as SessionWorkflowView)
      : null;
    const isInspectingActiveWorkflow = Boolean(
      activeSession &&
        activeWorkflow &&
        inspectedWorkflowStep &&
        inspectedWorkflowStep.sessionId === activeSession.id
    );
    const activeInspectedStepIdx =
      isInspectingActiveWorkflow && activeWorkflow && inspectedWorkflowStep
        ? Math.max(0, Math.min(activeWorkflow.totalSteps - 1, inspectedWorkflowStep.stepIdx))
        : activeWorkflow
          ? activeWorkflow.focusedStepIdx
          : 0;
    const currentInspectedStep =
      activeWorkflow && activeWorkflow.steps[activeInspectedStepIdx]
        ? activeWorkflow.steps[activeInspectedStepIdx]
        : null;

    rightPanelEl.innerHTML = `
      <!-- Surface 1: Cloud Relay Control & Custom Chinese Push Toolbar -->
      <div class="${enterCls}bg-[#0d121b] border border-slate-800/85 rounded-xl overflow-hidden">
        <div class="px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80">
          <div>
            <h1 class="font-display text-lg font-bold text-slate-100 tracking-tight">云服务器中继 · AI 中文动态实时推表</h1>
            <p class="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
              ${gw.mode === 'lan_direct' ? '局域网直连' : '云服务器转发'} ${escapeHtml(gw.host)}:${gw.port} · ${
                gw.connected
                  ? `在线 ${gw.latencyMs}ms · ${gw.activeNodes || 2} 台工作站已接入`
                  : '离线等待重连'
              } · 已同步 ${overview.totalNarrations} 条中文播报
            </p>
          </div>

          <div class="flex items-center gap-1 p-0.5 bg-[#080b11] border border-slate-800/80 rounded-lg shrink-0">
            <button
              type="button"
              data-mode="relay_sandbox"
              class="mode-switch-btn px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'relay_sandbox'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }"
            >
              云中继实时沙盒
            </button>
            <button
              type="button"
              data-mode="server_relay_api"
              class="mode-switch-btn px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'server_relay_api'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }"
            >
              真实服务器 API 中继
            </button>
          </div>
        </div>

        ${
          mode === 'server_relay_api' && !authState.authenticated
            ? `
          <form id="relay-auth-form" class="px-4 py-2.5 bg-[#090d14] border-b border-slate-800/80 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
            <span class="text-xs text-amber-300 whitespace-nowrap shrink-0">
              ${authState.requiresClaim ? '首次启用服务器中继：请设置访问口令' : '服务器中继口令验证：'}
            </span>
            <label for="relay-passcode-input" class="sr-only">输入中继口令</label>
            <input
              id="relay-passcode-input"
              type="password"
              value="${escapeHtml(relayPasscodeInput)}"
              placeholder="${authState.requiresClaim ? '设置至少 6 位中继口令（服务端加密校验）' : '输入已配置的中继口令'}"
              class="flex-1 min-w-0 bg-[#070a10] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              class="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              ${authState.requiresClaim ? '绑定并激活中继' : '验证连接'}
            </button>
            ${
              authState.errorMsg
                ? `<span class="text-xs text-rose-400 whitespace-nowrap">${escapeHtml(authState.errorMsg)}</span>`
                : ''
            }
          </form>
        `
            : mode === 'server_relay_api' && authState.authenticated
              ? `
          <div class="px-4 py-2 bg-[#090d14] border-b border-slate-800/80 flex items-center justify-between text-xs font-mono tabular-nums text-emerald-300">
            <span>已连接真实后端 /api/v1/relay/narration · 会话令牌仅驻留内存保护</span>
            <span>在线开发机节点：${authState.activeNodes}</span>
          </div>
        `
              : ''
        }

        <!-- Three-Engine Latest Formatted Output Strip (Codex / Claude / Antigravity) -->
        <div class="grid grid-cols-1 md:grid-cols-3 md:divide-x md:divide-slate-800/80 border-b border-slate-800/80">
          ${renderEngineBroadcastCell('codex', 'Codex', 'text-emerald-300', overview.codex, '')}
          ${renderEngineBroadcastCell('claude', 'Claude', 'text-orange-300', overview.claude, 'border-t md:border-t-0 border-slate-800/80')}
          ${renderEngineBroadcastCell('antigravity', 'Antigravity', 'text-sky-300', overview.antigravity, 'border-t md:border-t-0 border-slate-800/80')}
        </div>

        <!-- Primary Custom Chinese Broadcast Push Input + Simulation Actions -->
        <div class="px-4 py-3 bg-[#0a0e16] flex flex-col gap-2">
          <form id="custom-narration-form" class="flex flex-wrap sm:flex-nowrap items-center gap-2.5" novalidate>
            <label for="custom-narration-input" class="sr-only">输入模拟 AI 输出的中文播报</label>
            <input
              id="custom-narration-input"
              type="text"
              value="${escapeHtml(customNarrationDraft)}"
              aria-invalid="${customNarrationValidationMsg ? 'true' : 'false'}"
              placeholder="输入任意 AI 中文输出直接推送到左侧手表（如：已改完登录鉴权，正在跑最后 3 个单测...）"
              class="flex-1 min-w-0 bg-[#070a10] border ${
                customNarrationValidationMsg ? 'border-rose-400' : 'border-slate-800'
              } rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              id="push-custom-narration-btn"
              class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              ${
                isCustomPushBusy
                  ? `${renderRingSpinnerSvg('w-3.5 h-3.5', 'text-slate-950')}<span>正在推送至手表…</span>`
                  : '<span>推送中文到手表</span>'
              }
            </button>
          </form>
          ${
            customNarrationValidationMsg
              ? `<p id="custom-narration-error" role="alert" class="text-xs text-rose-400">${escapeHtml(customNarrationValidationMsg)}</p>`
              : ''
          }

          <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="push-next-narration-btn"
                class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                ${
                  isNextPushBusy
                    ? `${renderRingSpinnerSvg('w-3.5 h-3.5', 'text-amber-300')}<span class="text-amber-300">等待云端推送…</span>`
                    : '<span>模拟下一条 AI 中文播报</span>'
                }
              </button>
              <button
                type="button"
                id="toggle-stream-btn"
                class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${
                  streaming
                    ? 'bg-amber-400 text-slate-950 font-semibold'
                    : 'bg-slate-800/80 hover:bg-slate-800 text-slate-200 font-medium'
                } text-xs transition-colors whitespace-nowrap cursor-pointer"
              >
                ${
                  streaming
                    ? `${renderRingSpinnerSvg('w-3.5 h-3.5', 'text-slate-950')}<span>停止连续播报流</span>`
                    : '<span>开启连续中文播报流</span>'
                }
              </button>
              <button
                type="button"
                id="sim-codex-apr-btn"
                class="px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 hover:text-emerald-300 transition-colors whitespace-nowrap cursor-pointer"
              >
                模拟 Codex 审批
              </button>
              <button
                type="button"
                id="sim-claude-apr-btn"
                class="px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 hover:text-orange-300 transition-colors whitespace-nowrap cursor-pointer"
              >
                模拟 Claude 审批
              </button>
              <button
                type="button"
                id="sim-ag-apr-btn"
                class="px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 hover:text-sky-300 transition-colors whitespace-nowrap cursor-pointer"
              >
                模拟 Antigravity 审批
              </button>
            </div>
            <span class="text-[11px] text-slate-500 hidden xl:inline whitespace-nowrap">仅同步真实中文输出与 Git 行数</span>
          </div>
        </div>
      </div>

      <!-- Surface 2: Side-by-Side Master-Detail Sessions & Chronological Chinese Timeline -->
      <div class="${enterCls}bg-[#0d121b] border border-slate-800/85 rounded-xl overflow-hidden">
        <div class="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-display text-base font-bold text-slate-100">活跃会话与 AI 实时中文时间线 (${filteredSessions.length})</h2>
          <div class="flex items-center gap-1 p-0.5 bg-[#080b11] border border-slate-800/80 rounded-lg">
            <button
              type="button"
              data-engine-filter="all"
              class="console-filter-btn px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                consoleEngineFilter === 'all'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }"
            >
              全部 (${allSessions.length})
            </button>
            <button
              type="button"
              data-engine-filter="codex"
              class="console-filter-btn px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                consoleEngineFilter === 'codex'
                  ? 'bg-slate-800 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }"
            >
              Codex (${overview.codex.count})
            </button>
            <button
              type="button"
              data-engine-filter="claude"
              class="console-filter-btn px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                consoleEngineFilter === 'claude'
                  ? 'bg-slate-800 text-orange-300'
                  : 'text-slate-400 hover:text-slate-200'
              }"
            >
              Claude (${overview.claude.count})
            </button>
            <button
              type="button"
              data-engine-filter="antigravity"
              class="console-filter-btn px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                consoleEngineFilter === 'antigravity'
                  ? 'bg-slate-800 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }"
            >
              Antigravity (${overview.antigravity.count})
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:divide-x lg:divide-slate-800/80">
          <!-- Left Master Pane: Active Sessions -->
          <div class="min-w-0 divide-y divide-slate-800/80 max-h-[360px] overflow-y-auto studio-scroll">
            ${filteredSessions
              .map((s) => {
                const isSelected = s.id === selectedSessionId;
                const engText =
                  s.engine === 'antigravity'
                    ? 'Antigravity'
                    : s.engine === 'claude'
                      ? 'Claude'
                      : 'Codex';
                const rowAwaiting =
                  bridge.isAwaitingPush(s.id) ||
                  (waitState.inFlight && waitState.sessionId === s.id);
                const rowRunning = s.status === 'running' && !s.pendingApproval;
                const statusText = rowAwaiting
                  ? '等待推送中'
                  : s.status === 'waiting_approval'
                    ? '待手表审批'
                    : s.phase || (s.status === 'running' ? '实时播报中' : '已完成待命');
                const statusColor = rowAwaiting
                  ? 'text-amber-300 font-semibold'
                  : s.status === 'waiting_approval'
                    ? 'text-rose-400 font-semibold'
                    : s.engine === 'antigravity'
                      ? 'text-sky-300'
                      : s.engine === 'claude'
                        ? 'text-orange-300'
                        : 'text-emerald-300';

                return `
                  <button
                    type="button"
                    data-select-session="${escapeHtml(s.id)}"
                    class="w-full py-3 px-4 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-slate-800/55' : 'hover:bg-slate-800/25'
                    }"
                  >
                    <div class="flex items-center justify-between gap-3">
                      <span class="text-sm font-semibold text-slate-100 truncate">${escapeHtml(s.title)}</span>
                      <span class="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums shrink-0 ${statusColor}">
                        ${
                          rowAwaiting || rowRunning
                            ? renderRingSpinnerSvg(
                                'w-3 h-3',
                                rowAwaiting
                                  ? 'text-amber-300'
                                  : s.engine === 'antigravity'
                                    ? 'text-sky-300'
                                    : s.engine === 'claude'
                                      ? 'text-orange-300'
                                      : 'text-emerald-300'
                              )
                            : ''
                        }
                        <span>${escapeHtml(statusText)} · ${escapeHtml(s.latestTime || '刚刚')}</span>
                      </span>
                    </div>
                    <div class="mt-0.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                      <span class="truncate">${engText} · ${escapeHtml(s.relayNode || s.workspace)} · ${escapeHtml(s.branch || 'main')}</span>
                      <span class="shrink-0">+${s.diffAdd || 0} / -${s.diffDel || 0} 行</span>
                    </div>
                    ${(() => {
                      const latestObj =
                        s.narrations && s.narrations.length > 0
                          ? s.narrations[s.narrations.length - 1]
                          : {
                              time: s.latestTime || '刚刚',
                              text: s.latestNarration || '等待 AI 输出中文动态...',
                            };
                      const rowFmt = formatNarrationMessage(latestObj, s, {
                        isLatest: true,
                      }) as FormattedMessageView;
                      return `
                        <div class="mt-1.5 text-xs font-medium text-slate-100 truncate">
                          <span class="text-slate-400">${escapeHtml(rowFmt.stageLabel)} · </span>${escapeHtml(rowFmt.headline)}
                        </div>
                        <div class="mt-0.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                          <span class="truncate">${escapeHtml(rowFmt.command ? '$ ' + rowFmt.command : rowFmt.target)}</span>
                          <span class="shrink-0 whitespace-nowrap">${escapeHtml(rowFmt.verification)} · ${rowFmt.stepCount}步</span>
                        </div>
                      `;
                    })()}
                  </button>
                `;
              })
              .join('')}
          </div>

          <!-- Right Detail Pane: Formatted Clickable Message Timeline ⇄ Detailed Step-by-Step Workflow Inspector -->
          <div class="min-w-0 flex flex-col border-t lg:border-t-0 border-slate-800/80">
            ${
              activeSession && activeWorkflow
                ? isInspectingActiveWorkflow && currentInspectedStep
                  ? `
              <div data-testid="workbench-workflow-inspector" class="min-w-0 flex flex-col h-full">
                <div class="px-4 py-2.5 border-b border-slate-800/80 bg-[#0a0e16] flex items-center justify-between gap-2 min-w-0">
                  <div class="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      id="close-workflow-detail-btn"
                      class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      ← 返回消息流
                    </button>
                    <div class="min-w-0">
                      <div class="text-xs font-semibold text-slate-100 truncate">
                        格式化流程详情 · 步骤 ${escapeHtml(currentInspectedStep.no)}/${
                          activeWorkflow.totalSteps < 10
                            ? '0' + activeWorkflow.totalSteps
                            : activeWorkflow.totalSteps
                        }
                      </div>
                      <div class="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                        ${escapeHtml(activeSession.title)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    id="sync-workflow-to-watch-btn"
                    class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    同步到手表
                  </button>
                </div>

                <!-- Structured 4-Field Key-Value Metadata Grid -->
                <div class="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 border-b border-slate-800/80 bg-[#090d14] text-xs min-w-0">
                  <div class="min-w-0 px-3.5 py-2 space-y-1">
                    <div class="flex items-baseline justify-between gap-2 min-w-0">
                      <span class="text-slate-500 whitespace-nowrap shrink-0">当前阶段</span>
                      <span class="font-mono tabular-nums text-slate-100 truncate">
                        步骤 ${escapeHtml(currentInspectedStep.no)} · ${escapeHtml(currentInspectedStep.phase)}
                      </span>
                    </div>
                    <div class="flex items-baseline justify-between gap-2 min-w-0">
                      <span class="text-slate-500 whitespace-nowrap shrink-0">状态时间</span>
                      <span class="font-mono tabular-nums ${
                        currentInspectedStep.status === 'pending'
                          ? 'text-rose-400 font-semibold'
                          : currentInspectedStep.status === 'done'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                      } truncate">
                        ${escapeHtml(currentInspectedStep.statusLabel)} · ${escapeHtml(currentInspectedStep.time)}
                      </span>
                    </div>
                  </div>
                  <div class="min-w-0 px-3.5 py-2 space-y-1">
                    <div class="flex items-baseline justify-between gap-2 min-w-0">
                      <span class="text-slate-500 whitespace-nowrap shrink-0">${currentInspectedStep.command ? '执行命令' : '关联目标'}</span>
                      <span class="font-mono tabular-nums text-amber-300 truncate" title="${escapeHtml(
                        currentInspectedStep.command
                          ? '$ ' + currentInspectedStep.command
                          : currentInspectedStep.target
                      )}">
                        ${escapeHtml(
                          currentInspectedStep.command
                            ? '$ ' + currentInspectedStep.command
                            : currentInspectedStep.target
                        )}
                      </span>
                    </div>
                    <div class="flex items-baseline justify-between gap-2 min-w-0">
                      <span class="text-slate-500 whitespace-nowrap shrink-0">校验结果</span>
                      <span class="font-mono tabular-nums text-slate-200 truncate">
                        ${escapeHtml(currentInspectedStep.verification)}
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Step-by-Step Numbered Execution Pipeline -->
                <div id="workflow-steps-scroll" class="min-w-0 divide-y divide-slate-800/75 max-h-[252px] overflow-y-auto studio-scroll flex-1">
                  ${activeWorkflow.steps
                    .map((st) => {
                      const isFocused = st.index === activeInspectedStepIdx;
                      const stColor =
                        st.status === 'pending'
                          ? 'text-rose-400 font-semibold'
                          : st.status === 'done'
                            ? 'text-emerald-300'
                            : st.status === 'blocked'
                              ? 'text-rose-400'
                              : 'text-amber-300 font-semibold';
                      return `
                        <button
                          type="button"
                          data-inspect-step="${st.index}"
                          data-focused-step="${isFocused ? 'true' : 'false'}"
                          class="w-full min-w-0 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                            isFocused ? 'bg-slate-800/55' : 'hover:bg-slate-800/25'
                          }"
                        >
                          <div class="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums min-w-0">
                            <span class="min-w-0 truncate ${isFocused ? 'text-amber-300 font-semibold' : 'text-slate-300 font-medium'}">
                              ${escapeHtml(st.no)}. ${escapeHtml(st.phase)} · ${escapeHtml(st.title)}
                            </span>
                            <span class="${stColor} shrink-0 whitespace-nowrap">
                              ${escapeHtml(st.statusLabel)} · ${escapeHtml(st.time)}
                            </span>
                          </div>
                          <div class="mt-1 space-y-0.5 text-xs ${isFocused ? 'text-slate-100' : 'text-slate-300'} leading-relaxed">
                            ${st.clauses
                              .map(
                                (clause, ci) =>
                                  `<div class="break-words"><span class="font-mono tabular-nums text-slate-500">${ci + 1})</span> ${escapeHtml(clause)}</div>`
                              )
                              .join('')}
                          </div>
                          <div class="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400 min-w-0">
                            <span class="truncate">${escapeHtml(st.command ? '$ ' + st.command : '目标: ' + st.target)}</span>
                            <span class="shrink-0 whitespace-nowrap">${escapeHtml(st.verification)}</span>
                          </div>
                        </button>
                      `;
                    })
                    .join('')}
                </div>
              </div>
                  `
                  : `
              <div class="px-4 py-2.5 border-b border-slate-800/80 bg-[#0a0e16] flex items-center justify-between gap-2 min-w-0">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-slate-200 truncate">${escapeHtml(activeSession.title)}</div>
                  <div class="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                    ${escapeHtml(activeSession.relayNode || activeSession.workspace)} · 点按消息看详细流程
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    id="open-workflow-detail-btn"
                    class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    完整流程 (${activeWorkflow.totalSteps}步)
                  </button>
                  <button
                    type="button"
                    id="sync-session-to-watch-btn"
                    class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    在手表打开
                  </button>
                </div>
              </div>

              <div class="min-w-0 divide-y divide-slate-800/70 max-h-[208px] overflow-y-auto studio-scroll flex-1">
                ${
                  isActiveSessionListening
                    ? `
                  <div data-testid="timeline-waiting-ring" class="px-4 py-2 flex items-center justify-between gap-3">
                    <div class="inline-flex items-center gap-2 min-w-0">
                      ${renderRingSpinnerSvg(
                        'w-4 h-4',
                        isActiveSessionInFlight
                          ? 'text-amber-400'
                          : activeSession.engine === 'antigravity'
                            ? 'text-sky-400'
                            : activeSession.engine === 'claude'
                              ? 'text-orange-400'
                              : 'text-emerald-400'
                      )}
                      <span class="text-xs ${
                        isActiveSessionInFlight ? 'text-amber-300 font-medium' : 'text-slate-300'
                      } truncate">
                        ${escapeHtml(
                          isActiveSessionInFlight
                            ? waitState.label || String(bridge.getAwaitingReason(activeSession.id))
                            : streaming
                              ? '连续播报流已开启 · 实时等待下一条 AI 中文动态推送…'
                              : 'AI 正在远端执行中 · 实时等待下一条中文进展推送…'
                        )}
                      </span>
                    </div>
                    <span class="text-[11px] font-mono tabular-nums ${
                      isActiveSessionInFlight ? 'text-amber-300' : 'text-slate-500'
                    } whitespace-nowrap shrink-0">
                      ${isActiveSessionInFlight ? '中继推送中' : '等待新推送'}
                    </span>
                  </div>
                `
                    : ''
                }
                ${(() => {
                  const rawNarrList =
                    activeSession.narrations && activeSession.narrations.length > 0
                      ? activeSession.narrations.slice()
                      : [
                          {
                            time: activeSession.latestTime || '刚刚',
                            text: activeSession.latestNarration || '等待输出...',
                          },
                        ];
                  return rawNarrList
                    .slice()
                    .reverse()
                    .map((item, idx) => {
                      const chronoStepIdx =
                        rawNarrList.length >= 2
                          ? rawNarrList.length - 1 - idx
                          : activeWorkflow.totalSteps - 1;
                      const fmtItem = formatNarrationMessage(item, activeSession, {
                        isLatest: idx === 0,
                      }) as FormattedMessageView;
                      const stepNo =
                        chronoStepIdx + 1 < 10
                          ? '0' + (chronoStepIdx + 1)
                          : String(chronoStepIdx + 1);
                      return `
                        <button
                          type="button"
                          data-inspect-step="${chronoStepIdx}"
                          class="w-full min-w-0 px-4 py-2.5 text-left hover:bg-slate-800/30 transition-colors cursor-pointer"
                        >
                          <div class="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                            <span class="${
                              idx === 0
                                ? fmtItem.stageKey === 'approval'
                                  ? 'text-rose-400 font-semibold'
                                  : 'text-amber-300 font-semibold'
                                : 'text-slate-400'
                            }">
                              步骤 ${stepNo} · ${escapeHtml(fmtItem.stageLabel)}
                            </span>
                            <span class="text-slate-400 shrink-0 whitespace-nowrap">
                              ${escapeHtml(fmtItem.time)} · <span class="text-amber-300/90">查看详细流程 ›</span>
                            </span>
                          </div>
                          <div class="mt-0.5 text-xs font-semibold ${
                            idx === 0 ? 'text-slate-100' : 'text-slate-200'
                          }">
                            ${escapeHtml(fmtItem.headline)}
                          </div>
                          <div class="mt-1 space-y-0.5 text-xs ${
                            idx === 0 ? 'text-slate-200' : 'text-slate-300'
                          } leading-relaxed">
                            ${fmtItem.clauses
                              .slice(0, 3)
                              .map(
                                (c, ci) =>
                                  `<div><span class="font-mono tabular-nums text-slate-500">${ci + 1})</span> ${escapeHtml(c)}</div>`
                              )
                              .join('')}
                          </div>
                          <div class="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                            <span class="truncate">${escapeHtml(
                              fmtItem.command ? '$ ' + fmtItem.command : '目标: ' + fmtItem.target
                            )}</span>
                            <span class="shrink-0 whitespace-nowrap">${escapeHtml(fmtItem.verification)}</span>
                          </div>
                        </button>
                      `;
                    })
                    .join('');
                })()}
              </div>

              <div class="px-4 py-2.5 border-t border-slate-800/80 bg-[#0a0e16]">
                <div class="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                  <span class="font-semibold text-slate-300">真实 Git 改动文件</span>
                  <span class="font-mono tabular-nums">+${activeSession.diffAdd || 0} / -${activeSession.diffDel || 0} 行</span>
                </div>
                ${
                  activeSession.changedFiles && activeSession.changedFiles.length > 0
                    ? `<div class="space-y-1 text-xs font-mono tabular-nums">
                        ${activeSession.changedFiles
                          .slice(0, 4)
                          .map(
                            (f) => `
                          <div class="flex items-center justify-between gap-2">
                            <span class="text-slate-300 truncate" title="${escapeHtml(f.path)}">${escapeHtml(f.path)}</span>
                            <span class="shrink-0"><span class="text-emerald-400">+${f.add}</span> <span class="text-rose-400">-${f.del}</span></span>
                          </div>
                        `
                          )
                          .join('')}
                      </div>`
                    : `<div class="text-xs text-slate-500 font-mono">当前工作区尚无未提交文件改动</div>`
                }
              </div>
            `
                : `<div class="p-6 text-xs text-slate-500 text-center">暂无选中的活跃会话</div>`
            }
          </div>
        </div>

        <!-- Bottom Remote Task Dispatch Bar -->
        <div class="px-4 py-3 border-t border-slate-800/80 bg-[#0a0e16] flex flex-col gap-1.5">
          <form id="pc-dispatch-form" class="flex flex-wrap sm:flex-nowrap items-center gap-2.5" novalidate>
            <label for="pc-engine-select" class="sr-only">选择目标引擎</label>
            <select
              id="pc-engine-select"
              class="bg-[#070a10] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 shrink-0 focus:outline-none focus:border-amber-400 cursor-pointer"
            >
              <option value="codex" ${pcPromptEngine === 'codex' ? 'selected' : ''}>发往 Codex</option>
              <option value="claude" ${pcPromptEngine === 'claude' ? 'selected' : ''}>发往 Claude</option>
              <option value="antigravity" ${pcPromptEngine === 'antigravity' ? 'selected' : ''}>发往 Antigravity</option>
            </select>
            <label for="pc-prompt-input" class="sr-only">输入新指令</label>
            <input
              id="pc-prompt-input"
              type="text"
              value="${escapeHtml(pcPromptDraft)}"
              aria-invalid="${pcPromptValidationMsg ? 'true' : 'false'}"
              placeholder="向远端开发机下发新任务指令（也可在左侧手表用拼音键盘发指令）..."
              class="flex-1 min-w-0 bg-[#070a10] border ${
                pcPromptValidationMsg ? 'border-rose-400' : 'border-slate-800'
              } rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              class="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              中继下发任务
            </button>
          </form>
          ${
            pcPromptValidationMsg
              ? `<p id="pc-dispatch-error" role="alert" class="text-xs text-rose-400">${escapeHtml(pcPromptValidationMsg)}</p>`
              : ''
          }
        </div>
      </div>

      <!-- Surface 3: 4-Hop BLE Chunking & Delta Relay Packet Trace -->
      <div class="${enterCls}bg-[#0d121b] border border-slate-800/85 rounded-xl px-4 py-3">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-1.5">
          <h2 class="font-display text-sm font-bold text-slate-200">电脑端 ⇄ 云中继 (Δrev) ⇄ 手机 Zepp 蓝牙分片 (180B MTU) ⇄ T-Rex 3 转发流水</h2>
          <span class="text-xs text-slate-400 font-mono tabular-nums">共 ${traffic.length} 条流水 · 累计 ${getPipelineTelemetry().totalFrames} 蓝牙帧</span>
        </div>
        ${
          traffic.length === 0
            ? `<p class="text-xs text-slate-500 py-1">在上方推送中文播报或在左侧手表操作指令/审批，此处实时显示 180B 蓝牙分片帧数、有效字节与 Δrev 增量版本号。</p>`
            : `
          <div class="divide-y divide-slate-800/70 text-xs font-mono tabular-nums max-h-28 overflow-y-auto studio-scroll">
            ${traffic
              .slice(0, 8)
              .map(
                (item) => `
              <div class="py-1.5 flex items-center justify-between gap-3">
                <div class="min-w-0 truncate">
                  <span class="text-slate-500">${escapeHtml(item.time)}</span>
                  <span class="mx-1.5 text-slate-600">·</span>
                  <span class="${item.direction === 'WATCH → BLE → ZEPP → RELAY' ? 'text-amber-300' : 'text-sky-300'}">${escapeHtml(item.direction)}</span>
                  <span class="mx-1.5 text-slate-600">·</span>
                  <span class="text-slate-200 font-semibold">${escapeHtml(item.action)}</span>
                  <span class="ml-2 text-slate-400">${escapeHtml(item.detail)}</span>
                </div>
                <span class="text-slate-400 shrink-0 whitespace-nowrap">BLE ${item.bleFrames}帧/${item.bleBytes}B · Δrev#${item.rev} · ${item.latencyMs}ms</span>
              </div>
            `
              )
              .join('')}
          </div>
        `
        }
      </div>
    `;

    rightPanelEl.querySelectorAll<HTMLButtonElement>('.mode-switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.mode as 'relay_sandbox' | 'server_relay_api';
        void setTransportMode(m);
      });
    });

    rightPanelEl.querySelectorAll<HTMLButtonElement>('.console-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.engineFilter as ConsoleEngineFilter;
        if (next) {
          consoleEngineFilter = next;
          renderWorkbenchView(rightPanelEl);
        }
      });
    });

    const relayAuthForm = document.getElementById('relay-auth-form') as HTMLFormElement | null;
    const relayPassInput = document.getElementById('relay-passcode-input') as HTMLInputElement | null;
    relayPassInput?.addEventListener('input', () => {
      relayPasscodeInput = relayPassInput.value;
    });
    relayAuthForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = relayPassInput ? relayPassInput.value : relayPasscodeInput;
      void claimOrAuthRelayPasscode(val).then((ok) => {
        if (ok) relayPasscodeInput = '';
      });
    });

    document.getElementById('push-next-narration-btn')?.addEventListener('click', () => {
      void pushLiveNarrationToWatch(selectedSessionId);
    });
    document.getElementById('toggle-stream-btn')?.addEventListener('click', () => {
      toggleAutoNarrationStream(selectedSessionId);
    });
    document.getElementById('sim-codex-apr-btn')?.addEventListener('click', () => {
      simulateIncomingApproval('codex');
    });
    document.getElementById('sim-claude-apr-btn')?.addEventListener('click', () => {
      simulateIncomingApproval('claude');
    });
    document.getElementById('sim-ag-apr-btn')?.addEventListener('click', () => {
      simulateIncomingApproval('antigravity');
    });

    const customNarrationInp = document.getElementById(
      'custom-narration-input'
    ) as HTMLInputElement | null;
    customNarrationInp?.addEventListener('input', () => {
      customNarrationDraft = customNarrationInp.value;
      if (customNarrationValidationMsg && customNarrationDraft.trim()) {
        customNarrationValidationMsg = '';
        renderWorkbenchView(rightPanelEl);
      }
    });
    document.getElementById('custom-narration-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = (customNarrationInp ? customNarrationInp.value : customNarrationDraft).trim();
      if (!text) {
        customNarrationValidationMsg = '请输入要推送到手表上的 AI 中文进展内容。';
        renderWorkbenchView(rightPanelEl);
        document.getElementById('custom-narration-input')?.focus();
        return;
      }
      customNarrationValidationMsg = '';
      customNarrationDraft = '';
      void pushLiveNarrationToWatch(selectedSessionId, text);
    });

    rightPanelEl.querySelectorAll<HTMLButtonElement>('[data-open-engine-flow]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const eng = cell.dataset.openEngineFlow as 'codex' | 'claude' | 'antigravity' | undefined;
        if (!eng) return;
        const target = allSessions.find((s) => s.engine === eng);
        if (!target) return;
        if (consoleEngineFilter !== 'all' && consoleEngineFilter !== eng) {
          consoleEngineFilter = 'all';
        }
        selectedSessionId = target.id;
        const wf = buildSessionWorkflow(target) as SessionWorkflowView;
        inspectedWorkflowStep = { sessionId: target.id, stepIdx: wf.focusedStepIdx };
        openWatchWorkflowAtStep(target.id, wf.focusedStepIdx);
        renderWorkbenchView(rightPanelEl);
      });
    });

    rightPanelEl.querySelectorAll<HTMLButtonElement>('[data-select-session]').forEach((row) => {
      row.addEventListener('click', () => {
        const nextId = row.dataset.selectSession || '';
        if (inspectedWorkflowStep && inspectedWorkflowStep.sessionId !== nextId) {
          inspectedWorkflowStep = null;
        }
        selectedSessionId = nextId;
        renderWorkbenchView(rightPanelEl);
      });
    });

    rightPanelEl.querySelectorAll<HTMLButtonElement>('[data-inspect-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeSession) return;
        const stepIdx = Math.max(0, parseInt(btn.dataset.inspectStep || '0', 10) || 0);
        inspectedWorkflowStep = { sessionId: activeSession.id, stepIdx };
        openWatchWorkflowAtStep(activeSession.id, stepIdx);
        renderWorkbenchView(rightPanelEl);
      });
    });

    document.getElementById('open-workflow-detail-btn')?.addEventListener('click', () => {
      if (!activeSession || !activeWorkflow) return;
      inspectedWorkflowStep = {
        sessionId: activeSession.id,
        stepIdx: activeWorkflow.focusedStepIdx,
      };
      openWatchWorkflowAtStep(activeSession.id, activeWorkflow.focusedStepIdx);
      renderWorkbenchView(rightPanelEl);
    });

    document.getElementById('close-workflow-detail-btn')?.addEventListener('click', () => {
      inspectedWorkflowStep = null;
      renderWorkbenchView(rightPanelEl);
    });

    document.getElementById('sync-workflow-to-watch-btn')?.addEventListener('click', () => {
      if (!activeSession) return;
      openWatchWorkflowAtStep(activeSession.id, activeInspectedStepIdx);
    });

    document.getElementById('sync-session-to-watch-btn')?.addEventListener('click', () => {
      if (!activeSession) return;
      launchDefaultPage('page/home');
      zosPush({
        url: 'page/session',
        params: JSON.stringify({ id: activeSession.id }),
        anim: true,
      });
    });

    const engineSel = document.getElementById('pc-engine-select') as HTMLSelectElement | null;
    const promptInp = document.getElementById('pc-prompt-input') as HTMLInputElement | null;
    engineSel?.addEventListener('change', () => {
      pcPromptEngine =
        engineSel.value === 'claude'
          ? 'claude'
          : engineSel.value === 'antigravity'
            ? 'antigravity'
            : 'codex';
    });
    promptInp?.addEventListener('input', () => {
      pcPromptDraft = promptInp.value;
      if (pcPromptValidationMsg && pcPromptDraft.trim()) {
        pcPromptValidationMsg = '';
        renderWorkbenchView(rightPanelEl);
      }
    });

    document.getElementById('pc-dispatch-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const clean = (promptInp ? promptInp.value : pcPromptDraft).trim();
      if (!clean) {
        pcPromptValidationMsg = '请输入要下发给远端开发机的任务指令。';
        renderWorkbenchView(rightPanelEl);
        document.getElementById('pc-prompt-input')?.focus();
        return;
      }
      pcPromptValidationMsg = '';
      const created = bridge.dispatchPrompt(pcPromptEngine, clean, '') as { id?: string } | null;
      if (created?.id) selectedSessionId = created.id;
      pcPromptDraft = '';
      rebuildCurrentPage();
      renderWorkbenchView(rightPanelEl);
    });

    const focusedStepEl = rightPanelEl.querySelector<HTMLElement>(
      '#workflow-steps-scroll [data-focused-step="true"]'
    );
    if (focusedStepEl) {
      focusedStepEl.scrollIntoView({ block: 'nearest' });
    }
  });
}
