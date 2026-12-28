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

This repo's own deployment: **👉 https://oneshot.paulgresham.com/** (a copy
deploys to the host you configure; see "Deployment").

The picker lists every model and everything it built. Each sandbox's
`model.json` and `AGENTS.md` describe that model's run.

Where the rules live:

- **[`STANDARDS.md`](STANDARDS.md)**: the rules shared by every product
  (platform, look and sound, media licences, the finished-product bar).
- **[`design/`](design/README.md)**: the shared guide to the craft of
  look, motion and sound. It gives methods, not a style.
- **Each `*.PRD.md`**: everything specific to one product. A PRD can
  override a standard, but only by saying so.
- **[`AGENTS.md`](AGENTS.md)**: how agents work in this repo (sandboxes,
  freedom of means, the loop).

This README explains the repo only. It holds no product rules, so it
cannot contradict a PRD.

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

To test no model at all, run `scripts/use-model.sh --disable`. It removes
`ACTIVE_MODEL` and commits the removal. No model is under test: agents pick
up no model ticket, and the dev loop's design stage refuses to capture a
sandbox.

### Start a model's run over

To throw away a run and build again from nothing (for example after the
specs or `STANDARDS.md` change), give the new run a **new slug** and remove
the old sandbox. The display name can stay the same.

1. Stop the loop session of the old run.
2. Run, in this order:

   ```bash
   git pull
   scripts/new-model.sh gemma4-12b-r2 "Gemma 4 12B" "Second attempt: <why>"
   scripts/use-model.sh gemma4-12b-r2
   scripts/remove-model.sh gemma4-12b
   git push
   scripts/fresh-run.sh            # dry run: shows what it will clear
   scripts/fresh-run.sh --apply
   ```

3. Start a new loop session and name the PRD again.

`remove-model.sh` refuses to remove the active model, so `ACTIVE_MODEL`
never names a deleted folder. The old run stays in git history. To keep it
on the site for comparison, skip the `remove-model.sh` step.

### Before every new loop session: `scripts/fresh-run.sh`

The loop works on **every open ticket** and reads its old reports and wake
messages, whatever model they came from. A run you stopped half-way leaves
these behind, and the next session spends its time on them.
`scripts/fresh-run.sh --apply` clears them:

- it closes each open ticket that is not labelled `model:<active slug>`
  ("not planned", with a comment);
- it removes the loop's worktrees and branches of tickets that are no
  longer open (a worktree with uncommitted changes is kept and reported);
- it moves old loop reports and wake messages to
  `~/.multipi/oneshot/archive/<time>/`.

Without `--apply` it only lists what it would do. It refuses to run while a
loop session is running.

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

## Deployment (Docker + Caddy)

`Dockerfile` is a single `caddy:latest` stage serving `dist/oneshot/` from
`/srv` (it also redirects some old URLs; see the `Dockerfile`). Push to
`main` → `.github/workflows/deploy.yml`: gates → package → build and push
the image `ghcr.io/<owner>/<repo>:{latest,sha}` (named after the repo that
runs the workflow) with the automatic `GITHUB_TOKEN` → SSH to your server →
anonymous `docker pull` → `docker run` on the Docker network of your edge
proxy. The edge Caddy on the server reverse-proxies your host name to the
container (example block: `infra/Caddyfile.example`; the real Caddyfile
lives on the server).

Configure it in GitHub, under Settings → Secrets and variables → Actions:

| Name | Kind | Default | Purpose |
|------|------|---------|---------|
| `VPS_HOST` | secret | — | The server. Not set: the Deploy job does nothing. |
| `VPS_SSH_KEY` | secret | — | SSH private key for the deploy user. |
| `DEPLOY_USER` | variable | `deploy` | SSH user on the server. |
| `CONTAINER_NAME` | variable | `oneshot` | Docker container name. |
| `DOCKER_NETWORK` | variable | `infra_app-net` | Docker network shared with the edge proxy. |
| `SITE_HOST` | variable | — | Public host name, shown in the deploy log. |

A copy of this repo (for example a second model test) has none of these, so
it tests and builds but never deploys. To deploy a copy as well, give it its
own `CONTAINER_NAME` and `SITE_HOST`, so it cannot replace this site's
container. Secrets live in GitHub Actions only, never in this repo.
Precondition: the repo, and with it the GHCR package, is **public**; a
private package breaks the anonymous pull.
