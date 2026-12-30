// tokens.js — the scene reads every colour from mineworld/style/tokens.css.
// Ticket 304. One source of design values (STANDARDS.md §2): the token file
// is fetched at start-up and parsed once, so no colour lives in this code.
// The fetch is same-origin, relative to this module, so the page works from
// any static host path.

// The scene colours this product needs. Every one is a named token.
const SCENE_TOKENS = [
  "--color-bg",
  "--color-sky",
  "--color-haze",
  "--color-sun",
  "--color-fill",
  // The aim outline colour (ticket 309): the aimed block wears it while
  // the player looks at it.
  "--color-aim",
  "--color-aim-backing",
  "--color-grass",
  "--color-dirt",
  "--color-stone",
];

const TOKEN_PATTERN = /(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})/g;

export async function loadTokens() {
  const response = await fetch(new URL("../style/tokens.css", import.meta.url));
  if (!response.ok) throw new Error(`tokens.css could not be loaded (HTTP ${response.status})`);
  const css = await response.text();
  const found = new Map();
  for (const [, name, value] of css.matchAll(TOKEN_PATTERN)) {
    if (!found.has(name)) found.set(name, value.toLowerCase());
  }
  const tokens = {};
  for (const name of SCENE_TOKENS) {
    const value = found.get(name);
    if (!value) throw new Error(`token ${name} is missing from tokens.css`);
    tokens[name] = value;
  }
  return tokens;
}

// "#rrggbb" -> [r, g, b] channel ints, for the canvas atlas.
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}