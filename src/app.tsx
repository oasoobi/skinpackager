import { createSignal, Show } from "solid-js";
import "./app.css";
import StartScreen from "./components/StartScreen";
import MainScreen from "./components/MainScreen";
import { exportSkinPack } from "./lib/skinpack";
import type { AppMode, SkinPack } from "./types";

export default function App() {
  const [mode, setMode] = createSignal<AppMode | null>(null);
  const [initialPack, setInitialPack] = createSignal<SkinPack | undefined>();

  const handleSelect = (nextMode: AppMode, pack?: SkinPack) => {
    setInitialPack(pack);
    setMode(nextMode);
  };

  const handleBack = () => {
    setMode(null);
    setInitialPack(undefined);
  };

  const handleExport = async (pack: SkinPack) => {
    await exportSkinPack(pack);
  };

  return (
    <main class="h-screen overflow-hidden bg-(--background) text-(--text-color)">
      <Show when={mode()} fallback={<StartScreen onSelect={handleSelect} />}>
        {(currentMode) => (
          <MainScreen
            mode={currentMode()}
            initialPack={initialPack()}
            onBack={handleBack}
            onExport={handleExport}
          />
        )}
      </Show>
    </main>
  );
}
