# RingPilot Cloud Relay Server（环间智控 · 云服务器中继服务端）

零依赖（纯 Node.js 18+ 原生模块）公网中继服务，负责在 **手机 Zepp App 伴侣服务** 与 **电脑端 `desktop-agent`** 之间毫秒级转发 **Codex / Claude / Antigravity** 中文进展播报、腕端新建指令与高危命令审批。

## 核心架构优势

1. **免开手机热点 4 跳蓝牙链路**：`T-Rex 3 (@zos/ble 180B 分片) ⇄ 手机 Zepp App ⇄ relay-server (:8787) ⇄ desktop-agent`。开发机无需公网 IP 或内网穿透，双向仅发起安全出站连接。
2. **单调递增版本号 (`Δrev`) 与长轮询唤醒**：
   - 手机侧携带 `?sinceRev=N&compact=1&waitMs=8000` 拉取，无新动态时仅返回 48B `changed: false`，有新动态时毫秒级推送增量事件，节省 >85% 移动流量与手表蓝牙功耗。
   - 电脑端 `POST /api/v1/relay/worker/sync` 携带 `waitMs: 10000`，当你在手表上点击 **允许执行**、**拒绝拦截** 或 **发送指令** 时，`< 50ms` 即刻唤醒开发机。
3. **默认安全防线**：
   - 强制校验 `RELAY_SECRET`（SHA-256 恒定时间比对 + IP 鉴权失败滑动窗口限流）。
   - `/api/v1/relay/health` 存活探针在未携带令牌时绝不暴露任何会话或节点信息。
   - 可选快照落盘（`RELAY_DATA_DIR=./data`）严格限定目录边界，仅保存脱敏播报状态。

## 部署方式一：Docker Compose（推荐）

```bash
cp .env.example .env
# 编辑 .env，为 RELAY_SECRET 填入高强度随机口令（例如 openssl rand -hex 24）
docker compose up -d --build
```

## 部署方式二：直接运行或 Systemd 常驻

```bash
# 直接启动（需 Node.js >= 18）
PORT=8787 RELAY_SECRET="替换为你的私密口令" RELAY_DATA_DIR=./data node server.mjs
```

如需注册为 Linux `systemd` 守护服务：

```bash
sudo mkdir -p /opt/ringpilot/relay-server/data
sudo cp server.mjs .env.example ringpilot-relay.service /opt/ringpilot/relay-server/
sudo cp /opt/ringpilot/relay-server/.env.example /opt/ringpilot/relay-server/.env
# 编辑 /opt/ringpilot/relay-server/.env 设置 RELAY_SECRET
sudo chown -R www-data:www-data /opt/ringpilot/relay-server
sudo cp ringpilot-relay.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now ringpilot-relay
```

## API 路由速查

| 方法 | 路径 | 鉴权 | 用途 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/relay/health` | 公开存活探针 | Docker / Zepp 连通性检测 |
| `GET` | `/api/v1/relay/state` | `Bearer <RELAY_SECRET>` | 支持 `?sinceRev=N&compact=1&waitMs=8000` 增量长轮询 |
| `POST` | `/api/v1/relay/narration` | `Bearer <RELAY_SECRET>` | 推送一条 Codex / Claude / Antigravity 中文播报 |
| `POST` | `/api/v1/relay/dispatch` | `Bearer <RELAY_SECRET>` | 手表端新建或追加 AI 任务指令 |
| `POST` | `/api/v1/relay/approval` | `Bearer <RELAY_SECRET>` | 手表端放行或拦截高危操作 |
| `POST` | `/api/v1/relay/action` | `Bearer <RELAY_SECRET>` | 手表端暂停 / 恢复 / 单测 / 终止任务 |
| `POST` | `/api/v1/relay/worker/sync` | `Bearer <RELAY_SECRET>` | 电脑端 `desktop-agent` 心跳同步与命令长轮询拉取 |
