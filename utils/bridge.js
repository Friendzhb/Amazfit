import { localStorage } from '@zos/storage'
import { createConnect, send, mstConnectStatus } from '@zos/ble'
import {
  BLE_MTU_BYTES,
  utf8EncodeBytes,
  utf8DecodeBytes,
  splitBleFrames,
  createBleReassembler,
  compactSessionForWatch,
  compactSessionsForWatch,
  normalizeEndpointConfig,
  buildHttpRelayPrefix
} from './bleCodec'

export {
  BLE_MTU_BYTES,
  utf8EncodeBytes,
  utf8DecodeBytes,
  splitBleFrames,
  createBleReassembler,
  compactSessionForWatch,
  compactSessionsForWatch,
  normalizeEndpointConfig,
  buildHttpRelayPrefix
}

var KEYS = {
  GATEWAY: 'rp_lan_cfg_v2',
  SESSIONS: 'rp_sessions_v4',
  MACROS: 'rp_macros_v2',
  METRICS: 'rp_metrics_v2',
  LAST_BCAST: 'rp_last_bcast_v1'
}

export function normalizeEngine(engine) {
  var e = String(engine || '').toLowerCase()
  if (e === 'claude') return 'claude'
  if (e === 'antigravity') return 'antigravity'
  return 'codex'
}

export function engineName(engine) {
  var k = normalizeEngine(engine)
  if (k === 'claude') return 'Claude'
  if (k === 'antigravity') return 'Antigravity'
  return 'Codex'
}

var _incomingHandler = null
var _bleReady = false
var _uiSubscribers = []
var _awaitingPushMap = {}
var _rxReassembler = createBleReassembler(false)
var _bleOutbox = []
var _flushingOutbox = false
var _seenSeqRing = []
var _seenSeqMap = {}
var _lastRemoteRev = 0
var _bleStats = {
  mtu: BLE_MTU_BYTES,
  txFrames: 0,
  rxFrames: 0,
  txBytes: 0,
  rxBytes: 0,
  lastTxFrames: 0,
  lastTxBytes: 0,
  lastRxFrames: 0,
  lastRxBytes: 0
}

function markSeqSeen(seqKey) {
  if (!seqKey) return false
  var k = String(seqKey)
  if (_seenSeqMap[k]) return true
  _seenSeqMap[k] = true
  _seenSeqRing.push(k)
  while (_seenSeqRing.length > 40) {
    var old = _seenSeqRing.shift()
    delete _seenSeqMap[old]
  }
  return false
}

function enqueueOutboxPacket(packet) {
  // 对幂等探活/拉取指令去重覆盖，保持离线队列精简
  if (packet.type === 'PING_GATEWAY' || packet.type === 'PULL_STATE') {
    for (var i = _bleOutbox.length - 1; i >= 0; i--) {
      if (_bleOutbox[i].type === packet.type) {
        _bleOutbox.splice(i, 1)
      }
    }
  }
  _bleOutbox.push(packet)
  while (_bleOutbox.length > 12) {
    _bleOutbox.shift()
  }
}

function transmitPacketFrames(packet) {
  var frames = splitBleFrames(JSON.stringify(packet), BLE_MTU_BYTES, false)
  var wireBytes = 0
  for (var i = 0; i < frames.length; i++) {
    var ab = frames[i]
    var ok = send(ab, ab.byteLength)
    if (ok === false) {
      return { ok: false, frames: 0, wireBytes: 0 }
    }
    wireBytes += ab.byteLength
  }
  _bleStats.txFrames += frames.length
  _bleStats.txBytes += wireBytes
  _bleStats.lastTxFrames = frames.length
  _bleStats.lastTxBytes = wireBytes
  return { ok: true, frames: frames.length, wireBytes: wireBytes }
}

function notifySubscribers(evt) {
  for (var i = 0; i < _uiSubscribers.length; i++) {
    try { _uiSubscribers[i](evt) } catch (e) {}
  }
}

function shortTime() {
  var d = new Date()
  var hh = d.getHours() < 10 ? '0' + d.getHours() : '' + d.getHours()
  var mm = d.getMinutes() < 10 ? '0' + d.getMinutes() : '' + d.getMinutes()
  var ss = d.getSeconds() < 10 ? '0' + d.getSeconds() : '' + d.getSeconds()
  return hh + ':' + mm + ':' + ss
}

function nowClock() {
  return '[' + shortTime() + ']'
}

export function defaultSessions() {
  var now = Date.now()
  return [
    {
      id: 'ag_ws_01',
      engine: 'antigravity',
      project: 'antigravity-console',
      branch: 'feat/cloud-relay',
      relayNode: '主力工作站 · RTX-4090',
      title: 'Antigravity：多端监控面板重构',
      workspace: '~/work/antigravity-ui',
      modelOrMode: 'Antigravity · Agent Mode',
      status: 'waiting_approval',
      phase: '待腕端审批',
      latestTime: '14:21:06',
      latestNarration: '已完成 3 个状态同步组件重构且类型检查零报错，现在需要执行数据库迁移并重新构建，请确认是否放行。',
      diffAdd: 142,
      diffDel: 38,
      updatedAt: now - 25 * 1000,
      narrations: [
        { time: '14:20:15', text: '正在读取 src/relay 目录下的 6 个组件，梳理 WebSocket 重连与状态同步依赖。' },
        { time: '14:20:34', text: '已重写 stateSync.ts 与 NodeBoard.tsx (+142 / -38)，消除了断线重连时的重复订阅问题。' },
        { time: '14:20:51', text: '跑完了本地 tsc --noEmit 和 16 个单元测试，全部通过。' },
        { time: '14:21:06', text: '已完成 3 个状态同步组件重构且类型检查零报错，现在需要执行数据库迁移并重新构建，请确认是否放行。' }
      ],
      changedFiles: [
        { path: 'src/relay/stateSync.ts', add: 84, del: 19 },
        { path: 'prisma/migrations/02_relay.sql', add: 36, del: 4 },
        { path: 'src/components/NodeBoard.tsx', add: 22, del: 15 }
      ],
      pendingApproval: {
        id: 'apr_901',
        risk: 'SHELL',
        summary: '运行数据库迁移并重新构建生产资源',
        command: 'npx prisma migrate deploy && npm run build',
        requestedAt: now - 25 * 1000
      },
      logs: [
        '[14:20:15] [Antigravity 播报] 正在读取 src/relay 目录下的 6 个组件...',
        '[14:20:34] [Antigravity 播报] 已重写 stateSync.ts 与 NodeBoard.tsx (+142 -38)',
        '[14:20:51] $ npx tsc --noEmit && npm test (16/16 PASS)',
        '[14:21:06] [等待手表审批] npx prisma migrate deploy && npm run build'
      ]
    },
    {
      id: 'cx_cli_02',
      engine: 'codex',
      project: 'lan-relay-gateway',
      branch: 'fix/sliding-window',
      relayNode: '主力工作站 · RTX-4090',
      title: 'Codex：网关鉴权与限流补丁',
      workspace: '~/work/lan-gateway',
      modelOrMode: 'Codex CLI · --json',
      status: 'waiting_approval',
      phase: '待腕端审批',
      latestTime: '14:18:30',
      latestNarration: '定位到滑动窗口限流器在高并发下的竞态计数漏判，已生成原子计数补丁，请求覆写 rateLimit.ts。',
      diffAdd: 64,
      diffDel: 19,
      updatedAt: now - 60 * 1000,
      narrations: [
        { time: '14:18:04', text: '正在检查 src/middleware/rateLimit.ts 和现有的 12 个限流单元测试。' },
        { time: '14:18:19', text: '发现多个请求在同一毫秒进入窗口时未做原子递增，导致突发流量逃逸。' },
        { time: '14:18:30', text: '定位到滑动窗口限流器在高并发下的竞态计数漏判，已生成原子计数补丁，请求覆写 rateLimit.ts。' }
      ],
      changedFiles: [
        { path: 'src/middleware/rateLimit.ts', add: 48, del: 17 },
        { path: 'src/middleware/rateLimit.test.ts', add: 16, del: 2 }
      ],
      pendingApproval: {
        id: 'apr_902',
        risk: 'WRITE',
        summary: '覆写 src/middleware/rateLimit.ts 并运行测试',
        command: 'apply_patch src/middleware/rateLimit.ts && npm test',
        requestedAt: now - 60 * 1000
      },
      logs: [
        '[14:18:02] $ codex exec --json "修复中继网关滑动窗口限流器的并发竞态"',
        '[14:18:19] [Codex 播报] 发现多个请求在同一毫秒进入窗口时未做原子递增',
        '[14:18:30] [等待手表审批] apply_patch src/middleware/rateLimit.ts && npm test'
      ]
    },
    {
      id: 'cl_code_03',
      engine: 'claude',
      project: 'payment-ledger',
      branch: 'fix/idempotency-lock',
      relayNode: '主力工作站 · RTX-4090',
      title: 'Claude：订单幂等与事务锁重构',
      workspace: '~/work/payment-ledger',
      modelOrMode: 'Claude Code · stream-json',
      status: 'running',
      phase: '实时播报中',
      latestTime: '14:20:48',
      latestNarration: '正在梳理分布式锁释放时序，已完成幂等键校验重构，正在补齐并发扣款回归单测。',
      diffAdd: 76,
      diffDel: 23,
      updatedAt: now - 95 * 1000,
      narrations: [
        { time: '14:19:52', text: '已扫描 src/ledger 下的事务提交链路，发现超时重试时存在二次获取旧锁句柄的风险。' },
        { time: '14:20:20', text: '已将幂等令牌写入与余额扣减合并为同一事务边界 (+76 / -23)。' },
        { time: '14:20:48', text: '正在梳理分布式锁释放时序，已完成幂等键校验重构，正在补齐并发扣款回归单测。' }
      ],
      changedFiles: [
        { path: 'src/ledger/idempotency.ts', add: 52, del: 18 },
        { path: 'src/ledger/idempotency.test.ts', add: 24, del: 5 }
      ],
      pendingApproval: null,
      logs: [
        '[14:19:50] $ claude -p --output-format stream-json "修复订单扣款幂等锁竞态"',
        '[14:20:20] [Claude 播报] 已将幂等令牌写入与余额扣减合并为同一事务边界',
        '[14:20:48] [Claude 播报] 正在补齐并发扣款回归单测...'
      ]
    },
    {
      id: 'ag_ws_03',
      engine: 'antigravity',
      project: 'checkout-e2e',
      branch: 'test/visual-verify',
      relayNode: '云编译节点 · Ubuntu-24',
      title: 'Antigravity：结账流浏览器巡检',
      workspace: '~/work/checkout-flow',
      modelOrMode: 'Antigravity · Headless Verify',
      status: 'running',
      phase: '实时播报中',
      latestTime: '14:19:42',
      latestNarration: '正在无头浏览器里逐页巡检移动端结账表单，刚刚测完优惠券叠加逻辑，未发现控制台报错。',
      diffAdd: 28,
      diffDel: 9,
      updatedAt: now - 3 * 60 * 1000,
      narrations: [
        { time: '14:18:50', text: '已启动本地隔离测试服务，开始加载桌面端 1440×900 结账页面。' },
        { time: '14:19:16', text: '桌面端地址校验与空提交拦截均正常，现在切换到 390×844 移动端视口。' },
        { time: '14:19:42', text: '正在无头浏览器里逐页巡检移动端结账表单，刚刚测完优惠券叠加逻辑，未发现控制台报错。' }
      ],
      changedFiles: [
        { path: 'tests/e2e/checkout.spec.ts', add: 28, del: 9 }
      ],
      pendingApproval: null,
      logs: [
        '[14:18:50] [Antigravity 播报] 已启动本地隔离测试服务',
        '[14:19:16] [Antigravity 播报] 桌面端校验正常，切换至移动端视口',
        '[14:19:42] [Antigravity 播报] 正在巡检移动端结账表单与优惠券叠加逻辑...'
      ]
    },
    {
      id: 'cx_cli_04',
      engine: 'codex',
      project: 'zepp-ble-codec',
      branch: 'perf/frame-pack',
      relayNode: 'MacBook-M3Max',
      title: 'Codex：T-Rex 3 报文帧头瘦身',
      workspace: '~/work/zepp-bridge',
      modelOrMode: 'Codex CLI · --json',
      status: 'idle',
      phase: '已完成待命',
      latestTime: '13:53:01',
      latestNarration: '已精简蓝牙分片 JSON 帧头冗余字段，实测单包有效载荷提升 31%，18 个编解码测试全部通过。',
      diffAdd: 95,
      diffDel: 41,
      updatedAt: now - 20 * 60 * 1000,
      narrations: [
        { time: '13:52:12', text: '正在分析 bridgeCodec.js 蓝牙分片头部字段开销，准备合并短键名。' },
        { time: '13:52:44', text: '已更新手表端与手机伴侣端双向编解码器，正在跑边界回归用例。' },
        { time: '13:53:01', text: '已精简蓝牙分片 JSON 帧头冗余字段，实测单包有效载荷提升 31%，18 个编解码测试全部通过。' }
      ],
      changedFiles: [
        { path: 'utils/bridgeCodec.js', add: 67, del: 31 },
        { path: 'app-side/index.js', add: 28, del: 10 }
      ],
      pendingApproval: null,
      logs: [
        '[13:52:10] $ codex exec --json "精简 BLE JSON 分片帧头"',
        '[13:53:01] [Codex 播报] 单包有效载荷提升 31%，18 个编解码测试全部通过。'
      ]
    }
  ]
}

var DEMO_NARRATION_POOL = {
  antigravity: [
    '正在扫描关联组件的 Props 引用链，确认新接口不会破坏旧页面调用。',
    '已完成视图层代码替换，正在启动无头浏览器截取页面验证排版与对比度。',
    '截图巡检完成，页面无溢出且控制台零报错，正在整理变更摘要回传给你。',
    '所有检查均已通过，工作区改动已保存，随时可以接收你的下一条手表指令。'
  ],
  claude: [
    '正在对照调用栈梳理事务边界与异常回滚路径，准备拆分高耦合模块。',
    '已完成核心逻辑重写并补充了严格的输入类型守卫，正在运行并发回归测试。',
    '并发测试全部绿灯通过，未检测到死锁或内存泄漏，正在整理改动说明。',
    '本轮重构与单测校验已完成，代码变更干净无告警，随时等待新指令。'
  ],
  codex: [
    '正在读取仓库目录结构并用 ripgrep 检索相关路由与中间件调用点。',
    '已修改目标文件并补齐了边界异常捕获，现在开始运行单元测试验证改动。',
    '刚刚跑完测试套件，发现 1 处类型断言可进一步收紧，正在微调代码。',
    '代码微调与复测全部通过，git diff 共新增 24 行、删除 8 行，本轮任务已就绪。'
  ]
}

var _demoCursor = 0

export function defaultGateway() {
  return {
    mode: 'cloud_relay',
    host: 'relay.myserver.cn',
    port: 8787,
    tls: false,
    token: '',
    connected: true,
    activeNodes: 2,
    latencyMs: 16,
    autoVibrate: true,
    lastSyncAt: Date.now(),
    profiles: [
      { name: '云服务器中继', mode: 'cloud_relay', host: 'relay.myserver.cn', port: 8787, tls: false },
      { name: '主力机局域网', mode: 'lan_direct', host: '192.168.31.88', port: 8787, tls: false }
    ]
  }
}

export function defaultMacros() {
  return [
    {
      id: 'mc_1',
      engine: 'codex',
      label: '跑单测并修报错',
      prompt: '运行全部单元测试，定位失败用例并直接修复对应源码，完成后中文告诉我结果'
    },
    {
      id: 'mc_2',
      engine: 'claude',
      label: '深度代码重构审查',
      prompt: '审查当前模块架构与边界条件隐患，完成重构后用简短中文播报改动摘要'
    },
    {
      id: 'mc_3',
      engine: 'antigravity',
      label: '汇报当前进展',
      prompt: '用简短中文汇报你现在改到了哪个文件、下一步准备做什么'
    },
    {
      id: 'mc_4',
      engine: 'codex',
      label: 'Git Diff 审查',
      prompt: '审查当前工作区 git diff 未提交改动，用中文向我播报潜在隐患'
    },
    {
      id: 'mc_5',
      engine: 'claude',
      label: '生成提交摘要',
      prompt: '汇总当前改动文件列表并生成简洁的中文 Git Commit 说明'
    },
    {
      id: 'mc_6',
      engine: 'antigravity',
      label: '截图巡检页面',
      prompt: '打开预览页面执行无头浏览器截图巡检，用中文告诉我布局和控制台是否正常'
    }
  ]
}

export function validateEndpoint(host, port) {
  var rawHost = String(host || '').trim()
  if (!rawHost || rawHost.indexOf(' ') !== -1) {
    return { ok: false, reason: '主机或域名格式无效' }
  }
  if (port !== undefined && port !== null && String(port).trim() !== '') {
    var p = parseInt(port, 10)
    if (isNaN(p) || p < 1 || p > 65535) {
      return { ok: false, reason: '端口需在 1-65535 之间' }
    }
  }
  var norm = normalizeEndpointConfig({ host: rawHost, port: port })
  if (!norm.host || norm.host.length < 4 || norm.host.indexOf(' ') !== -1) {
    return { ok: false, reason: '主机或域名格式无效' }
  }
  return { ok: true, host: norm.host, port: norm.port, tls: norm.tls }
}

export var bridge = {
  subscribe: function(fn) {
    _uiSubscribers.push(fn)
    return function unsubscribe() {
      _uiSubscribers = _uiSubscribers.filter(function(item) { return item !== fn })
    }
  },

  initBle: function(onPushEvent) {
    var self = this
    if (onPushEvent) _incomingHandler = onPushEvent
    if (_bleReady) return
    _bleReady = true
    try {
      createConnect(function(_idx, dataBuf) {
        try {
          var assembled = _rxReassembler.pushFrame(dataBuf)
          if (!assembled || !assembled.complete) return
          _bleStats.rxFrames += assembled.frames || 1
          _bleStats.rxBytes += assembled.totalBytes || 0
          _bleStats.lastRxFrames = assembled.frames || 1
          _bleStats.lastRxBytes = assembled.totalBytes || 0
          if (_bleOutbox.length > 0) {
            self.flushBleOutbox()
          }
          var msg = JSON.parse(assembled.text)
          self._handleSideMessage(msg)
        } catch (e) {}
      })
    } catch (e) {}
  },

  flushBleOutbox: function() {
    if (_flushingOutbox || _bleOutbox.length === 0) return 0
    if (typeof mstConnectStatus === 'function' && !mstConnectStatus()) return 0
    _flushingOutbox = true
    var sentCount = 0
    try {
      while (_bleOutbox.length > 0) {
        var nextPkt = _bleOutbox[0]
        var res = transmitPacketFrames(nextPkt)
        if (!res.ok) break
        _bleOutbox.shift()
        sentCount++
      }
    } catch (e) {
    } finally {
      _flushingOutbox = false
    }
    return sentCount
  },

  getBleStats: function() {
    return {
      mtu: _bleStats.mtu,
      txFrames: _bleStats.txFrames,
      rxFrames: _bleStats.rxFrames,
      txBytes: _bleStats.txBytes,
      rxBytes: _bleStats.rxBytes,
      lastTxFrames: _bleStats.lastTxFrames,
      lastTxBytes: _bleStats.lastTxBytes,
      lastRxFrames: _bleStats.lastRxFrames,
      lastRxBytes: _bleStats.lastRxBytes,
      queuedOutbox: _bleOutbox.length,
      lastRev: _lastRemoteRev
    }
  },

  _sendBlePacket: function(type, payload) {
    var gw = this.getGateway()
    var packet = {
      id: 'rpc_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      type: type,
      mode: gw.mode || 'cloud_relay',
      host: gw.host,
      port: gw.port,
      tls: !!gw.tls,
      token: gw.token || '',
      sinceRev: _lastRemoteRev,
      payload: payload || {}
    }
    try {
      var connected = typeof mstConnectStatus === 'function' ? mstConnectStatus() : true
      if (!connected) {
        enqueueOutboxPacket(packet)
        return false
      }
      if (_bleOutbox.length > 0) {
        this.flushBleOutbox()
      }
      var res = transmitPacketFrames(packet)
      if (!res.ok) {
        enqueueOutboxPacket(packet)
        return false
      }
      return true
    } catch (e) {
      enqueueOutboxPacket(packet)
      return false
    }
  },

  _handleSideMessage: function(msg) {
    if (!msg || !msg.type) return
    if (msg.seq && markSeqSeen(msg.seq)) {
      return
    }
    if (typeof msg.rev === 'number' && msg.rev > _lastRemoteRev) {
      _lastRemoteRev = msg.rev
    }
    if (msg.type === 'PONG_GATEWAY') {
      var gw = this.getGateway()
      gw.connected = !!msg.connected
      if (msg.host && typeof msg.host === 'string') gw.host = msg.host
      if (typeof msg.port === 'number' && msg.port >= 1 && msg.port <= 65535) gw.port = msg.port
      if (msg.mode === 'cloud_relay' || msg.mode === 'lan_direct') gw.mode = msg.mode
      if (typeof msg.tls === 'boolean') gw.tls = msg.tls
      if (typeof msg.latencyMs === 'number') gw.latencyMs = msg.latencyMs
      if (typeof msg.activeNodes === 'number') gw.activeNodes = msg.activeNodes
      if (_lastRemoteRev > 0) gw.lastRev = _lastRemoteRev
      gw.lastSyncAt = Date.now()
      this.saveGateway(gw)
      if (gw.connected && _bleOutbox.length > 0) {
        this.flushBleOutbox()
      }
      notifySubscribers(msg)
      return
    }
    if (msg.type === 'SYNC_SESSIONS' && Array.isArray(msg.sessions)) {
      _awaitingPushMap = {}
      this.saveSessions(msg.sessions)
      notifySubscribers(msg)
      return
    }
    if (msg.type === 'PUSH_APPROVAL' && msg.session) {
      var aprId = msg.session.pendingApproval && msg.session.pendingApproval.id
      if (aprId && markSeqSeen('apr_' + aprId)) {
        return
      }
      var list = this.getSessions()
      var replaced = false
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === msg.session.id) {
          list[i] = msg.session
          replaced = true
          break
        }
      }
      if (!replaced) list.unshift(msg.session)
      this.saveSessions(list)
      notifySubscribers(msg)
      if (_incomingHandler) _incomingHandler(msg)
      return
    }
    if (msg.type === 'PUSH_NARRATION' && msg.text) {
      this.pushNarration(msg.sessionId || '', msg.text, {
        engine: msg.engine,
        status: msg.status,
        phase: msg.phase,
        diffAdd: msg.diffAdd,
        diffDel: msg.diffDel,
        fromRemote: true
      })
      if (_incomingHandler) _incomingHandler(msg)
      return
    }
    if (msg.type === 'APPEND_LOG' && msg.sessionId && msg.line) {
      var sessions = this.getSessions()
      for (var j = 0; j < sessions.length; j++) {
        if (sessions[j].id === msg.sessionId) {
          sessions[j].logs = (sessions[j].logs || []).concat([msg.line]).slice(-30)
          if (msg.narration) {
            var tm = shortTime()
            sessions[j].latestNarration = msg.narration
            sessions[j].latestTime = tm
            sessions[j].narrations = (sessions[j].narrations || []).concat([{ time: tm, text: msg.narration }]).slice(-24)
          }
          if (msg.phase) sessions[j].phase = msg.phase
          if (msg.status) sessions[j].status = msg.status
          sessions[j].updatedAt = Date.now()
          break
        }
      }
      this.saveSessions(sessions)
      notifySubscribers(msg)
    }
  },

  getGateway: function() {
    try {
      var raw = localStorage.getItem(KEYS.GATEWAY)
      if (!raw) {
        var init = defaultGateway()
        localStorage.setItem(KEYS.GATEWAY, JSON.stringify(init))
        return init
      }
      var parsed = JSON.parse(raw)
      return Object.assign(defaultGateway(), parsed || {})
    } catch (e) {
      return defaultGateway()
    }
  },

  saveGateway: function(cfg) {
    try {
      localStorage.setItem(KEYS.GATEWAY, JSON.stringify(cfg))
    } catch (e) {}
    return cfg
  },

  updateEndpoint: function(host, port, mode, explicitTls) {
    var check = validateEndpoint(host, port)
    if (!check.ok) return check
    var gw = this.getGateway()
    gw.host = check.host
    gw.port = check.port
    if (mode === 'cloud_relay' || mode === 'lan_direct') {
      gw.mode = mode
    }
    gw.tls = typeof explicitTls === 'boolean' ? explicitTls : !!check.tls
    gw.lastSyncAt = Date.now()
    this.saveGateway(gw)
    this._sendBlePacket('PING_GATEWAY', {
      host: check.host,
      port: check.port,
      mode: gw.mode,
      tls: gw.tls,
      userOverride: true
    })
    notifySubscribers({ type: 'ENDPOINT_UPDATED', gateway: gw })
    return { ok: true, gateway: gw }
  },

  pingGateway: function() {
    var gw = this.getGateway()
    gw.lastSyncAt = Date.now()
    this.saveGateway(gw)
    this._sendBlePacket('PING_GATEWAY', { host: gw.host, port: gw.port, mode: gw.mode })
    return gw
  },

  pullRemoteState: function() {
    var gw = this.getGateway()
    this._sendBlePacket('PULL_STATE', { host: gw.host, port: gw.port, mode: gw.mode })
    return gw
  },

  getSessions: function() {
    try {
      var raw = localStorage.getItem(KEYS.SESSIONS)
      if (!raw) {
        var seeded = defaultSessions()
        localStorage.setItem(KEYS.SESSIONS, JSON.stringify(seeded))
        return seeded
      }
      var parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return defaultSessions()
      for (var i = 0; i < parsed.length; i++) {
        if (parsed[i] && typeof parsed[i].title === 'string') {
          parsed[i].title = parsed[i].title.replace(/^反重力[：:\s]*/, 'Antigravity：')
        }
        if (parsed[i]) {
          parsed[i].engine = normalizeEngine(parsed[i].engine)
        }
      }
      return parsed
    } catch (e) {
      return defaultSessions()
    }
  },

  saveSessions: function(list) {
    try {
      localStorage.setItem(KEYS.SESSIONS, JSON.stringify(list))
    } catch (e) {}
    return list
  },

  getSessionById: function(id) {
    var list = this.getSessions()
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i]
    }
    return null
  },

  getPendingApprovals: function() {
    var list = this.getSessions()
    var out = []
    for (var i = 0; i < list.length; i++) {
      if (list[i].status === 'waiting_approval' && list[i].pendingApproval) {
        out.push(list[i])
      }
    }
    return out
  },

  getLastBroadcast: function() {
    try {
      var raw = localStorage.getItem(KEYS.LAST_BCAST)
      return raw ? JSON.parse(raw) : null
    } catch (e) {
      return null
    }
  },

  getProjectOverview: function() {
    var list = this.getSessions()
    var codexCnt = 0, codexRunning = 0, codexAdd = 0, codexDel = 0, codexPending = 0, codexLatest = ''
    var claudeCnt = 0, claudeRunning = 0, claudeAdd = 0, claudeDel = 0, claudePending = 0, claudeLatest = ''
    var agCnt = 0, agRunning = 0, agAdd = 0, agDel = 0, agPending = 0, agLatest = ''
    var totalNarrations = 0

    for (var i = 0; i < list.length; i++) {
      var s = list[i]
      var nCount = Array.isArray(s.narrations) ? s.narrations.length : 0
      totalNarrations += nCount
      var eng = normalizeEngine(s.engine)
      if (eng === 'antigravity') {
        agCnt++
        if (s.status === 'running') agRunning++
        agAdd += s.diffAdd || 0
        agDel += s.diffDel || 0
        if (s.status === 'waiting_approval') agPending++
        if (!agLatest && s.latestNarration) agLatest = s.latestNarration
      } else if (eng === 'claude') {
        claudeCnt++
        if (s.status === 'running') claudeRunning++
        claudeAdd += s.diffAdd || 0
        claudeDel += s.diffDel || 0
        if (s.status === 'waiting_approval') claudePending++
        if (!claudeLatest && s.latestNarration) claudeLatest = s.latestNarration
      } else {
        codexCnt++
        if (s.status === 'running') codexRunning++
        codexAdd += s.diffAdd || 0
        codexDel += s.diffDel || 0
        if (s.status === 'waiting_approval') codexPending++
        if (!codexLatest && s.latestNarration) codexLatest = s.latestNarration
      }
    }

    return {
      totalCount: list.length,
      runningCount: codexRunning + claudeRunning + agRunning,
      pendingCount: codexPending + claudePending + agPending,
      totalNarrations: totalNarrations,
      codex: {
        count: codexCnt,
        running: codexRunning,
        diffAdd: codexAdd,
        diffDel: codexDel,
        pending: codexPending,
        latestNarration: codexLatest || '等待 Codex 新播报...'
      },
      claude: {
        count: claudeCnt,
        running: claudeRunning,
        diffAdd: claudeAdd,
        diffDel: claudeDel,
        pending: claudePending,
        latestNarration: claudeLatest || '等待 Claude 新播报...'
      },
      antigravity: {
        count: agCnt,
        running: agRunning,
        diffAdd: agAdd,
        diffDel: agDel,
        pending: agPending,
        latestNarration: agLatest || '等待 Antigravity 新播报...'
      }
    }
  },

  pushNarration: function(sessionId, text, extra) {
    var clean = String(text || '').trim()
    if (!clean) return null
    var opts = extra || {}
    var list = this.getSessions()
    var target = null

    for (var i = 0; i < list.length; i++) {
      if (list[i].id === sessionId) {
        target = list[i]
        break
      }
    }
    if (!target && list.length > 0) {
      for (var k = 0; k < list.length; k++) {
        if (list[k].status === 'running' || (opts.engine && list[k].engine === opts.engine)) {
          target = list[k]
          break
        }
      }
      if (!target) target = list[0]
    }
    if (!target) return null

    var tm = shortTime()
    target.latestNarration = clean
    target.latestTime = tm
    target.updatedAt = Date.now()
    if (opts.status) {
      target.status = opts.status
    } else if (target.status === 'idle') {
      target.status = 'running'
    }
    if (opts.phase) {
      target.phase = opts.phase
    } else if (target.status === 'running') {
      target.phase = '实时播报中'
    }
    if (typeof opts.diffAdd === 'number') target.diffAdd = opts.diffAdd
    if (typeof opts.diffDel === 'number') target.diffDel = opts.diffDel

    var arr = Array.isArray(target.narrations) ? target.narrations.slice() : []
    arr.push({ time: tm, text: clean })
    target.narrations = arr.slice(-24)

    target.awaitingFirstPush = false
    delete _awaitingPushMap[target.id]

    var tag = '[' + engineName(target.engine) + ' 播报] '
    target.logs = (target.logs || []).concat(['[' + tm + '] ' + tag + clean]).slice(-30)

    this.saveSessions(list)

    var bcast = {
      sessionId: target.id,
      engine: target.engine,
      title: target.title,
      text: clean,
      time: tm,
      at: Date.now()
    }
    try {
      localStorage.setItem(KEYS.LAST_BCAST, JSON.stringify(bcast))
    } catch (e) {}

    notifySubscribers({
      type: 'PUSH_NARRATION',
      sessionId: target.id,
      engine: target.engine,
      text: clean,
      time: tm
    })
    return target
  },

  streamNextDemoNarration: function(sessionId) {
    var list = this.getSessions()
    var target = null
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === sessionId) {
        target = list[i]
        break
      }
    }
    if (!target) {
      for (var j = 0; j < list.length; j++) {
        if (list[j].status === 'running') {
          target = list[j]
          break
        }
      }
      if (!target) target = list[0]
    }
    if (!target) return null

    var engKey = normalizeEngine(target.engine)
    var pool = DEMO_NARRATION_POOL[engKey] || DEMO_NARRATION_POOL.codex
    var msg = pool[_demoCursor % pool.length]
    _demoCursor++

    return this.pushNarration(target.id, msg, {
      diffAdd: (target.diffAdd || 0) + 12,
      diffDel: (target.diffDel || 0) + 3
    })
  },

  getMetrics: function() {
    try {
      var raw = localStorage.getItem(KEYS.METRICS)
      var base = { codexDispatched: 6, claudeDispatched: 7, antigravityDispatched: 8, approvedCount: 11, rejectedCount: 2 }
      return raw ? Object.assign(base, JSON.parse(raw)) : base
    } catch (e) {
      return { codexDispatched: 6, claudeDispatched: 7, antigravityDispatched: 8, approvedCount: 11, rejectedCount: 2 }
    }
  },

  _bumpMetric: function(field) {
    var m = this.getMetrics()
    m[field] = (m[field] || 0) + 1
    try {
      localStorage.setItem(KEYS.METRICS, JSON.stringify(m))
    } catch (e) {}
  },

  resolveApproval: function(sessionId, approved) {
    var list = this.getSessions()
    var target = null
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === sessionId) {
        target = list[i]
        var cmdName = target.pendingApproval ? target.pendingApproval.command : 'pending action'
        var tm = shortTime()
        target.pendingApproval = null
        target.updatedAt = Date.now()
        target.latestTime = tm
        if (approved) {
          target.status = 'running'
          target.phase = '已授权执行'
          var okText = '收到你在手表上的放行确认，正在开始执行：' + cmdName
          target.latestNarration = okText
          target.narrations = (target.narrations || []).concat([{ time: tm, text: okText }]).slice(-24)
          target.logs = (target.logs || []).concat([
            nowClock() + ' [T-Rex 3 已批准] 允许执行: ' + cmdName,
            nowClock() + ' 云中继已转发授权，工作站正在继续执行并播报...'
          ]).slice(-30)
          this._bumpMetric('approvedCount')
        } else {
          target.status = 'paused'
          target.phase = '已拦截挂起'
          var denyText = '你在手表上拒绝了该操作，我已暂停执行并保留当前工作区改动，等待你的下一步指示。'
          target.latestNarration = denyText
          target.narrations = (target.narrations || []).concat([{ time: tm, text: denyText }]).slice(-24)
          target.logs = (target.logs || []).concat([
            nowClock() + ' [T-Rex 3 已拒绝] 拦截高风险动作: ' + cmdName
          ]).slice(-30)
          this._bumpMetric('rejectedCount')
        }
        break
      }
    }
    this.saveSessions(list)
    if (approved && sessionId) {
      _awaitingPushMap[sessionId] = {
        at: Date.now(),
        reason: '已放行命令 · 等待推送执行结果…'
      }
    } else if (sessionId) {
      delete _awaitingPushMap[sessionId]
    }
    this._sendBlePacket('RESOLVE_APPROVAL', { sessionId: sessionId, approved: !!approved })
    notifySubscribers({ type: 'APPROVAL_RESOLVED', sessionId: sessionId, approved: !!approved })
    return target
  },

  controlSession: function(sessionId, action) {
    var list = this.getSessions()
    var target = null
    var tm = shortTime()
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === sessionId) {
        target = list[i]
        target.updatedAt = Date.now()
        target.latestTime = tm
        if (action === 'pause') {
          target.status = 'paused'
          target.phase = '已暂停'
          var pMsg = '收到手表暂停指令，当前任务已挂起。'
          target.latestNarration = pMsg
          target.narrations = (target.narrations || []).concat([{ time: tm, text: pMsg }]).slice(-24)
          target.logs = (target.logs || []).concat([nowClock() + ' [T-Rex 3] 暂停当前代理任务']).slice(-30)
        } else if (action === 'resume') {
          target.status = 'running'
          target.phase = '实时播报中'
          var rMsg = '已恢复任务运行，继续执行刚才未完成的代码分析与修改。'
          target.latestNarration = rMsg
          target.narrations = (target.narrations || []).concat([{ time: tm, text: rMsg }]).slice(-24)
          target.logs = (target.logs || []).concat([nowClock() + ' [T-Rex 3] 恢复代理任务继续运行']).slice(-30)
        } else if (action === 'run_tests') {
          target.status = 'running'
          target.phase = '测试运行中'
          var tMsg = '收到手表指令，正在工作区启动单元测试套件并收集断言结果...'
          target.latestNarration = tMsg
          target.narrations = (target.narrations || []).concat([{ time: tm, text: tMsg }]).slice(-24)
          target.logs = (target.logs || []).concat([nowClock() + ' [T-Rex 3] 触发远端测试套件 npm test']).slice(-30)
        } else if (action === 'stop') {
          target.status = 'idle'
          target.phase = '已终止'
          target.pendingApproval = null
          var sMsg = '已按手表指令安全终止本轮运行，未提交的改动仍保留在工作区。'
          target.latestNarration = sMsg
          target.narrations = (target.narrations || []).concat([{ time: tm, text: sMsg }]).slice(-24)
          target.logs = (target.logs || []).concat([nowClock() + ' [T-Rex 3] 已终止当前运行轮次']).slice(-30)
        }
        break
      }
    }
    this.saveSessions(list)
    if (sessionId && (action === 'run_tests' || action === 'resume')) {
      _awaitingPushMap[sessionId] = {
        at: Date.now(),
        reason: action === 'run_tests' ? '单测运行中 · 等待推送测试结果…' : '已恢复运行 · 等待下一条中文推送…'
      }
    } else if (sessionId && (action === 'pause' || action === 'stop')) {
      delete _awaitingPushMap[sessionId]
    }
    this._sendBlePacket('SESSION_ACTION', { sessionId: sessionId, action: action })
    notifySubscribers({ type: 'SESSION_ACTION', sessionId: sessionId, action: action })
    return target
  },

  dispatchPrompt: function(engine, promptText, sessionId) {
    var clean = String(promptText || '').trim()
    if (!clean) return null
    var eng = normalizeEngine(engine)
    var gw = this.getGateway()
    var list = this.getSessions()
    var target = null
    var tm = shortTime()

    if (sessionId) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === sessionId) {
          target = list[i]
          target.status = 'running'
          target.phase = '实时播报中'
          target.pendingApproval = null
          var replyMsg = '已收到你的手表追加指令「' + clean + '」，正在读取上下文准备执行。'
          target.latestNarration = replyMsg
          target.latestTime = tm
          target.updatedAt = Date.now()
          target.narrations = (target.narrations || []).concat([{ time: tm, text: replyMsg }]).slice(-24)
          target.logs = (target.logs || []).concat([
            nowClock() + ' [T-Rex 3 指令] ' + clean,
            nowClock() + ' ' + replyMsg
          ]).slice(-30)
          break
        }
      }
    }

    if (!target) {
      var shortTitle = clean.length > 12 ? clean.substring(0, 12) + '…' : clean
      var dispName = engineName(eng)
      var idPrefix = eng === 'antigravity' ? 'ag_' : (eng === 'claude' ? 'cl_' : 'cx_')
      var projName = eng === 'antigravity' ? 'antigravity-app' : (eng === 'claude' ? 'claude-workspace' : 'codex-repo')
      var modeLabel = eng === 'antigravity'
        ? 'Antigravity · Cloud Relay'
        : (eng === 'claude' ? 'Claude Code · stream-json' : 'Codex CLI · --json')
      var firstMsg = '已收到手表指令「' + clean + '」，正在扫描代码仓库并规划修改步骤...'
      target = {
        id: idPrefix + Date.now(),
        engine: eng,
        project: projName,
        branch: 'feat/watch-dispatch',
        relayNode: '主力工作站 · RTX-4090',
        title: dispName + '：' + shortTitle,
        workspace: '~/work/' + projName,
        modelOrMode: modeLabel,
        status: 'running',
        phase: '等待推送',
        awaitingFirstPush: true,
        latestTime: tm,
        latestNarration: firstMsg,
        diffAdd: 0,
        diffDel: 0,
        updatedAt: Date.now(),
        narrations: [
          { time: tm, text: firstMsg }
        ],
        changedFiles: [],
        pendingApproval: null,
        logs: [
          nowClock() + ' [T-Rex 3 新建任务] -> ' + dispName,
          nowClock() + ' Prompt: ' + clean,
          nowClock() + ' 已经 ' + (gw.mode === 'cloud_relay' ? '云中继 ' : '局域网 ') + gw.host + ':' + gw.port + ' 投递至工作站'
        ]
      }
      list.unshift(target)
    }

    this.saveSessions(list)
    _awaitingPushMap[target.id] = {
      at: Date.now(),
      reason: '指令已送达 · 等待 AI 推送最新中文进展…'
    }
    var metricField = eng === 'antigravity'
      ? 'antigravityDispatched'
      : (eng === 'claude' ? 'claudeDispatched' : 'codexDispatched')
    this._bumpMetric(metricField)
    this._sendBlePacket('DISPATCH_TASK', {
      sessionId: target.id,
      engine: eng,
      prompt: clean
    })
    notifySubscribers({ type: 'TASK_DISPATCHED', session: target })
    return target
  },

  setAwaitingPush: function(sessionId, awaiting, reason) {
    var id = String(sessionId || '').trim()
    if (!id) return
    if (awaiting) {
      _awaitingPushMap[id] = {
        at: Date.now(),
        reason: reason || '正在等待云中继推送 AI 中文动态…'
      }
    } else {
      delete _awaitingPushMap[id]
    }
    notifySubscribers({ type: 'PUSH_WAIT_STATE', sessionId: id, awaiting: !!awaiting })
  },

  isAwaitingPush: function(sessionId) {
    if (sessionId) {
      return Boolean(_awaitingPushMap[sessionId])
    }
    for (var k in _awaitingPushMap) {
      if (Object.prototype.hasOwnProperty.call(_awaitingPushMap, k)) {
        return true
      }
    }
    return false
  },

  getAwaitingReason: function(sessionId) {
    if (sessionId && _awaitingPushMap[sessionId]) {
      return _awaitingPushMap[sessionId].reason
    }
    for (var k in _awaitingPushMap) {
      if (Object.prototype.hasOwnProperty.call(_awaitingPushMap, k)) {
        return _awaitingPushMap[k].reason
      }
    }
    return '正在等待云中继推送 AI 中文动态…'
  },

  getMacros: function() {
    try {
      var raw = localStorage.getItem(KEYS.MACROS)
      if (!raw) {
        var init = defaultMacros()
        localStorage.setItem(KEYS.MACROS, JSON.stringify(init))
        return init
      }
      var parsed = JSON.parse(raw)
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : defaultMacros()
    } catch (e) {
      return defaultMacros()
    }
  },

  addMacro: function(engine, label, promptText) {
    var list = this.getMacros()
    var text = String(promptText || '').trim()
    if (!text) return list
    var title = String(label || '').trim() || (text.length > 8 ? text.substring(0, 8) : text)
    list.unshift({
      id: 'mc_' + Date.now(),
      engine: normalizeEngine(engine),
      label: title,
      prompt: text
    })
    try {
      localStorage.setItem(KEYS.MACROS, JSON.stringify(list.slice(0, 16)))
    } catch (e) {}
    return list
  },

  deleteMacro: function(id) {
    var list = this.getMacros().filter(function(m) { return m.id !== id })
    try {
      localStorage.setItem(KEYS.MACROS, JSON.stringify(list))
    } catch (e) {}
    return list
  },

  resetAllData: function() {
    _awaitingPushMap = {}
    _bleOutbox = []
    _seenSeqRing = []
    _seenSeqMap = {}
    _lastRemoteRev = 0
    _rxReassembler.reset()
    try {
      localStorage.setItem(KEYS.GATEWAY, JSON.stringify(defaultGateway()))
      localStorage.setItem(KEYS.SESSIONS, JSON.stringify(defaultSessions()))
      localStorage.setItem(KEYS.MACROS, JSON.stringify(defaultMacros()))
      localStorage.removeItem(KEYS.LAST_BCAST)
    } catch (e) {}
    notifySubscribers({ type: 'RESET_ALL' })
  }
}
