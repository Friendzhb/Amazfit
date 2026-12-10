import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySwipeGesture, clonePageState, zosColorToCss } from './color';
import { splitSyllables, composeCandidates } from '../../utils/pinyin.js';
import {
  BLE_MTU_BYTES,
  bridge,
  buildHttpRelayPrefix,
  compactSessionForWatch,
  createBleReassembler,
  normalizeEndpointConfig,
  splitBleFrames,
  utf8DecodeBytes,
  utf8EncodeBytes,
  validateEndpoint,
} from '../../utils/bridge.js';
import { engineColor, engineKind, engineLabel } from '../../utils/ui.js';
import { pushSideEventToWatch, setSimulatedBleConnected } from './ble';
import { relayTestClient } from './relayTestClient';
import {
  chordBoxBounds,
  computeRadialArcAngles,
  isRoundedRectInsideCircle,
} from '../../utils/circleMath.js';
import {
  back,
  launchDefaultPage,
  push,
  rebuildCurrentPage,
  registerTransitionHintHook,
  registerZeppPageAt,
  replace,
  resetRouterForTests,
  type ZosMotionKind,
} from './router';
import {
  dispatchHardwareKey,
  dispatchTouchGesture,
  GESTURE_LEFT,
  GESTURE_RIGHT,
  KEY_DOWN,
  KEY_UP,
  onGesture,
  onKey,
  registerEdgeBounceHook,
} from './interaction';

test('zosColorToCss converts 24-bit Zepp OS hex numbers and alpha accurately', () => {
  assert.equal(zosColorToCss(0xffa733), 'rgb(255, 167, 51)');
  assert.equal(zosColorToCss(0x090d13), 'rgb(9, 13, 19)');
  assert.equal(zosColorToCss(0x000000, 180), 'rgba(0, 0, 0, 0.706)');
});

test('classifySwipeGesture resolves watch touch swipes and ignores short taps', () => {
  assert.equal(classifySwipeGesture(8, -5, 40), null);
  assert.equal(classifySwipeGesture(-65, 12, 40), 'left');
  assert.equal(classifySwipeGesture(72, -10, 40), 'right');
  assert.equal(classifySwipeGesture(6, -58, 40), 'up');
  assert.equal(classifySwipeGesture(4, 62, 40), 'down');
});

test('clonePageState isolates per-mount page state objects', () => {
  const original = { page: 0, filter: 'all', items: ['a', 'b'] };
  const cloned = clonePageState(original);
  cloned.page = 2;
  cloned.items.push('c');
  assert.equal(original.page, 0);
  assert.deepEqual(original.items, ['a', 'b']);
});

test('pinyin engine segments continuous syllables for wrist Chinese prompt input', () => {
  const segs = splitSyllables('ceshi');
  assert.deepEqual(segs, ['ce', 'shi']);
  const cands = composeCandidates('ceshi');
  assert.ok(Array.isArray(cands) && cands.length > 0);
});

test('LAN bridge validates IP:Port endpoints and handles Codex & Antigravity workflows', () => {
  bridge.resetAllData();

  assert.equal(validateEndpoint('', 8787).ok, false);
  assert.equal(validateEndpoint('192.168.31.88', 70000).ok, false);

  const epRes = bridge.updateEndpoint('192.168.50.12', 9090);
  assert.equal(epRes.ok, true);
  assert.equal(bridge.getGateway().host, '192.168.50.12');
  assert.equal(bridge.getGateway().port, 9090);

  // Resolve a pending approval and confirm AI Chinese narration updates
  const pendingBefore = bridge.getPendingApprovals();
  assert.equal(pendingBefore.length, 2);
  bridge.resolveApproval(pendingBefore[0].id, true);

  const updated = bridge.getSessionById(pendingBefore[0].id);
  assert.equal(updated.status, 'running');
  assert.equal(updated.pendingApproval, null);
  assert.ok(updated.latestNarration.includes('放行确认'));
  assert.equal(bridge.getPendingApprovals().length, 1);

  // Dispatch new tasks to Codex, Claude, and Antigravity with unified English labels
  assert.equal(engineLabel('codex'), 'Codex');
  assert.equal(engineLabel('claude'), 'Claude');
  assert.equal(engineLabel('antigravity'), 'Antigravity');
  assert.equal(engineKind('codex'), 'codex');
  assert.equal(engineKind('claude'), 'claude');
  assert.equal(engineKind('antigravity'), 'antigravity');
  assert.notEqual(engineColor('claude'), engineColor('codex'));
  assert.notEqual(engineColor('claude'), engineColor('antigravity'));

  const agTask = bridge.dispatchPrompt('antigravity', '检查移动端导航栏布局', '');
  assert.ok(agTask && agTask.engine === 'antigravity');
  assert.ok(agTask.title.startsWith('Antigravity：'));
  assert.equal(agTask.status, 'running');

  const claudeBefore = bridge.getMetrics().claudeDispatched;
  const clTask = bridge.dispatchPrompt('claude', '审查订单事务锁与幂等键边界条件', '');
  assert.ok(clTask && clTask.engine === 'claude');
  assert.ok(clTask.title.startsWith('Claude：'));
  assert.equal(bridge.getMetrics().claudeDispatched, claudeBefore + 1);

  const cxTask = bridge.dispatchPrompt('codex', '修复限流中间件单元测试', '');
  assert.ok(cxTask && cxTask.engine === 'codex');
  assert.ok(cxTask.title.startsWith('Codex：'));

  for (const s of bridge.getSessions()) {
    assert.equal(s.title.includes('反重力'), false, `Session title should use English engine name: ${s.title}`);
  }
});

test('Cloud Relay mode and real-time AI Chinese narration push work without fake progress percentages', () => {
  bridge.resetAllData();

  const defaultGw = bridge.getGateway();
  assert.equal(defaultGw.mode, 'cloud_relay');
  assert.equal(defaultGw.token, '');

  const cloudRes = bridge.updateEndpoint('relay.myserver.cn', 8787, 'cloud_relay');
  assert.equal(cloudRes.ok, true);
  assert.equal(bridge.getGateway().host, 'relay.myserver.cn');

  const overview = bridge.getProjectOverview();
  assert.equal(overview.codex.count, 2);
  assert.equal(overview.claude.count, 1);
  assert.equal(overview.antigravity.count, 2);
  assert.ok(overview.totalNarrations > 0);
  assert.equal('avgProgress' in overview, false);

  // Push a real Chinese AI narration sentence and verify timeline + lastBroadcast update
  const pushed = bridge.pushNarration(
    'ag_ws_03',
    '已完成结账页响应式布局检查，全部表单控件无溢出。'
  );
  assert.ok(pushed);
  assert.equal(pushed.latestNarration, '已完成结账页响应式布局检查，全部表单控件无溢出。');
  assert.equal(
    pushed.narrations[pushed.narrations.length - 1].text,
    '已完成结账页响应式布局检查，全部表单控件无溢出。'
  );

  const lastBcast = bridge.getLastBroadcast();
  assert.ok(lastBcast);
  assert.equal(lastBcast.text, '已完成结账页响应式布局检查，全部表单控件无溢出。');
});

test('Awaiting-push state activates circular ring loading feedback and clears automatically upon Chinese push delivery', () => {
  bridge.resetAllData();
  assert.equal(bridge.isAwaitingPush(), false);

  // Dispatching a new instruction marks awaitingFirstPush and activates awaitingPush
  const created = bridge.dispatchPrompt('antigravity', '巡检移动端结账页按钮间距', '');
  assert.ok(created && created.id);
  assert.equal(created.awaitingFirstPush, true);
  assert.equal(bridge.isAwaitingPush(created.id), true);
  assert.equal(bridge.isAwaitingPush(), true);
  assert.ok(bridge.getAwaitingReason(created.id).includes('等待'));

  // Delivering the pushed AI Chinese broadcast automatically clears awaiting state
  const delivered = bridge.pushNarration(
    created.id,
    '已完成移动端结账页全部按钮触控热区检查，间距均符合 44px 规范。'
  );
  assert.ok(delivered);
  assert.equal(delivered.awaitingFirstPush, false);
  assert.equal(bridge.isAwaitingPush(created.id), false);
  assert.equal(bridge.isAwaitingPush(), false);

  // Manual relay push transit state toggles cleanly via setAwaitingPush
  bridge.setAwaitingPush('cx_cli_04', true, '正在通过云中继推送中文动态…');
  assert.equal(bridge.isAwaitingPush('cx_cli_04'), true);
  assert.equal(bridge.getAwaitingReason('cx_cli_04'), '正在通过云中继推送中文动态…');
  bridge.setAwaitingPush('cx_cli_04', false);
  assert.equal(bridge.isAwaitingPush('cx_cli_04'), false);
});

test('Pure-JS QuickJS BLE UTF-8 binary codec transmits Chinese broadcasts losslessly over watch-phone Bluetooth', () => {
  const sample = JSON.stringify({
    type: 'PUSH_NARRATION',
    engine: 'antigravity',
    text: '已通过手机蓝牙 Zepp 伴侣服务同步最新中文进展（无需开热点）：单测 18/18 全部通过。',
  });
  const encoded = utf8EncodeBytes(sample, true);
  assert.ok(encoded instanceof ArrayBuffer && encoded.byteLength > sample.length);
  const decoded = utf8DecodeBytes(encoded, true);
  assert.equal(decoded, sample);
});

test('180-byte BLE MTU frame splitter and reassembler handle single-frame fast path and multi-chunk Chinese payloads losslessly', () => {
  const reassembler = createBleReassembler(true);

  // Fast path: <= 180 bytes uses 1 zero-header frame
  const shortJson = JSON.stringify({ type: 'PING_GATEWAY', host: 'relay.myserver.cn', port: 8787 });
  const singleFrames = splitBleFrames(shortJson, BLE_MTU_BYTES, true);
  assert.equal(singleFrames.length, 1);
  assert.ok(singleFrames[0].byteLength <= BLE_MTU_BYTES);
  const singleRes = reassembler.pushFrame(singleFrames[0]);
  assert.equal(singleRes.complete, true);
  assert.equal(singleRes.frames, 1);
  assert.equal(singleRes.text, shortJson);

  // Multi-frame path: > 900 UTF-8 bytes of Chinese multi-session payload split across <=180B BLE packets
  const largePayload = JSON.stringify({
    type: 'SYNC_SESSIONS',
    rev: 18,
    sessions: [
      {
        id: 'ag_long_01',
        engine: 'antigravity',
        title: 'Antigravity：免热点蓝牙 180B 分片传输与增量同步全链路压力测试',
        latestNarration:
          '已完成手表端与手机 Zepp 伴侣端 6 字节二进制分片协议验证，即使单条中文汇报跨越多包蓝牙帧，甚至出现乱序到达，也能在腕端 100% 无损拼装还原，彻底消除长文本截断隐患。',
        diffAdd: 216,
        diffDel: 49,
      },
      {
        id: 'cx_long_02',
        engine: 'codex',
        title: 'Codex：云服务器 sinceRev 增量环形缓冲与开发机 120ms 防抖直推',
        latestNarration:
          '已将原本 3 秒全量轮询升级为版本号长轮询唤醒，空闲流量降至 48 字节且零蓝牙空转唤醒，端到端推表延迟降至毫秒级。',
        diffAdd: 184,
        diffDel: 63,
      },
    ],
  });

  const multiFrames = splitBleFrames(largePayload, BLE_MTU_BYTES, true);
  assert.ok(multiFrames.length >= 5);
  for (const frame of multiFrames) {
    assert.ok(frame.byteLength <= BLE_MTU_BYTES);
  }

  // Feed out-of-order (reverse order) to verify indexed slot reassembly resilience
  for (let i = multiFrames.length - 1; i > 0; i--) {
    const partial = reassembler.pushFrame(multiFrames[i]);
    assert.equal(partial.complete, false);
  }
  const finalRes = reassembler.pushFrame(multiFrames[0]);
  assert.equal(finalRes.complete, true);
  assert.equal(finalRes.frames, multiFrames.length);
  assert.equal(finalRes.text, largePayload);
});

test('compactSessionForWatch trims verbose terminal history while preserving Chinese narrations and Git diff stats', () => {
  const verbose = {
    id: 'cx_heavy',
    engine: 'codex',
    title: 'Codex：重度日志裁剪测试',
    status: 'running',
    latestTime: '15:02:11',
    latestNarration: '已完成 14 个路由模块的鉴权校验补丁，全部回归用例均通过。',
    diffAdd: 310,
    diffDel: 85,
    narrations: Array.from({ length: 22 }, (_, i) => ({
      time: `15:00:${String(i).padStart(2, '0')}`,
      text: `第 ${i + 1} 条历史中文播报记录，用于测试手表蓝牙传输时的历史队列瘦身效果。`,
    })),
    changedFiles: Array.from({ length: 12 }, (_, i) => ({
      path: `src/routes/module_${i}.ts`,
      add: 25,
      del: 7,
    })),
    logs: Array.from({ length: 30 }, (_, i) => `[15:00:${String(i).padStart(2, '0')}] verbose stdout line #${i}`),
    pendingApproval: null,
  };

  const slim = compactSessionForWatch(verbose);
  assert.equal(slim.narrations.length, 6);
  assert.equal(slim.changedFiles.length, 5);
  assert.equal(slim.logs.length, 6);
  assert.equal(slim.latestNarration, verbose.latestNarration);
  assert.equal(slim.diffAdd, 310);
  assert.ok(JSON.stringify(slim).length < JSON.stringify(verbose).length * 0.45);
});

test('Watch bridge queues outbound BLE packets while disconnected, flushes on reconnect, and deduplicates seq IDs', () => {
  bridge.resetAllData();
  bridge.initBle();

  // Simulate transient BLE link drop between T-Rex 3 and phone Zepp App
  setSimulatedBleConnected(false);
  try {
    bridge.pingGateway();
    bridge.dispatchPrompt('codex', '检查离线队列重发逻辑', '');
    assert.equal(bridge.getBleStats().queuedOutbox, 2);

    // Restore BLE connection and flush offline outbox
    setSimulatedBleConnected(true);
    const flushed = bridge.flushBleOutbox();
    assert.equal(flushed, 2);
    assert.equal(bridge.getBleStats().queuedOutbox, 0);
  } finally {
    setSimulatedBleConnected(true);
  }

  // Verify duplicate seq push over multi-frame BLE is deduplicated on watch
  const targetSession = bridge.getSessions()[0];
  const beforeCount = targetSession.narrations.length;

  pushSideEventToWatch({
    type: 'PUSH_NARRATION',
    rev: 42,
    seq: 'dedup_seq_42',
    sessionId: targetSession.id,
    text: '第一遍送达的增量中文播报（蓝牙分片重组测试）。',
  });
  pushSideEventToWatch({
    type: 'PUSH_NARRATION',
    rev: 42,
    seq: 'dedup_seq_42',
    sessionId: targetSession.id,
    text: '第一遍送达的增量中文播报（蓝牙分片重组测试）。',
  });

  const afterSession = bridge.getSessionById(targetSession.id);
  assert.equal(afterSession.narrations.length, beforeCount + 1);
  assert.equal(bridge.getBleStats().lastRev, 42);
});

test('480x480 circular chord geometry bounds all contoured watch surfaces inside r <= 226 bezel envelope', () => {
  const eq = chordBoxBounds(203, 68, 14);
  const top = chordBoxBounds(36, 22, 14);
  assert.ok(eq.width > top.width + 180);

  // Verify key contoured containers across home, macros, stats, session, approval, logs, prompt, and lan-config
  const contouredWidgets: Array<[string, number, number, number, number, number]> = [
    ['home top gateway capsule', 136, 36, 208, 22, 11],
    ['home dispatch CTA', 284, 62, 94, 30, 15],
    ['home 4-tab segmented track', 74, 98, 332, 26, 13],
    ['home Antigravity outer tab', 288, 98, 114, 26, 13],
    ['home row 0 tapered slot', 58, 132, 358, 65, 18],
    ['home row 1 equatorial slot', 42, 203, 386, 68, 20],
    ['home row 2 tapered slot', 58, 277, 358, 65, 18],
    ['home 6-oclock left macro dock', 108, 378, 80, 34, 17],
    ['home 6-oclock center approval dock', 196, 388, 88, 36, 18],
    ['home 6-oclock right settings dock', 292, 378, 80, 34, 17],
    ['macros left All tab', 90, 66, 50, 24, 12],
    ['macros right Antigravity tab', 287, 66, 103, 24, 12],
    ['stats row 0 Codex spindle', 92, 76, 296, 38, 15],
    ['stats row 1 Claude spindle', 66, 122, 348, 38, 15],
    ['stats row 5 latency spindle', 80, 306, 320, 38, 15],
    ['session equatorial reading cabin', 46, 135, 382, 162, 22],
    ['session bottom-most return pill', 120, 386, 114, 32, 16],
    ['approval command box', 48, 118, 378, 140, 22],
    ['logs top step selector track', 86, 82, 308, 24, 12],
    ['logs formatted workflow cabin', 50, 112, 380, 242, 22],
    ['logs 6-oclock 5-btn dock outer pill', 98, 366, 52, 30, 15],
    ['prompt top target capsule', 148, 32, 184, 26, 13],
    ['prompt candidate bar outer btn', 88, 78, 34, 34, 11],
    ['lan-config preset toggle', 100, 64, 136, 28, 14],
  ];

  for (const [label, x, y, w, h, r] of contouredWidgets) {
    assert.equal(
      isRoundedRectInsideCircle(x, y, w, h, r, 226),
      true,
      `Expected ${label} (${x},${y},${w},${h},r=${r}) to stay strictly inside r <= 226`
    );
  }

  // Verify 3-o'clock radial arc thumb glides smoothly from top-right (-24°) to bottom-right (+24°)
  const firstArc = computeRadialArcAngles(0, 4, -24, 24, 9);
  const lastArc = computeRadialArcAngles(3, 4, -24, 24, 9);
  assert.equal(firstArc.thumbStart, -24);
  assert.equal(lastArc.thumbEnd, 24);
  assert.ok(lastArc.thumbStart > firstArc.thumbStart);
});

test('Operation-aligned router and interaction dispatch directional motion intents and boundary edge-bounce', () => {
  const capturedMotions: ZosMotionKind[] = [];
  const capturedBounces: string[] = [];

  registerTransitionHintHook((kind) => {
    capturedMotions.push(kind);
  });
  registerEdgeBounceHook((dir) => {
    capturedBounces.push(dir);
  });

  resetRouterForTests();
  capturedMotions.length = 0;

  let homePage = 0;
  registerZeppPageAt('page/home', {
    onInit(params) {
      if (params) {
        const p = JSON.parse(params);
        if (typeof p.page === 'number') homePage = p.page;
      }
    },
    build() {
      onKey({
        callback(key) {
          if (key === KEY_DOWN && homePage < 1) {
            replace({ url: 'page/home', params: JSON.stringify({ page: homePage + 1 }), anim: false });
            return true;
          }
          if (key === KEY_UP && homePage > 0) {
            replace({ url: 'page/home', params: JSON.stringify({ page: homePage - 1 }), anim: false });
            return true;
          }
          return true;
        },
      });
      onGesture({
        callback(g) {
          if (g === GESTURE_LEFT && homePage < 1) {
            replace({ url: 'page/home', params: JSON.stringify({ page: homePage + 1 }), anim: false });
            return true;
          }
          return false;
        },
      });
    },
  });

  registerZeppPageAt('page/session', {
    build() {},
  });

  // 1. Initial boot uses 'none'
  launchDefaultPage('page/home');
  assert.equal(capturedMotions[capturedMotions.length - 1], 'none');

  // 2. Pressing KEY_UP at page 0 boundary triggers 'up' elastic edge-bounce without changing route
  dispatchHardwareKey(KEY_UP);
  assert.equal(capturedBounces[capturedBounces.length - 1], 'up');

  // 3. Pressing KEY_DOWN advances page and auto-infers 'roll-down'
  dispatchHardwareKey(KEY_DOWN);
  assert.equal(homePage, 1);
  assert.equal(capturedMotions[capturedMotions.length - 1], 'roll-down');

  // 4. Background live narration sync uses 'silent' (zero jarring flash)
  rebuildCurrentPage();
  assert.equal(capturedMotions[capturedMotions.length - 1], 'silent');

  // 5. Drill-down push uses 'push', and right-swipe on subpage triggers system 'pop' back
  push({ url: 'page/session', anim: true });
  assert.equal(capturedMotions[capturedMotions.length - 1], 'push');

  dispatchTouchGesture(GESTURE_RIGHT);
  assert.equal(capturedMotions[capturedMotions.length - 1], 'pop');

  // 6. Semantic approval pass motion on back()
  push({ url: 'page/session', anim: true });
  back({ motion: 'approve-pass' });
  assert.equal(capturedMotions[capturedMotions.length - 1], 'approve-pass');

  resetRouterForTests();
});

test('desktop-agent streamParser extracts Codex, Claude stream-json, Claude hooks, and Antigravity task.md narrations', async () => {
  const parser = await import('../../desktop-agent/streamParser.mjs');

  // Codex JSONL agent_message & file_change
  const codexMsg = parser.extractHumanNarrationFromLine(
    JSON.stringify({
      type: 'item.completed',
      item: { type: 'agent_message', text: '已完成网关限流器的滑动窗口重构，正在运行单元回归测试。' },
    })
  );
  assert.equal(codexMsg, '已完成网关限流器的滑动窗口重构，正在运行单元回归测试。');

  const codexFiles = parser.extractHumanNarrationFromLine(
    JSON.stringify({
      item: { type: 'file_change', changes: [{ path: 'src/rateLimit.ts' }, { path: 'src/rateLimit.test.ts' }] },
    })
  );
  assert.equal(codexFiles, '已修改 src/rateLimit.ts 等 2 个文件');

  // Claude Code stream-json assistant text & tool_use
  const claudeText = parser.extractHumanNarrationFromLine(
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'text', text: '正在检查订单支付回调的幂等键并发锁逻辑。' }] },
    })
  );
  assert.equal(claudeText, '正在检查订单支付回调的幂等键并发锁逻辑。');

  const claudeTool = parser.extractHumanNarrationFromLine(
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'src/checkout/lock.ts' } }] },
    })
  );
  assert.equal(claudeTool, '正在调用 Edit：src/checkout/lock.ts');

  // Raw git diff lines are filtered out
  assert.equal(parser.extractHumanNarrationFromLine('+++ b/src/checkout/lock.ts'), null);

  // Antigravity task.md checklist
  const agActive = parser.extractAntigravityTaskNarration('- [x] 初始化路由\n- [/] 校验圆屏浅色高对比度配色\n- [ ] 打包测试');
  assert.deepEqual(agActive, { active: true, text: '正在执行：校验圆屏浅色高对比度配色' });

  // Claude Code PreToolUse Hook risk classification
  const riskyHook = parser.parseClaudeHookPayload({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'npx prisma migrate deploy', description: '执行生产环境数据库迁移' },
  });
  assert.ok(riskyHook);
  assert.equal(riskyHook.kind, 'approval');

  const safeHook = parser.parseClaudeHookPayload({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'npm test', description: '运行单元测试' },
  });
  assert.ok(safeHook);
  assert.equal(safeHook.kind, 'narration');
});

test('standalone relay-server enforces Bearer auth, hides session counts on unauthenticated health, and serves delta sync', async () => {
  const { createRelayServer } = await import('../../relay-server/server.mjs');
  const secret = 'unit-test-relay-secret-9981';
  const instance = createRelayServer({ relaySecret: secret, publishToken: '', readToken: '', dataDir: '' });
  const request = relayTestClient(instance.server);

  try {
    const base = 'http://127.0.0.1';

    // 1. Unauthenticated health probe succeeds without leaking session telemetry
    const healthAnonRes = await request(`${base}/api/v1/relay/health`);
    assert.equal(healthAnonRes.status, 200);
    const healthAnon = (await healthAnonRes.json()) as Record<string, unknown>;
    assert.equal(healthAnon.ok, true);
    assert.equal(healthAnon.authAuthorized, false);
    assert.equal('activeSessions' in healthAnon, false);

    // 2. Unauthenticated state request is rejected with 401
    const stateAnonRes = await request(`${base}/api/v1/relay/state`);
    assert.equal(stateAnonRes.status, 401);

    // 3. Authenticated narration push increments rev and serves compact delta
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${secret}`,
    };
    const baseStateRes = await request(`${base}/api/v1/relay/state?compact=1`, { headers });
    assert.equal(baseStateRes.status, 200);
    const baseState = (await baseStateRes.json()) as { rev: number };

    const pushRes = await request(`${base}/api/v1/relay/narration`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        engine: 'claude',
        sessionId: 'cl_unit_01',
        title: 'Claude：云中继增量同步验证',
        text: '已完成云端中继服务鉴权与增量环形队列校验。',
      }),
    });
    assert.equal(pushRes.status, 200);

    const deltaRes = await request(
      `${base}/api/v1/relay/state?sinceRev=${baseState.rev}&compact=1`,
      { headers }
    );
    assert.equal(deltaRes.status, 200);
    const deltaJson = (await deltaRes.json()) as {
      changed: boolean;
      deltaOnly: boolean;
      rev: number;
      deltaEvents: Array<{ type: string; text?: string }>;
    };
    assert.equal(deltaJson.changed, true);
    assert.equal(deltaJson.deltaOnly, true);
    assert.ok(deltaJson.rev > baseState.rev);
    assert.ok(deltaJson.deltaEvents.some((d) => d.text?.includes('增量环形队列校验')));
  } finally {
    await instance.closeGracefully();
  }
});

test('Watch Light Mode and Dark Mode theme tokens satisfy WCAG AA (>= 4.5:1) contrast on active pills and surfaces', async () => {
  const { THEMES } = await import('../../utils/constants.js');

  function relLum(hex: number): number {
    const chans = [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * chans[0] + 0.7152 * chans[1] + 0.0722 * chans[2];
  }

  function contrast(a: number, b: number): number {
    const l1 = relLum(a);
    const l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  // Light Mode: jewel accents must pass >= 4.5:1 both against #ffffff button text and against light card surface
  for (const key of ['accent', 'codex', 'claude', 'antigravity', 'approval'] as const) {
    const col = THEMES.light[key];
    assert.ok(
      contrast(col, 0xffffff) >= 4.5,
      `Light theme ${key} vs white button label contrast ${contrast(col, 0xffffff).toFixed(2)} < 4.5`
    );
    assert.ok(
      contrast(col, THEMES.light.surface) >= 4.5,
      `Light theme ${key} vs white card surface contrast ${contrast(col, THEMES.light.surface).toFixed(2)} < 4.5`
    );
  }

  // Dark Mode: luminous accents must pass >= 4.5:1 both against #000000 AMOLED bg/button text and against dark card surface
  assert.equal(THEMES.dark.bg, 0x000000);
  for (const key of ['accent', 'codex', 'claude', 'antigravity', 'approval'] as const) {
    const col = THEMES.dark[key];
    assert.ok(
      contrast(col, 0x000000) >= 4.5,
      `Dark theme ${key} vs pure black button label contrast ${contrast(col, 0x000000).toFixed(2)} < 4.5`
    );
    assert.ok(
      contrast(col, THEMES.dark.surface) >= 4.5,
      `Dark theme ${key} vs dark card surface contrast ${contrast(col, THEMES.dark.surface).toFixed(2)} < 4.5`
    );
  }
});

test('Endpoint normalizer keeps plain HTTP on port 8787 in cloud_relay mode and enables HTTPS on port 443 or https:// URLs', () => {
  // Plain port 8787 VPS deployment must use http:// (not forced https://)
  const vpsHttp = normalizeEndpointConfig({
    host: '47.100.12.34',
    port: '8787',
    mode: 'cloud_relay',
    tls: 'auto',
    token: '"my-secret-token"',
  });
  assert.equal(vpsHttp.tls, false);
  assert.equal(vpsHttp.port, 8787);
  assert.equal(vpsHttp.token, 'my-secret-token');
  assert.equal(buildHttpRelayPrefix(vpsHttp), 'http://47.100.12.34:8787/api/v1/relay');

  // Port 443 reverse proxy automatically uses https:// without :443 suffix
  const nginxHttps = normalizeEndpointConfig({
    host: 'relay.example.com',
    port: '443',
    mode: 'cloud_relay',
    tls: 'auto',
  });
  assert.equal(nginxHttps.tls, true);
  assert.equal(buildHttpRelayPrefix(nginxHttps), 'https://relay.example.com/api/v1/relay');

  // Full pasted URL with https:// and custom port or path extracts host, port, and TLS cleanly
  const pastedUrl = normalizeEndpointConfig({
    host: 'https://relay.example.com:8443/api/v1/relay',
    port: '8787',
    mode: 'cloud_relay',
  });
  assert.equal(pastedUrl.host, 'relay.example.com');
  assert.equal(pastedUrl.port, 8443);
  assert.equal(pastedUrl.tls, true);
  assert.equal(buildHttpRelayPrefix(pastedUrl), 'https://relay.example.com:8443/api/v1/relay');

  // Watch bridge updateEndpoint preserves tls=false on port 8787 and tls=true on port 443
  bridge.resetAllData();
  const r8787 = bridge.updateEndpoint('47.100.12.34', 8787, 'cloud_relay');
  assert.equal(r8787.ok, true);
  assert.equal(bridge.getGateway().tls, false);

  const r443 = bridge.updateEndpoint('relay.example.com', 443, 'cloud_relay');
  assert.equal(r443.ok, true);
  assert.equal(bridge.getGateway().tls, true);
});

test('Desktop adapter .env parser and local control auth enforce Bearer secret when set and safe CLI loopback header in local-only mode', async () => {
  const { parseDotEnvText } = await import('../../desktop-agent/streamParser.mjs');
  const { verifyLocalControlAuth } = await import('../../desktop-agent/agent.mjs');

  const envMap = parseDotEnvText(`
    # RingPilot Desktop Config
    RELAY_URL="http://47.100.12.34:8787"
    export RELAY_SECRET='strong-secret-2026'
    NODE_ID=MacBook-M3Max # inline comment
  `) as Record<string, string>;
  assert.equal(envMap.RELAY_URL, 'http://47.100.12.34:8787');
  assert.equal(envMap.RELAY_SECRET, 'strong-secret-2026');
  assert.equal(envMap.NODE_ID, 'MacBook-M3Max');

  // When RELAY_SECRET is configured, Bearer token or matching X-Desktop-Token is strictly required
  assert.equal(
    verifyLocalControlAuth(
      { headers: { 'x-ringpilot-client': 'cli-push' } },
      'strong-secret-2026',
      'ui-tok-123'
    ),
    false
  );
  assert.equal(
    verifyLocalControlAuth(
      { headers: { authorization: 'Bearer strong-secret-2026' } },
      'strong-secret-2026',
      'ui-tok-123'
    ),
    true
  );

  // When RELAY_SECRET is empty (local-only mode), CLI requests without Origin pass, while browser cross-origin requests fail
  assert.equal(
    verifyLocalControlAuth(
      { headers: { 'x-ringpilot-client': 'cli-push' } },
      '',
      'ui-tok-123'
    ),
    true
  );
  assert.equal(
    verifyLocalControlAuth(
      { headers: { 'x-ringpilot-client': 'cli-push', origin: 'https://evil.example' } },
      '',
      'ui-tok-123'
    ),
    false
  );
});

test('scrollMath advances circular spindle lists 1 item at a time instead of multi-item page jumps', async () => {
  const { clampListOffset, stepListOffset, resolveInitialOffset } = await import(
    '../../utils/scrollMath.js'
  );

  // 5 sessions across 3 visible spindle slots: [0,1,2] -> [1,2,3] -> [2,3,4]
  const w0 = clampListOffset(0, 5, 3);
  assert.equal(w0.offset, 0);
  assert.equal(w0.maxOffset, 2);
  assert.equal(w0.totalSteps, 3);
  assert.equal(w0.rangeLabel, '1-3 / 5');
  assert.equal(w0.canUp, false);
  assert.equal(w0.canDown, true);

  const down1 = stepListOffset(0, 1, 5, 3, false);
  assert.deepEqual(down1, { changed: true, nextOffset: 1, motion: 'roll-down' });
  assert.equal(clampListOffset(down1.nextOffset, 5, 3).rangeLabel, '2-4 / 5');

  const down2 = stepListOffset(1, 1, 5, 3, false);
  assert.deepEqual(down2, { changed: true, nextOffset: 2, motion: 'roll-down' });
  assert.equal(clampListOffset(down2.nextOffset, 5, 3).rangeLabel, '3-5 / 5');

  // At bottom boundary (offset=2), further down does not advance unless wrap=true
  assert.equal(stepListOffset(2, 1, 5, 3, false).changed, false);
  assert.deepEqual(stepListOffset(2, 1, 5, 3, true), {
    changed: true,
    nextOffset: 0,
    motion: 'roll-up',
  });

  // Pulling downward (delta = -1) shifts back 1 item at a time: 2 -> 1 -> 0
  const up1 = stepListOffset(2, -1, 5, 3, false);
  assert.deepEqual(up1, { changed: true, nextOffset: 1, motion: 'roll-up' });
  const up2 = stepListOffset(1, -1, 5, 3, false);
  assert.deepEqual(up2, { changed: true, nextOffset: 0, motion: 'roll-up' });
  assert.equal(stepListOffset(0, -1, 5, 3, false).changed, false);

  // Legacy page parameter compatibility
  assert.equal(resolveInitialOffset({ offset: 1 }, 3), 1);
  assert.equal(resolveInitialOffset({ page: 1 }, 3), 3);
});

test('dragPhysics emits continuous 1-by-1 item steps during pointermove, suppresses post-drag click, and keeps stage stationary on intra-page motions', async () => {
  const { beginDrag, createDragTracker, finishDrag, updateDrag } = await import('./dragPhysics');
  const { isIntraPageScopedMotion } = await import('./ui');

  const tracker = createDragTracker();

  // 1. Short tap (< 7px) is not a drag -> allows normal button click
  beginDrag(tracker, 1, 240, 220);
  const tapMove = updateDrag(tracker, 243, 222);
  assert.equal(tapMove.didDrag, false);
  const tapEnd = finishDrag(tracker, 243, 222);
  assert.deepEqual(tapEnd, { wasDrag: false, finalGesture: null });

  // 2. Continuous downward drag (+116px) emits two -1 steps live during pointermove and no duplicate step on pointerup
  beginDrag(tracker, 2, 240, 150);
  const dragStep1 = updateDrag(tracker, 242, 210); // +60px -> 1 step (-1) + +8px residual
  assert.equal(dragStep1.didDrag, true);
  assert.deepEqual(dragStep1.verticalSteps, [-1]);
  assert.ok(dragStep1.liveOffsetY > 0);

  const dragStep2 = updateDrag(tracker, 243, 266); // +116px total -> second step (-1)
  assert.deepEqual(dragStep2.verticalSteps, [-1]);

  const dragEnd = finishDrag(tracker, 243, 266);
  assert.deepEqual(dragEnd, { wasDrag: true, finalGesture: null });

  // 3. Quick 36px upward flick (< 52px continuous threshold) commits 1 'up' gesture on pointerup
  beginDrag(tracker, 3, 240, 250);
  updateDrag(tracker, 240, 214);
  const flickEnd = finishDrag(tracker, 240, 214);
  assert.deepEqual(flickEnd, { wasDrag: true, finalGesture: 'up' });

  // 4. Intra-page scroll & tab motions are strictly scoped (never whole-stage animations)
  assert.equal(isIntraPageScopedMotion('roll-down'), true);
  assert.equal(isIntraPageScopedMotion('roll-up'), true);
  assert.equal(isIntraPageScopedMotion('tab-left'), true);
  assert.equal(isIntraPageScopedMotion('tab-right'), true);
  assert.equal(isIntraPageScopedMotion('slide-left'), true);
  assert.equal(isIntraPageScopedMotion('slide-right'), true);
  assert.equal(isIntraPageScopedMotion('push'), false);
  assert.equal(isIntraPageScopedMotion('pop'), false);
});

test('crownDetent maps 9-dot circular bezel scale, 3-tier optical profile, directional wave path, rim hit-testing, and linear motor haptics', async () => {
  const {
    buildDetentWaveIndices,
    classifyDotSelection,
    computeCrownArcProfile,
    computeDetentFocusIndex,
    hitTestCrownArcDot,
    mapDotToStepIndex,
  } = await import('../../utils/crownDetent.js');
  const { Vibrator, onHapticEvent } = await import('./sensor');

  // 1. Focus index mapping across 9 dots: 3 steps map cleanly to 0 -> 4 -> 8; single step anchors at center dot 4
  assert.equal(computeDetentFocusIndex(0, 3, 9), 0);
  assert.equal(computeDetentFocusIndex(1, 3, 9), 4);
  assert.equal(computeDetentFocusIndex(2, 3, 9), 8);
  assert.equal(computeDetentFocusIndex(0, 1, 9), 4);

  // 2. Inverse dot-to-step seek mapping & subdetent vs boundary classification across 9 dots
  assert.equal(mapDotToStepIndex(0, 9, 3), 0);
  assert.equal(mapDotToStepIndex(4, 9, 3), 1);
  assert.equal(mapDotToStepIndex(8, 9, 3), 2);
  assert.equal(classifyDotSelection(0, 9, 0, 3).action, 'boundary');
  assert.equal(classifyDotSelection(0, 9, 0, 3).edge, 'top');
  assert.equal(classifyDotSelection(1, 9, 0, 3).action, 'subdetent');
  assert.equal(classifyDotSelection(4, 9, 1, 3).action, 'subdetent');
  assert.equal(classifyDotSelection(6, 9, 1, 3).action, 'step');
  assert.equal(classifyDotSelection(8, 9, 2, 3).action, 'boundary');
  assert.equal(classifyDotSelection(8, 9, 2, 3).edge, 'bottom');

  // 3. 3-tier optical profile & strict circular bezel clearance (all 9 dots stay y < 35px, never overlapping y=36 gateway bar)
  const profile = computeCrownArcProfile({
    count: 9,
    lit: 9,
    r: 224,
    startDeg: -108,
    endDeg: -72,
    size: 5,
    current: 1,
    total: 3,
  });
  assert.equal(profile.focusIndex, 4);
  assert.equal(profile.dots.length, 9);
  assert.equal(profile.dots[4].role, 'active');
  assert.equal(profile.dots[3].role, 'neighbor');
  assert.equal(profile.dots[5].role, 'neighbor');
  assert.equal(profile.dots[0].role, 'lit');
  assert.ok(profile.dots[4].size > profile.dots[3].size);
  assert.ok(profile.dots[3].size > profile.dots[0].size);
  for (const d of profile.dots) {
    assert.ok(d.y + d.size / 2 < 35, `Dot ${d.index} bottom ${d.y + d.size / 2} encroaches y=35`);
  }

  // 4. Directional ratchet wave path & circular rim hit-testing
  assert.deepEqual(buildDetentWaveIndices(0, 4, 9, 1), [0, 1, 2, 3, 4]);
  assert.deepEqual(buildDetentWaveIndices(8, 4, 9, -1), [8, 7, 6, 5, 4]);
  assert.deepEqual(buildDetentWaveIndices(3, 3, 9, 1), [2, 3]);

  assert.equal(hitTestCrownArcDot(profile.dots[0].x, profile.dots[0].y, { count: 9 }), 0);
  assert.equal(hitTestCrownArcDot(240, 16, { count: 9 }), 4);
  assert.equal(hitTestCrownArcDot(profile.dots[8].x, profile.dots[8].y, { count: 9 }), 8);
  assert.equal(hitTestCrownArcDot(240, 46, { count: 9 }), -1); // Below y=35 gateway bar does not hit 9-dot arc

  // 5. Linear motor tactile pulse emission (both dot-free clean bezel haptics & explicit dot metadata)
  const { hapticCrownTick } = await import('../../utils/haptics.js');
  const { pulseRingArcBoundary } = await import('./ui');
  const seenEvents: Array<{ kind: string; dotIndex?: number; edge?: string; durationMs?: number }> = [];
  const unsub = onHapticEvent((evt) => {
    seenEvents.push({
      kind: evt.kind,
      dotIndex: evt.dotIndex,
      edge: evt.edge,
      durationMs: evt.durationMs,
    });
  });

  // Clean bezel (0 ring dots): crown tick and boundary stop emit crisp 18ms / 32ms haptics with dotIndex === undefined
  hapticCrownTick();
  pulseRingArcBoundary('down');

  const vib = new Vibrator();
  vib.triggerCrownDetent({ kind: 'tick', dotIndex: 4, totalDots: 9, durationMs: 18 });
  vib.triggerCrownDetent({ kind: 'boundary', edge: 'bottom', dotIndex: 8, totalDots: 9, durationMs: 32 });
  unsub();

  assert.ok(seenEvents.some((e) => e.kind === 'tick' && e.dotIndex === undefined && e.durationMs === 18));
  assert.ok(
    seenEvents.some(
      (e) => e.kind === 'boundary' && e.edge === 'bottom' && e.dotIndex === undefined && e.durationMs === 32
    )
  );
  assert.ok(seenEvents.some((e) => e.kind === 'tick' && e.dotIndex === 4));
  assert.ok(seenEvents.some((e) => e.kind === 'boundary' && e.dotIndex === 8));
});

test('messageFormat structures raw AI broadcasts into formatted stages, clauses, commands, targets, and multi-step workflows', async () => {
  const {
    buildSessionWorkflow,
    classifyMessageStage,
    formatNarrationMessage,
    splitMessageClauses,
  } = await import('../../utils/messageFormat.js');

  bridge.resetAllData();
  const agSession = bridge.getSessionById('ag_ws_01');
  assert.ok(agSession);

  // 1. Multi-message approval session builds 4 ordered steps (01..04) with accurate stages, commands, and statuses
  const wf = buildSessionWorkflow(agSession, 2);
  assert.equal(wf.totalSteps, 4);
  assert.equal(wf.focusedStepIdx, 2);
  assert.equal(wf.steps[0].no, '01');
  assert.equal(wf.steps[0].phase, '定位分析');
  assert.equal(wf.steps[0].status, 'done');
  assert.equal(wf.steps[1].no, '02');
  assert.equal(wf.steps[1].phase, '代码变更');
  assert.equal(wf.steps[2].no, '03');
  assert.equal(wf.steps[2].phase, '校验通过');
  assert.equal(wf.steps[2].isFocused, true);
  assert.ok(wf.steps[2].verification.includes('16 个单元测试'));
  assert.equal(wf.steps[3].no, '04');
  assert.equal(wf.steps[3].phase, '待批确认');
  assert.equal(wf.steps[3].status, 'pending');
  assert.equal(wf.steps[3].command, agSession.pendingApproval.command);

  // 2. Single narration message formatting decomposes clauses and extracts target file & verification summary
  const claudeSession = bridge.getSessionById('cl_code_03');
  assert.ok(claudeSession);
  const fmtClaude = formatNarrationMessage(
    claudeSession.narrations[claudeSession.narrations.length - 1],
    claudeSession,
    { isLatest: true }
  );
  assert.equal(fmtClaude.stageKey, 'verify');
  assert.equal(fmtClaude.stageLabel, '测试校验');
  assert.equal(fmtClaude.clauses.length, 3);
  assert.ok(fmtClaude.target.includes('src/ledger/idempotency.ts'));
  assert.ok(fmtClaude.verification.includes('+76/-23'));

  // 3. Single-message / newly dispatched session automatically decomposes into >= 2 structured workflow steps
  const dispatched = bridge.dispatchPrompt('codex', '修复登录接口并发锁，补充 3 个边界单测', '');
  assert.ok(dispatched);
  const singleWf = buildSessionWorkflow(dispatched);
  assert.ok(singleWf.totalSteps >= 2);
  assert.equal(singleWf.steps[0].no, '01');
  assert.equal(singleWf.steps[0].phase, '上下文就绪');
  assert.equal(singleWf.focusedStepIdx, singleWf.totalSteps - 1);

  assert.equal(splitMessageClauses('已改完鉴权中间件，正在运行 8 个回归单测。').length, 2);
  assert.equal(classifyMessageStage('正在运行 8 个回归单元测试...', {}, false).label, '测试校验');
  assert.equal(classifyMessageStage('收到手表追加指令，开始运行测试套件', {}, true).key, 'dispatch');
});

