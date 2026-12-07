// asteroids/help.js — the Help dialog content (pure data + a renderer).
// No browser APIs at import time — renderHelp is called at boot with the dialog
// body element (the shell owns it), so the module stays hermetically testable.
//
// Contract (locked by tests/asteroids-help.test.mjs):
//   - HELP_CONTENT — the frozen content the dialog renders: the goal, one row per
//     control (move, rotate, thrust, shoot, full screen, pause), the scoring table
//     (large 20 / medium 10 / small 5 / drone 25) and the 3-HP rule;
//   - renderHelp(body) — builds goal + controls + scoring table + hull rule into
//     `body` (replacing its contents), so the rendered dialog always reflects
//     the contract, never stale markup;
//   - renderControlsSummary(el) — the start screen's "short summary of the controls":
//     the "Enter or click Start" line plus one span per locked control row (keys +
//     the action's lead-in), rendered at boot from the same frozen content — the
//     summary can never drift from the Help dialog.

export const HELP_CONTENT = Object.freeze({
  goal: "Asteroid Horizon is a fast-paced top-down arcade shooter: rotate, thrust and shoot your way through rising waves of asteroids and drones. There is no win state — survive and score.",
  controls: Object.freeze([
    Object.freeze({ keys: "W / ↑", action: "Move / thrust — accelerate along the heading (release to coast and settle to rest)" }),
    Object.freeze({ keys: "A / D / ← / →", action: "Rotate — turn the ship" }),
    Object.freeze({ keys: "Space", action: "Shoot — fire a laser (held fires at most one shot per cooldown)" }),
    Object.freeze({ keys: "F", action: "Full screen — toggle full screen" }),
    Object.freeze({ keys: "Esc / P", action: "Pause — pause the game and open the menu" }),
    Object.freeze({ keys: "Enter / R", action: "Start and restart — Enter starts a run from the start screen; after Game Over, Enter or R starts a fresh run" }),
  ]),
  scoring: Object.freeze([
    Object.freeze({ label: "Large asteroid", points: 20 }),
    Object.freeze({ label: "Medium asteroid", points: 10 }),
    Object.freeze({ label: "Small asteroid", points: 5 }),
    Object.freeze({ label: "Drone", points: 25 }),
  ]),
  hull: "Hull rule: you start with 3 HP. Each hazard contact costs 1 HP and grants a brief invulnerability window (the ship blinks). At 0 HP the run ends — Game Over.",
});

// Build the content into `body`: replaces its contents with the goal paragraph,
// the controls list, the scoring table and the hull rule. Idempotent — safe to
// call on every boot. Returns `body`.
export function renderHelp(body) {
  if (!body) return null;
  // textContent assignment replaces every child with a single empty text node —
  // the one clear the real DOM needs; the build below repopulates the body.
  body.textContent = "";

  const goal = document.createElement("p");
  goal.className = "help-goal";
  goal.textContent = HELP_CONTENT.goal;
  body.appendChild(goal);

  const controlsTitle = document.createElement("h3");
  controlsTitle.className = "help-sub";
  controlsTitle.textContent = "Controls";
  body.appendChild(controlsTitle);

  const controls = document.createElement("ul");
  controls.className = "help-list";
  for (const control of HELP_CONTENT.controls) {
    const li = document.createElement("li");
    const keys = document.createElement("b");
    keys.textContent = control.keys;
    const action = document.createElement("span");
    action.className = "help-action";
    action.textContent = ` — ${control.action}`;
    li.appendChild(keys);
    li.appendChild(action);
    controls.appendChild(li);
  }
  body.appendChild(controls);

  const scoringTitle = document.createElement("h3");
  scoringTitle.className = "help-sub";
  scoringTitle.textContent = "Scoring";
  body.appendChild(scoringTitle);

  const table = document.createElement("table");
  table.className = "help-table";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  const target = document.createElement("th");
  target.textContent = "Target";
  const points = document.createElement("th");
  points.textContent = "Points";
  headRow.appendChild(target);
  headRow.appendChild(points);
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const row of HELP_CONTENT.scoring) {
    const tr = document.createElement("tr");
    const label = document.createElement("td");
    label.textContent = row.label;
    const value = document.createElement("td");
    value.textContent = String(row.points);
    tr.appendChild(label);
    tr.appendChild(value);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  body.appendChild(table);

  const hull = document.createElement("p");
  hull.className = "help-rule";
  hull.textContent = HELP_CONTENT.hull;
  body.appendChild(hull);

  return body;
}

// The start screen's summary row text: the leading verb of a locked action
// ("Move / thrust — ..." -> "Move / thrust"). An action without a " — " separator
// renders whole — a summary must always stay readable, never silent.
function actionLead(action) {
  const text = String(action ?? "");
  const split = text.indexOf(" — ");
  return split === -1 ? text : text.slice(0, split);
}

// Build the summary into `el`: replaces its contents with the start line and one
// span per locked control row (a bold key chip plus the action's lead-in).
// Idempotent — safe to call on every boot. Returns `el`.
export function renderControlsSummary(el) {
  if (!el) return null;
  // textContent assignment replaces every child — the same stale-markup guard
  // renderHelp uses, so the summary always reflects the contract.
  el.textContent = "";

  const start = document.createElement("span");
  const enter = document.createElement("b");
  enter.textContent = "Enter";
  start.appendChild(enter);
  const startText = document.createElement("span");
  startText.textContent = " or click ";
  start.appendChild(startText);
  const startButton = document.createElement("b");
  startButton.textContent = "Start";
  start.appendChild(startButton);
  el.appendChild(start);

  for (const control of HELP_CONTENT.controls) {
    const span = document.createElement("span");
    const keys = document.createElement("b");
    keys.textContent = control.keys;
    span.appendChild(keys);
    const action = document.createElement("span");
    action.textContent = ` ${actionLead(control.action)}`;
    span.appendChild(action);
    el.appendChild(span);
  }
  return el;
}
