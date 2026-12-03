# AGENTS.md — Bob Shell Desktop 開発指示

## Mission
Build the Windows desktop application described in `docs/SDD_Bob_Shell_Desktop_v1.1.md`. Use this document for both OpenAI Codex and IBM Bob. The primary audience is non-programmers. Implement a user-friendly GUI for the separately installed IBM Bob Shell CLI, not a full IDE.

## Before coding
1. Read the SDD completely, including acceptance tests, security restrictions, UI screen IDs, and scope.
2. Inspect the repository and all files under `ui/` for reference images. Follow those images; never unilaterally switch to a dark IDE aesthetic.
3. Inspect package scripts and currently installed tools. Do not assume Bob Shell, secrets, or Windows dependencies exist in your development environment.
4. Create `docs/implementation-plan.md` with milestone-by-milestone implementation steps, acceptance tests, and risks. If asked to proceed immediately, proceed after writing the plan.
5. Use stable, supportable dependency versions; document any substitution.

## Hard requirements
- Target: Windows 11 x64, Electron + React + TypeScript, Node.js 24 for development/build.
- Japanese UI default, white/lavender/purple design, mascot only if licensed asset is available.
- No IBM logo and no suggestion of IBM endorsement.
- Built-in templates at initial release: data analysis and report creation ONLY.
- Template extension MUST work in v1: create, edit, duplicate, disable, delete user templates, JSON import/export, schema-driven form.
- The default experience is free-form chat plus two starter templates, not coding tools.
- Advanced developer functionality should not clutter initial UI.
- Use `BobAdapter` interface with a FakeBobAdapter for tests, and a real CLI adapter.
- Non-interactive `bob run` requires `BOB_API_KEY`; do not silently reuse interactive login.
- Electron Main process owns CLI execution and filesystem access; Renderer uses typed, validated preload IPC.
- Never assume untrusted attachments or templates can safely run arbitrary code.
- All data persists under userData, and keys must never appear in plaintext logs, repos, or SQLite settings.
- Do not auto-accept licenses or trust all folders.

## Implementation conventions
- Strict TypeScript; separate `src/main`, `src/preload`, `src/renderer`, `src/shared`.
- Design system tokens and reusable sidebar, header, cards, input, action/status components.
- Zod validation at IPC and imported JSON boundaries.
- SQLite migration scripts for all schema changes.
- Use `child_process.spawn` with validated arguments and buffered NDJSON parser; do not concatenate untrusted prompts into shell command lines.
- Build resilience for Bob unavailable / invalid credentials / malformed NDJSON / interrupted run.
- Track run status with source-supported events; no fabricated percentages or durations.
- Favor unit/integration tests and Windows E2E with FakeBobAdapter for GUI.

## Expected repository layout
`docs/SDD_Bob_Shell_Desktop_v1.1.md`, `AGENTS.md`, `docs/implementation-plan.md`, `src/main`, `src/preload`, `src/renderer`, `src/shared`, `assets/templates/builtin`, `ui`, `tests`.

## Definition of Done per milestone
- Relevant features implemented and exercised.
- Tests updated; run lint, typecheck, unit tests and build.
- UI reviewed against reference assets when present.
- Explain gaps and unverifiable vendor-specific assumptions in `docs/decisions/`.
- Update README with Windows prerequisites, development startup, CLI/API key configuration, build/package commands and troubleshooting.

## Suggested kickoff instruction
"Read AGENTS.md and docs/SDD_Bob_Shell_Desktop_v1.1.md completely. Inspect UI references in ui/. Produce docs/implementation-plan.md, then implement M0 and M1 with executable tests. Continue milestone by milestone, verifying every stage. Never invent IBM Bob CLI capabilities, do not change the visual style, and keep only two built-in templates while supporting custom templates."
