# A PB Viewer release

Only when the owner asked for it. A release is three things that hold the same page: the code on `main`, the two DLLs of the Revit button, and the site. Revit can stay open: the button reads the DLL anew at each click.

One chat releases at a time. When two are ready, go by the order the prompt gives, else the first to be ready goes first. The second then starts at step 1 with the first one's work in it.

## 1. Put it together

1. All agents are done and all work is committed.
2. `git fetch origin`, then merge `origin/main` into your branch. In a conflict both sides stay. For the DLLs take either side: they are built again.
3. In `ThreeExport`: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File build.ps1`. It builds the page, the DLLs and `viewer/dist/pb-viewer`.
4. `dotnet test tests/RevitThreeExport.Tests`

## 2. The whole suite, once

In groups of eight files, one group after the other, in the background (Git Bash, in `ThreeExport/viewer`):

```bash
ls test/*.test.mjs | xargs -n 8 node test/run.mjs > ../tests/out/suite.txt 2>&1
```

`npm test` in one piece has frozen the PC. Read the failed tests in `suite.txt` and not the exit code of a longer command. A test that fails: run its file alone, on your page and on the page before, to tell a fault from chance.

Done when every test file has run on the page that goes out and none fails. After a later repair, build again, run the tests of that part, and say so in the report.

## 3. Code and DLLs

Commit both `RevitThreeExport.dll` files (`PBTools.tab/WIP.panel/Export3DHTML.pushbutton/bin`), with the build's name from `viewer/dist/pb-viewer/version.json` in the message. Then `git push origin HEAD:main`.

Rejected means that another chat has published: go back to step 1.

## 4. The site

The site is the repository `PomadaBoy/pb-viewer`, cloned beside the main checkout. Fetch it: it must be clean and level with its `origin/main`. Copy these four from `viewer/dist/pb-viewer`, commit with the build's name, push:

`index.html`, `sw.js`, `version.json`, `THIRD-PARTY-NOTICES.txt`

(The icon and the manifest differ only in their line endings, so they stay.)

## 5. Check what is out

- `https://pomadaboy.github.io/pb-viewer/version.json` has the new build; it takes about half a minute
- the page there is the same, byte for byte, as `index.html`
- both DLLs on `origin/main` contain `ThreeExport/src/RevitThreeExport/Resources/viewer.html`
- nothing private is in the commits, the issues and the comments
- the issue's boxes are ticked and it is closed; repaired lines of issue 45 are ticked

Done when all five are true. The owner's main checkout stays as it is; tell them to pull.
