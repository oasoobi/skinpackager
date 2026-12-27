import { listGeometries, type GeometryJson, type ModernGeometry } from "../components/geo2glb";
import type { Skin, SkinPack, SkinType } from "../types";
import { createZip, readZip, type ZipEntry } from "./zip";

const GEOMETRY_DEFAULT = "geometry.humanoid.custom";
const GEOMETRY_SLIM = "geometry.humanoid.customSlim";

interface BedrockSkinEntry {
  localization_name: string;
  geometry: string;
  texture: string;
  cape?: string;
  type: "free" | "paid";
}

interface BedrockSkinsJson {
  geometry?: string;
  serialize_name: string;
  localization_name: string;
  skins: BedrockSkinEntry[];
}

interface BedrockManifest {
  format_version: number;
  header: {
    name: string;
    uuid: string;
    version: [number, number, number];
  };
  modules: Array<{
    type: string;
    uuid: string;
    version: [number, number, number];
  }>;
  metadata?: {
    authors?: string[];
  };
}

function sanitizeKey(value: string, fallback: string): string {
  const cleaned = value
    .trim()
    .replace(/[^\w-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

function uniqueName(base: string, used: Set<string>): string {
  let candidate = base;
  let n = 1;
  while (used.has(candidate)) {
    candidate = `${base}_${n++}`;
  }
  used.add(candidate);
  return candidate;
}

function toModernGeometries(json: GeometryJson): ModernGeometry[] {
  if (json["minecraft:geometry"]) {
    return json["minecraft:geometry"];
  }
  return listGeometries(json).map((g) => ({
    description: {
      identifier: g.id,
      texture_width: g.tw,
      texture_height: g.th,
    },
    bones: g.bones,
  }));
}

function parseLang(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    out[key] = val;
  }
  return out;
}

function getCommonRoot(paths: string[]): string {
  const manifestPath = paths.find((p) => p.endsWith("skins.json"));
  if (!manifestPath) return "";
  const idx = manifestPath.lastIndexOf("/");
  return idx === -1 ? "" : manifestPath.slice(0, idx + 1);
}

export async function exportSkinPack(pack: SkinPack): Promise<void> {
  const packKey = sanitizeKey(pack.name, "skinpack");
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [];
  const usedSkinKeys = new Set<string>();
  const usedFiles = new Set<string>();
  const skinsMeta: BedrockSkinEntry[] = [];
  const langLines: string[] = [`skinpack.${packKey}=${pack.name}`];
  const mergedGeos = new Map<string, ModernGeometry>();

  for (let i = 0; i < pack.skins.length; i++) {
    const skin = pack.skins[i];
    if (!skin.texture) {
      throw new Error(`「${skin.name || `スキン ${i + 1}`}」のスキン画像が未設定です`);
    }

    const displayName = skin.name.trim() || `Skin ${i + 1}`;
    const skinKey = uniqueName(sanitizeKey(displayName, `skin_${i + 1}`), usedSkinKeys);
    const texFile = uniqueName(`${skinKey}.png`, usedFiles);
    entries.push({ path: texFile, data: new Uint8Array(await skin.texture.arrayBuffer()) });

    let geometryId = skin.type.includes("slim") ? GEOMETRY_SLIM : GEOMETRY_DEFAULT;

    if (skin.type === "custom") {
      if (!skin.geometry) {
        throw new Error(`「${displayName}」のジオメトリ (.json) が未設定です`);
      }
      const parsed = JSON.parse(await skin.geometry.text()) as GeometryJson;
      const bodyList = listGeometries(parsed).filter((g) => g.id !== "geometry.cape");
      if (bodyList.length === 0) {
        throw new Error(`「${displayName}」のジオメトリに有効なモデルがありません`);
      }
      if (bodyList.length > 1 && !skin.geometryId) {
        throw new Error(`「${displayName}」のジオメトリを選択してください`);
      }
      const chosenId = skin.geometryId && bodyList.some((g) => g.id === skin.geometryId)
        ? skin.geometryId
        : bodyList[0].id;
      geometryId = chosenId;

      for (const geo of toModernGeometries(parsed)) {
        if (geo.description.identifier === chosenId && !mergedGeos.has(chosenId)) {
          mergedGeos.set(chosenId, geo);
        }
      }
    }

    let capeFile: string | undefined;
    if ((skin.type.endsWith("cape") || skin.type === "custom") && skin.cape) {
      capeFile = uniqueName(`${skinKey}_cape.png`, usedFiles);
      entries.push({ path: capeFile, data: new Uint8Array(await skin.cape.arrayBuffer()) });
    }

    skinsMeta.push({
      localization_name: skinKey,
      geometry: geometryId,
      texture: texFile,
      ...(capeFile && { cape: capeFile }),
      type: "free",
    });

    langLines.push(`skin.${packKey}.${skinKey}=${displayName}`);
  }

  const manifest: BedrockManifest = {
    format_version: 2,
    header: {
      name: "pack.name",
      uuid: crypto.randomUUID(),
      version: [1, 0, 0],
    },
    modules: [
      {
        type: "skin_pack",
        uuid: crypto.randomUUID(),
        version: [1, 0, 0],
      },
    ],
    ...(pack.author.trim() && { metadata: { authors: [pack.author.trim()] } }),
  };

  const skinsJson: BedrockSkinsJson = {
    geometry: "skinpacks/skins.json",
    serialize_name: packKey,
    localization_name: packKey,
    skins: skinsMeta,
  };

  entries.push({ path: "manifest.json", data: encoder.encode(JSON.stringify(manifest, null, 2)) });
  entries.push({ path: "skins.json", data: encoder.encode(JSON.stringify(skinsJson, null, 2)) });

  if (mergedGeos.size > 0) {
    const geometryJson = {
      format_version: "1.12.0",
      "minecraft:geometry": Array.from(mergedGeos.values()),
    };
    entries.push({ path: "geometry.json", data: encoder.encode(JSON.stringify(geometryJson, null, 2)) });
  }

  const langContent = langLines.join("\n") + "\n";
  entries.push({ path: "texts/en_US.lang", data: encoder.encode(langContent) });
  entries.push({ path: "texts/ja_JP.lang", data: encoder.encode(langContent) });
  entries.push({ path: "texts/languages.json", data: encoder.encode(JSON.stringify(["en_US", "ja_JP"])) });

  const hasCustomOrCape = pack.skins.some(
    (s) => s.type === "custom" || s.type.endsWith("cape") || !!s.cape,
  );
  const ext = hasCustomOrCape ? "zip" : "mcpack";
  const zipBytes = createZip(entries);
  const blob = new Blob([new Uint8Array(zipBytes)], {
    type: hasCustomOrCape ? "application/zip" : "application/octet-stream",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${packKey}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function importSkinPack(file: File): Promise<SkinPack> {
  const rawFiles = await readZip(await file.arrayBuffer());
  const prefix = getCommonRoot(Array.from(rawFiles.keys()));
  const files = new Map<string, Uint8Array>();
  for (const [k, v] of rawFiles.entries()) {
    if (k.startsWith(prefix)) {
      files.set(k.slice(prefix.length), v);
    }
  }

  const decoder = new TextDecoder("utf-8");
  const skinsRaw = files.get("skins.json");
  if (!skinsRaw) {
    throw new Error("skins.json が見つかりません");
  }
  const skinsJson = JSON.parse(decoder.decode(skinsRaw)) as BedrockSkinsJson;

  let manifest: BedrockManifest | undefined;
  const manifestRaw = files.get("manifest.json");
  if (manifestRaw) {
    try {
      manifest = JSON.parse(decoder.decode(manifestRaw)) as BedrockManifest;
    } catch {
      // manifest が壊れていても skins.json があれば続行
    }
  }

  let lang: Record<string, string> = {};
  const jaRaw = files.get("texts/ja_JP.lang");
  const enRaw = files.get("texts/en_US.lang");
  if (enRaw) Object.assign(lang, parseLang(decoder.decode(enRaw)));
  if (jaRaw) Object.assign(lang, parseLang(decoder.decode(jaRaw)));

  const geoRaw = files.get("geometry.json");
  const geoFile = geoRaw
    ? new File([new Uint8Array(geoRaw)], "geometry.json", { type: "application/json" })
    : undefined;

  const packKey = skinsJson.localization_name || skinsJson.serialize_name || "";
  const packName =
    lang[`skinpack.${packKey}`] ||
    (manifest?.header.name && manifest.header.name !== "pack.name" ? manifest.header.name : "") ||
    packKey ||
    file.name.replace(/\.(mcpack|zip)$/i, "");
  const author = manifest?.metadata?.authors?.[0] ?? "";

  const skins: Skin[] = skinsJson.skins.map((entry, idx) => {
    const hasCape = !!entry.cape;
    let type: SkinType;
    let geometryId: string | undefined;

    if (entry.geometry === GEOMETRY_SLIM) {
      type = hasCape ? "default-slim-cape" : "default-slim";
    } else if (entry.geometry === GEOMETRY_DEFAULT) {
      type = hasCape ? "default-cape" : "default";
    } else {
      type = "custom";
      geometryId = entry.geometry;
    }

    const texBytes = files.get(entry.texture);
    const texture = texBytes
      ? new File([new Uint8Array(texBytes)], entry.texture.split("/").pop() || entry.texture, {
          type: "image/png",
        })
      : undefined;
    const textureUrl = texture ? URL.createObjectURL(texture) : undefined;

    const capeBytes = entry.cape ? files.get(entry.cape) : undefined;
    const cape = capeBytes && entry.cape
      ? new File([new Uint8Array(capeBytes)], entry.cape.split("/").pop() || entry.cape, {
          type: "image/png",
        })
      : undefined;

    const skinName =
      lang[`skin.${packKey}.${entry.localization_name}`] || entry.localization_name;

    return {
      id: idx + 1,
      name: skinName,
      type,
      texture,
      textureUrl,
      cape,
      geometry: type === "custom" ? geoFile : undefined,
      geometryId,
    };
  });

  if (skins.length === 0) {
    throw new Error("スキンパック内にスキンが見つかりません");
  }

  return { name: packName, author, skins };
}
