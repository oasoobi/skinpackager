export type AppMode = "new" | "edit";

export type SkinType =
  | "default"
  | "default-slim"
  | "default-cape"
  | "default-slim-cape"
  | "custom";

export interface Skin {
  id: number;
  name: string;
  type: SkinType;
  texture?: File;
  textureUrl?: string;
  cape?: File;
  geometry?: File;
  geometryId?: string;
}

export interface SkinPack {
  name: string;
  author: string;
  skins: Skin[];
}
