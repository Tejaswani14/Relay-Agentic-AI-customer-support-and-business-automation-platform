/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DATA_MODE?: "live" | "mock";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
