import { describe, it, expect } from 'vitest';
import { decodeEmbeddedBuffers } from '../model-loader.js';

describe('decodeEmbeddedBuffers', () => {
  it('decodes base64 data URIs into ArrayBuffers', () => {
    const json = { buffers: [{ byteLength: 3, uri: 'data:application/octet-stream;base64,AQID' }] };
    const [buf] = decodeEmbeddedBuffers(json);
    expect([...new Uint8Array(buf)]).toEqual([1, 2, 3]);
  });

  it('returns a zero-filled buffer of byteLength when a buffer has no uri (meshopt fallback)', () => {
    const [buf] = decodeEmbeddedBuffers({ buffers: [{ byteLength: 4 }] });
    expect(buf.byteLength).toBe(4);
  });

  it('rejects a buffer that points to another file', () => {
    expect(() => decodeEmbeddedBuffers({ buffers: [{ byteLength: 1, uri: 'body.bin' }] })).toThrow();
  });
});
