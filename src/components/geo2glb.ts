// Bedrock geometry.json + PNG -> GLB(参考プレビューアから移植)
const RAD = Math.PI / 180;

export type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
type FaceName = "north" | "south" | "east" | "west" | "up" | "down";
type UVRect = [number, number, number, number];

export interface FaceUV {
  uv: [number, number];
  uv_size?: [number, number];
}

export interface Cube {
  origin?: Vec3;
  size?: Vec3;
  uv?: [number, number] | Partial<Record<FaceName, FaceUV>>;
  inflate?: number;
  rotation?: Vec3;
  pivot?: Vec3;
  mirror?: boolean;
}

export interface Bone {
  name: string;
  parent?: string;
  pivot?: Vec3;
  rotation?: Vec3;
  bind_pose_rotation?: Vec3;
  inflate?: number;
  mirror?: boolean;
  neverRender?: boolean;
  cubes?: Cube[];
}

export interface ModernGeometry {
  description: {
    identifier: string;
    texture_width?: number;
    texture_height?: number;
  };
  bones?: Bone[];
}

export interface LegacyGeometry {
  texturewidth?: number;
  textureheight?: number;
  bones?: Bone[];
}

export type GeometryJson = {
  "minecraft:geometry"?: ModernGeometry[];
} & Record<string, LegacyGeometry | ModernGeometry[] | undefined>;

export interface ParsedGeometry {
  id: string;
  tw: number;
  th: number;
  bones: Bone[];
}

export interface GeometryToGlbOptions {
  id?: string;
  capePng?: ArrayBuffer;
}

interface MeshData {
  pos: number[];
  nor: number[];
  tex: number[];
  idx: number[];
}

interface GltfBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target?: number;
}

interface GltfAccessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3";
  min?: number[];
  max?: number[];
}

interface GltfNode {
  name: string;
  translation: Vec3;
  rotation: Quat;
  mesh?: number;
  children?: number[];
}

interface Gltf {
  asset: { version: string; generator: string };
  scene: number;
  scenes: Array<{ nodes: number[] }>;
  nodes: GltfNode[];
  meshes: Array<{
    primitives: Array<{
      attributes: { POSITION: number; NORMAL: number; TEXCOORD_0: number };
      indices: number;
      material: number;
    }>;
  }>;
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  images: Array<{ mimeType: string; bufferView: number }>;
  textures: Array<{ sampler: number; source: number }>;
  materials: Array<{
    pbrMetallicRoughness: {
      baseColorTexture: { index: number };
      metallicFactor: number;
      roughnessFactor: number;
    };
    alphaMode: string;
    doubleSided: boolean;
  }>;
  samplers: Array<{ magFilter: number; minFilter: number; wrapS: number; wrapT: number }>;
  buffers?: Array<{ byteLength: number }>;
}

export function listGeometries(json: GeometryJson): ParsedGeometry[] {
  if (json["minecraft:geometry"]) {
    return json["minecraft:geometry"].map((g) => ({
      id: g.description.identifier,
      tw: g.description.texture_width ?? 64,
      th: g.description.texture_height ?? 64,
      bones: g.bones ?? [],
    }));
  }
  return Object.entries(json)
    .filter(([k, g]): g is [string, LegacyGeometry] => k.startsWith("geometry.") && !!g && !Array.isArray(g))
    .map(([k, g]) => ({
      id: k.split(":")[0],
      tw: g.texturewidth ?? 64,
      th: g.textureheight ?? 64,
      bones: g.bones ?? [],
    }));
}

const flip = ([x, y, z]: Vec3 = [0, 0, 0]): Vec3 => [-x, y, z];

function quat([x, y, z]: Vec3 = [0, 0, 0]): Quat {
  const [a, b, c] = [(-x * RAD) / 2, (-y * RAD) / 2, (z * RAD) / 2];
  const [sx, cx, sy, cy, sz, cz] = [
    Math.sin(a), Math.cos(a),
    Math.sin(b), Math.cos(b),
    Math.sin(c), Math.cos(c),
  ];
  return [
    sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz,
  ];
}

function rotate(v: Vec3, [x, y, z, w]: Quat): Vec3 {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ];
}

const FACES: Record<FaceName, { n: Vec3; c: [string, string, string, string] }> = {
  north: { n: [0, 0, -1], c: ["110", "010", "100", "000"] },
  south: { n: [0, 0, 1], c: ["011", "111", "001", "101"] },
  east: { n: [1, 0, 0], c: ["111", "110", "101", "100"] },
  west: { n: [-1, 0, 0], c: ["010", "011", "000", "001"] },
  up: { n: [0, 1, 0], c: ["010", "110", "011", "111"] },
  down: { n: [0, -1, 0], c: ["001", "101", "000", "100"] },
};

function faceUVs(cube: Cube, mirror?: boolean): Partial<Record<FaceName, UVRect>> {
  const uv = cube.uv ?? [0, 0];
  const out: Partial<Record<FaceName, UVRect>> = {};
  if (!Array.isArray(uv)) {
    for (const [name, f] of Object.entries(uv) as Array<[FaceName, FaceUV | undefined]>) {
      if (!f) continue;
      const [u, v] = f.uv;
      const [w, h] = f.uv_size ?? [0, 0];
      out[name] = name === "up" || name === "down" ? [u + w, v + h, u, v] : [u, v, u + w, v + h];
    }
    return out;
  }
  const [u, v] = uv;
  const [w, h, d] = (cube.size ?? [0, 0, 0]).map((s) => Math.floor(s + 1e-6));
  const rect = (x1: number, y1: number, x2: number, y2: number): UVRect => [u + x1, v + y1, u + x2, v + y2];
  Object.assign(out, {
    east: rect(0, d, d, d + h),
    north: rect(d, d, d + w, d + h),
    west: rect(d + w, d, 2 * d + w, d + h),
    south: rect(2 * d + w, d, 2 * d + 2 * w, d + h),
    up: rect(d + w, d, d, 0),
    down: rect(d + 2 * w, 0, d + w, d),
  });
  if (mirror) {
    for (const k of Object.keys(out) as FaceName[]) {
      const r = out[k];
      if (!r) continue;
      const [a, b, c, e] = r;
      out[k] = [c, b, a, e];
    }
    [out.east, out.west] = [out.west, out.east];
  }
  return out;
}

function buildMesh(bone: Bone, tw: number, th: number): MeshData | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const tex: number[] = [];
  const idx: number[] = [];
  const bonePivot = flip(bone.pivot);
  for (const cube of bone.cubes ?? []) {
    const inf = cube.inflate ?? bone.inflate ?? 0;
    const [ox, oy, oz] = cube.origin ?? [0, 0, 0];
    const [w, h, d] = cube.size ?? [0, 0, 0];
    const min: Vec3 = [-(ox + w) - inf, oy - inf, oz - inf];
    const max: Vec3 = [-ox + inf, oy + h + inf, oz + d + inf];
    const q = quat(cube.rotation);
    const piv = flip(cube.pivot);
    const uvs = faceUVs(cube, cube.mirror ?? bone.mirror);
    for (const [name, face] of Object.entries(FACES) as Array<[FaceName, { n: Vec3; c: [string, string, string, string] }]>) {
      const r = uvs[name];
      const flat = [0, 1, 2].some((a) => face.n[a] === 0 && max[a] === min[a]);
      if (!r || flat) continue;
      const base = pos.length / 3;
      const uvCorner: Array<[number, number]> = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]];
      face.c.forEach((bits, i) => {
        const p: Vec3 = [
          bits[0] === "1" ? max[0] : min[0],
          bits[1] === "1" ? max[1] : min[1],
          bits[2] === "1" ? max[2] : min[2],
        ];
        const rp = rotate([p[0] - piv[0], p[1] - piv[1], p[2] - piv[2]], q);
        pos.push(
          (rp[0] + piv[0] - bonePivot[0]) / 16,
          (rp[1] + piv[1] - bonePivot[1]) / 16,
          (rp[2] + piv[2] - bonePivot[2]) / 16,
        );
        nor.push(...rotate(face.n, q));
        tex.push(uvCorner[i][0] / tw, uvCorner[i][1] / th);
      });
      idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  return idx.length ? { pos, nor, tex, idx } : null;
}

// geometry.cape の定義(テクスチャは 64x32)
const CAPE: ParsedGeometry = {
  id: "geometry.cape",
  tw: 64,
  th: 32,
  bones: [
    { name: "waist", pivot: [0, 12, 0] },
    { name: "body", parent: "waist", pivot: [0, 24, 0] },
    {
      name: "cape",
      parent: "body",
      pivot: [0, 24, 3],
      rotation: [0, 180, 0],
      cubes: [{ origin: [-5, 8, 3], size: [10, 16, 1], uv: [0, 0] }],
    },
  ],
};

export function geometryToGlb(
  json: GeometryJson,
  png: ArrayBuffer,
  { id, capePng }: GeometryToGlbOptions = {},
): Uint8Array {
  const list = listGeometries(json);
  const geo = id ? list.find((g) => g.id === id) : list[0];
  if (!geo) throw new Error("geometry が見つかりません");
  // レイヤーごとに別のテクスチャを使う
  const layers: Array<{ geo: ParsedGeometry; png: ArrayBuffer }> = [{ geo, png }];
  if (capePng) layers.push({ geo: CAPE, png: capePng });
  const gltf: Gltf = {
    asset: { version: "2.0", generator: "geo2glb" },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    accessors: [],
    bufferViews: [],
    images: [],
    textures: [],
    materials: [],
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
  };
  const chunks: Uint8Array[] = [];
  let length = 0;
  const addView = (bytes: Uint8Array, target?: number): number => {
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: length,
      byteLength: bytes.byteLength,
      ...(target !== undefined && { target }),
    });
    const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
    padded.set(bytes);
    chunks.push(padded);
    length += padded.length;
    return gltf.bufferViews.length - 1;
  };
  const addAccessor = (
    data: number[],
    type: "SCALAR" | "VEC2" | "VEC3",
    size: number,
    index?: boolean,
  ): number => {
    const arr = index ? new Uint32Array(data) : new Float32Array(data);
    const acc: GltfAccessor = {
      bufferView: addView(new Uint8Array(arr.buffer), index ? 34963 : 34962),
      componentType: index ? 5125 : 5126,
      count: arr.length / size,
      type,
    };
    if (type === "VEC3") {
      acc.min = [0, 1, 2].map((a) =>
        arr.reduce((m, x, i) => (i % 3 === a ? Math.min(m, x) : m), Infinity),
      );
      acc.max = [0, 1, 2].map((a) =>
        arr.reduce((m, x, i) => (i % 3 === a ? Math.max(m, x) : m), -Infinity),
      );
    }
    return gltf.accessors.push(acc) - 1;
  };
  layers.forEach(({ geo: layerGeo, png: layerPng }, layer) => {
    const base = gltf.nodes.length;
    const byName = new Map(layerGeo.bones.map((b, i) => [b.name, i]));
    layerGeo.bones.forEach((bone) => {
      const parentIndex = bone.parent !== undefined ? byName.get(bone.parent) : undefined;
      const parent = parentIndex !== undefined ? layerGeo.bones[parentIndex] : undefined;
      const pp = flip(parent?.pivot);
      const bp = flip(bone.pivot);
      const node: GltfNode = {
        name: bone.name,
        translation: [(bp[0] - pp[0]) / 16, (bp[1] - pp[1]) / 16, (bp[2] - pp[2]) / 16],
        rotation: quat(bone.rotation ?? bone.bind_pose_rotation),
      };
      const m = bone.neverRender ? null : buildMesh(bone, layerGeo.tw, layerGeo.th);
      if (m) {
        node.mesh =
          gltf.meshes.push({
            primitives: [
              {
                attributes: {
                  POSITION: addAccessor(m.pos, "VEC3", 3),
                  NORMAL: addAccessor(m.nor, "VEC3", 3),
                  TEXCOORD_0: addAccessor(m.tex, "VEC2", 2),
                },
                indices: addAccessor(m.idx, "SCALAR", 1, true),
                material: layer,
              },
            ],
          }) - 1;
      }
      gltf.nodes.push(node);
    });
    layerGeo.bones.forEach((bone, i) => {
      const p = bone.parent !== undefined ? byName.get(bone.parent) : undefined;
      if (p === undefined) gltf.scenes[0].nodes.push(base + i);
      else (gltf.nodes[base + p].children ??= []).push(base + i);
    });
    gltf.images.push({ mimeType: "image/png", bufferView: addView(new Uint8Array(layerPng)) });
    gltf.textures.push({ sampler: 0, source: layer });
    gltf.materials.push({
      pbrMetallicRoughness: {
        baseColorTexture: { index: layer },
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      alphaMode: "MASK",
      doubleSided: true,
    });
  });
  if (!gltf.meshes.length) throw new Error("変換できる cube がありません(poly_mesh は未対応)");
  gltf.buffers = [{ byteLength: length }];
  const text = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonLen = Math.ceil(text.length / 4) * 4;
  const glb = new Uint8Array(12 + 8 + jsonLen + 8 + length);
  const view = new DataView(glb.buffer);
  [0x46546c67, 2, glb.length, jsonLen, 0x4e4f534a].forEach((v, i) =>
    view.setUint32(i * 4, v, true),
  );
  glb.fill(0x20, 20, 20 + jsonLen);
  glb.set(text, 20);
  let o = 20 + jsonLen;
  view.setUint32(o, length, true);
  view.setUint32(o + 4, 0x004e4942, true);
  o += 8;
  for (const c of chunks) {
    glb.set(c, o);
    o += c.length;
  }
  return glb;
}
