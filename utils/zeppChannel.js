// The watch's @zos/ble API carries the Zepp routing header. The phone's
// peerSocket API adds and removes it. See zepp-health/zml, src/shared/message.ts.
export var ZEPP_SHAKE = 1
export var ZEPP_CLOSE = 2
export var ZEPP_DATA = 4
var HEADER_SIZE = 16

export function encodeZeppFrame(type, appId, devicePort, sidePort, payload) {
  var body = payload ? new Uint8Array(payload) : new Uint8Array([appId & 255])
  var bytes = new Uint8Array(HEADER_SIZE + body.length)
  var header = new DataView(bytes.buffer)
  header.setUint8(0, 1)
  header.setUint8(1, 1)
  header.setUint16(2, type, true)
  header.setUint16(4, devicePort, true)
  header.setUint16(6, sidePort, true)
  header.setUint32(8, appId, true)
  bytes.set(body, HEADER_SIZE)
  return bytes.buffer
}

export function decodeZeppFrame(data, size) {
  if (!data) return null
  var bytes = data.buffer
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data)
  if (typeof size === 'number') bytes = bytes.subarray(0, size)
  if (bytes.byteLength < HEADER_SIZE || bytes[0] !== 1 || bytes[1] !== 1) return null
  var header = new DataView(bytes.buffer, bytes.byteOffset, HEADER_SIZE)
  return {
    type: header.getUint16(2, true),
    devicePort: header.getUint16(4, true),
    sidePort: header.getUint16(6, true),
    appId: header.getUint32(8, true),
    payload: bytes.subarray(HEADER_SIZE)
  }
}
