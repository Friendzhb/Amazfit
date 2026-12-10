# RingPilot 云中继

中继接收桌面代理的会话事件和心跳，并向手机 Zepp App 提供只读状态。两种令牌用途独立。部署时保留数据目录，以便服务重启后恢复会话和最近的通知事件。

## 配置

复制 `.env.example` 为 `.env`。执行两次 `openssl rand -hex 32`，分别设置 `RELAY_PUBLISH_TOKEN` 和 `RELAY_READ_TOKEN`。桌面代理使用前者，Zepp 设置使用后者。

### Docker Compose

```bash
docker compose up -d --build
```

服务绑定宿主机的 `127.0.0.1:8787`。配置域名和 TLS 证书，把 HTTPS 请求反向代理到该端口，代理读取超时应大于 12 秒。Compose 使用命名卷保存监控状态。

### Node.js

在 `relay-server/` 目录下运行 `node server.mjs` 即可加载同目录 `.env`。使用已有 systemd 模板时，先创建模板中的工作目录和数据目录，将 `.env` 中的 `RELAY_DATA_DIR` 指向服务用户可写的目录。使用 HTTP 直连时，设置 `HOST=0.0.0.0`，客户端填写 `http://服务器地址:8787`。HTTP 会以明文传输令牌。

## API

| 方法 | 路径 | 令牌 |
| --- | --- | --- |
| GET | `/api/v1/relay/health` | 公开存活检查 |
| GET | `/api/v1/relay/state` | `RELAY_READ_TOKEN` |
| POST | `/api/v1/relay/worker/sync` | `RELAY_PUBLISH_TOKEN` |

状态接口支持 `streamId`、`sinceRev` 和 `waitMs`。中继重启会返回新的 `streamId` 和完整快照。工作站每 15 秒发送一次心跳，超过 45 秒未收到时，状态接口报告电脑离线。

第一次接收会话清单时只建立基线。后续新发生的任务结束或明确失败会进入通知列表，已打开的客户端也能触发。中继会合并同一轮的会话记录与结束 Hook，并保留已发通知的标识以供断线重连。
