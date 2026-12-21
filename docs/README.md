# MotionCraft Docs Map

Status: active docs index
Last refreshed: 2026-12-18

Use this file before adding new docs. If a doc does not fit below, update an existing doc first.

For current tab, pane, button, and tooltip UX, use `workbench-flow-ux-contract.md`. Do not create new per-tab UX contract docs; update that file instead.

## Active source of truth

- [`../AGENTS.md`](../AGENTS.md) — repo operating contract, architecture discipline, verification gates.
- [`adr/`](adr/) — architecture decision records (3D physics stack selection); permanent decision provenance.
- [`workbench-flow-ux-contract.md`](workbench-flow-ux-contract.md) — canonical tab/pane/button/tooltip flow contract and UX drift ledger.
- [`student-support.md`](student-support.md) — student support maintenance, baseline, and verification evidence; the UX contract remains in the workbench flow contract.
- [`feedback-relay.md`](feedback-relay.md) — approved one-Worker/native-attachment deployment and recovery limits.
- [`class-space.md`](class-space.md) — the opt-in class space (owner decisions 2026-12-18 and 2026-12-19): group cards, open teacher sign-up with Google, teacher terms and privacy notice, class saves, protocol, retention, privacy, threat model, operations.
- [`kit-pilot.md`](kit-pilot.md) — the kit pilot, on by default with `VITE_KIT_PILOT=0` as the off switch (owner decisions 2026-12-20): building a design with LEGO Technic or DazzLinks beams, kit projects as schema 3, the kit sheet, and what is not yet bench-tested.
- [`app-command-shortcuts.md`](app-command-shortcuts.md) — app commands, menu items, keyboard shortcuts.
- [`mechanism-reference/`](mechanism-reference/) — physical mechanism, spacer, z-stack, schema, and assembly rules.
- [`mechanism-blueprint-manual.md`](mechanism-blueprint-manual.md) — blueprint/export behavior.
- [`deployment.md`](deployment.md), [`macos-distribution.md`](macos-distribution.md) — distribution notes.
- [`landing-page.md`](landing-page.md) — the teacher landing page at the site root: content sources, shareable links, adding an example, recapturing pictures.
- [`tablet-support.md`](tablet-support.md) — iPad and touch: what a finger and a pencil do, Home Screen install without a service worker, `bun run test:tablet`, and what only a real iPad can confirm.

## Active product evidence / remaining-risk PRDs

- [`chromebook-feature-audit.md`](chromebook-feature-audit.md) — current 6× CPU emulation evidence for short interaction, memory, playback, and bundle gates; physical-device and ten-minute boundaries are explicit.
- [`prd/toon-25d-main-3d-unlock-plan.md`](prd/toon-25d-main-3d-unlock-plan.md)
- [`prd/toon-25d-implementation-plan.md`](prd/toon-25d-implementation-plan.md)
- [`prd/toon-25d-test-spec.md`](prd/toon-25d-test-spec.md)
- [`prd/novice-canva-style-ui-plan.md`](prd/novice-canva-style-ui-plan.md) — active novice flow and tutorial/help plan.
- [`prd/classroom-field-support-plan.md`](prd/classroom-field-support-plan.md) — classroom field-study gap plan: web-first release, guided lesson templates, sensemaking, stable reset, and animated assembly.
- [`prd/classroom-guided-entry-plan.md`](prd/classroom-guided-entry-plan.md) — teacher-feedback plan for theme-first classroom entry, starter ownership, and guided project templates.
- [`prd/classroom-sensemaking-discoverability-plan.md`](prd/classroom-sensemaking-discoverability-plan.md) — teacher-feedback plan for visible mechanism meaning, direct hints, optional clips, and classroom checks.
- [`prd/assembly-step-player-redesign-plan.md`](prd/assembly-step-player-redesign-plan.md) — active Assembly redesign plan: one-step visual build player, step-local parts, board mount, and character attach flow.
- [`prd/foundry-assembly-ssot-plan.md`](prd/foundry-assembly-ssot-plan.md) — active Foundry/Design/Assembly SSOT plan for mechanism visuals, `MechanismSceneContract`, and z-only assembly explode.
- [`prd/mechanism-workbench-instance-board-plan.md`](prd/mechanism-workbench-instance-board-plan.md) — active multi-instance, scene-object target, and 15×15 board-fit plan.
- [`subsystem-governance-and-mechanism-contracts.md`](subsystem-governance-and-mechanism-contracts.md)
- [`analysis/codebase-cleanup-architecture-plan.md`](analysis/codebase-cleanup-architecture-plan.md)

## Completed implementation contracts

- [`prd/mechanism-fit-flow-hardening.md`](prd/mechanism-fit-flow-hardening.md) — implemented user-path → Foundry fit → Design → Blueprint/Assembly continuity contract. Use as behavior evidence, not an active plan.

## Current refactor cockpit

- Start with [`analysis/codebase-cleanup-architecture-plan.md`](analysis/codebase-cleanup-architecture-plan.md) before moving code. It tracks completed seams, the next safe slice, and deferred high-risk boundaries.
- Use [`subsystem-governance-and-mechanism-contracts.md`](subsystem-governance-and-mechanism-contracts.md) for subsystem ownership and harness rules.
- Lock pure extractions in [`../tests/project-contract.test.ts`](../tests/project-contract.test.ts), then run the targeted production-preview Playwright flow for any touched UI/workbench path.

## Historical / evidence docs

Keep these for provenance; do not treat them as current UI contract unless active plans cite them.

- [`ui-to-web/CANVAS_LAYER_STRATEGY.md`](ui-to-web/CANVAS_LAYER_STRATEGY.md) — surviving porting-era contract: scene layers, canonical coordinates, viewport-only camera state. The rest of the Qt porting bundle was removed 2026-08-31.

## Local-only / ignored references

- `.omx/`, `.agents/`, `dist/`, `src-tauri/target/`, `node_modules/`, `test-results/` are local/runtime/build state, not documentation.
