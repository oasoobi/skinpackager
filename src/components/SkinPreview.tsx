import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import { geometryToGlb, listGeometries, type Bone, type GeometryJson, type Vec3 } from "./geo2glb";
import type { SkinType } from "../types";

interface SkinPreviewProps {
  texture?: File;
  geometry?: File;
  geometryId?: string;
  cape?: File;
  type: SkinType;
}

// 通常・スリム用の人型ジオメトリ(64x64レイアウト)
function humanoid(slim: boolean): GeometryJson {
  const w = slim ? 3 : 4;
  const part = (
    name: string,
    pivot: Vec3,
    origin: Vec3,
    size: Vec3,
    uv: [number, number],
    overlayUv: [number, number],
  ): Bone => ({
    name,
    pivot,
    cubes: [
      { origin, size, uv },
      { origin, size, uv: overlayUv, inflate: name === "head" ? 0.5 : 0.25 },
    ],
  });

  return {
    "minecraft:geometry": [{
      description: { identifier: "geometry.preview", texture_width: 64, texture_height: 64 },
      bones: [
        part("head", [0, 24, 0], [-4, 24, -4], [8, 8, 8], [0, 0], [32, 0]),
        part("body", [0, 24, 0], [-4, 12, -2], [8, 12, 4], [16, 16], [16, 32]),
        part("rightArm", [-5, 22, 0], [-4 - w, 12, -2], [w, 12, 4], [40, 16], [40, 32]),
        part("leftArm", [5, 22, 0], [4, 12, -2], [w, 12, 4], [32, 48], [48, 48]),
        part("rightLeg", [-1.9, 12, 0], [-3.9, 0, -2], [4, 12, 4], [0, 16], [0, 32]),
        part("leftLeg", [1.9, 12, 0], [-0.1, 0, -2], [4, 12, 4], [16, 48], [0, 48]),
      ],
    }],
  };
}

export default function SkinPreview(props: SkinPreviewProps) {
  const [url, setUrl] = createSignal<string | null>(null);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");

  // model-viewer は HTMLElement が必要なので、ブラウザでだけ読み込む
  onMount(() => import("@google/model-viewer"));

  createEffect(() => {
    const { texture, geometry, geometryId, cape, type } = props;
    let stale = false;
    let objectUrl: string | undefined;
    onCleanup(() => {
      stale = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });

    setUrl(null);
    setError("");
    setNotice("");
    if (!texture || (type === "custom" && !geometry)) return;

    (async () => {
      try {
        const json: GeometryJson = type === "custom" && geometry
          ? (JSON.parse(await geometry.text()) as GeometryJson)
          : humanoid(type.includes("slim"));
        // ケープ用が先頭にあるJSONもあるので除外する
        const bodies = listGeometries(json).filter((g) => g.id !== "geometry.cape");
        let targetId: string | undefined;

        if (type === "custom") {
          if (bodies.length === 0) {
            throw new Error("ジオメトリが見つかりません");
          }
          if (geometryId && bodies.some((g) => g.id === geometryId)) {
            targetId = geometryId;
          } else if (bodies.length === 1) {
            targetId = bodies[0].id;
          } else {
            if (!stale) {
              setNotice("複数のジオメトリがあります。左のプロパティから選択してください");
            }
            return;
          }
        } else {
          targetId = bodies[0]?.id;
        }

        const capePng = (type.endsWith("cape") || type === "custom") ? await cape?.arrayBuffer() : undefined;
        const glb = geometryToGlb(json, await texture.arrayBuffer(), { id: targetId, capePng });
        if (stale) return;
        objectUrl = URL.createObjectURL(new Blob([new Uint8Array(glb)], { type: "model/gltf-binary" }));
        setUrl(objectUrl);
      } catch (e) {
        if (!stale) setError(e instanceof Error ? e.message : String(e));
      }
    })();
  });

  return (
    <div class="size-full flex items-center justify-center">
      <Show
        when={url()}
        fallback={
          <Show
            when={error()}
            fallback={
              <div class="flex flex-col items-center gap-2.5 p-6 text-center">
                <p class="text-sm text-(--text-muted)">
                  {notice() ||
                    (props.type === "custom"
                      ? "スキン画像とジオメトリを入れると表示されます"
                      : "スキン画像を入れると表示されます")}
                </p>
              </div>
            }
          >
            <div class="max-w-sm mx-4 px-4 py-3 rounded-lg bg-(--danger-soft) backdrop-blur-sm text-sm text-(--danger) text-center">
              {error()}
            </div>
          </Show>
        }
      >
        <model-viewer
          attr:src={url()}
          attr:alt="スキンのプレビュー"
          attr:camera-controls=""
          attr:camera-orbit="180deg 80deg auto"
          attr:environment-image="neutral"
          style={{ width: "100%", height: "100%" }}
        />
      </Show>
    </div>
  );
}
