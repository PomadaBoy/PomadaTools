# PomadaTools

This repository is public. Whatever comes from the owner's models (names, files, figures, screenshots) stays out of code, tests, commits, issues and comments. Use made-up examples.

## Before you start

- **Changing anything in `ThreeExport/`** (PB Viewer, Export 3D HTML): follow `docs/agents/viewer-ticket.md` from the first step.
- **Publishing**, once the owner asked for it: follow `docs/agents/viewer-release.md`.

## Agent skills

### Issue tracker

Tasks are GitHub issues in PomadaBoy/PomadaTools. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Browser tests

One test browser at a time on the whole PC. Start it with `npm test -- test/<file>` in `ThreeExport/viewer`, or with `launch()` from `test/browser.mjs` there. See "Test" in `docs/agents/viewer-ticket.md`.

### Domain docs

Multi-context: `CONTEXT-MAP.md` points to one `CONTEXT.md` per part. See `docs/agents/domain.md`.
