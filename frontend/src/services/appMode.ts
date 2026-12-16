export type AppDataMode = "live" | "mock";

/**
 * Determine active frontend data mode.
 * - Live HTTP mode is the default in both development and production.
 * - Mock prototype mode is strictly opt-in during development via VITE_DATA_MODE=mock
 *   and is unconditionally disabled in production builds.
 */
export function getAppDataMode(): AppDataMode {
  if (import.meta.env.DEV && import.meta.env.VITE_DATA_MODE === "mock") {
    return "mock";
  }
  return "live";
}

export function isMockDataMode(): boolean {
  return getAppDataMode() === "mock";
}
