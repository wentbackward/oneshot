# One-Shot

A **dark factory**: an autonomous dev loop that turns a product owner's plain
language into working software. The owner is intentionally non-technical — they
describe outcomes ("the paddle shouldn't teleport", "add full screen"), and the
loop does the rest: tickets, implementation in isolated worktrees,
independent code review, batched regression gates, ordered squash merges,
deploy.

The whole factory runs on **open source software, open-weight models, and
commodity hardware**. There is no SaaS dependency in the build, the review,
or the deploy path.

## Models and products

The factory is a test bench for small / local open-weight models. The
specs (`*.PRD.md` at the root) stay the same; each model builds them in
its own sandbox folder, `models/<slug>/`. The hub (`index.html`) is a
model picker: choose a model and see everything it has produced.

**👉 https://oneshot.paulgresham.com/**

| Model | Sandbox | Products |
|-------|---------|----------|
| **Qwen3.8 27B** | [`models/qwen3.8-27b/`](models/qwen3.8-27b/) | Brick Breaker, Asteroids, Fish Tank |

Shared rules for every spec live in [`STANDARDS.md`](STANDARDS.md):
serverless browser-only apps, a graphics look decided first and rendered
with asset-forge (Asteroids alone stays fully geometric), a human
approval step (HITL) for graphics, and a finished-product bar (§4): every
product ships with a start screen, pause menu, help, settings and an exit
link, and ends with a human playtest.

Models may use any means (libraries, CDNs, build steps) as long as
engineering practice holds: pinned versions, SRI hashes, hermetic tests
(see "Freedom of means" in `AGENTS.md`). The Qwen3.8 27B games happen to
be single self-contained `.html` files.

### Test a new model

```bash
scripts/new-model.sh gemma4-12b "Gemma 4 12B"   # create + commit models/gemma4-12b/
scripts/use-model.sh gemma4-12b                  # write + commit ACTIVE_MODEL
git push
```

Each script commits only its own files (add `--no-commit` to skip the
commit). Neither one pushes.

Then point the dev loop at the model and give it a PRD. The root
`AGENTS.md` tells every agent to work only in `models/$(cat ACTIVE_MODEL)/`.
After the sandbox gains a product, run `node scripts/build-hub.mjs` to
refresh the picker (the gate fails until you do).

To return to a model you tested before, run `scripts/use-model.sh <slug>`,
then `git push`.

### One model at a time per repo

This repo runs **one model test at a time**. Three things are shared by
everyone who works in it:

- `ACTIVE_MODEL` is committed, so switching models switches every clone.
- `index.html` (the picker) is committed, so two new sandboxes conflict.
- GitHub tickets are shared, so each loop would see the other's tickets.

To run two tests at the same time, copy the repo into a separate GitHub
repo for the second test. It then has its own `ACTIVE_MODEL` and its own
tickets. When that test is done, bring its sandbox back here with a pull
request that adds only `models/<slug>/`, then run
`node scripts/build-hub.mjs` here to refresh the picker.

Every product ships with hermetic test suites that boot the real code in a
`node:vm` sandbox, and every merge is gated by the full loop.

## How the factory works

The repo carries the entire apparatus — it is part of what this demonstrates:

- `.devloop.json` — the loop config: base branch, gate checks, merge policy
- `.pi/` — the role agents (implementer, code-reviewer, analyst) and their skills
- `scripts/` — gate, merge and worktree tooling
- `tests/` — 40+ suites; each boots the real product code, drives it with a
  pinned clock and pinned randomness, and asserts on behaviour
- `docs/DECISIONS.md` — the decision log: for every ticket, what was decided,
  why, and which alternatives were rejected

Cycle: **spec → tickets → N implementers in parallel worktrees → independent
review until approved → one batched gate per train → ordered squash merges →
deploy.** Nothing in the cycle requires a human to write code; the human
steers by filing feedback.

## Local development

Run every sandbox gate (each `models/<slug>/checks.json`) and the root suites:

```bash
scripts/check-models.sh
for f in tests/*.test.mjs; do node "$f"; done
```

Tuning values in each product are `var` constants at the top of the file,
retunable in the browser console while running.

## Packaging for static hosts

`scripts/package-oneshot.sh` writes `dist/oneshot/` (the picker, `about.html`
and each sandbox's `.html` files) and the same tree as `dist/oneshot.zip`
(byte-deterministic). Drop it on any static host and serve
`/oneshot/index.html`.

## Deployment (Docker + Caddy, same pattern as world-cal)

`Dockerfile` is a single `caddy:latest` stage serving `dist/oneshot/` from
`/srv` (old root game URLs redirect to the Qwen3.8 27B sandbox). Push to
`main` → `.github/workflows/deploy.yml`: gates → package → build/push
`ghcr.io/wentbackward/oneshot:{latest,sha}` via the automatic
`GITHUB_TOKEN` → SSH to the VPS → anonymous `docker pull` (public package,
no token on the VPS) → `docker run --name oneshot --network infra_app-net`.
The VPS edge Caddy reverse-proxies `oneshot.paulgresham.com` → `oneshot:80`
(block in `infra/Caddyfile.example`; the production Caddyfile lives on the
VPS). Precondition: the repo — and with it the GHCR package — is **public**;
a private package would break both the push and the anonymous pull.
Workflow secrets: `VPS_HOST`, `VPS_SSH_KEY` — in GitHub Actions only, never
in this repo.
