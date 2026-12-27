import { solidStart } from "@solidjs/start/config";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const basePath = process.env.VITE_BASE_PATH || "/";

export default defineConfig({
  base: basePath,
  plugins: [
    solidStart(),
    nitro({
      preset: "github_pages",
      baseURL: basePath,
      prerender: {
        routes: ["/"],
      },
    }),
    tailwindcss(),
  ],
});
