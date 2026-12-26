# PomadaTools

## Agent skills

### Issue tracker

Tasks are GitHub issues in PomadaBoy/PomadaTools, which is public. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Browser tests

One test browser at a time, on the graphics card: run the viewer's tests with `npm test` in `ThreeExport/viewer` (some files: `npm test -- test/<file>`), not split into parts and not in two sessions at once. A script of your own starts its browser with `launch()` from `ThreeExport/viewer/test/browser.mjs`, never with Playwright's `chromium.launch`, and closes it in a `finally`. No videos, no traces. See "Tests" in `ThreeExport/README.md`.

### Domain docs

Multi-context: `CONTEXT-MAP.md` points to one `CONTEXT.md` per part. See `docs/agents/domain.md`.
