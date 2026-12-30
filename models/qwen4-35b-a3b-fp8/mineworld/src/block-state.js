// block-state.js — the selected block type (ticket 309).
//
// The selected type lives here, with the named default grass. This ticket
// STORES and READS the value only: face-anchored placement reads
// selectedBlock() when it writes a cell. The number keys and the hotbar
// (ticket 310) are the first writers, through selectBlock(); the
// validator keeps the store honest, so an unknown or unplaceable type is
// refused and the selection stands.
//
// Plain ES module: it imports only the block values from the world module,
// no three and no DOM, so node can read the default directly.
import { BLOCK_VALUES } from "./world.js";

// The named default: a fresh session places grass until a writer chooses
// another type.
export const DEFAULT_SELECTED_BLOCK = "grass";

// The placeable types: every named block value except air (placing air is
// breaking, which the aim ray and the removal own).
const PLACEABLE_TYPES = Object.keys(BLOCK_VALUES).filter((name) => name !== "air");

const state = { selected: DEFAULT_SELECTED_BLOCK };

// The type the next placement writes.
export function selectedBlock() {
  return state.selected;
}

// Choose the type the next placement writes. Returns true when the
// selection changed; an unknown or unplaceable type changes nothing.
export function selectBlock(type) {
  if (typeof type !== "string" || !PLACEABLE_TYPES.includes(type)) return false;
  state.selected = type;
  return true;
}