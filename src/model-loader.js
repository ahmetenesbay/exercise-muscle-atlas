// glTF JSON (veri tamponları base64 olarak gömülü) yükleyici.
// Artifact sunucusu .glb/.bin sunmadığı için model .json olarak yayınlanır;
// tamponlar burada çözülür ve GLTFLoader'a ağ isteği yapmadan verilir.

/** @param {{buffers?: Array<{byteLength: number, uri?: string}>}} json @returns {ArrayBuffer[]} */
export function decodeEmbeddedBuffers(json) {
  return (json.buffers ?? []).map((b) => {
    if (!b.uri) return new ArrayBuffer(b.byteLength);
    const m = /^data:[^;,]*;base64,(.*)$/.exec(b.uri);
    if (!m) throw new Error(`Gömülü olmayan tampon desteklenmiyor: ${b.uri.slice(0, 40)}`);
    const bin = atob(m[1]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  });
}

/**
 * Modeli indirir (ilerleme bildirerek) ve GLTFLoader ile çözer.
 * @param {import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader} loader
 * @param {string} url
 * @param {(p: number) => void} onProgress 0..1
 */
export async function loadEmbeddedGltf(loader, url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Model indirilemedi (${res.status})`);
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
