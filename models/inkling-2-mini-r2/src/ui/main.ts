/**
 * Entry point — boots the playable shell in the browser.
 *
 * Bundled by scripts/build-2048.mjs into the single inline <script> of
 * 2048.html. Import-time code must stay node-safe: the walk-and-import test
 * imports every src/**​/*.ts file under stock node, so nothing that touches
 * the DOM may run at import time. All DOM access is guarded.
 *
 * Erasable-only TypeScript.
 */
import { startShell } from "./shell.ts";
import type { ShellHandle } from "./shell.ts";

if (typeof document !== "undefined") {
  // Space routes to the AI auto-play toggle through the documented seam — the
  // shell registers the seam, the caller (this entry point) wires it. The
  // toggle is the shell's own internal state so Space, the Start AI button and
  // the auto-play driver always agree on what AI mode is doing.
  let handle: ShellHandle;
  handle = startShell({ onAutoPlayToggle: () => handle.toggleAutoPlay() });
}
