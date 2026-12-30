# A PB Viewer ticket, from branch to report

For every change in `ThreeExport/`. Where the prompt or the issue says something else, it wins.

## 1. Set up

- Read the issue with its comments, the closed issues it names, and `ThreeExport/CONTEXT.md` for the words.
- Work in a worktree of your own, on a new branch from the latest `origin/main`. The main checkout is the owner's: Revit loads the export button's DLLs from it, and they pull it themselves. The other worktrees belong to other chats.
- A worktree used again must be clean, with all of its commits in `origin/main`. When it is not, stop and say what is in it.
- Without `ThreeExport/viewer/node_modules`, make a junction to the main checkout's:
  `New-Item -ItemType Junction -Path <worktree>\ThreeExport\viewer\node_modules -Target <main checkout>\ThreeExport\viewer\node_modules`

Done when the untouched code is built and the tests of the parts you will change pass on it.

## 2. Repair or build

- One fault at a time: a test that is red for it, the repair, a commit.
- **Quantities** (m³, m², kg, counts) go into the owner's bills of quantities, so they come before everything else. Work the right number out by hand and test against that. A quantity that can't be worked out surely is shown as unknown, with a word that says so.
- The ticket is the scope. Moving code into another module is a ticket of its own.
- Another fault found on the way stays unrepaired and goes on GitHub, with a made-up example:
  - **serious** (a wrong or missing quantity, lost work, a page that hangs): an issue of its own
  - anything else: a line in issue 45 (Later)
- A choice the ticket leaves open: take the simplest way and name it in the report.

Done when every acceptance criterion has a test that was red before.

## 3. Test

| What | Where | Command |
| --- | --- | --- |
| Build the page | `ThreeExport/viewer` | `node build.mjs` |
| C# tests; they also make the sample pages that page tests open, so run them after each build | `ThreeExport` | `dotnet test tests/RevitThreeExport.Tests` |
| Some viewer tests | `ThreeExport/viewer` | `npm test -- test/<file> test/<file>` |
| Areas, the long run: about 4 minutes, without a browser | `ThreeExport/viewer` | `npm run test:areas` |

- **One test browser on the whole PC.** "Another test run has the browser" is right: wait for it in the background. The browsers and programs of other chats are theirs.
- A script of your own starts its browser with `launch()` from `ThreeExport/viewer/test/browser.mjs` and closes it in a `finally`. It has a time limit, and records no video and no trace.
- **Areas: the long run** is needed when `areascene.js`, `displacement.js`, `areas.js`, `areapanel.js`, `faces.js`, `facecut.js`, `covered.js`, `zonecut.js`, `sketch.js`, `split.js` or `partscene.js` in `viewer/src` changed: once before the review, again after a repair there. `npm test` has the short run and the table of all combinations (`areasrandom`, `areastable`).
  - What is wrong today is in `test/areas-known.mjs`, with its issue. Red with "right now": your repair did that, take it off the list. Red with anything else is a fault of the change: repair it, add nothing to the list.
  - A rule in `areascene.js` about whose a half or a piece is, or in `displacement.js` about how an element went, new or changed: `node test/areas-rules.mjs` says whether a test notices when it is gone (about 8 minutes).
- The whole suite belongs to the release (`viewer-release.md`). Until then run the files of the parts you changed.
- The owner's models are private and read only. The prompt or your memory notes say where they are. Compare the numbers before and after your change, one file at a time, and write them as tables into a FINDINGS file beside the models.

Done when those files pass on the built page and the numbers from the models are explained, each one that changed.

## 4. Review and commit

- Update `ThreeExport/README.md` where something works differently now.
- Review the change against `origin/main` with `/mattpocock-skills:code-review`, or with a reviewer in a fresh context who tries to break it by running it. Repair what it finds in this ticket's work.
- Commit on your branch, with "Closes #<issue>".

Done when the review's findings are repaired, or named in the report.

## 5. Publish, or ask

- The prompt says to publish: go on with `viewer-release.md`.
- It does not: say that the work is ready, and ask. The word "push" means the whole release.

## 6. Report

To the owner, or to the chat the prompt names, in simple words, short sentences and tables:

1. What changed, as a user of the viewer sees it, and the build, when published
2. The numbers from the models, before and now
3. Tests passed, failed and left out
4. New issues, and lines added to issue 45
5. What was not tested, and choices you made
6. What the owner should try, step by step
