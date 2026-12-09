#!/usr/bin/env node
/**
 * 兼容入口：直接委托至仓库标准电脑端适配守护进程 /desktop-agent/agent.mjs
 * 推荐开发机直接使用 /desktop-agent/ 目录（含 agent.mjs 本地控制台、cli-push.mjs Hook 工具及跨平台启动脚本）。
 */
import { startDesktopAgent } from '../desktop-agent/agent.mjs';

startDesktopAgent();
