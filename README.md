# 环间智控 · RingPilot

在 Amazfit T‑Rex 3 上查看 Codex 终端、Claude Code 和 Antigravity 桌面客户端的会话进度。退出手表应用后，已开启的后台服务会把本轮结束或客户端明确上报的失败送到手表通知中心。

Linux 桌面代理每 6 秒读取三个客户端当前打开的会话。手表首页按工作目录分组，点目录可看该项目打开的会话，再点会话可看任务名称、状态和更新时间。「活动记录」显示带时间的文件、命令、搜索、计划进度或 Antigravity 步骤数。手表初次接收最近五条，随后在同一会话累计保留最近十六条。「最近记录」可查看已离开打开列表的近期会话。手机 Zepp 通过 HTTP 或 HTTPS 读取中继，再通过蓝牙同步到 T‑Rex 3。

在电脑端的 `desktop-agent/.env` 设置 `MONITOR_COMMENTARY=true` 并重启代理，可同步客户端实际显示的进度文字。打开有播报的会话即可阅读，也可点「进度播报」进入。每个会话保留最近三条，附发送时间。过长的单条正文以省略号结尾。点「下页」继续阅读，回到第一页可看新消息。

## 安装与连接

1. 部署 [云中继](./relay-server/README.md)。为开发机生成发布令牌，为 Zepp 生成只读令牌。
2. 在开发机启动 [桌面代理并配置项目 Hooks](./desktop-agent/README.md)。三个客户端各自上报会话状态。
3. 使用 Node.js 22 或更新版本运行下面的命令。首次预览时按提示登录 Zepp 开放平台。编译完成后，终端会显示 T‑Rex 3 安装二维码。 [Zepp 真机预览](https://docs.zepp.com/docs/guides/quick-start/preview/) · [Zeus CLI](https://docs.zepp.com/docs/guides/tools/cli/)
4. 在 Zepp 的 RingPilot 设置中填写中继地址和只读令牌。个人预览包会自动使用已预置的配置。打开表上 RingPilot 确认「电脑在线」，再到「设置」开启后台提醒并确认手表系统授权。

```bash
npm install
npm run preview:zeus -- -t "Amazfit T-Rex 3"
```

在手机 Zepp 的「我的 → 设置 → 关于」连续点击 Zepp 图标 7 次，开启开发者模式。然后进入 T‑Rex 3 设备页的「开发者模式 → 扫码」，扫描电脑终端的二维码。Windows 也可以运行 `preview.cmd`。 [Zepp 开发者模式](https://docs.zepp.com/docs/guides/tools/zepp-app/)

Zeus 1.10.3 支持局域网扫码。让手机和电脑连到同一个网络，在电脑端运行 `npm run preview:zeus -- -t "Amazfit T-Rex 3" --local`，终端保持运行直到手表完成安装。

使用 `npm run build:zeus` 生成安装包。`npm run dev` 启动端口 3000 的 Web 工作台，可通过演示数据联调圆屏页面。

## 真机验收

在手表 RingPilot 的「设置」开启后台提醒并允许系统授权。点「测试后台通知」后返回表盘，等待约 1–2 分钟。回到设置可以查看上次测试结果。「通知已发 · 手机已同步」表示手表系统接收了测试通知，并且后台收到了新的手机数据。「后台测试未收到回执」表示应用还未取得本次测试结果。客户端结束新的一轮任务时，可以点通知中的「查看会话」。首次同步只加载已有会话的历史。

开启提醒后，手表通过 `@zos/app-service.start` 启动持续服务。退回表盘后，服务使用系统分钟回调向手机请求最新任务。手机 Zepp 访问中继，通过蓝牙返回任务结束或失败事件，手表把事件交给通知中心。连接通畅时手机也会主动发来更新。另有两分钟一次的定时检查，在系统允许时恢复被回收的服务。手动关闭提醒会取消唤醒。中继最多保留 256 条通知，重新连接后可补送原开启时间之后、最近 24 小时内的待确认事件。[Zepp 官方架构](https://docs.zepp.com/zh-cn/docs/guides/architecture/arc/) · [官方持续服务示例](https://github.com/zepp-health/zeppos-samples/blob/main/application/3.0/3.0-feature/app-service/time_service.js)

设置页的「后台执行」记录服务启动或系统分钟回调的时间。「后台上次同步」记录后台收到中继数据的时间。「任务通知已提交」表示手表通知中心已接受一条实际任务提醒。

## 开源协议

[MIT](./LICENSE)
