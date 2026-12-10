import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ENGINES = new Set(['codex', 'claude', 'antigravity']);
const QUEUE_FILE = /^\d{13}-[a-f0-9-]{36}\.json$/;
const BATCH_SIZE = 40;
const HEARTBEAT_MS = 15000;
const POLL_MS = 450;
const UPLOAD_CHUNK_BYTES = 720;
const UPLOAD_GAP_MS = 35;
const runFile = promisify(execFile);
const inventoryScript = fileURLToPath(new URL('./open_sessions.py', import.meta.url));

function toolCategory(toolName) {
  switch (String(toolName || '').toLowerCase()) {
    case 'bash':
    case 'exec_command':
    case 'run_command':
      return 'command';
    case 'edit':
    case 'multiedit':
    case 'write':
    case 'apply_patch':
    case 'replace_file_content':
    case 'multi_replace_file_content':
    case 'write_to_file':
      return 'edit';
    case 'read':
    case 'view_file':
      return 'read';
    case 'glob':
    case 'grep':
    case 'find_by_name':
    case 'grep_search':
      return 'search';
    default:
      return 'tool';
  }
}

export function parseMonitorHook(engine, input, project = '') {
  if (!ENGINES.has(engine) || !input || typeof input !== 'object') return null;

  const isAntigravity = engine === 'antigravity';
  const nativeId = isAntigravity ? input.conversationId : input.session_id;
  const hook = isAntigravity ? input.hookEventName : input.hook_event_name;
  if (typeof nativeId !== 'string' || !nativeId.trim() || nativeId.length > 256) return null;

  let kind;
  let activity;
  if (hook === (isAntigravity ? 'PreInvocation' : 'UserPromptSubmit')) {
    kind = 'running';
  } else if (hook === 'PostToolUse' || (engine === 'claude' && hook === 'PostToolUseFailure')) {
    kind = 'activity';
    activity = hook === 'PostToolUseFailure' || (isAntigravity && input.error)
      ? 'tool_failed'
      : toolCategory(isAntigravity ? input.toolCall?.name : input.tool_name);
  } else if (hook === 'Stop') {
    if (isAntigravity && input.fullyIdle !== true) return null;
    const reason = isAntigravity ? input.terminationReason : '';
    if (reason === 'USER_CANCELED') kind = 'interrupted';
    else if (reason === 'ERROR' || String(reason).startsWith('MAX_')) kind = 'failed';
    else kind = 'ended';
  } else if (engine === 'codex' && hook === 'Interrupt') {
    kind = 'interrupted';
  } else if (engine === 'claude' && hook === 'StopFailure') {
    kind = 'failed';
  } else {
    return null;
  }

  return {
    id: crypto.randomUUID(),
    engine,
    sessionId: crypto.createHash('sha256').update(nativeId).digest('hex').slice(0, 32),
    project: String(project || path.basename(input.workspacePaths?.[0] || input.cwd || '')).trim().slice(0, 32),
    kind,
    activity,
    at: Date.now(),
  };
}

function spoolDirectory() {
  return process.env.RINGPILOT_QUEUE_DIR || path.join(os.homedir(), '.ringpilot', 'events');
}

export function queueMonitorEvent(event, directory = spoolDirectory()) {
  const name = `${event.at}-${event.id}.json`;
  if (!QUEUE_FILE.test(name)) throw new Error('无效的监控事件');

  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const target = path.join(directory, name);
  const temporary = target + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(event), { flag: 'wx', mode: 0o600 });
  fs.renameSync(temporary, target);
}

function queuedEvents(directory) {
  let names;
  try {
    names = fs.readdirSync(directory);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const entries = [];
  for (const name of names.filter((item) => QUEUE_FILE.test(item)).sort().slice(0, BATCH_SIZE)) {
    const file = path.join(directory, name);
    try {
      entries.push({ file, event: JSON.parse(fs.readFileSync(file, 'utf8')) });
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  return entries;
}

async function* pacedUpload(bytes, signal) {
  for (let offset = 0; offset < bytes.length; offset += UPLOAD_CHUNK_BYTES) {
    if (offset) await sleep(UPLOAD_GAP_MS, undefined, { signal });
    yield bytes.subarray(offset, offset + UPLOAD_CHUNK_BYTES);
  }
}

/**
 * @param {{ relayUrl: string, token: string, nodeId: string, directory?: string,
 *   heartbeat?: boolean, openSessions?: object[], fetcher?: typeof fetch, paceUploads?: boolean }} options
 */
export async function publishMonitorBatch({
  relayUrl, token, nodeId, directory = spoolDirectory(), heartbeat = false, openSessions = undefined, fetcher = fetch,
  paceUploads = false,
}) {
  const entries = queuedEvents(directory);
  if (entries.length === 0 && !heartbeat && openSessions === undefined) return false;

  const body = JSON.stringify({ nodeId, events: entries.map(({ event }) => event), openSessions });
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body,
    signal: AbortSignal.timeout(7000),
    redirect: 'error',
  };
  if (paceUploads && Buffer.byteLength(body) > UPLOAD_CHUNK_BYTES) {
    // Some relay paths pass small heartbeats but repeatedly time out on a full inventory.
    const bytes = Buffer.from(body);
    const gaps = Math.ceil(bytes.length / UPLOAD_CHUNK_BYTES) - 1;
    request.signal = AbortSignal.timeout(7000 + gaps * UPLOAD_GAP_MS);
    request.headers['Content-Length'] = String(bytes.length);
    request.body = pacedUpload(bytes, request.signal);
    request.duplex = 'half';
  }
  const response = await fetcher(`${relayUrl}/api/v1/relay/worker/sync`, request);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const result = await response.json();
  if (result.ok !== true || !Array.isArray(result.acceptedEventIds)) {
    throw new Error('中继未返回监控事件回执');
  }
  const accepted = new Set(result.acceptedEventIds);
  for (const { file, event } of entries) {
    if (accepted.has(event.id)) fs.rmSync(file, { force: true });
  }
  if (entries.some(({ event }) => !accepted.has(event.id))) {
    throw new Error('中继未确认全部监控事件');
  }
  return true;
}

export async function startMonitorAgent({ relayUrl, token, nodeId }) {
  const url = new URL(relayUrl);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username || url.password || url.search || url.hash || url.pathname !== '/'
  ) {
    throw new Error('RELAY_URL 应为 HTTP 或 HTTPS 中继地址，只包含主机和可选端口');
  }

  console.log(`[RingPilot Desktop] 监控上报已启动 (${nodeId})`);
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let lastSync = 0;
  let lastError = '';
  let paceUploads = false;
  let retryMs = POLL_MS;
  let lastScan = 0;
  let observed;
  let published;
  let scanFailed = false;
  while (!stopping) {
    if (process.platform === 'linux' && Date.now() - lastScan >= 6000) {
      lastScan = Date.now();
      try {
        const { stdout } = await runFile('python3', ['-B', inventoryScript], { timeout: 5500, maxBuffer: 1048576 });
        observed = stdout.trim();
        scanFailed = false;
      } catch (err) {
        if (!scanFailed) console.error('[RingPilot Desktop] 读取已打开的客户端会话失败，将重试 (' + (err.code || 'scan') + ')');
        scanFailed = true;
      }
    }
    try {
      const heartbeat = Date.now() - lastSync >= HEARTBEAT_MS;
      const sent = await publishMonitorBatch({
        relayUrl: url.origin,
        token,
        nodeId,
        heartbeat,
        paceUploads,
        openSessions: observed && (heartbeat || observed !== published) ? JSON.parse(observed) : undefined,
      });
      if (sent) {
        lastSync = Date.now();
        published = observed;
        if (lastError) console.log('[RingPilot Desktop] 中继连接已恢复');
        lastError = '';
      }
      retryMs = POLL_MS;
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') paceUploads = true;
      const message = err instanceof Error ? err.message : String(err);
      if (message !== lastError) console.error(`[RingPilot Desktop] 上报等待重试 (${message})`);
      lastError = message;
      retryMs = Math.min(8000, retryMs * 2);
    }
    if (!stopping) await sleep(retryMs);
  }
}
