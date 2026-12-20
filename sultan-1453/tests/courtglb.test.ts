import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toGlb } from '../src/client3d/assets';

// The palace figure is loaded without any data: request: the embedded buffer is decoded in the page and
// handed to the loader as a GLB. This checks the packed GLB parses to the same rig.
describe('court figure as GLB', () => {
  it('packs the embedded glTF into a GLB the loader reads, with skeleton and clips intact', async () => {
    const json = JSON.parse(readFileSync('public/assets/court.gltf.json', 'utf8'));
    const uri: string = json.buffers[0].uri;
    const bin = Uint8Array.from(Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64'));
    delete json.buffers[0].uri;
    const glb = toGlb(json, bin);
    expect(new DataView(glb).getUint32(0, true)).toBe(0x46546c67);
    expect(glb.byteLength % 4).toBe(0);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    let skinned = 0;
    gltf.scene.traverse((o) => { if ((o as { isSkinnedMesh?: boolean }).isSkinnedMesh) skinned++; });
    expect(skinned).toBeGreaterThan(0);
    expect(gltf.animations.length).toBeGreaterThan(3);
  });
});
