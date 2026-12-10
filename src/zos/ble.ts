import {
  BLE_MTU_BYTES,
  compactSessionForWatch,
  compactSessionsForWatch,
  createBleReassembler,
  splitBleFrames,
} from '../../utils/bleCodec.js';
import { decodeZeppFrame, encodeZeppFrame, ZEPP_CLOSE, ZEPP_DATA, ZEPP_SHAKE } from '../../utils/zeppChannel.js';

export interface BleRpcPacket {
  id?: string;
  type: string;
  mode?: string;
  host?: string;
  port?: number;
  tls?: boolean;
  token?: string;
  sinceRev?: number;
  payload?: Record<string, unknown>;
}

export interface BleFrameMeta {
  frames: number;
  wireBytes: number;
  payloadBytes: number;
  mtu: number;
}

type BleFrameHandler = (rawJson: string, meta: BleFrameMeta) => void;
type BridgeInterceptor = (packet: BleRpcPacket) => Promise<Record<string, unknown> | null>;

let watchReceiveCallback: ((data: Uint8Array) => void) | null = null;
let bridgeInterceptor: BridgeInterceptor | null = null;
let simulatedBleConnected = true;
let reportedBleConnected = true;
let watchChannel: { appId: number; devicePort: number; sidePort: number } | null = null;
const connectionListeners = new Set<(connected: boolean) => void>();
const txLogListeners = new Set<BleFrameHandler>();
const sideRxReassembler = createBleReassembler(false);

export function setBridgeInterceptor(fn: BridgeInterceptor | null): void {
  bridgeInterceptor = fn;
}

export function setSimulatedBleConnected(connected: boolean, reportedStatus = connected): void {
  reportedBleConnected = reportedStatus;
  if (connected === simulatedBleConnected) return;
  simulatedBleConnected = connected;
  if (!connected) watchChannel = null;
  for (const callback of connectionListeners) callback(connected);
}

export function onBleTraffic(cb: BleFrameHandler): () => void {
  txLogListeners.add(cb);
  return () => txLogListeners.delete(cb);
}

export function pushSideEventToWatch(eventObj: Record<string, unknown>): BleFrameMeta {
  const normalized: Record<string, unknown> = { ...eventObj };
  if (normalized.type === 'SYNC_SESSIONS' && Array.isArray(normalized.sessions)) {
    normalized.sessions = compactSessionsForWatch(normalized.sessions);
  } else if (normalized.type === 'PUSH_APPROVAL' && normalized.session) {
    normalized.session = compactSessionForWatch(normalized.session);
  }

  const raw = JSON.stringify(normalized);
  const frames = splitBleFrames(raw, BLE_MTU_BYTES, false) as ArrayBuffer[];
  let wireBytes = 0;
  for (const frame of frames) {
    wireBytes += frame.byteLength;
    if (watchReceiveCallback && simulatedBleConnected) {
      const channel = watchChannel;
      const wire = channel
        ? encodeZeppFrame(ZEPP_DATA, channel.appId, channel.devicePort, channel.sidePort, frame)
        : frame;
      watchReceiveCallback(new Uint8Array(wire));
    }
  }

  return {
    frames: frames.length,
    wireBytes,
    payloadBytes: new TextEncoder().encode(raw).byteLength,
    mtu: BLE_MTU_BYTES,
  };
}

export function connectStatus(): boolean {
  return reportedBleConnected;
}

export function addListener(callback: (connected: boolean) => void): void {
  connectionListeners.add(callback);
}

export function removeListener(callback?: (connected: boolean) => void): void {
  if (callback) connectionListeners.delete(callback);
  else connectionListeners.clear();
}

export function disConnect(): void {
  watchReceiveCallback = null;
  watchChannel = null;
  sideRxReassembler.reset();
}

export function createConnect(
  callback: (index: number, data: ArrayBuffer, size: number) => void
): void {
  watchReceiveCallback = (bytes: Uint8Array) => {
    callback(
      0,
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      bytes.byteLength
    );
  };
}

export function send(buf: ArrayBuffer | Uint8Array, _size?: number): boolean {
  if (!simulatedBleConnected) {
    return false;
  }

  const frame = decodeZeppFrame(buf, _size);
  if (frame) {
    if (frame.type === ZEPP_SHAKE) {
      const sidePort = 1001;
      watchChannel = { appId: frame.appId, devicePort: frame.devicePort, sidePort };
      watchReceiveCallback?.(new Uint8Array(encodeZeppFrame(ZEPP_SHAKE, frame.appId, frame.devicePort, sidePort, undefined)));
      return true;
    }
    if (!watchChannel || frame.sidePort !== watchChannel.sidePort ||
        frame.devicePort !== watchChannel.devicePort || frame.appId !== watchChannel.appId) return false;
    if (frame.type === ZEPP_CLOSE) {
      watchChannel = null;
      return true;
    }
    if (frame.type !== ZEPP_DATA) return false;
  }

  const assembled = sideRxReassembler.pushFrame(frame ? frame.payload : buf) as {
    complete: boolean;
    text?: string;
    frames?: number;
    totalBytes?: number;
    payloadBytes?: number;
  };

  if (!assembled.complete || typeof assembled.text !== 'string') {
    return true;
  }

  const jsonStr = assembled.text;
  const meta: BleFrameMeta = {
    frames: assembled.frames || 1,
    wireBytes: assembled.totalBytes || jsonStr.length,
    payloadBytes: assembled.payloadBytes || jsonStr.length,
    mtu: BLE_MTU_BYTES,
  };

  for (const listener of txLogListeners) {
    listener(jsonStr, meta);
  }

  if (bridgeInterceptor) {
    try {
      const parsed = JSON.parse(jsonStr) as BleRpcPacket;
      void bridgeInterceptor(parsed).then((reply) => {
        if (reply && watchReceiveCallback && simulatedBleConnected) {
          pushSideEventToWatch(reply);
        }
      });
    } catch {
      // Ignore malformed frame
    }
  }
  return true;
}
