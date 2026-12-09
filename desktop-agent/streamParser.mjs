/**
 * RingPilot Desktop Adapter — Pure Stream & Hook Narration Parser
 * Supports unified English engine identifiers: Codex · Claude · Antigravity
 */

export function normalizeEngine(raw) {
  const e = String(raw || '').trim().toLowerCase();
  if (e === 'claude') return 'claude';
  if (e === 'antigravity') return 'antigravity';
  return 'codex';
}

export function engineTitleName(engine) {
  const e = normalizeEngine(engine);
  if (e === 'claude') return 'Claude';
  if (e === 'antigravity') return 'Antigravity';
  return 'Codex';
}

export function stripAnsi(str) {
  return String(str || '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

/**
 * Extracts concise human-readable narration from Codex JSONL, Claude stream-json,
 * Antigravity task.md lines, or terminal output while filtering noisy diffs/stacktraces.
 */
export function extractHumanNarrationFromLine(rawLine) {
  const trimmed = stripAnsi(rawLine).trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const evt = JSON.parse(trimmed);

      // 1. Claude Code (--output-format stream-json)
      if (evt.type === 'assistant' && evt.message && Array.isArray(evt.message.content)) {
        for (const block of evt.message.content) {
          if (block && block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
            return block.text.replace(/\s+/g, ' ').trim().slice(0, 220);
          }
          if (block && block.type === 'tool_use' && block.name) {
            const toolName = String(block.name);
            const target =
              block.input?.file_path ||
              block.input?.path ||
              block.input?.command ||
              block.input?.pattern ||
              '';
            return target
              ? `正在调用 ${toolName}：${String(target).slice(0, 90)}`
              : `正在执行工具：${toolName}`;
          }
        }
      }
      if (evt.type === 'result' && typeof evt.result === 'string' && evt.result.trim()) {
        return evt.result.replace(/\s+/g, ' ').trim().slice(0, 220);
      }

      // 2. Codex CLI (codex exec --json)
      const item = evt.item || evt.msg || evt;
      if (item && (item.type === 'agent_message' || item.type === 'reasoning')) {
        const txt = item.text || item.summary || '';
        if (typeof txt === 'string' && txt.trim()) {
          return txt.replace(/\s+/g, ' ').trim().slice(0, 220);
        }
      }
      if (
        item &&
        item.type === 'command_execution' &&
        item.command &&
        (evt.type === 'item.started' || !evt.type)
      ) {
        return `正在运行命令：${String(item.command).slice(0, 96)}`;
      }
      if (item && item.type === 'file_change' && Array.isArray(item.changes) && item.changes.length > 0) {
        const firstPath = item.changes[0]?.path || '工作区文件';
        return `已修改 ${firstPath} 等 ${item.changes.length} 个文件`;
      }
      if (typeof evt.message === 'string' && evt.message.trim()) {
        return evt.message.replace(/\s+/g, ' ').trim().slice(0, 220);
      }
      return null;
    } catch {
      // Fall through to natural text check
    }
  }

  // Filter out raw diff hunks, markdown fences, and JS stack frames
  if (
    trimmed.startsWith('+++') ||
    trimmed.startsWith('---') ||
    trimmed.startsWith('@@') ||
    trimmed.startsWith('diff --git') ||
    trimmed.startsWith('index ') ||
    trimmed.startsWith('at ') ||
    trimmed.startsWith('```')
  ) {
    return null;
  }

  if (/[\u4e00-\u9fa5]/.test(trimmed) || trimmed.length >= 12) {
    return trimmed.replace(/\s+/g, ' ').slice(0, 220);
  }
  return null;
}

/**
 * Parses Antigravity brain task.md checklist lines into a status narration
 */
export function extractAntigravityTaskNarration(markdownContent) {
  const lines = String(markdownContent || '')
    .split('\n')
    .map((l) => l.trim());
  const activeLine = lines.find((l) => /^-\s*\[\/\]/.test(l));
  const doneLines = lines.filter((l) => /^-\s*\[x\]/i.test(l));

  if (activeLine) {
    return {
      active: true,
      text: '正在执行：' + activeLine.replace(/^-\s*\[\/\]\s*/, '').trim().slice(0, 200),
    };
  }
  if (doneLines.length > 0) {
    return {
      active: false,
      text:
        '刚完成：' +
        doneLines[doneLines.length - 1].replace(/^-\s*\[x\]\s*/i, '').trim().slice(0, 200),
    };
  }
  return null;
}

/**
 * Parses Claude Code Hook stdin JSON (PreToolUse / PostToolUse / Notification / Stop)
 */
export function parseClaudeHookPayload(hookJson) {
  if (!hookJson || typeof hookJson !== 'object') return null;
  const eventName = String(hookJson.hook_event_name || '');
  const toolName = String(hookJson.tool_name || '');
  const toolInput = hookJson.tool_input && typeof hookJson.tool_input === 'object' ? hookJson.tool_input : {};

  if (eventName === 'PreToolUse' && toolName === 'Bash') {
    const cmd = String(toolInput.command || '').trim();
    const desc = String(toolInput.description || 'Claude 请求执行终端命令').trim();
    const isHighRisk =
      /\b(rm\s+-rf|git\s+push|git\s+reset\s+--hard|prisma\s+migrate|docker\s+compose|kubectl|npm\s+publish|drop\s+table)\b/i.test(
        cmd
      );
    return {
      kind: isHighRisk ? 'approval' : 'narration',
      command: cmd,
      summary: desc,
      text: `Claude 准备执行命令：${cmd.slice(0, 96)}`,
    };
  }

  if (eventName === 'PostToolUse' && toolName) {
    const filePath = toolInput.file_path || toolInput.path || '';
    return {
      kind: 'narration',
      text: filePath
        ? `Claude 已完成 ${toolName} 操作：${String(filePath).slice(0, 100)}`
        : `Claude 已完成工具调用：${toolName}`,
    };
  }

  if (typeof hookJson.message === 'string' && hookJson.message.trim()) {
    return {
      kind: 'narration',
      text: hookJson.message.trim().slice(0, 220),
    };
  }

  return null;
}

/**
 * Zero-dependency .env content parser (strips comments, export prefixes, and surrounding quotes)
 */
export function parseDotEnvText(rawText) {
  const out = {};
  const lines = String(rawText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) {
      line = line.slice(7).trim();
    }
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const hashIdx = val.indexOf(' #');
      if (hashIdx !== -1) val = val.slice(0, hashIdx).trim();
    }
    out[key] = val;
  }
  return out;
}

