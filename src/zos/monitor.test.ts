import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { build } from 'vite';
import { createMonitorSide } from '../../app-side/monitor-side.js';
import { readMonitorConfig } from '../../app-side/monitor-config.js';
import { parseMonitorHook, publishMonitorBatch, queueMonitorEvent } from '../../desktop-agent/monitor.mjs';
import { createRelayServer } from '../../relay-server/server.mjs';
import { MONITOR_SETTINGS, emptyMonitorSnapshot, mapMonitorSnapshot, splitMonitorState } from '../../utils/monitorProtocol.js';
import { createBleReassembler, splitBleFrames } from '../../utils/bleCodec.js';
import { ZEPP_SHAKE, encodeZeppFrame, decodeZeppFrame } from '../../utils/zeppChannel.js';
import { readWatchSnapshot, startMonitorReceiver } from '../../utils/monitorReceiver.js';
import { createWatchMonitor } from '../../utils/watchMonitor.js';
import { backgroundTestStatus, createBackgroundTest, requestBackgroundTest } from '../../utils/backgroundTest.js';
import * as simulatedBle from './ble';
import { pushSideEventToWatch, setBridgeInterceptor, setSimulatedBleConnected } from './ble';
import { relayTestClient } from './relayTestClient';
import { LocalStorage } from './storage';

const BASE = 'https://relay.example.test';
const READER = 'test-reader-only-secret';
const PUBLISHER = 'test-publish-only-secret';
const readHeaders = { Authorization: `Bearer ${READER}` };
const relayConfig = { publishToken: PUBLISHER, readToken: READER, dataDir: '' };

async function loadWatchModule(entry: string, modules: Record<string, unknown>, globals: Record<string, unknown>) {
  const bundle = await build({configFile: false, logLevel: 'error', build: {
    write: false, lib: {entry: path.resolve(entry), formats: ['cjs'], fileName: 'module'},
    rollupOptions: { external: (id: string) => id.startsWith('@zos/') },
  }});
  const out = Array.isArray(bundle) ? bundle[0] : bundle;
  assert.ok('output' in out);
  const code = out.output.find(x => x.type === 'chunk');
  assert.ok(code && code.type === 'chunk');
  runInNewContext(code.code, { require: (id: string) => modules[id], setTimeout, clearTimeout, setInterval, clearInterval,
    Uint8Array, ArrayBuffer, DataView, TextEncoder, TextDecoder, ...globals });
}

test('Linux collectors read activity from existing client sessions without hooks', { skip: process.platform !== 'linux' }, () => {
  execFileSync('python3', ['-B', 'desktop-agent/test_open_sessions.py'], { stdio: 'pipe' });
});

test('native directory, session and detail pages preserve distinct paths and stable rows under live updates', async () => {
  const now = Date.now();
  const first = Array.from({length: 4}, (_, n) => ({ id: 'c' + n, project: '~/alpha/repo', open: true,
    title: '任务' + n, engine: n === 3 ? 'claude' : 'codex', state: 'running', status: 'running',
    phase: '修改文件', updatedAt: now, narrations: [{ at: now, text: '计划完成 2/3 项' }],
    commentary: [] as {at: number; text: string}[] }));
  const inventory = [...first, {...first[0], id: 'b', project: '~/beta/repo'}, {...first[0], id: 'h', open: false}];
  let sessions: typeof inventory = [];
  const state = () => ({sessions, connection: 'connected', workerOnline: true});
  let refresh = () => {};
  let route = {url: '', params: ''};
  type PageCode = {onInit(p: string): void; build(): void; onDestroy(): void};
  async function mount(url: string, params = '') {
    let page!: PageCode;
    type Row = {text: string; visible: boolean; click?: () => void};
    const rows: Row[] = [];
    const buttonCaptionsAtCreation: string[] = [];
    const modules = {
      '@zos/interaction': {}, '@zos/storage': {}, '@zos/utils': {px: (v: number) => v},
      '@zos/router': {push: (value: typeof route) => { route = value; }},
      '@zos/ui': { align: {}, event: {CLICK_UP: 'click'}, widget: {BUTTON: 'button', TEXT: 'text', FILL_RECT: 'rect'},
        text_style: {}, prop: {VISIBLE: 'visible', MORE: 'more', TEXT: 'text'},
        createWidget(type: string, opts: { text?: string; click_func?: () => void }) {
          const row: Row = { text: opts.text || '', visible: true, click: opts.click_func }; rows.push(row);
          if (type === 'button') buttonCaptionsAtCreation.push(row.text);
          return {
            addEventListener(_event: unknown, cb: () => void) { row.click = cb; },
            setProperty(name: string, v: Record<string, unknown> | string | boolean) {
              if (name === 'visible' && typeof v === 'boolean') row.visible = v;
              if (name === 'text' && typeof v === 'string') row.text = v;
              if (name === 'more' && typeof v === 'object' && typeof v.text === 'string') {
                // Zepp requires the layout fields on a bulk BUTTON update.
                if (type !== 'button' || ['x', 'y', 'w', 'h'].every(k => k in v)) row.text = v.text;
              }
            },
          };
        }},
    };
    const monitor = { subscribe: (render: (s: ReturnType<typeof state>) => void) => {
      refresh = () => render(state()); refresh(); return () => {};
    } };
    await loadWatchModule(url + '.js', modules, {Page(s: PageCode) { page = s; }, getApp: () => ({globalData: {monitor}})});
    page.onInit(params); page.build();
    return { labels: () => rows.filter(r => r.visible).map(r => r.text), buttonCaptionsAtCreation,
      tap(label: string) { const row = rows.find(r => r.visible && r.text === label && r.click); assert.ok(row); row.click!(); },
      close: () => page.onDestroy() };
  }
  let ui = await mount('page/monitor-home');
  assert.ok(ui.labels().includes('暂无打开的项目'));
  sessions = inventory; refresh();
  assert.ok(ui.labels().includes('~/alpha/repo') && ui.labels().includes('~/beta/repo'));
  assert.ok(ui.buttonCaptionsAtCreation.every(label => label.trim()), 'A pill must have a caption at creation');
  assert.ok(ui.labels().includes('4 个会话 · 4 个进行中'));
  const created = ui.buttonCaptionsAtCreation.length;
  sessions = []; refresh();
  assert.ok(ui.labels().includes('暂无打开的项目') && !ui.labels().includes('~/beta/repo'));
  sessions = inventory; refresh();
  assert.equal(ui.buttonCaptionsAtCreation.length, created, 'Rows are reused after a refresh');
  ui.tap('~/alpha/repo'); ui.close();
  assert.equal(route.url, 'page/monitor-project');
  ui = await mount(route.url, route.params);
  ui.tap('下页'); assert.ok(ui.labels().includes('任务3'));
  sessions = sessions.slice().reverse(); refresh();
  assert.ok(ui.labels().includes('任务3'));
  ui.tap('任务3'); ui.close();
  assert.equal(route.url, 'page/session');
  ui = await mount(route.url, route.params);
  assert.ok(ui.labels().includes('目录  ~/alpha/repo'));
  assert.ok(ui.labels().includes('Claude · 已打开'));
  ui.tap('进度播报'); assert.ok(ui.labels().includes('暂无助手进度播报'));
  ui.tap('活动记录');
  assert.ok(ui.labels().some(s => s.includes('计划完成 2/3 项')));
  ui.tap('任务概况');
  assert.ok(ui.labels().includes('目录  ~/alpha/repo'));
  ui.close();

  const longTitle = '核对' + '手表上的项目目录和任务名称'.repeat(4);
  sessions = [{...first[0], id: 'c123456', project: ' ', title: '\t'},
    {...first[1], project: ' ', title: longTitle}];
  ui = await mount('page/monitor-home');
  ui.tap('目录未上报'); ui.close();
  ui = await mount(route.url, route.params);
  assert.ok(ui.labels().includes('会话 123456'));
  const shortened = ui.labels().find(label => label.startsWith('核对') && label.endsWith('…'));
  assert.ok(shortened && shortened.length < longTitle.length);
  ui.tap(shortened); ui.close();
  assert.equal(JSON.parse(route.params).id, first[1].id);

  const longUpdate = {at: now, text: '正在核对目录。' + '这条播报要分多页阅读。'.repeat(14)};
  sessions = [first[1]];
  ui = await mount(route.url, route.params);
  assert.ok(ui.labels().includes('目录  ~/alpha/repo'));
  sessions = [{...first[1], commentary: [longUpdate]}]; refresh();
  assert.ok(ui.labels().some(s => s.includes('正在核对目录')));
  ui.tap('下页');
  const laterPage = ui.labels();
  sessions = [{...first[1], commentary: [longUpdate, {at: now+1000, text: '已对齐目录。'}]}]; refresh();
  assert.deepEqual(ui.labels(), laterPage);
  ui.tap('上页'); assert.ok(ui.labels().some(s => s.includes('已对齐目录。')));
  ui.tap('任务概况'); assert.ok(ui.labels().includes('目录  ~/alpha/repo'));
  ui.close();
});

test('long Chinese progress updates survive native BLE framing across a full directory', () => {
  const sessions = Array.from({length: 6}, (_, id) => ({id: String(id), commentary: Array.from({length: 3}, (_, i) =>
    ({ at: 100 + i, text: '测'.repeat(316) + '🪐' + id + i }))}));
  const parts = splitMonitorState({type:'MONITOR_STATE', rev:4, streamId:'stream', connection:'connected', sessions});
  assert.ok(parts.length > 1);
  const receiver = createBleReassembler(true);
  const decoded = [];
  for (const part of parts) {
    const frames = splitBleFrames(JSON.stringify(part), 180, true);
    let received;
    for (const frame of frames) received = receiver.pushFrame(frame);
    assert.ok(received?.complete && received.text);
    decoded.push(...JSON.parse(received.text).sessions);
  }
  assert.deepEqual(decoded, sessions);
});

test('watch keeps at most sixteen distinct timestamped activities per session on the same relay stream', () => {
  const packet = (streamId: string, n: number, start: number) => ({
    streamId, connection: 'connected', rev: n, sessions: [{id: 'one',
      narrations: Array.from({length: 5}, (_, i) => ({at: start + i, text: '活动' + (start + i)}))}]
  });
  let snapshot = { ...emptyMonitorSnapshot(), sessions: [] as ReturnType<typeof packet>['sessions'] };
  for (let i = 0; i < 6; i++) snapshot = mapMonitorSnapshot(packet('a', i + 1, i * 4 + 1), snapshot, 100);
  assert.equal(snapshot.sessions[0].narrations.length, 16);
  assert.equal(snapshot.sessions[0].narrations[0].at, 10);
  assert.equal(snapshot.sessions[0].narrations.at(-1)?.at, 25);
  const reset = mapMonitorSnapshot(packet('b', 1, 30), snapshot, 101);
  assert.equal(reset.sessions[0].narrations.length, 5);
});

test('existing watch packets carry real inventory progress and merge later hooks without replaying notifications', async () => {
  const relay = createRelayServer(relayConfig);
  const client = relayTestClient(relay.server);
  const at = Date.now() - 1000;
  const hook = parseMonitorHook('codex', { session_id: 'already-open', hook_event_name: 'PostToolUse', tool_name: 'Read' });
  assert.ok(hook);
  const codex = {
    engine: 'codex', sessionId: hook.sessionId, title: 'Release', project: 'watch', state: 'running', updatedAt: at + 1,
    progress: [{ kind: 'search', at }, { kind: 'plan', done: 1, total: 3, at: at + 1, raw: 'private' }],
    commentary: [{at, text: '我找到了翻页时丢失目录名的原因。', raw: 'private'}],
  };
  const gravity = {
    engine: 'antigravity', sessionId: 'a'.repeat(32), title: '', project: '', state: 'open', updatedAt: at,
    progress: [{ kind: 'steps', count: 37, at }],
  };
  const post = (openSessions: unknown[], events: unknown[] = []) => client(BASE + '/api/v1/relay/worker/sync', {
    method: 'POST', headers: { Authorization: 'Bearer ' + PUBLISHER },
    body: JSON.stringify({ nodeId: 'pc', events, openSessions }),
  });
  const read = async (details = false) => (await client(BASE + '/api/v1/relay/state?compact=1' +
    (details ? '&commentary=1' : ''), { headers: readHeaders })).json();
  try {
    assert.equal((await post([codex, gravity])).status, 200);
    const live = await read();
    assert.deepEqual(live.sessions[0].narrations.map((r: { text: string }) => r.text), ['搜索资料', '计划完成 1/3 项']);
    assert.equal(live.sessions[0].phase, '计划完成 1/3 项');
    assert.equal(live.sessions[1].phase, '已记录至第 37 步');
    assert.ok(!JSON.stringify(live).includes('private'));
    assert.deepEqual(live.alerts, []);
    assert.ok(!('commentary' in live.sessions[0]));
    const expected = [{at, text: codex.commentary[0].text}];
    assert.deepEqual((await read(true)).sessions[0].commentary, expected);
    await post([codex, gravity]);
    assert.equal((await read()).rev, live.rev);
    await post([codex, gravity], [hook]);
    const merged = await read();
    assert.equal(merged.sessions[0].phase, '已读取资料');
    assert.equal(merged.sessions[0].narrations.length, 3);
    assert.deepEqual(merged.alerts, []);
    assert.equal((await post([{ ...codex, progress: [{ kind: 'unknown', at }] }])).status, 400);
    assert.equal((await read()).rev, merged.rev);
    assert.equal((await post([{...codex, commentary:[{at, text:'长'.repeat(321)}]}])).status, 400);
    await post([{...codex, commentary:[]}]);
    assert.deepEqual((await read(true)).sessions[0].commentary, expected);
    await post([]);
    assert.deepEqual((await read(true)).sessions[0].commentary, expected);
    assert.equal((await read()).sessions[0].commentary, undefined);
    assert.deepEqual((await read()).alerts, []);
  } finally { await relay.closeGracefully(); }
});

test('phone entry registers in a bundled script with only Zepp globals', async () => {
  const output = await build({
    configFile: false, logLevel: 'error',
    build: { write: false, lib: { entry: path.resolve('app-side/index.js'), formats: ['cjs'], fileName: 'app-side' } },
  });
  const bundle = Array.isArray(output) ? output[0] : output;
  assert.ok('output' in bundle);
  const chunk = bundle.output.find((item) => item.type === 'chunk');
  assert.ok(chunk && chunk.type === 'chunk');
  let registered = false;
  runInNewContext(chunk.code, { AppSideService(app: { onInit: unknown }) { registered = typeof app.onInit === 'function'; } });
  assert.equal(registered, true);
});

test('a page giving up BLE after native service startup cannot disconnect its replacement', async () => {
  let running = false;
  let tick = () => {};
  let disconnects = 0;
  let pageTimer = false;
  const prefs = new LocalStorage();
  prefs.setItem('ringpilot.backgroundSince', 0);
  const modules = {
    '@zos/app': {getPackageInfo: () => ({appId: 1121556}), queryPermission: () => [2]},
    '@zos/ble': {...simulatedBle, disConnect() { disconnects++; simulatedBle.disConnect(); }},
    '@zos/app-service': {getAllAppServices: () => running ? ['app-service/monitor'] : []},
    '@zos/storage': {LocalStorage}, '@zos/alarm': {},
  };
  const exports = {} as {createWatchMonitor: typeof createWatchMonitor};
  await loadWatchModule('utils/watchMonitor.js', modules, {exports,
    setInterval(fn: () => void) { tick = fn; pageTimer = true; return 1; },
    clearInterval() { pageTimer = false; },
  });
  const ui = exports.createWatchMonitor();
  const release = ui.subscribe(() => {});
  const since = Date.now() - 1000;
  prefs.setItem('ringpilot.backgroundSince', since);
  running = true; // A native alarm restored the service between two UI registry reads.
  let notified = 0;
  const owner = startMonitorReceiver(since, () => {}, () => { notified++; return true; });
  try {
    tick();
    release(); // App and its service may still exist after the last page disappears.
    assert.equal(disconnects, 0);
    assert.equal(pageTimer, false);
    pushSideEventToWatch({type:'MONITOR_NOTICE', event:{id:'late', sessionId:'codex:a', phase:'本轮结束', at:since + 1}});
    assert.equal(notified, 1);
  } finally { ui.close(); owner.close(); prefs.removeItem('ringpilot.backgroundSince'); }
});

test('a native minute requests real relay state without phone JS timers and delivers an alert during a large transfer', async () => {
  const storage = new Map([[MONITOR_SETTINGS.url, BASE], [MONITOR_SETTINGS.token, READER]]);
  const listeners = new Map<string, (bytes?: ArrayBuffer) => void>();
  const decoded = createBleReassembler(false);
  const packets: {type: string; event?: {id: string}}[] = [];
  const requests: string[] = [];
  const now = Date.now();
  const alert = {id:'new-end', sessionId:'codex:' + 'c'.repeat(32), engine:'codex', at:now, phase:'本轮结束', project:'测试'.repeat(28)};
  const rows = Array.from({length:9}, (_, n) => ({id:String(n), project:'目录'.repeat(20), open:true}));
  let closed = false;
  let service!: {onInit():void; onDestroy():void};
  const modules = {};
  await loadWatchModule('app-side/index.js', modules, {
    AppSideService(s: typeof service) { service = s; },
    settings:{settingsStorage:{getItem:(k:string) => storage.get(k), setItem:(k:string,v:string) => storage.set(k,v)}},
    messaging:{peerSocket:{
      addListener:(name:string, cb:(bytes?:ArrayBuffer)=>void) => listeners.set(name, cb),
      removeListener:(name:string) => listeners.delete(name),
      send(bytes:ArrayBuffer) { const part = decoded.pushFrame(bytes); if (part.complete && part.text) packets.push(JSON.parse(part.text)); },
    }},
    setTimeout:() => 1, clearTimeout() {}, // The phone can process a BLE message, but JS timers never fire.
    fetch:async (opts:{url:string}) => {
      requests.push(opts.url);
      return {status:200,body:JSON.stringify({ok:true, streamId:'dial', rev:closed ? 2 : 1,
        sessions:rows, workerOnline:true, alerts:closed ? [alert] : []})};
    },
    console:{log(){}},
  });
  function send(packet: object) {
    for (const frame of splitBleFrames(JSON.stringify(packet), 180, false)) listeners.get('message')!(frame);
  }
  try {
    service.onInit();
    send({type:'MONITOR_HELLO', notifySince:now - 500});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, 1);
    closed = true;
    send({type:'MONITOR_PULL', notifySince:now - 500});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(new URL(requests.at(-1)!).searchParams.get('waitMs'), '0');
    assert.equal(requests.length, 2);
    assert.deepEqual(packets.filter(p => p.type === 'MONITOR_NOTICE').map(p => p.event?.id), [alert.id]);
    assert.equal(packets.filter(p => p.type === 'MONITOR_PULSE').length, 2);
    listeners.get('close')?.();
    send({type:'MONITOR_HELLO', notifySince:now - 500});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, 3);
  } finally { service.onDestroy(); }
});

test('an explicitly requested background test needs a fresh phone update or reports an unresponsive link', () => {
  const sent: string[] = [];
  const send = (n: { content: string }) => { sent.push(n.content); return 7; };
  const check = createBackgroundTest(send);
  const at = Date.now();
  requestBackgroundTest(at);
  const cached = { connection: 'connected', workerOnline: true, receivedAt: at - 20, fromBackground: true };
  check(cached, at + 9000);
  assert.deepEqual(sent, []);
  check({ ...cached, receivedAt: at + 10000, fromBackground: false }, at + 14000);
  assert.deepEqual(sent, []);
  check({ ...cached, receivedAt: at + 17000 }, at + 19000);
  createBackgroundTest(send)(cached, at + 76000);
  assert.deepEqual(sent, ['已收到手机同步，电脑在线']);
  assert.equal(backgroundTestStatus(at + 360000), '通知已发 · 手机已同步');
  requestBackgroundTest(at + 90000);
  check(cached, at + 156000);
  assert.equal(sent[1], '手表已执行测试，尚未收到手机同步');
  requestBackgroundTest(0);
});

test('the watch wakes a reclaimed service on the dial and delivers a completion missed while disconnected exactly once', async () => {
  type Service = { onInit: (arg: string) => void; onEvent: (arg: string) => void; onDestroy: () => void };
  type Options = { url: string; file: string; param: string; complete_func: (arg: { result: boolean }) => void };
  let service!: Service;
  let wake!: Service;
  let running = false;
  let granted = false;
  let bleUnavailable = true;
  let minute: () => void = () => {};
  const appData = {};
  const getApp = () => ({ _options: { globalData: appData } });
  let watchTime = Date.now();
  const watchGlobals = {getApp, Date: class extends Date { static now() { return watchTime; } }};
  const notices: { title: string; actions: { file: string }[] }[] = [];
  const modules: Record<string, unknown> = {
    '@zos/storage': { LocalStorage: class extends LocalStorage {
      constructor(private file = '') { super(file); }
      setItem(key: string, value: unknown) {
        if (running && this.file === 'ringpilot-monitor-state') throw new Error('screen-on background write');
        super.setItem(key, value);
      }
    } },
    '@zos/alarm': { set: () => 0 },
    '@zos/ble': { ...simulatedBle, createConnect(cb: Parameters<typeof simulatedBle.createConnect>[0]) {
      if (running && bleUnavailable) throw new Error('BLE busy during handover');
      simulatedBle.createConnect(cb);
    } },
    '@zos/sensor': { Time: class { onPerMinute(cb: () => void) { minute = cb; } offPerMinute() {} } },
    '@zos/app': {
      getPackageInfo: () => ({ appId: 1121556 }),
      queryPermission: () => [granted ? 2 : 0],
      requestPermission: (o: { callback: (value: number[]) => void }) => { granted = true; o.callback([2]); return 0; },
    },
    '@zos/app-service': {
      getAllAppServices: () => running ? ['app-service/monitor'] : ['app-service/monitor-wake.bin'],
      start: (o: Options) => {
        assert.equal(o.url, 'app-service/monitor');
        assert.equal(o.file, o.url);
        if (running) service.onEvent(o.param);
        else { running = true; service.onInit(o.param); }
        o.complete_func({ result: true }); return 0;
      },
      stop: () => { throw new Error('UI closed the background service'); },
    },
    '@zos/notification': { notify: (n: typeof notices[number]) => { notices.push(n); return notices.length; } },
  };
  await loadWatchModule('app-service/monitor.js', modules, {...watchGlobals, AppService: (s: Service) => { service = s; }});
  await loadWatchModule('app-service/monitor-wake.js', modules, {...watchGlobals, AppService: (s: Service) => { wake = s; }});
  const exports = {} as {createWatchMonitor: typeof createWatchMonitor};
  await loadWatchModule('utils/watchMonitor.js', modules, {...watchGlobals, exports});
  const relay = createRelayServer(relayConfig);
  const client = relayTestClient(relay.server);
  const settings = new Map([[MONITOR_SETTINGS.url, BASE], [MONITOR_SETTINGS.token, READER]]);
  const phone = createMonitorSide({ getItem: (k: string) => settings.get(k), setItem: (k: string, v: string) => settings.set(k, v) },
    async ({url, ...opts}: RequestInit & {url: string}) => {
      const res = await client(url.replace('&waitMs=8000', ''), opts);
      return {status: res.status, body: await res.text()};
    }, pushSideEventToWatch);
  const hello: number[] = [];
  let pulls = 0;
  let latestRead: Promise<unknown> = Promise.resolve();
  setBridgeInterceptor(async (p) => {
    if (p.type === 'MONITOR_HELLO') hello.push((p as unknown as {notifySince: number}).notifySince);
    const requested = phone.receive(p);
    if (requested && p.type === 'MONITOR_PULL') { pulls++; latestRead = phone.poll(true); }
    return null;
  });
  const foreground = exports.createWatchMonitor();
  const row = { engine: 'codex', sessionId: '9'.repeat(32), title: 'Watch', project: 'test' };
  const post = async (state: string, at: number) => {
    const r = await client(BASE + '/api/v1/relay/worker/sync', {method: 'POST', headers: { Authorization: 'Bearer ' + PUBLISHER },
      body: JSON.stringify({nodeId: 'pc', events: [], openSessions: [{ ...row, state, updatedAt: at, progress: [{kind: state, at}] }]})});
    assert.equal(r.status, 200);
  };
  try {
    foreground.subscribe(() => {});
    assert.equal(hello.at(-1), 0);
    foreground.toggleBackground();
    assert.ok(granted && running);
    foreground.close();
    assert.equal(hello.at(-1), 0);
    bleUnavailable = false;
    minute();
    assert.ok(hello.at(-1)! > 0);
    await post('running', Date.now());
    await phone.poll();
    const handshakeCount = hello.length;
    const reopened = exports.createWatchMonitor();
    try {
      const views: { connection: string; workerOnline: boolean; backgroundEnabled: boolean }[] = [];
      reopened.subscribe((view: typeof views[number]) => views.push(view));
      assert.equal(views[0].connection, 'connected');
      assert.equal(views[0].workerOnline, true);
      assert.equal(views[0].backgroundEnabled, true);
    } finally { reopened.close(); }
    assert.equal(hello.length, handshakeCount);
    watchTime += 60000;
    minute();
    await latestRead;
    assert.equal(pulls, 1);
    assert.equal(hello.length, handshakeCount);
    assert.equal(new LocalStorage('ringpilot-monitorExecution').getItem<{at:number}>('record')?.at, watchTime);
    simulatedBle.disConnect(); // The OS drops the native callback without delivering a disconnect event.
    watchTime += 120000;
    service.onEvent('rp_tick');
    assert.ok(hello.length > handshakeCount && hello.at(-1)! > 0);
    const originalOptIn = hello.at(-1);
    service.onDestroy();
    running = false;
    const lostAt = hello.length;
    watchTime += 120000;
    minute(); // A native minute queued before destruction cannot reattach old BLE.
    assert.equal(hello.length, lostAt);
    await post('idle', Date.now() + 5);
    await phone.poll();
    assert.equal(notices.length, 0);
    watchTime += 120000;
    wake.onInit('rp_tick');
    assert.equal(running, true);
    assert.equal(hello.at(-1), originalOptIn);
    await phone.poll();
    await phone.poll();
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, 'Codex · 本轮结束');
    assert.equal(notices[0].actions[0].file, 'page/session');
  } finally {
    foreground.close(); if (running) service.onDestroy();
    phone.close(); setBridgeInterceptor(null); await relay.closeGracefully();
    new LocalStorage().removeItem('ringpilot.backgroundSince');
  }
});

test('reopening restores a saved reminder once, tolerates delayed service registration and respects opt-out', async () => {
  let now = Date.now();
  const since = now - 600000;
  let pulse: () => void = () => {};
  let listed: 'unknown' | 'stopped' | 'running' = 'unknown';
  let permitted = true;
  let startCode = 0;
  let delayStart = false;
  let finishStart: () => void = () => {};
  let foregroundConnections = 0;
  let prompts = 0;
  let stops = 0;
  const starts: string[] = [];
  type Options = {param: string; reload: boolean; complete_func: (reply: {result: boolean}) => void};
  const modules = {
    '@zos/storage': {LocalStorage},
    '@zos/alarm': { set: () => 0 },
    '@zos/ble': {...simulatedBle, createConnect: () => { foregroundConnections++; }, send: () => true},
    '@zos/app': { getPackageInfo: () => ({appId: 1121556}), queryPermission: () => [permitted ? 2 : 1],
      requestPermission: () => { prompts++; return 1; } },
    '@zos/app-service': {
      getAllAppServices: () => {
        if (listed === 'unknown') throw new Error('registry unavailable');
        return listed === 'running' ? ['monitor.bin'] : [];
      },
      start(o: Options) {
        if (listed === 'running' && o.param === 'rp_refresh') { o.complete_func({result: true}); return 0; }
        starts.push(o.param);
        assert.equal(o.reload, true);
        if (!startCode) {
          finishStart = () => { listed = 'running'; o.complete_func({result: true}); };
          if (!delayStart) finishStart();
        }
        return startCode;
      },
      stop(o: Options) { stops++; listed = 'stopped'; o.complete_func({result: true}); return 0; },
    },
  };
  const exports = {} as {createWatchMonitor: typeof createWatchMonitor};
  await loadWatchModule('utils/watchMonitor.js', modules, {
    exports, Date: class extends Date { static now() { return now; } },
    setInterval: (fn: () => void) => { pulse = fn; return 1; }, clearInterval: () => { pulse = () => {}; },
  });
  function tick() { now += 3000; pulse(); }
  const prefs = new LocalStorage();
  const legacy = new LocalStorage('ringpilot-monitor-preferences');
  const cache = new LocalStorage('ringpilot-monitor-state');
  prefs.removeItem('ringpilot.backgroundSince');
  legacy.setItem('notifySince', since);
  cache.setItem('snapshot', { streamId: 'saved', rev: 3, connection: 'connected', workerOnline: true,
    sessions: [{id: 'codex:previous'}], receivedAt: since, lastSyncAt: since });
  type View = { backgroundStatus: string; backgroundMessage: string; connection: string; workerOnline: boolean; sessions: {id: string}[] };
  let view!: View;
  function open() {
    const watch = exports.createWatchMonitor();
    watch.subscribe((next: View) => { view = next; });
    return watch;
  }
  let watch = open();
  try {
    assert.equal(view.backgroundStatus, 'restoring');
    assert.equal(view.connection, 'refreshing_cached');
    assert.equal(view.workerOnline, false);
    assert.equal(view.sessions[0].id, 'codex:previous');
    tick();
    assert.equal(view.backgroundStatus, 'unknown');
    listed = 'running';
    tick();
    assert.equal(view.backgroundStatus, 'running');
    assert.equal(starts.length, 0);
    assert.equal(foregroundConnections, 0);
    watch.close();

    listed = 'stopped';
    watch = open();
    tick(); tick();
    assert.deepEqual(starts, [String(since)]);
    assert.equal(view.backgroundStatus, 'running');
    assert.equal(foregroundConnections, 0);
    assert.equal(prompts, 0);
    assert.equal(stops, 0);
    watch.close();

    watch = open();
    assert.equal(view.backgroundStatus, 'running');
    watch.toggleBackground();
    assert.equal(stops, 1);
    assert.equal(view.backgroundStatus, 'off');
    watch.close();
    watch = open();
    tick();
    assert.equal(view.backgroundStatus, 'off');
    assert.deepEqual(starts, [String(since)]); // A stale legacy timestamp cannot undo a manual stop.
    watch.close();

    prefs.setItem('ringpilot.backgroundSince', since);
    permitted = false;
    watch = open();
    tick();
    assert.equal(view.backgroundStatus, 'paused');
    assert.equal(view.backgroundMessage, '系统后台权限未开启');
    assert.equal(prompts, 0);
    assert.deepEqual(starts, [String(since)]);
    permitted = true;
    startCode = 7;
    watch.reconnect();
    tick(); tick();
    assert.equal(view.backgroundMessage, '系统后台服务已占用');
    assert.equal(view.backgroundStatus, 'paused');
    assert.deepEqual(starts, [String(since), String(since)]);
    watch.toggleBackground();
    assert.equal(prefs.getItem('ringpilot.backgroundSince'), 0);

    startCode = 0;
    delayStart = true;
    watch.toggleBackground();
    assert.equal(prefs.getItem('ringpilot.backgroundSince'), now);
    watch.close(); // The user returns to the dial before the native start callback.
    finishStart();
    const count = starts.length;
    watch = open();
    tick();
    assert.equal(view.backgroundStatus, 'running');
    assert.equal(starts.length, count);
  } finally {
    watch.close();
    prefs.removeItem('ringpilot.backgroundSince');
    legacy.removeItem('notifySince');
    cache.removeItem('snapshot');
  }
});

test('the watch schedules a native dial test and keeps its receipt after the UI and phone are gone', async () => {
  type Service = { onInit(param: string): void; onEvent(param: string): void; onDestroy(): void };
  type Alarm = { url: string; param: string; delay: number; store: boolean };
  const alarms = new Map<number, Alarm>();
  const notifications: {title: string; content: string}[] = [];
  let now = Date.now();
  let sequence = 0;
  let service!: Service;
  let wake!: Service;
  let running = true;
  const modules = {
    '@zos/storage': {LocalStorage},
    '@zos/app': {getPackageInfo: () => ({appId: 1121556}), queryPermission: () => [2]},
    '@zos/ble': {...simulatedBle, send: () => false},
    '@zos/notification': {notify(n: typeof notifications[number]) { notifications.push(n); return notifications.length; }},
    '@zos/sensor': {Time: class { onPerMinute() {} offPerMinute() {} }},
    '@zos/alarm': {REPEAT_MINUTE: 1, getAllAlarms: () => [...alarms.keys()], cancel: (id: number) => alarms.delete(id),
      set(alarm: Alarm) { alarms.set(++sequence, alarm); return sequence; }},
    '@zos/app-service': {
      getAllAppServices: () => running ? ['app-service/monitor'] : [],
      start(o: {param: string}) { service.onEvent(o.param); return 0; },
      stop(o: {complete_func(v: {result: boolean}): void}) {
        running = false; service.onDestroy(); o.complete_func({result: true}); return 0;
      },
    },
  };
  const env = {Date: class extends Date { static now() { return now; } }};
  const exports = {} as {createWatchMonitor: typeof createWatchMonitor};
  await loadWatchModule('app-service/monitor.js', modules, {...env, AppService(s: Service) { service = s; }});
  await loadWatchModule('app-service/monitor-wake.js', modules, {...env, AppService(s: Service) { wake = s; }});
  await loadWatchModule('utils/watchMonitor.js', modules, {...env, exports});
  const prefs = new LocalStorage();
  prefs.setItem('ringpilot.backgroundSince', now - 1000);
  service.onInit(String(now - 1000));
  let watch = exports.createWatchMonitor();
  let status = '';
  const observe = () => watch.subscribe((s: {backgroundMessage: string}) => { status = s.backgroundMessage; });
  try {
    alarms.set(75, {url: 'app-service/monitor', param: 'rp_tick', delay: 120, store: true});
    new LocalStorage('ringpilot-monitor-alarms').setItem('monitor', 75);
    observe();
    watch.testBackground();
    const scheduled = [...alarms.values()];
    assert.equal(scheduled.filter(a => a.param === 'rp_tick').length, 1);
    assert.equal(alarms.has(75), false);
    assert.equal(scheduled.find(a => a.param === 'rp_tick')!.url, 'app-service/monitor-wake');
    const testAlarm = scheduled.find(a => a.param.startsWith('rp_test='))!;
    assert.equal(testAlarm.url, 'app-service/monitor-wake');
    assert.equal(testAlarm.delay, 65);
    assert.equal(testAlarm.store, false);
    watch.close();
    now += testAlarm.delay * 1000;
    wake.onInit(testAlarm.param); // No JS timer tick and no incoming BLE packet on the dial.
    service.onInit.call({}, testAlarm.param); // An extra one-shot wake cannot double-notify.
    assert.deepEqual(notifications.map(n => n.content), ['手表已执行测试，尚未收到手机同步']);
    now += 240000;
    watch = exports.createWatchMonitor();
    observe();
    assert.equal(status, '通知已发 · 手机未同步');
    assert.equal([...alarms.values()].filter(a => a.param === 'rp_tick').length, 1);
    watch.testBackground();
    const pending = [...alarms.values()].find(a => a.param.startsWith('rp_test='))!;
    watch.toggleBackground();
    assert.equal(alarms.size, 0);
    now += 65000;
    wake.onInit(pending.param);
    assert.equal(notifications.length, 1);
  } finally {
    watch.close();
    if (running) service.onDestroy();
    prefs.removeItem('ringpilot.backgroundSince');
    requestBackgroundTest(0);
  }
});

test('the cold alarm respects a service slot conflict and never restarts after explicit opt-out', async () => {
  const prefs = new LocalStorage();
  let now = Date.now();
  let starts = 0;
  let exits = 0;
  let wake!: {onInit(p: string): void};
  let service!: typeof wake;
  const modules = {
    '@zos/storage': {LocalStorage},
    '@zos/app-service': {getAllAppServices: () => ['monitor-wake.bin'], start: () => { starts++; return 7; }, exit: () => { exits++; }},
  };
  await loadWatchModule('app-service/monitor-wake.js', modules, {
    AppService(s: typeof wake) { wake = s; }, Date: class extends Date { static now() { return now; } },
  });
  await loadWatchModule('app-service/monitor.js', modules, {AppService(s: typeof wake) { service = s; }});
  try {
    prefs.setItem('ringpilot.backgroundSince', now - 50000);
    wake.onInit('rp_tick');
    now += 600000;
    wake.onInit('rp_tick');
    assert.equal(starts, 1);
    prefs.setItem('ringpilot.backgroundSince', 0);
    service.onInit(String(now - 50000)); // A delayed native reload must give the system slot back.
    assert.equal(exits, 1);
    wake.onInit('rp_tick');
    assert.equal(starts, 1);
  } finally {
    prefs.removeItem('ringpilot.backgroundSince');
    new LocalStorage('ringpilot-monitorRecovery').removeItem('record');
  }
});

test('a cold companion keeps cached sessions while connecting and a confirmed empty inventory clears them', () => {
  const previous = { streamId: 'saved', rev: 9, connection: 'connected', workerOnline: true,
    sessions: [{id: 'codex:previous'}], receivedAt: 50, lastSyncAt: 50 };
  const warming = mapMonitorSnapshot({streamId: '', rev: 0, connection: 'connecting', sessions: []}, previous, 100);
  assert.deepEqual(warming.sessions, previous.sessions);
  assert.equal(warming.lastSyncAt, 50);
  assert.equal(warming.workerOnline, false);
  const empty = mapMonitorSnapshot({streamId: 'saved', rev: 10, connection: 'connected', sessions: []}, warming, 110);
  assert.deepEqual(empty.sessions, []);
  assert.equal(empty.lastSyncAt, 110);
});

test('a background relay pulse confirms contact without acknowledging or replacing an incomplete inventory', () => {
  const store = new LocalStorage('ringpilot-monitor-state');
  const previous = store.getItem('snapshot');
  store.setItem('snapshot', {...emptyMonitorSnapshot(), streamId:'old', rev:9, sessions:[{id:'saved'}]});
  const sent: string[] = [];
  setBridgeInterceptor(async packet => { sent.push(packet.type); return null; });
  const receiver = startMonitorReceiver(Date.now() - 1000, () => {}, () => true);
  try {
    pushSideEventToWatch({type:'MONITOR_PULSE', streamId:'new', rev:2, workerOnline:true});
    const pending = readWatchSnapshot();
    assert.equal(pending.connection, 'syncing_inventory');
    assert.ok(pending.backgroundSyncAt > 0);
    assert.deepEqual([pending.streamId, pending.rev, pending.sessions[0].id], ['old', 9, 'saved']);
    assert.ok(!sent.includes('MONITOR_STATE_ACK'));
    pushSideEventToWatch({type:'MONITOR_STATE', streamId:'new', rev:2, connection:'connected', workerOnline:true, sessions:[{id:'ready'}]});
    assert.deepEqual(readWatchSnapshot().sessions, [{id:'ready'}]);
    assert.equal(sent.at(-1), 'MONITOR_STATE_ACK');
  } finally {
    receiver.close(); setBridgeInterceptor(null);
    if (previous === undefined) store.removeItem('snapshot'); else store.setItem('snapshot', previous);
  }
});

test('a delayed phone read from a previous connection cannot overwrite a newly verified reply', async () => {
  const profile = new Map([[MONITOR_SETTINGS.url, BASE], [MONITOR_SETTINGS.token, READER]]);
  let release: (item: unknown) => void = () => {};
  let reads = 0;
  const state = (rev: number) => ({status:200,body:{ok:true,streamId:'phone',rev,workerOnline:true,sessions:[],alerts:[]}});
  const revisions: number[] = [];
  const side = createMonitorSide({getItem:(k:string) => profile.get(k)}, async () =>
    ++reads === 1 ? new Promise(resolve => { release = resolve; }) : state(2),
    (packet: {type: string; rev: number}) => { if (packet.type === 'MONITOR_STATE') revisions.push(packet.rev); });
  try {
    side.receive({type:'MONITOR_HELLO'}); const abandoned = side.poll(true);
    side.detach();
    side.receive({type:'MONITOR_HELLO'}); await side.poll(true);
    release(state(1)); await abandoned;
    assert.equal(revisions.at(-1), 2);
    assert.ok(!revisions.includes(1));
  } finally { side.close(); }
});

test('open tasks notify on new completions, deduplicate Stop in either order, and resume without replay', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ringpilot-terminal-'));
  let relay = createRelayServer({ ...relayConfig, dataDir: dir });
  let client = relayTestClient(relay.server);
  const base = Date.now() - 90000;
  const id = 'c'.repeat(32);
  type Step = { kind: string; at: number };
  const entry = (state: string, time: number, progress: Step[] = [], engine = 'codex', turnStartedAt = 0) =>
    ({ engine, sessionId: id, title: 'Project', project: 'demo', state, updatedAt: time, progress, turnStartedAt });
  const snap = async () => (await client(BASE + '/api/v1/relay/state', { headers: readHeaders })).json();
  const push = async (rows: ReturnType<typeof entry>[], hooks: unknown[] = []) => {
    const res = await client(BASE + '/api/v1/relay/worker/sync', { method: 'POST',
      headers: { Authorization: 'Bearer ' + PUBLISHER }, body: JSON.stringify({nodeId: 'pc', events: hooks, openSessions: rows}) });
    assert.equal(res.status, 200);
  };
  const stop = (at: number, digit: string) => ({ id: digit.repeat(36), engine: 'codex', sessionId: id, project: 'demo', kind: 'ended', at });
  try {
    const old = entry('idle', base, [{ kind: 'idle', at: base }]);
    const gravity = entry('idle', base, [], 'antigravity', base - 5000);
    await push([old, gravity]);
    assert.deepEqual((await snap()).alerts, []);
    const active = entry('running', base + 100, [{ kind: 'running', at: base + 100 }]);
    await push([active, gravity]);
    const done = entry('idle', base + 1100, [{ kind: 'idle', at: base + 1100 }]);
    await push([done, gravity]);
    const first = (await snap()).alerts;
    assert.equal(first.length, 1);
    assert.equal(first[0].phase, '本轮结束');
    await push([done, gravity], [stop(base + 1050, 'a')]);
    assert.deepEqual((await snap()).alerts, first);
    // The next turn is short enough to start and finish between scans. Its hook arrives first.
    await push([done, gravity], [stop(base + 3100, 'b')]);
    const quick = entry('idle', base + 3200, [{ kind: 'running', at: base + 2500 }, { kind: 'idle', at: base + 3200 }]);
    const gravityDone = entry('idle', base + 4200, [], 'antigravity', base + 3500);
    await push([quick, gravityDone]);
    const next = (await snap()).alerts;
    assert.equal(next.length, 3);
    assert.equal(next.filter((e: { engine: string }) => e.engine === 'antigravity').length, 1);
    await relay.closeGracefully();
    relay = createRelayServer({ ...relayConfig, dataDir: dir });
    client = relayTestClient(relay.server);
    await push([quick, gravityDone], [stop(base + 3100, 'b')]);
    assert.deepEqual((await snap()).alerts, next);
    await push([entry('running', base + 5000), gravityDone]);
    await push([entry('interrupted', base + 5100, [{kind: 'interrupted', at: base + 5100}]), gravityDone]);
    await push([entry('running', base + 6000, [{kind: 'tool_failed', at: base + 6000}]), gravityDone]);
    assert.deepEqual((await snap()).alerts, next);
    await push([entry('failed', base + 6500, [{kind: 'failed', at: base + 6500}]), gravityDone]);
    assert.equal((await snap()).alerts.at(-1).phase, '本轮失败');
  } finally { await relay.closeGracefully(); rmSync(dir, { recursive: true, force: true }); }
});

test('Zepp sends a port-zero shake and routes the binary reply by app and assigned ports', () => {
  const shake = encodeZeppFrame(ZEPP_SHAKE, 1121556, 20, 0, undefined);
  assert.equal(Buffer.from(shake).toString('hex'), '0101010014000000141d11000000000014');
  const reply = Buffer.from('00010104001400e903141d1100000000007b7dff', 'hex').subarray(1);
  const frame = decodeZeppFrame(reply, 18);
  assert.deepEqual([frame?.type, frame?.appId, frame?.devicePort, frame?.sidePort], [4, 1121556, 20, 1001]);
  assert.equal(Buffer.from(frame!.payload).toString(), '{}');
  assert.equal(decodeZeppFrame(Buffer.from('{}'), 2), null);
});

test('personal HTTP profile is ready before BLE hello and keeps the preset token on its own origin', async () => {
  const url = 'http://192.0.2.1:8787';
  const values = new Map([[MONITOR_SETTINGS.url, 'https://old.test'], [MONITOR_SETTINGS.token, 'old']]);
  const store = { getItem: (key: string) => values.get(key) };
  const profile = { id: 'private', url, token: READER };
  const preset = readMonitorConfig(store, profile);
  assert.equal(preset.url, url);
  assert.equal(preset.token, READER);
  values.set(preset.urlKey, 'https://other.test');
  assert.equal(readMonitorConfig(store, profile).token, '');
  values.set(MONITOR_SETTINGS.url, url);
  values.set(MONITOR_SETTINGS.token, READER);
  const replies: { connection: string; workerOnline: boolean }[] = [];
  const side = createMonitorSide(store, async (options: { url: string; headers: typeof readHeaders }) => {
    assert.equal(new URL(options.url).origin, url);
    assert.deepEqual(options.headers, readHeaders);
    return { status: 200, body: { ok: true, streamId: 'live', rev: 3, workerOnline: true, sessions: [], alerts: [] } };
  }, (packet: typeof replies[number]) => replies.push(packet));
  await side.poll();
  assert.equal(replies.length, 0);
  side.receive({ type: 'MONITOR_HELLO', notifySince: 0 });
  assert.equal(replies[0].connection, 'connected');
  assert.equal(replies[0].workerOnline, true);
  side.close();
});

test('watch view observes one shared monitor and repeated phone heartbeats do not change it', () => {
  new LocalStorage('ringpilot-monitor-state').setItem('snapshot', emptyMonitorSnapshot());
  const outgoing: string[] = [];
  setBridgeInterceptor(async (message) => {
    outgoing.push(message.type);
    return null;
  });
  setSimulatedBleConnected(true, false);
  const monitor = createWatchMonitor();
  type View = { connection: string; rev: number; sessions: { id: string }[] };
  const views: View[] = [];
  const unsubscribe = monitor.subscribe((view: View) => views.push(view));
  try {
    assert.deepEqual(views[0].sessions, []);
    assert.ok(outgoing.includes('MONITOR_HELLO'));
    const state = {
      type: 'MONITOR_STATE', streamId: 'real-session-stream', rev: 1, connection: 'connected',
      workerOnline: true
    };
    const rows = Array.from({ length: 14 }, (_, i) => ({ id: i ? 'codex:' + i : 'codex:real', phase: '本轮进行中' }));
    const parts = splitMonitorState({ ...state, sessions: rows });
    for (const part of parts.slice(0, -1)) pushSideEventToWatch(part);
    assert.deepEqual(views.at(-1)?.sessions, []);
    pushSideEventToWatch(parts.at(-1));
    assert.equal(views.at(-1)?.sessions[0].id, 'codex:real');
    assert.equal(views.at(-1)?.connection, 'connected');
    assert.equal(views.at(-1)?.sessions.length, rows.length);
    const rendered = views.length;
    pushSideEventToWatch(state);
    pushSideEventToWatch(state);
    assert.equal(views.length, rendered);
    monitor.reconnect();
    assert.equal(outgoing.at(-1), 'MONITOR_HELLO');
    setSimulatedBleConnected(false);
    assert.equal(views.at(-1)?.connection, 'phone_offline');
    assert.equal(views.length, rendered + 1);
  } finally {
    unsubscribe();
    monitor.close();
    setBridgeInterceptor(null);
    setSimulatedBleConnected(true);
  }
});

test('all open sessions appear on initial sync, deduplicate hooks, and disappear from the inventory when closed', async () => {
  const relay = createRelayServer(relayConfig);
  const client = relayTestClient(relay.server);
  const hook = parseMonitorHook('codex', { session_id: 'session-0', hook_event_name: 'UserPromptSubmit', cwd: '/projects/one' });
  assert.ok(hook);
  assert.equal(hook.project, 'one');
  const openSessions = Array.from({ length: 16 }, (_, i) => ({
    engine: 'codex', sessionId: i ? i.toString(16).padStart(32, '0') : hook.sessionId,
    state: 'open', updatedAt: 0, title: '', project: 'one'
  }));
  const post = (rows: typeof openSessions, events: unknown[] = []) => client(BASE + '/api/v1/relay/worker/sync', {
    method: 'POST', headers: { Authorization: 'Bearer ' + PUBLISHER },
    body: JSON.stringify({ nodeId: 'pc', events, openSessions: rows }),
  });
  const state = async () => (await client(BASE + '/api/v1/relay/state', { headers: readHeaders })).json();
  try {
    assert.equal((await post(openSessions, [hook])).status, 200);
    const first = await state();
    assert.equal(first.sessions.length, 16);
    assert.equal(first.sessions[0].status, 'running');
    assert.deepEqual(first.alerts, []);
    await post(openSessions);
    assert.equal((await state()).rev, first.rev);
    await post(openSessions.slice(0, 1));
    assert.equal((await state()).sessions.length, 1);
  } finally { await relay.closeGracefully(); }
});

test('interactive hooks use documented event fields and queue only progress metadata', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ringpilot-hook-'));
  try {
    const hook = {
      hookEventName: 'PostToolUse', conversationId: 'antigravity-uid',
      toolCall: { name: 'run_command', args: { command: 'fixture-secret' } },
      transcriptPath: '/private/session.jsonl',
    };
    const parsed = parseMonitorHook('antigravity', hook, '中文项目');
    assert.ok(parsed);
    queueMonitorEvent(parsed, directory);
    const [stored] = readdirSync(directory);
    const raw = readFileSync(path.join(directory, stored), 'utf8');
    assert.equal(raw.includes('fixture-secret'), false);
    assert.equal(raw.includes('/private'), false);
    assert.equal(JSON.parse(raw).activity, 'command');
    assert.equal(JSON.parse(raw).project, '中文项目');
    assert.equal(parseMonitorHook('antigravity', { ...hook, hookEventName: 'Stop', fullyIdle: false }), null);
    assert.equal(parseMonitorHook('antigravity', { ...hook, hookEventName: 'Stop', fullyIdle: true, terminationReason: 'ERROR' })?.kind, 'failed');
    assert.equal(parseMonitorHook('codex', { session_id: 'codex-uid', hook_event_name: 'Interrupt' })?.kind, 'interrupted');
    assert.equal(parseMonitorHook('claude', { session_id: 'claude-uid', hook_event_name: 'StopFailure' })?.kind, 'failed');
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
});

test('monitor relay scopes tokens, replays a dropped publish acknowledgement, and resumes after restart', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ringpilot-sync-'));
  const config = { ...relayConfig, dataDir: path.join(directory, 'relay') };
  const spool = path.join(directory, 'queue');
  const first = createRelayServer(config);
  const client = relayTestClient(first.server);
  try {
    const empty = await (await client(BASE + '/api/v1/relay/state', { headers: readHeaders })).json();
    assert.equal(empty.workerOnline, false);
    assert.deepEqual(empty.sessions, []);
    assert.equal((await client(BASE + '/api/v1/relay/state', {
      headers: { Authorization: `Bearer ${PUBLISHER}` },
    })).status, 401);
    assert.equal((await client(BASE + '/api/v1/relay/worker/sync', { method: 'POST', headers: readHeaders })).status, 401);
    assert.equal((await client(BASE + '/api/v1/relay/dispatch', { method: 'POST', headers: readHeaders })).status, 404);

    for (const engine of ['codex', 'claude', 'antigravity']) {
      const fixture = engine === 'antigravity'
        ? { conversationId: 'shared-native-id', hookEventName: 'Stop', fullyIdle: true }
        : { session_id: 'shared-native-id', hook_event_name: engine === 'codex' ? 'Stop' : 'StopFailure' };
      const event = parseMonitorHook(engine, fixture, '同名项目');
      assert.ok(event);
      queueMonitorEvent(event, spool);
    }
    const pending = client(BASE + `/api/v1/relay/state?streamId=${empty.streamId}&sinceRev=${empty.rev}&waitMs=4000`,
      { headers: readHeaders });
    const publish = { relayUrl: BASE, token: PUBLISHER, nodeId: 'workstation', directory: spool };
    await assert.rejects(publishMonitorBatch({
      ...publish,
      fetcher: async (url, request) => {
        assert.equal((await client(url, request)).status, 200);
        throw new Error('connection ended before ACK');
      },
    }), /before ACK/);
    assert.equal(readdirSync(spool).length, 3);
    const live = await (await pending).json();
    assert.equal(live.workerOnline, true);
    assert.equal(live.sessions.length, 3);
    assert.equal(live.alerts.length, 3);
    assert.equal(live.alerts.filter((item: { phase: string }) => item.phase === '本轮失败').length, 1);

    assert.equal(await publishMonitorBatch({ ...publish, fetcher: client }), true);
    assert.deepEqual(readdirSync(spool), []);
    const unchanged = await (await client(BASE + `/api/v1/relay/state?streamId=${live.streamId}&sinceRev=${live.rev}`,
      { headers: readHeaders })).json();
    assert.equal(unchanged.changed, false);

    const restarted = createRelayServer(config);
    const next = await (await relayTestClient(restarted.server)(
      BASE + `/api/v1/relay/state?streamId=${live.streamId}&sinceRev=${live.rev}`, { headers: readHeaders })).json();
    assert.notEqual(next.streamId, live.streamId);
    assert.equal(next.workerOnline, false);
    assert.equal(next.alerts.length, 3);
    await restarted.closeGracefully();
  } finally {
    await first.closeGracefully();
    rmSync(directory, { force: true, recursive: true });
  }
});

test('paced desktop uploads preserve UTF-8 inventory and leave small heartbeats unmodified', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ringpilot-upload-'));
  const relay = createRelayServer(relayConfig);
  const client = relayTestClient(relay.server);
  const rows = Array.from({length: 13}, (_, index) => ({
    engine: 'codex', sessionId: index.toString(16).padStart(32, '0'), state: 'running',
    title: '检查后台任务', project: '开发机', updatedAt: Date.now(),
  }));
  const options = {relayUrl: BASE, token: PUBLISHER, nodeId: 'pc', directory, paceUploads: true};
  try {
    assert.equal(await publishMonitorBatch({...options, openSessions: rows, fetcher: async (url, request) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request!.body as unknown as AsyncIterable<Buffer>) chunks.push(chunk);
      assert.ok(chunks.length > 1 && chunks.every(part => part.length <= 720));
      const joined = Buffer.concat(chunks);
      assert.equal(Number(new Headers(request?.headers).get('content-length')), joined.length);
      assert.deepEqual(JSON.parse(joined.toString()).openSessions, rows);
      return client(url, {...request, body: joined.toString()});
    }}), true);
    assert.equal(await publishMonitorBatch({...options, heartbeat: true, fetcher: async (url, request) => {
      assert.equal(typeof request?.body, 'string');
      assert.equal(JSON.parse(String(request?.body)).openSessions, undefined);
      return client(url, request);
    }}), true);
    const state = await (await client(BASE + '/api/v1/relay/state', { headers: readHeaders })).json();
    assert.equal(state.workerOnline, true);
    assert.equal(state.sessions.filter((s: {open: boolean}) => s.open).length, rows.length);
  } finally { await relay.closeGracefully(); rmSync(directory, { recursive: true, force: true }); }
});

test('phone and watch replay a terminal event after disconnect and acknowledge a lost receipt without a second alert', async () => {
  const relay = createRelayServer(relayConfig);
  const client = relayTestClient(relay.server);
  const settings = new Map([[MONITOR_SETTINGS.url, BASE], [MONITOR_SETTINGS.token, READER]]);
  const storage = {
    getItem: (key: string) => settings.get(key),
    setItem: (key: string, value: string) => { settings.set(key, value); },
  };
  const notices: string[] = [];
  let loseReceipt = true;
  const phone = createMonitorSide(storage, async ({ url, ...init }: RequestInit & { url: string }) => {
    const response = await client(url.replace('&waitMs=8000', ''), init);
    return { status: response.status, body: await response.text() };
  }, pushSideEventToWatch);
  setBridgeInterceptor(async (packet) => {
    if (packet.type !== 'MONITOR_NOTICE_ACK' || !loseReceipt) phone.receive(packet);
    return null;
  });
  const service = startMonitorReceiver(Date.now() - 100, null, (event: { id: string }) => {
    notices.push(event.id);
    return true;
  });
  try {
    await phone.poll();
    setSimulatedBleConnected(false);
    const event = parseMonitorHook('claude', { session_id: 'replay-test', hook_event_name: 'Stop' }, '恢复连接');
    assert.ok(event);
    const posted = await client(BASE + '/api/v1/relay/worker/sync', {
      method: 'POST', headers: { Authorization: `Bearer ${PUBLISHER}` },
      body: JSON.stringify({ nodeId: 'workstation', events: [event] }),
    });
    assert.equal(posted.status, 200);
    await phone.poll();
    assert.deepEqual(notices, []);

    setSimulatedBleConnected(true);
    await phone.poll();
    assert.deepEqual(notices, [event.id]);
    assert.equal(readWatchSnapshot().sessions[0].project, '恢复连接');
    loseReceipt = false;
    await phone.poll();
    assert.deepEqual(notices, [event.id]);
    assert.deepEqual(JSON.parse(settings.get(MONITOR_SETTINGS.receipts) || '[]'), [event.id]);

    settings.set(MONITOR_SETTINGS.token, 'wrong-token');
    await phone.poll();
    assert.equal(readWatchSnapshot().connection, 'unauthorized');
  } finally {
    service.close();
    phone.close();
    setBridgeInterceptor(null);
    setSimulatedBleConnected(true);
    await relay.closeGracefully();
  }
});
