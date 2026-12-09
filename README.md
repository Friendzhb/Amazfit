# 环间智控 · RingPilot (Amazfit T-Rex 3 × Codex / Claude / Antigravity)

面向 **Amazfit T-Rex 3**（480×480 圆形 AMOLED 表盘，Zepp OS 3.0+，App ID `1121556`）打造的 AI 编程项目实时中文动态腕上监控、高危命令审批与快捷指令终端，配套完整的 **公网云服务器中继 (`relay-server/`)**、**跨平台电脑端适配 (`desktop-agent/`)** 与 **Web 实时联调工作台**。

## 免开手机热点 · 4 跳蓝牙架构

```text
Amazfit T-Rex 3 手表 (@zos/ble 180B 自动分片)
   ⇅ 低功耗蓝牙 BLE
手机 Zepp App 伴侣服务 (app-side/index.js · 增量长轮询 ?sinceRev=N&compact=1)
   ⇅ 手机蜂窝 4G/5G 或日常 Wi-Fi（全程无需开启手机热点）
云服务器中继 (relay-server/server.mjs · 单调递增 Δrev + 鉴权转发)
   ⇅ 开发机主动出站长轮询 (< 50ms 指令/审批秒级唤醒，无需公网 IP)
电脑端适配守护进程 (desktop-agent/agent.mjs · Codex / Claude / Antigravity + 127.0.0.1:8788 本地控制台)
```

## 仓库目录结构

| 目录 / 文件 | 用途说明 |
| :--- | :--- |
| `page/*.js` & `utils/*.js` | Zepp OS v3 原生圆屏手表应用（表盘总览、实时中文播报舱、高危审批、拼音指令输入、快捷战术宏、设置与统计） |
| `app-side/index.js` | 手机 Zepp App 伴侣端后台服务（负责 180B 蓝牙报文重组与云中继 `Δrev` 增量长轮询） |
| `relay-server/` | **云服务器部署包**（零依赖 `server.mjs`、`Dockerfile`、`docker-compose.yml`、`ringpilot-relay.service`、`.env.example`） |
| `desktop-agent/` | **电脑端适配包**（跨平台 `agent.mjs`、`127.0.0.1:8788` 本地控制台、`cli-push.mjs` Claude/Codex Hook 工具、`start-macos-linux.sh`、`start-windows.cmd`） |
| `src/` & `server.ts` | Web 圆屏真机模拟器与全链路云中继联调 Studio（端口 `3000`） |

## 快速开始

### 1. 启动本地 Web 模拟器与联调 Studio

```bash
npm install
npm run dev
```

打开 `http://localhost:3000` 即可交互体验 480×480 圆形表盘、测试三引擎中文推送与腕端审批，并在顶部导航查看/下载 **云服务器部署** 与 **电脑端适配** 完整文件。

### 2. 部署云服务器中继 (`relay-server/`)

```bash
cd relay-server
cp .env.example .env
# 编辑 .env 设置高强度 RELAY_SECRET 口令
docker compose up -d --build
```

（亦可直接运行 `PORT=8787 RELAY_SECRET="你的口令" node relay-server/server.mjs`，详见 [`relay-server/README.md`](./relay-server/README.md)。）

### 3. 启动电脑端适配 (`desktop-agent/`)

```bash
cd desktop-agent
cp .env.example .env
# 编辑 .env 填入云服务器 RELAY_URL 与一致的 RELAY_SECRET
node agent.mjs
```

启动后可在电脑浏览器访问 `http://127.0.0.1:8788` 打开本地控制台，或通过 `cli-push.mjs` 接入 Claude Code Hooks、`Codex` 与 `Antigravity`（详见 [`desktop-agent/README.md`](./desktop-agent/README.md)）。

### 4. 编译 Zepp OS 真机安装包 (`.zab`)

```bash
npm run build:zeus
```

构建产物输出至 `dist/`，支持 Amazfit T-Rex 3、T-Rex 3 Pro、Balance、Cheetah Pro、GTR 4 与 Active 2 共 6 款圆形表盘设备。

## 开源协议

[MIT License](./LICENSE)
