/// <reference types="@solidjs/start/env" />
import type { JSX } from "solid-js";

declare module "solid-js" {
  namespace JSX {
    interface IntrinsicElements {
      "model-viewer": JSX.HTMLAttributes<HTMLElement> & {
        "attr:src"?: string | null;
        "attr:alt"?: string;
        "attr:camera-controls"?: string;
        "attr:camera-orbit"?: string;
        "attr:environment-image"?: string;
      };
    }
  }
}
