// 结构化 AI 消息与执行流程格式化引擎（纯函数，100% 兼容 Zepp OS v3 QuickJS ES5 与 Web 工作台）

var FILE_PATH_RE = /(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]+|\b[A-Za-z0-9_-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|sql|py|go|rs|md|css|html)\b/g
var PASS_COUNT_RE = /(\d+\s*\/\s*\d+\s*PASS|\d+\s*个?(?:单元|回归)?测试(?:[^。；]{0,14})?通过|单测(?:[^。；]{0,14})?通过|类型检查零报错|控制台零报错|未发现控制台报错|全部绿灯通过)/i

function padStepNo(num) {
  var n = Math.max(1, parseInt(num, 10) || 1)
  return n < 10 ? '0' + n : '' + n
}

function cleanText(raw) {
  return String(raw || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function splitMessageClauses(rawText) {
  var text = cleanText(rawText)
  if (!text) return []
  var parts = text.split(/[。；;]+/)
  var clauses = []
  for (var i = 0; i < parts.length; i++) {
    var seg = parts[i].trim()
    if (!seg) continue
    // 若单句包含多个中文逗号分句，拆分为清晰的结构化要点
    var sub = seg.split(/，/)
    if (sub.length >= 2) {
      for (var j = 0; j < sub.length; j++) {
        var s = sub[j].trim()
        if (s) clauses.push(s)
      }
    } else {
      clauses.push(seg)
    }
  }
  return clauses.length > 0 ? clauses : [text]
}

export function classifyMessageStage(rawText, session, isLatest) {
  var t = cleanText(rawText)
  var s = session || {}

  if (
    /请确认是否放行|请求覆写|请求执行|待手表审批|等待手表审批|是否允许/.test(t) ||
    (isLatest && s.status === 'waiting_approval' && s.pendingApproval)
  ) {
    return { key: 'approval', label: '待批确认' }
  }
  if (/拒绝了该操作|已拦截|已暂停|已挂起|已按手表指令安全终止|已终止/.test(t)) {
    return { key: 'blocked', label: '拦截挂起' }
  }
  if (/收到手表|收到你在手表上|手表追加指令|已恢复任务运行|已收到手表指令/.test(t)) {
    return { key: 'dispatch', label: '指令响应' }
  }
  if (/全部通过|全部绿灯|所有检查均已通过|本轮任务已就绪|本轮重构与单测校验已完成|类型检查零报错/.test(t)) {
    if (/现在需要|请确认|正在运行|开始运行/.test(t)) {
      return { key: 'verify', label: '测试校验' }
    }
    return { key: 'done', label: '校验通过' }
  }
  if (/单测|单元测试|测试套件|tsc|巡检|断言|浏览器|校验|回归/.test(t)) {
    return { key: 'verify', label: '测试校验' }
  }
  if (/已重写|已修改|已更新|已生成|已精简|合并为|代码替换|微调代码|重构/.test(t)) {
    return { key: 'edit', label: '代码变更' }
  }
  return { key: 'scan', label: '定位分析' }
}

export function extractFilesFromText(rawText, session) {
  var text = cleanText(rawText)
  var matches = text.match(FILE_PATH_RE) || []
  var seen = {}
  var unique = []
  for (var i = 0; i < matches.length; i++) {
    var m = matches[i]
    if (!seen[m]) {
      seen[m] = true
      unique.push(m)
    }
  }
  if (unique.length > 0) {
    if (unique.length === 1) return unique[0]
    return unique[0] + ' 等 ' + unique.length + ' 项'
  }
  var s = session || {}
  var changed = Array.isArray(s.changedFiles) ? s.changedFiles : []
  if (changed.length > 0 && changed[0] && changed[0].path) {
    if (changed.length === 1) {
      return changed[0].path + ' (+' + (changed[0].add || 0) + '/-' + (changed[0].del || 0) + ')'
    }
    return changed[0].path + ' 等 ' + changed.length + ' 个文件'
  }
  return s.workspace || s.project || '当前工作区'
}

export function extractCommandForStep(rawText, session, stepTime, isApprovalStep) {
  var s = session || {}
  if (isApprovalStep && s.pendingApproval && s.pendingApproval.command) {
    return s.pendingApproval.command
  }
  var t = cleanText(rawText)
  var afterColon = t.match(/(?:开始执行|运行命令|准备执行命令)[：:]\s*(.+)$/)
  if (afterColon && afterColon[1]) {
    return afterColon[1].trim()
  }
  var logs = Array.isArray(s.logs) ? s.logs : []
  if (stepTime) {
    var prefix = '[' + stepTime.slice(0, 7)
    for (var i = 0; i < logs.length; i++) {
      var line = String(logs[i] || '')
      if (line.indexOf(prefix) === 0) {
        var cmdMatch = line.match(/\$\s+(.+)$/)
        if (cmdMatch && cmdMatch[1]) return cmdMatch[1].trim()
        var aprMatch = line.match(/\[等待手表审批\]\s*(.+)$/)
        if (aprMatch && aprMatch[1]) return aprMatch[1].trim()
      }
    }
  }
  if (/tsc\s+--noEmit/.test(t)) return 'npx tsc --noEmit && npm test'
  if (/单元测试|测试套件/.test(t)) return 'npm test'
  return ''
}

export function extractVerificationSummary(rawText, session, isApprovalStep) {
  var t = cleanText(rawText)
  var m = t.match(PASS_COUNT_RE)
  var s = session || {}
  var diffStr = (s.diffAdd || s.diffDel) ? ('+' + (s.diffAdd || 0) + '/-' + (s.diffDel || 0) + ' 行') : ''

  if (isApprovalStep && s.pendingApproval) {
    return '风险等级 ' + (s.pendingApproval.risk || 'SHELL') + (diffStr ? (' · ' + diffStr) : '')
  }
  if (m && m[1]) {
    return diffStr ? (m[1] + ' · ' + diffStr) : m[1]
  }
  if (diffStr) {
    return '代码变更 ' + diffStr
  }
  return s.phase || '远端同步正常'
}

function buildConciseHeadline(clauses, stageInfo) {
  if (!clauses || clauses.length === 0) return stageInfo.label
  var first = clauses[0]
    .replace(/^(已经|刚刚|正在|现在|收到你在手表上的|已收到你的|收到)/, '')
    .trim()
  if (!first) first = clauses[0]
  if (clauses.length >= 2 && first.length <= 14) {
    var second = clauses[1]
      .replace(/^(现在需要|现在开始|正在|准备|并且|请求)/, '')
      .trim()
    if (second && (first.length + second.length) <= 26) {
      return first + ' · ' + second
    }
  }
  return first.length > 26 ? first.substring(0, 25) + '…' : first
}

/**
 * 将单条原始消息格式化为带阶段、标题、分点要义、关联目标、校验指标的结构化对象
 */
export function formatNarrationMessage(narration, session, opts) {
  var o = opts || {}
  var s = session || {}
  var rawObj = (narration && typeof narration === 'object')
    ? narration
    : { time: s.latestTime || '刚刚', text: String(narration || s.latestNarration || '') }
  var text = cleanText(rawObj.text || s.latestNarration || '等待 AI 输出中文动态...')
  var time = String(rawObj.time || s.latestTime || '刚刚')
  var isLatest = o.isLatest !== false
  var stage = rawObj.stage
    ? { key: rawObj.stage, label: rawObj.stageLabel || '执行动态' }
    : classifyMessageStage(text, s, isLatest)
  var clauses = splitMessageClauses(text)
  var headline = rawObj.headline || buildConciseHeadline(clauses, stage)
  var target = rawObj.target || extractFilesFromText(text, s)
  var command = rawObj.command || extractCommandForStep(text, s, time, stage.key === 'approval')
  var verification = rawObj.verification || extractVerificationSummary(text, s, stage.key === 'approval')

  var narrList = Array.isArray(s.narrations) && s.narrations.length > 0 ? s.narrations : [rawObj]
  var stepCount = narrList.length >= 2 ? narrList.length : Math.max(2, Math.min(4, clauses.length + 1))

  return {
    time: time,
    text: text,
    stageKey: stage.key,
    stageLabel: stage.label,
    headline: headline,
    clauses: clauses,
    target: target,
    command: command,
    verification: verification,
    stepCount: stepCount
  }
}

function resolveStepStatus(idx, total, stageKey, session) {
  var s = session || {}
  var isLast = idx === total - 1
  if (isLast) {
    if (stageKey === 'approval' || (s.status === 'waiting_approval' && s.pendingApproval)) {
      return { status: 'pending', statusLabel: '! 待腕端审批' }
    }
    if (stageKey === 'blocked' || s.status === 'paused') {
      return { status: 'blocked', statusLabel: '■ 已挂起拦截' }
    }
    if (stageKey === 'done' || s.status === 'idle') {
      return { status: 'done', statusLabel: '✓ 已校验完成' }
    }
    return { status: 'active', statusLabel: '● 正在执行' }
  }
  return { status: 'done', statusLabel: '✓ 已完成' }
}

/**
 * 构建会话的完整格式化执行流程步骤列表（按时间正序 01 -> 0N），并标记用户点进来的焦点步骤
 * 若当前会话仅有 1 条长消息，则自动拆解为「指令/上下文 -> 核心动作 -> 校验/当前状态」多步结构化流程
 */
export function buildSessionWorkflow(session, focusChronoIndex) {
  var s = session || {}
  var rawNarrs = Array.isArray(s.narrations) && s.narrations.length > 0
    ? s.narrations.slice()
    : [{ time: s.latestTime || '刚刚', text: s.latestNarration || '等待 AI 输出中文动态...' }]

  var steps = []
  var focusedStepIdx = 0

  if (rawNarrs.length >= 2) {
    var targetChrono = typeof focusChronoIndex === 'number' && focusChronoIndex >= 0 && focusChronoIndex < rawNarrs.length
      ? focusChronoIndex
      : rawNarrs.length - 1
    focusedStepIdx = targetChrono

    for (var i = 0; i < rawNarrs.length; i++) {
      var isLast = i === rawNarrs.length - 1
      var fmt = formatNarrationMessage(rawNarrs[i], s, { isLatest: isLast })
      var st = resolveStepStatus(i, rawNarrs.length, fmt.stageKey, s)
      steps.push({
        index: i,
        no: padStepNo(i + 1),
        time: fmt.time,
        stageKey: fmt.stageKey,
        phase: fmt.stageLabel,
        status: st.status,
        statusLabel: st.statusLabel,
        isFocused: i === focusedStepIdx,
        title: fmt.headline,
        clauses: fmt.clauses,
        text: fmt.text,
        target: fmt.target,
        command: fmt.command,
        verification: fmt.verification
      })
    }
  } else {
    // 单条消息会话：自动拆解为清晰的多步结构化执行链路
    var singleFmt = formatNarrationMessage(rawNarrs[0], s, { isLatest: true })
    var cls = singleFmt.clauses
    steps.push({
      index: 0,
      no: '01',
      time: singleFmt.time,
      stageKey: 'dispatch',
      phase: '上下文就绪',
      status: 'done',
      statusLabel: '✓ 已完成',
      isFocused: false,
      title: '接入工作区 ' + (s.branch || 'main'),
      clauses: ['工作节点：' + (s.relayNode || s.workspace || '远端工作站'), '运行模式：' + (s.modelOrMode || s.engine || 'Codex')],
      text: '已接入工作区 ' + (s.workspace || '') + ' (' + (s.branch || 'main') + ')',
      target: s.workspace || singleFmt.target,
      command: extractCommandForStep('', s, '', false),
      verification: '链路在线'
    })

    for (var c = 0; c < cls.length; c++) {
      var isFinalClause = c === cls.length - 1
      var subStage = classifyMessageStage(cls[c], s, isFinalClause)
      var subStatus = resolveStepStatus(isFinalClause ? 1 : 0, 2, subStage.key, s)
      steps.push({
        index: steps.length,
        no: padStepNo(steps.length + 1),
        time: singleFmt.time,
        stageKey: subStage.key,
        phase: subStage.label,
        status: subStatus.status,
        statusLabel: subStatus.statusLabel,
        isFocused: isFinalClause,
        title: cls[c].length > 26 ? cls[c].substring(0, 25) + '…' : cls[c],
        clauses: [cls[c]],
        text: cls[c],
        target: singleFmt.target,
        command: isFinalClause ? singleFmt.command : '',
        verification: singleFmt.verification
      })
    }
    focusedStepIdx = steps.length - 1
  }

  return {
    sessionId: s.id || '',
    title: s.title || '实时会话',
    engine: s.engine || 'codex',
    branch: s.branch || 'main',
    relayNode: s.relayNode || s.workspace || '',
    diffAdd: s.diffAdd || 0,
    diffDel: s.diffDel || 0,
    totalSteps: steps.length,
    focusedStepIdx: focusedStepIdx,
    steps: steps
  }
}
