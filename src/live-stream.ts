import {
  decodePacket,
  MAX_BATCH,
  STREAM_BYTES,
  STREAM_PACKETS,
  type Payload,
} from './live-frames.js';

const headerSize = 5;
const kinds = ['', 'text', 'binary', 'batch'] as const;
type Terminal = { closed: string } | { code: number } | { buffered: boolean };

export function closedMessage(value: Payload) {
  if (typeof value !== 'string' || value.length > 1024 || JSON.parse(value)?.type !== 'closed')
    throw Error('INVALID_CLOSE');
  return value;
}

// A reader chunk may contain many packets or just a fragment of a header.
// Validate each complete packet (including all its batch members) before
// dispatch. EOF alone is never evidence that a poll ended normally.
export async function readStream(
  response: Response,
  deliver: (messages: Payload[]) => void,
  signal: AbortSignal,
): Promise<Terminal> {
  if (!response.body) throw Error('EMPTY_STREAM');
  const reader = response.body.getReader();
  const header = new Uint8Array(headerSize);
  const view = new DataView(header.buffer);
  let offset = 0,
    count = 0,
    total = 0,
    chunks = 0;
  let body: Uint8Array | undefined;
  let ended: Terminal | undefined;
  while (true) {
    const { value, done } = await reader.read();
    if (signal.aborted) throw Error('CANCELLED');
    if (done) {
      if (!ended) throw Error('INCOMPLETE_STREAM');
      return ended;
    }
    if (value.length) chunks++;
    let at = 0;
    while (at < value.length) {
      if (ended) throw Error('TRAILING_BYTES');
      const target = body ?? header;
      const take = Math.min(target.length - offset, value.length - at);
      target.set(value.subarray(at, at + take), offset);
      offset += take;
      at += take;
      if (offset !== target.length) break;
      offset = 0;
      const type = header[0];
      if (!body) {
        const size = view.getUint32(1);
        if (type === 0 && !size) {
          // If a proxy returned an entire short stream as a single chunk,
          // do not risk another buffering delay on this connection.
          ended = { buffered: chunks === 1 };
          continue;
        }
        if (
          !size ||
          type < 1 ||
          type > 5 ||
          (type <= 3 && (++count > STREAM_PACKETS || (total += size) > STREAM_BYTES)) ||
          (type === 3 && size > MAX_BATCH) ||
          (type === 4 && size > 1024) ||
          (type === 5 && size !== 4)
        )
          throw Error('INVALID_STREAM_FRAME');
        body = new Uint8Array(size);
      } else {
        if (type === 5) {
          const code = String.fromCharCode(...body);
          if (code !== '4003' && code !== '4008' && code !== '4009') throw Error('INVALID_CLOSE');
          // A revoked channel must stop transmitting immediately, even
          // when the proxy hasn't delivered the final HTTP chunk yet.
          return { code: Number(code) };
        } else if (type === 4) {
          return { closed: closedMessage(decodePacket('text', body, false)[0]) };
        } else {
          deliver(decodePacket(kinds[type], body, true));
          if (signal.aborted) throw Error('CANCELLED');
        }
        body = undefined;
      }
    }
  }
}
