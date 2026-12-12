// Packs the CC0 Quaternius Universal Animation Library (mannequin + clips) into one GLB with only the clips
// the court uses. Usage: tsx scripts/pack-characters.ts <path to AnimationLibrary_Godot_Standard.gltf> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const KEEP = new Set(['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Formal_Loop', 'Sitting_Enter', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'Interact']);
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
for (const a of doc.getRoot().listAnimations()) if (!KEEP.has(a.getName())) a.dispose();
await doc.transform(prune(), dedup());
console.log('skins:', doc.getRoot().listSkins().map((k) => `${k.getName()}:${k.listJoints().length}`).join(', '), 'meshes:', doc.getRoot().listMeshes().map((m) => m.getName()).join(', '));
console.log('clips:', doc.getRoot().listAnimations().map((a) => a.getName()).join(', '));
await io.write(out, doc);
