// BLOCKBOUND chunk worker: generates voxels and builds meshes off the main thread. No three.js here (workers don't see
// the page's import map), only the pure modules.
import { createGenerator } from './worldgen.js';
import { meshChunk, transfers } from './mesher.js';

let gen = null;
self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'gen') {
      if (!gen || gen.seed !== m.seed >>> 0) gen = createGenerator(m.seed);
      const r = gen.generate(m.cx, m.cz);
      self.postMessage({ id: m.id, vox: r.vox, tint: r.tint }, [r.vox.buffer, r.tint.buffer]);
    } else if (m.type === 'mesh') {
      const r = meshChunk(m.chunks, m.tint, m.cx, m.cz, m.lit || null);
      self.postMessage({ id: m.id, mesh: r }, transfers(r));
    } else if (m.type === 'ping') self.postMessage({ id: m.id, ok: true });
  } catch (err) { self.postMessage({ id: m.id, error: String((err && err.stack) || err) }); }
};
