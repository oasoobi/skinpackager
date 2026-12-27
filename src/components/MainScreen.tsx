import { batch, createEffect, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { listGeometries, type GeometryJson } from "./geo2glb";
import SkinPreview from "./SkinPreview";
import type { AppMode, Skin, SkinPack, SkinType } from "../types";

const field =
  "h-10 w-full rounded-lg px-3 text-sm bg-(--background) focus:outline-none focus:border-(--primary) focus:ring-1 focus:ring-(--primary) transition-colors placeholder:text-(--text-muted)/60";

const TYPES: ReadonlyArray<readonly [SkinType, string]> = [
  ["default", "通常"],
  ["default-slim", "通常 (スリム)"],
  ["default-cape", "通常 + ケープ"],
  ["default-slim-cape", "通常 (スリム) + ケープ"],
  ["custom", "カスタムジオメトリ (4D)"],
];

const TYPE_SHORT: Record<SkinType, string> = {
  default: "通常",
  "default-slim": "スリム",
  "default-cape": "通常+ケープ",
  "default-slim-cape": "スリム+ケープ",
  custom: "4D",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SkinFace(props: { src: string }) {
  let canvas!: HTMLCanvasElement;

  createEffect(() => {
    const src = props.src;
    let stale = false;
    const img = new Image();
    img.onload = () => {
      if (stale) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 8, 8);
      const unit = img.width / 64;
      if (unit <= 0 || img.height < 16 * unit) return;
      // ヘッド前面 (8, 8, 8, 8)
      ctx.drawImage(img, 8 * unit, 8 * unit, 8 * unit, 8 * unit, 0, 0, 8, 8);
      // 帽子・オーバーレイ層前面 (40, 8, 8, 8)
      if (img.width >= 48 * unit) {
        ctx.drawImage(img, 40 * unit, 8 * unit, 8 * unit, 8 * unit, 0, 0, 8, 8);
      }
    };
    img.src = src;
    onCleanup(() => {
      stale = true;
    });
  });

  return (
    <canvas
      ref={canvas}
      width={8}
      height={8}
      aria-hidden="true"
      class="shrink-0 size-8 rounded-md bg-(--background) border border-(--border) pixelated"
    />
  );
}

interface DropZoneProps {
  label: string;
  ext: string;
  file?: File;
  onFile: (file: File | null) => void;
}

function DropZone(props: DropZoneProps) {
  let input!: HTMLInputElement;
  const [dragging, setDragging] = createSignal(false);

  const take = (file: File | undefined) => {
    if (file && file.name.toLowerCase().endsWith(props.ext)) {
      props.onFile(file);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        take(e.dataTransfer?.files[0]);
      }}
      class="relative rounded-lg border border-dashed transition-colors"
      classList={{
        "border-(--primary) bg-(--primary-soft)": dragging(),
        "border-(--border-strong) bg-(--background)/60 hover:bg-(--surface-hover)":
          !dragging() && !props.file,
        "border-(--background) border-solid bg-(--background)": !dragging() && !!props.file,
      }}
    >
      <button
        type="button"
        onClick={() => input.click()}
        class="w-full flex items-center gap-3 px-3 py-3 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary) rounded-lg"
        classList={{ "pr-9": !!props.file }}
      >
        <span class="min-w-0 flex-1 flex flex-col gap-0.5">
          <span class="text-sm font-medium leading-tight">{props.label}</span>
          <span class="text-xs text-(--text-muted) truncate">
            {props.file
              ? `${props.file.name} (${formatBytes(props.file.size)})`
              : `クリックまたはドロップ (${props.ext})`}
          </span>
        </span>
      </button>

      <Show when={props.file}>
        <button
          type="button"
          title={`${props.label}を解除`}
          aria-label={`${props.label}を解除`}
          onClick={(e) => {
            e.stopPropagation();
            props.onFile(null);
          }}
          class="absolute top-1/2 -translate-y-1/2 right-2 size-6 rounded-md flex items-center justify-center text-(--text-muted) hover:text-(--text-color) hover:bg-(--surface-hover) cursor-pointer transition-colors"
        >
          <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </Show>

      <input
        ref={input}
        type="file"
        accept={props.ext}
        hidden
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          take(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
    </div>
  );
}

interface MainScreenProps {
  mode: AppMode;
  initialPack?: SkinPack;
  onBack?: () => void;
  onExport?: (pack: SkinPack) => void | Promise<void>;
}

export default function MainScreen(props: MainScreenProps) {
  const initialSkins = props.initialPack?.skins.length
    ? props.initialPack.skins
    : [{ id: 1, name: "", type: "default" as SkinType }];
  let nextId = Math.max(...initialSkins.map((s) => s.id), 0) + 1;
  const newSkin = (): Skin => ({ id: nextId++, name: "", type: "default" });

  const [skins, setSkins] = createStore<Skin[]>(initialSkins);
  const [selectedId, setSelectedId] = createSignal<number>(initialSkins[0].id);
  const [geometryOptions, setGeometryOptions] = createSignal<string[]>([]);
  const [exportError, setExportError] = createSignal("");
  const [exporting, setExporting] = createSignal(false);

  const skin = () => skins.find((s) => s.id === selectedId());
  const update = <K extends keyof Skin>(key: K, value: Skin[K]) =>
    setSkins(
      produce((list) => {
        const target = list.find((s) => s.id === selectedId());
        if (target) target[key] = value;
      }),
    );

  let dialog!: HTMLDialogElement;
  const itemRefs = new Map<number, HTMLButtonElement>();

  // 選択中のジオメトリ JSON 内のモデル ID 一覧を解析
  createEffect(() => {
    const current = skin();
    const file = current?.type === "custom" ? current.geometry : undefined;
    let stale = false;
    onCleanup(() => {
      stale = true;
    });

    if (!file) {
      setGeometryOptions([]);
      return;
    }

    (async () => {
      try {
        const json = JSON.parse(await file.text()) as GeometryJson;
        if (stale) return;
        const ids = listGeometries(json)
          .map((g) => g.id)
          .filter((id) => id !== "geometry.cape");
        setGeometryOptions(ids);
        // 1つだけなら自動選択
        if (ids.length === 1 && skin()?.geometryId !== ids[0]) {
          update("geometryId", ids[0]);
        }
      } catch {
        if (!stale) setGeometryOptions([]);
      }
    })();
  });

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      if (dialog?.open) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      if (skins.length <= 1) return;
      const index = skins.findIndex((s) => s.id === selectedId());
      if (index === -1) return;
      e.preventDefault();
      const nextIndex = e.key === "ArrowDown"
        ? Math.min(index + 1, skins.length - 1)
        : Math.max(index - 1, 0);
      const nextIdValue = skins[nextIndex].id;
      setSelectedId(nextIdValue);
      itemRefs.get(nextIdValue)?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  const handleExport = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const author = String(data.get("author") ?? "").trim();
    if (!name || !author) return;

    setExportError("");
    setExporting(true);
    try {
      await props.onExport?.({ name, author, skins });
      dialog.close();
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const addSkin = () => {
    const added = newSkin();
    batch(() => {
      setSkins(skins.length, added);
      setSelectedId(added.id);
    });
    queueMicrotask(() => itemRefs.get(added.id)?.scrollIntoView({ block: "nearest" }));
  };

  const removeSkin = (id: number = selectedId()) => {
    if (skins.length <= 1) return;
    const index = skins.findIndex((s) => s.id === id);
    if (index === -1) return;
    const target = skins[index];
    if (target.textureUrl) URL.revokeObjectURL(target.textureUrl);
    itemRefs.delete(id);
    // 選択中のスキンを消す場合は先に選択IDを切り替えてから削除する
    const nextSelectedId =
      id === selectedId()
        ? skins[index === skins.length - 1 ? index - 1 : index + 1].id
        : selectedId();
    batch(() => {
      setSelectedId(nextSelectedId);
      setSkins(
        produce((list) => {
          list.splice(index, 1);
        }),
      );
    });
  };

  const setTexture = (file: File | null) => {
    const current = skin();
    if (!current) return;
    if (current.textureUrl) URL.revokeObjectURL(current.textureUrl);
    batch(() => {
      update("texture", file ?? undefined);
      update("textureUrl", file ? URL.createObjectURL(file) : undefined);
    });
  };

  const setGeometry = (file: File | null) => {
    batch(() => {
      update("geometry", file ?? undefined);
      update("geometryId", undefined);
    });
  };

  return (
    <div class="h-full flex flex-col">
      <header class="shrink-0 h-14 px-4 flex items-center justify-between gap-4 bg-(--surface)">
        <div class="flex items-center gap-3 min-w-0">
          <h1 class="text-xl font-semibold truncate">
            SkinPack Packager
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            setExportError("");
            dialog.showModal();
          }}
          class="shrink-0 h-9 px-3.5 rounded-lg text-sm font-medium bg-(--primary-soft) hover:bg-(--primary-hover) text-white flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary) focus-visible:ring-offset-2 focus-visible:ring-offset-(--surface)"
        >
          <svg aria-hidden class="size-4" width="32" height="32" fill="currentColor" viewBox="0 0 256 256"><path d="M216,112v96a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V112A16,16,0,0,1,56,96H80a8,8,0,0,1,0,16H56v96H200V112H176a8,8,0,0,1,0-16h24A16,16,0,0,1,216,112ZM93.66,69.66,120,43.31V136a8,8,0,0,0,16,0V43.31l26.34,26.35a8,8,0,0,0,11.32-11.32l-40-40a8,8,0,0,0-11.32,0l-40,40A8,8,0,0,0,93.66,69.66Z"></path></svg>
          エクスポート
        </button>
      </header>

      <dialog
        ref={dialog}
        class="m-auto w-full max-w-sm p-0 rounded-xl bg-(--surface) text-(--text-color) backdrop:bg-black/60"
      >
        <form onSubmit={(e) => void handleExport(e)} class="flex flex-col">
          <div class="px-5 py-4 border-b border-(--border) flex items-center justify-between gap-2">
            <h2 class="text-base font-semibold">スキンパックをエクスポート</h2>
            <button
              type="button"
              onClick={() => dialog.close()}
              aria-label="閉じる"
              class="size-7 rounded-md flex items-center justify-center text-(--text-muted) hover:text-(--text-color) hover:bg-(--surface-hover) cursor-pointer transition-colors"
            >
              <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class="p-5 flex flex-col gap-4">
            <label class="flex flex-col gap-1.5 text-sm">
              <span class="font-medium text-(--text-muted)">パック名</span>
              <input
                name="name"
                required
                placeholder="My Skin Pack"
                value={props.initialPack?.name ?? ""}
                class={field}
              />
            </label>
            <label class="flex flex-col gap-1.5 text-sm">
              <span class="font-medium text-(--text-muted)">作者</span>
              <input
                name="author"
                required
                placeholder="Author Name"
                value={props.initialPack?.author ?? ""}
                class={field}
              />
            </label>
            <Show when={exportError()}>
              <p class="px-3 py-2 rounded-lg bg-(--danger-soft) text-xs text-(--danger)">
                {exportError()}
              </p>
            </Show>
          </div>

          <div class="px-5 py-3.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => dialog.close()}
              class="h-9 px-3.5 rounded-lg text-sm text-(--text-muted) hover:text-(--text-color) hover:bg-(--surface-hover) cursor-pointer transition-colors"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={exporting()}
              class="h-9 px-4 rounded-lg text-sm font-medium bg-(--primary-soft) hover:bg-(--primary-hover) disabled:opacity-50 text-white cursor-pointer transition-colors"
            >
              {exporting() ? "エクスポート中..." : "エクスポート"}
            </button>
          </div>
        </form>
      </dialog>

      <div class="flex-1 min-h-0 grid grid-cols-[15rem_22rem_1fr] gap-3 p-3">
        {/* スキン一覧 */}
        <aside class="min-h-0 flex flex-col overflow-hidden">
          <div class="shrink-0 px-3.5 py-2.5 border-b border-(--border) flex items-center justify-between">
            <span class="text-xs font-medium tracking-wide">スキン一覧</span>
            <span class="text-xs tabular-nums">{skins.length}</span>
          </div>

          <div class="flex-1 min-h-0 overflow-y-auto pt-2 flex flex-col gap-1 scroll-pb-16">
            <For each={skins}>
              {(item) => {
                const isSelected = () => item.id === selectedId();
                return (
                  <button
                    ref={(el) => itemRefs.set(item.id, el)}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    onMouseDown={(e) => {
                      if (e.button === 1) e.preventDefault();
                    }}
                    onAuxClick={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        removeSkin(item.id);
                      }
                    }}
                    class="shrink-0 w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer"
                    classList={{
                      "bg-(--primary-soft)": isSelected(),
                      "bg-transparent border-transparent hover:bg-(--surface-hover)": !isSelected(),
                    }}
                  >
                    <Show
                      when={item.textureUrl}
                      fallback={
                        <span class="shrink-0 size-8 rounded-md bg-(--background) border border-(--border) flex items-center justify-center text-(--text-muted)/60">
                          <svg aria-hidden class="size-4" width="24" height="24" fill="currentColor" viewBox="0 0 256 256"><path d="M192,96c0,28.51-24.47,52.11-56,55.56V160a8,8,0,0,1-16,0V144a8,8,0,0,1,8-8c26.47,0,48-17.94,48-40s-21.53-40-48-40S80,73.94,80,96a8,8,0,0,1-16,0c0-30.88,28.71-56,64-56S192,65.12,192,96Zm-64,96a16,16,0,1,0,16,16A16,16,0,0,0,128,192Z"></path></svg>
                        </span>
                      }
                    >
                      {(src) => <SkinFace src={src()} />}
                    </Show>

                    <span class="min-w-0 flex-1 flex flex-col">
                      <span
                        class="text-sm font-medium truncate leading-tight"
                        classList={{ "text-(--text-color)": !!item.name, "text-(--text-muted)": !item.name }}
                      >
                        {item.name || "名前のないスキン"}
                      </span>
                      <span class="text-[11px] text-(--text-muted) leading-tight mt-0.5">
                        {TYPE_SHORT[item.type]}
                      </span>
                    </span>
                  </button>
                );
              }}
            </For>
            <div class="shrink-0 sticky bottom-0 pb-1 bg-linear-to-t from-(--background) from-60% to-transparent">
              <button
                type="button"
                onClick={addSkin}
                class="w-full h-9 px-3 rounded-lg text-sm font-medium text-(--text-muted) hover:text-(--text-color) hover:bg-(--surface-hover) flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <svg aria-hidden class="size-4" width="24" height="24" fill="currentColor" viewBox="0 0 256 256"><path d="M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z"></path></svg>
                スキンを追加
              </button>
            </div>
          </div>
        </aside>

        {/* 編集 */}
        <section class="min-h-0 flex flex-col rounded-xl bg-(--surface) overflow-hidden">
          <div class="shrink-0 px-4 py-2.5 border-b border-(--border)">
            <span class="text-xs font-medium text-(--text-muted) tracking-wide">プロパティ</span>
          </div>

          <Show when={skin()}>
            {(current) => (
              <>
                <div class="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-5">
                  <div class="flex flex-col gap-3.5">
                    <label class="flex flex-col gap-1.5">
                      <span class="text-xs font-medium text-(--text-muted)">スキン名</span>
                      <input
                        type="text"
                        placeholder="例: Steve"
                        value={current().name}
                        onInput={(e) => update("name", e.currentTarget.value)}
                        class={field}
                      />
                    </label>

                    <label class="flex flex-col gap-1.5">
                      <span class="text-xs font-medium text-(--text-muted)">スキンタイプ</span>
                      <select
                        value={current().type}
                        onChange={(e) => update("type", e.currentTarget.value as SkinType)}
                        class={`${field} cursor-pointer`}
                      >
                        <For each={TYPES}>
                          {([value, label]) => (
                            <option value={value}>{label}</option>
                          )}
                        </For>
                      </select>
                    </label>
                  </div>

                  <div class="flex flex-col gap-2.5 pt-1 border-t border-(--border)">
                    <span class="text-xs font-medium text-(--text-muted) pt-2">アセット</span>
                    <DropZone
                      label="スキン画像"
                      ext=".png"
                      file={current().texture}
                      onFile={setTexture}
                    />
                    <Show when={current().type.endsWith("cape")}>
                      <DropZone
                        label="ケープ画像"
                        ext=".png"
                        file={current().cape}
                        onFile={(f) => update("cape", f ?? undefined)}
                      />
                    </Show>
                    <Show when={current().type === "custom"}>
                      <DropZone
                        label="ジオメトリ"
                        ext=".json"
                        file={current().geometry}
                        onFile={setGeometry}
                      />
                      <Show when={geometryOptions().length > 1}>
                        <label class="flex flex-col gap-1.5 pt-1">
                          <span class="text-xs font-medium text-(--text-muted)">ジオメトリを選択</span>
                          <select
                            value={current().geometryId ?? ""}
                            onChange={(e) =>
                              update("geometryId", e.currentTarget.value || undefined)
                            }
                            class={`${field} cursor-pointer`}
                          >
                            <option value="">-- 選択してください --</option>
                            <For each={geometryOptions()}>
                              {(id) => <option value={id}>{id}</option>}
                            </For>
                          </select>
                        </label>
                      </Show>
                    </Show>
                  </div>
                </div>

                <div class="shrink-0 p-3 border-t border-(--border)">
                  <button
                    type="button"
                    onClick={() => removeSkin()}
                    disabled={skins.length <= 1}
                    class="w-full h-9 px-3 rounded-lg text-sm font-medium text-(--danger) hover:bg-(--danger-soft) disabled:opacity-35 disabled:hover:bg-transparent flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-default"
                  >
                    <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                    </svg>
                    このスキンを削除
                  </button>
                </div>
              </>
            )}
          </Show>
        </section>

        {/* プレビュー */}
        <section class="relative min-h-0 rounded-xl bg-(--surface) overflow-hidden">
          <div class="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded-md bg-(--background)/85 text-xs font-medium text-(--text-muted)">
            3D プレビュー
          </div>
          <Show when={skin()}>
            {(current) => (
              <SkinPreview
                texture={current().texture}
                geometry={current().geometry}
                geometryId={current().geometryId}
                cape={current().cape}
                type={current().type}
              />
            )}
          </Show>
        </section>
      </div>
    </div>
  );
}
