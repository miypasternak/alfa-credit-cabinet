/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_MODE?: 'mock' | 'hybrid' | 'http';
  /** Для hybrid: какие префиксы API обслуживает FastAPI, через запятую (по умолчанию /auth) */
  readonly VITE_REAL_API?: string;
  readonly VITE_DEMO_MODE?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
