# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- `CONTEXT-MAP.md`, then the `CONTEXT.md` of the part you work on (PB Viewer: `ThreeExport/CONTEXT.md`)
- `ThreeExport/ROADMAP.md` for the viewer: what was decided, and why
- `docs/adr/` and `ThreeExport/docs/adr/`, once they exist: the ADRs that touch the area you are about to work in

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── CONTEXT-MAP.md
├── docs/adr/                 ← decisions for the whole repository
├── PBTools.tab/              ← the pyRevit tools (no glossary yet)
└── ThreeExport/              ← PB Viewer and Export 3D HTML
    ├── CONTEXT.md
    ├── ROADMAP.md
    └── docs/adr/             ← decisions for the viewer
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
