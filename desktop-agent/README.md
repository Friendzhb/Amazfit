# RingPilot Desktop Adapter（环间智控 · 电脑端适配与本地控制台）

运行在你的 **macOS / Windows / Linux** 开发机上（零第三方依赖，Node.js 18+ 即可运行），负责：

1. **三引擎实时中文动态提取与推送**：
   - **`Codex`**：解析 `codex exec --json` JSONL 输出中的思考摘要、中文回复、命令执行与文件修改事件。
   - **`Claude`**：解析 `claude -p --output-format stream-json --verbose` 流式输出，并支持直接挂载到 **Claude Code `.claude/settings.json` Hooks**，实现交互式会话实时播报与高危命令腕端审批门禁。
   - **`Antigravity`**：每 800ms 自动增量追踪 `~/.gemini/antigravity/brain/*/task.md` 中正在执行（`- [/]`）和刚完成（`- [x]`）的任务节点。
2. **本机电脑端 Web 控制台（`http://127.0.0.1:8788`）**：
   - 默认严格仅绑定回环网卡 `127.0.0.1` 并启用内存级防跨站令牌保护。
   - 浏览器打开 `http://127.0.0.1:8788` 即可查看云中继连接状态、三引擎活跃会话、手动推送中文说明，或一键测试手表高危审批门禁。
3. **腕端指令与审批 `< 50ms` 长轮询唤醒**：
   - 开发机无需公网 IP，主动长轮询连接你的 `relay-server`。手表上点击 **允许执行 / 拒绝拦截 / 发送指令** 时毫秒级唤醒本机执行。

## 一键启动

### macOS / Linux

```bash
cd desktop-agent
cp .env.example .env
# 编辑 .env 填入你的云服务器 RELAY_URL 与 RELAY_SECRET
chmod +x start-macos-linux.sh
./start-macos-linux.sh
```

### Windows (PowerShell / CMD)

```bat
cd desktop-agent
copy .env.example .env
REM 编辑 .env 填入你的云服务器 RELAY_URL 与 RELAY_SECRET
start-windows.cmd
```

## 接入 Claude Code 实时播报与手表高危审批 Hooks

在你的项目或 `~/.claude/settings.json` 中加入以下 Hook 配置，即可在使用 Claude Code 终端交互时自动把工具动态推送到手表，并在遇到 `rm -rf`、`git push`、`prisma migrate` 等高危 Bash 命令时阻塞等待你在 T-Rex 3 表盘上点击 **允许执行**：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "node /绝对路径/desktop-agent/cli-push.mjs --claude-hook"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit",
        "hooks": [
          {
            "type": "command",
            "command": "node /绝对路径/desktop-agent/cli-push.mjs --claude-hook"
          }
        ]
      }
    ]
  }
}
```

## 任意脚本 / Codex / Shell 一行命令推送或请求手表审批

```bash
# 1. 推送一条中文进展到手表
RELAY_SECRET="你的口令" node desktop-agent/cli-push.mjs \
  --engine codex \
  --text "已完成支付幂等锁重构，24 个单元测试全部通过"

# 2. 发起手表审批门禁（手表点允许返回退出码 0，点拒绝返回退出码 2）
RELAY_SECRET="你的口令" node desktop-agent/cli-push.mjs \
  --engine claude \
  --approve "npx prisma migrate deploy" \
  --summary "执行生产数据库迁移" && npx prisma migrate deploy
```
