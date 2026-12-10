# RingPilot 桌面代理

Linux 代理使用 Python 3，从当前用户的客户端进程打开的会话文件和运行登记中识别已打开的任务。每 6 秒读取客户端提供的会话名称、项目和最近五条进度。Codex 和 Claude Code 提供工具类别、计划完成项数和本轮状态。Antigravity 提供已记录的步骤数和会话状态。Hooks 提供后续工具事件和结束提醒。

在 `.env` 启用 `MONITOR_COMMENTARY=true` 并重启代理后，电脑还会把每个会话最近三条可见播报经已配置的中继发给手表。来源为 Codex 的 commentary 消息、Claude Code 的助手阶段性文本和 Antigravity 对话记录中模型回复的正文字段。每条最多 320 个 UTF-16 单位，保留原语言和时间。

## 启动

```bash
cd desktop-agent
cp .env.example .env
node agent.mjs
```

启动前在 `.env` 填写中继的 `RELAY_URL` 和 `RELAY_PUBLISH_TOKEN`。Windows 可运行 `start-windows.cmd`。默认事件目录为 `~/.ringpilot/events`。如设置 `RINGPILOT_QUEUE_DIR`，Hook 和代理从同一个 `.env` 读取路径。

## 接入工作项目

把下面配置合并到对应客户端在**要监控的项目**中的现有配置。将命令里的脚本路径替换成实际绝对路径，将 `示例项目` 换成表上显示的别名。桌面客户端内的 Hook 命令使用当前系统可访问的 Node.js。Codex 首次加载时需在 `/hooks` 中信任新增的项目 Hooks。

需要覆盖该账户的所有项目时，可以分别使用 `~/.codex/hooks.json`、`~/.claude/settings.json` 和 `~/.gemini/config/hooks.json`。省略 `--project` 会使用当前项目的目录名。

### Codex 终端

项目中的 `.codex/hooks.json`。从启用后提交的新一轮开始同步。`Stop` 对应本轮结束，`Interrupt` 对应主动中断。 [Codex Hooks](https://developers.openai.com/codex/hooks)

```json
{
  "hooks": {
    "UserPromptSubmit": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe codex --project \"示例项目\""}]}],
    "PostToolUse": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe codex --project \"示例项目\""}]}],
    "Stop": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe codex --project \"示例项目\""}]}],
    "Interrupt": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe codex --project \"示例项目\""}]}]
  }
}
```

### Claude Code

项目中的 `.claude/settings.local.json`。工具失败会更新进度，`StopFailure` 会发出本轮失败提醒。 [Claude Code Hooks](https://code.claude.com/docs/en/hooks)

```json
{
  "hooks": {
    "UserPromptSubmit": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe claude --project \"示例项目\""}]}],
    "PostToolUse": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe claude --project \"示例项目\""}]}],
    "PostToolUseFailure": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe claude --project \"示例项目\""}]}],
    "Stop": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe claude --project \"示例项目\""}]}],
    "StopFailure": [{"hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe claude --project \"示例项目\""}]}]
  }
}
```

### Antigravity 桌面客户端

项目中的 `.agents/hooks.json`。会话仍有后台命令或异步任务运行时，等待客户端报告完全空闲。 [Antigravity Hooks](https://antigravity.google/docs/hooks/)

```json
{
  "ringpilot": {
    "PreInvocation": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe antigravity --project \"示例项目\""}],
    "PostToolUse": [{"matcher": ".*", "hooks": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe antigravity --project \"示例项目\""}]}],
    "Stop": [{"type": "command", "command": "node \"/path/to/desktop-agent/cli-push.mjs\" --observe antigravity --project \"示例项目\""}]
  }
}
```
