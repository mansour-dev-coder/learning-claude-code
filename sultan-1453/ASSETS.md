# Third-party assets

Everything under `public/assets/` is CC0 (public domain). No attribution is required; it is given here anyway.

| File | Source | Author | Licence |
|---|---|---|---|
| `court.gltf.json` | Universal Animation Library (Standard), via github.com/J-Ponzo/gltf-universal-animation-library | Quaternius | CC0 1.0 |
| `sky_1k.jpg` | Poly Haven: kloofendal_48d_partly_cloudy_puresky | Greg Zaal, Jarod Guest | CC0 1.0 |
| `tex/marble_01_*` | Poly Haven: marble_01 | Rob Tuytel | CC0 1.0 |
| `tex/large_sandstone_blocks_*` | Poly Haven: large_sandstone_blocks | Rob Tuytel | CC0 1.0 |
| `tex/painted_plaster_wall_*` | Poly Haven: painted_plaster_wall | Amal Kumar | CC0 1.0 |
| `tex/clay_roof_tiles_*` | Poly Haven: clay_roof_tiles | Amal Kumar | CC0 1.0 |
| `tex/leafy_grass_*` | Poly Haven: leafy_grass | Charlotte Baglioni | CC0 1.0 |

## Reproducing

- `court.gltf.json`: `npx tsx scripts/pack-characters.ts <UAL .gltf> court.glb`, then `npx tsx scripts/glb-to-json.mts court.glb public/assets/court.gltf.json`. The JSON form, with the buffer embedded as base64, exists because artifact hosting serves no binary model types. This keeps seven clips (idle, talking, formal walk, sit down, seated idle and talking, interact), prunes and dedups the file, and does not quantise, so the bone attachments keep their scale.
- `sky_1k.jpg`: the 1k HDR tone-mapped to sRGB with ImageMagick (`-set colorspace RGB -evaluate multiply 0.9 -colorspace sRGB`), for the same reason.
- Textures: downloaded at 1k (diffuse, OpenGL normal, roughness), then resized to 512 px JPEG at quality 78.

Ottoman dress is not in the source. It is added in code (`src/client3d/palace/actors.ts`): vertex-coloured robes on the body, skinned kaftan skirts, bodice and sleeves, and headgear attached to the head bone.
