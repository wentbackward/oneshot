# Decision log — One-Shot (factory)

Loop-level decisions (factory config, gate rules, pipeline changes) are recorded
here, one entry per decision, chronologically. Sandbox-level decisions live in
`models/<slug>/docs/DECISIONS.md`.

## 2026-12-06 — #171 reviewed pre-rebase; rebase was rule-resolved only

The code review of `feat/171-wire-into-picker` (review-171) returned VERDICT: APPROVE
against commit `90b9b06`. The branch then sat on a stale base (main advanced with the
apparatus commit `73198d4`), so the owning implementer rebased onto origin/main per the
standing instruction. The rebase replayed the single docs commit with zero conflicts and
the resulting tree content is identical to the reviewed tree (`git diff 90b9b06 1f6c86b`
carries only the apparatus commit from main; the branch-vs-main diff remains the same
+6-line DECISIONS entry). Per skill §4 the APPROVE was kept rather than re-reviewed:
"reviewed pre-rebase; rebase was rule-resolved only". The should-fix (record the
browser-smoke evidence on the ticket) was discharged in the same round and its evidence
is commented on #171.
