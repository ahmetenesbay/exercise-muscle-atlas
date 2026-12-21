// Loader for glTF JSON (data buffers embedded as base64).
// The artifact server does not serve .glb/.bin, so the model is published as .json;
// the buffers are decoded here and handed to GLTFLoader without any network request.

/** @param {{buffers?: Array<{byteLength: number, uri?: string}>}} json @returns {ArrayBuffer[]} */
export function decodeEmbeddedBuffers(json) {
  return (json.buffers ?? []).map((b) => {
    if (!b.uri) return new ArrayBuffer(b.byteLength);
    const m = /^data:[^;,]*;base64,(.*)$/.exec(b.uri);
    if (!m) throw new Error(`Non-embedded buffer not supported: ${b.uri.slice(0, 40)}`);
    const bin = atob(m[1]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  });
}

/**
 * Downloads the model (reporting progress) and parses it with GLTFLoader.
 * @param {import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader} loader
 * @param {string} url
 * @param {(p: number) => void} onProgress 0..1
 */
export async function loadEmbeddedGltf(loader, url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Model download failed (${res.status})`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(total ? Math.min(loaded / total, 0.99) : Math.min(loaded / 4.5e6, 0.95));
  }
  const text = await new Blob(chunks).text();
  const json = JSON.parse(text);
  const buffers = decodeEmbeddedBuffers(json);
  for (const b of json.buffers ?? []) delete b.uri;
  loader.register((parser) => {
    parser.loadBuffer = (index) => Promise.resolve(buffers[index]);
    return { name: 'embedded_buffers' };
  });
  return loader.parseAsync(JSON.stringify(json), '');
}
