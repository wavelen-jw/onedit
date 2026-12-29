// The HTTPS adapter transports the exact WS frames. It never interprets or
// combines document operations, acknowledgements or undo groups.
export const STREAM_BYTES = 1024 * 1024;
export const STREAM_PACKETS = 64;
export const MAX_FRAMES = 32;
export const MAX_BATCH = 512 * 1024;
export const MAX_SINGLE = 16 * 1024 * 1024;
const HEADER = 5;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export type Frame = { kind: 'text' | 'binary'; bytes: Uint8Array };
type Packet = {
  kind: Frame['kind'] | 'batch';
  bytes: Uint8Array;
  count: number;
};

export function packWaiting(queue: readonly Frame[], batch: boolean): Packet {
  const first = queue[0];
  if (!first?.bytes.length || first.bytes.length > MAX_SINGLE) throw Error('FRAME_SIZE');
  let count = 0;
  let size = 0;
  if (batch) {
    while (count < Math.min(MAX_FRAMES, queue.length)) {
      const length = queue[count].bytes.length;
      if (!length) throw Error('FRAME_SIZE');
      if (size + HEADER + length > MAX_BATCH) break;
      size += HEADER + length;
      count++;
    }
  }
  if (count < 2) return { ...first, count: 1 };
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let pos = 0;
  for (let i = 0; i < count; i++) {
    const frame = queue[i];
    bytes[pos] = frame.kind === 'text' ? 1 : 2;
    view.setUint32(pos + 1, frame.bytes.length);
    bytes.set(frame.bytes, pos + HEADER);
    pos += HEADER + frame.bytes.length;
  }
  return { kind: 'batch', bytes, count };
}

// Validate the complete response before handing any part to the receiver.
function parsePacket<T>(
  kind: string | null,
  bytes: Uint8Array,
  batch: boolean,
  decode: (kind: Frame['kind'], bytes: Uint8Array) => T,
): T[] {
  if (!bytes.length || bytes.length > MAX_SINGLE) throw Error('FRAME_SIZE');
  if (kind === 'text' || kind === 'binary') {
    return [decode(kind, bytes)];
  }
  if (kind !== 'batch' || !batch || bytes.length > MAX_BATCH) throw Error('BAD_BATCH');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames: T[] = [];
  let pos = 0;
  while (pos < bytes.length) {
    if (frames.length >= MAX_FRAMES || pos + HEADER > bytes.length) throw Error('BAD_BATCH');
    const type = bytes[pos];
    const size = view.getUint32(pos + 1);
    pos += HEADER;
    if ((type !== 1 && type !== 2) || !size || pos + size > bytes.length) throw Error('BAD_BATCH');
    const data = bytes.subarray(pos, pos + size);
    frames.push(decode(type === 1 ? 'text' : 'binary', data));
    pos += size;
  }
  return frames;
}

// The gateway needs the original bytes. A browser only needs the decoded
// message, so validate and convert it in the same pass.
export function unpackFrames(kind: string | null, bytes: Uint8Array, batch: boolean): Frame[] {
  return parsePacket(kind, bytes, batch, (kind, bytes) => {
    if (kind === 'text') utf8.decode(bytes);
    return { kind, bytes };
  });
}

export type Payload = string | ArrayBuffer;
export function decodePacket(kind: string | null, bytes: Uint8Array, batch: boolean): Payload[] {
  return parsePacket(kind, bytes, batch, (kind, bytes) => {
    if (kind === 'text') return utf8.decode(bytes);
    if (bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer)
      return bytes.buffer;
    return bytes.slice().buffer;
  });
}
