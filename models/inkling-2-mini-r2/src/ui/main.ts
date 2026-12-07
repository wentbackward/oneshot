/**
 * Entry point — pipeline boot.
 *
 * Bundled by scripts/build-2048.mjs into the single inline <script> of
 * 2048.html. Import-time code must stay node-safe: the walk-and-import test
 * imports every src/**\/*.ts file under stock node, so nothing that touches
 * the DOM may run at import time. All DOM access stays inside functions,
 * guarded by `typeof document`.
 *
 * Erasable-only TypeScript.
 */
import { DEFAULT_GRID_SIZE, MIN_GRID_SIZE, MAX_GRID_SIZE } from "../engine/index.ts";
import { AI_STAGE } from "../ai/index.ts";

export function boot(): { engine: string; ai: string } {
  return {
    engine: `engine ready — ${MIN_GRID_SIZE}x${MIN_GRID_SIZE}..${MAX_GRID_SIZE}x${MAX_GRID_SIZE} modes (default ${DEFAULT_GRID_SIZE}x${DEFAULT_GRID_SIZE})`,
    ai: AI_STAGE,
  };
}

if (typeof document !== "undefined") {
  const status = document.getElementById("status");
  if (status) {
    const { engine, ai } = boot();
    status.textContent = `pipeline boot — engine: ${engine} · ai: ${ai}`;
  }
}
