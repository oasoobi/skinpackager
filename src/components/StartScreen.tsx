import { createSignal, Show, type JSX } from "solid-js";
import { importSkinPack } from "../lib/skinpack";
import type { AppMode, SkinPack } from "../types";

interface StartOption {
  mode: AppMode;
  title: string;
  description: string;
  icon: JSX.Element;
}

interface StartScreenProps {
  onSelect: (mode: AppMode, pack?: SkinPack) => void;
}

const options: StartOption[] = [
  {
    mode: "new",
    title: "新しいスキンパックを作成",
    description: "スキンをまとめてスキンパックとしてエクスポートする。",
    icon: (
      <svg aria-hidden class="size-5" width="24" height="24" fill="currentColor" viewBox="0 0 256 256"><path d="M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z"></path></svg>
    ),
  },
  {
    mode: "edit",
    title: "既存のスキンパックを編集",
    description: "既存の mcpack や zip 化されたスキンパックを編集する。",
    icon: (
      <svg aria-hidden class="size-5" width="24" height="24" fill="currentColor" viewBox="0 0 256 256"><path d="M245,110.64A16,16,0,0,0,232,104H216V88a16,16,0,0,0-16-16H130.67L102.94,51.2a16.14,16.14,0,0,0-9.6-3.2H40A16,16,0,0,0,24,64V208h0a8,8,0,0,0,8,8H211.1a8,8,0,0,0,7.59-5.47l28.49-85.47A16.05,16.05,0,0,0,245,110.64ZM93.34,64,123.2,86.4A8,8,0,0,0,128,88h72v16H69.77a16,16,0,0,0-15.18,10.94L40,158.7V64Zm112,136H43.1l26.67-80H232Z"></path></svg>
    ),
  },
];

export default function StartScreen(props: StartScreenProps) {
  let fileInput!: HTMLInputElement;
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");

  const handleClick = (mode: AppMode) => {
    setError("");
    if (mode === "new") {
      props.onSelect("new");
      return;
    }
    fileInput.click();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setError("");
    try {
      const pack = await importSkinPack(file);
      props.onSelect("edit", pack);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div class="h-full flex flex-col items-center justify-center p-6">
      <div class="w-full max-w-lg flex flex-col gap-6">
        <div class="flex flex-col gap-1.5 px-1">
          <h1 class="text-2xl font-semibold tracking-tight">SkinPack Packager</h1>
        </div>

        <div class="flex flex-col gap-3">
          {options.map((option) => (
            <button
              type="button"
              disabled={loading()}
              onClick={() => handleClick(option.mode)}
              class="group w-full flex items-center gap-4 px-4 py-4 rounded-xl bg-(--surface) hover:bg-(--surface-hover) disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--primary) transition-colors cursor-pointer text-left"
            >
              <span class="shrink-0 size-10 rounded-lg flex items-center justify-center bg-(--background) text-(--primary) group-hover:border-(--primary)/40 transition-colors">
                {option.icon}
              </span>
              <span class="min-w-0 flex-1 flex flex-col gap-0.5">
                <span class="text-base font-medium leading-snug">{option.title}</span>
                <span class="text-sm text-(--text-muted) leading-snug">
                  {option.mode === "edit" && loading() ? "読み込み中..." : option.description}
                </span>
              </span>
              <svg class="size-5" width="24" height="24" fill="currentColor" viewBox="0 0 256 256" aria-hidden="true"><path d="M200,64V168a8,8,0,0,1-16,0V83.31L69.66,197.66a8,8,0,0,1-11.32-11.32L172.69,72H88a8,8,0,0,1,0-16H192A8,8,0,0,1,200,64Z"></path></svg>
            </button>
          ))}
        </div>

        <Show when={error()}>
          <p class="px-3.5 py-2.5 rounded-lg bg-(--danger-soft) text-sm text-(--danger)">
            {error()}
          </p>
        </Show>

        <input
          ref={fileInput}
          type="file"
          accept=".mcpack,.zip"
          hidden
          onChange={(e) => {
            void handleFile(e.currentTarget.files?.[0]);
            e.currentTarget.value = "";
          }}
        />
      </div>
    </div>
  );
}
