// Re-writes a .glb as a self-contained glTF JSON (buffers as base64 data URIs), named .json so static hosts
// that refuse binary types will still serve it. Usage: npx tsx scripts/glb-to-json.mts in.glb out.json
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const { json, resources } = await io.writeJSON(doc);
for (const b of json.buffers ?? []) {
  const data = resources[b.uri!];
  b.uri = `data:application/octet-stream;base64,${Buffer.from(data).toString('base64')}`;
}
for (const im of json.images ?? []) if (im.uri && resources[im.uri]) im.uri = `data:${im.mimeType ?? 'image/png'};base64,${Buffer.from(resources[im.uri]).toString('base64')}`;
const { writeFileSync } = await import('node:fs');
writeFileSync(out, JSON.stringify(json));
console.log(out, (JSON.stringify(json).length / 1e6).toFixed(2), 'MB');
