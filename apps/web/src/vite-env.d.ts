interface ImportMetaEnv {
  /** "mock" or "http"; unset means mock in dev, http in builds. */
  readonly VITE_API?: "mock" | "http";
}
