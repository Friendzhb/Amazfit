#!/usr/bin/env node
/**
 * 兼容入口：直接委托至仓库标准服务端 /relay-server/server.mjs
 * 推荐生产部署直接使用 /relay-server/ 目录（含 Dockerfile、docker-compose.yml 与 systemd 服务单元）。
 */
import { startCliRelayServer } from '../relay-server/server.mjs';

startCliRelayServer();
