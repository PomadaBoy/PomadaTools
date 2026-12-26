// The browser of the page tests: launch() in place of Playwright's own. One at a time on the whole PC, whoever asks (a second
// run waits for the first), drawn by the graphics card (in software one browser takes 14 cores while the view moves, on the card
// 0.2; PB_SOFTWARE=1 for software all the same), and nothing of it left when its test is killed (browser-guard.mjs).
// run.mjs starts one for all files and gives its address in PB_BROWSER; a file run by itself starts its own.
import { execFileSync, spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright';

const SOFTWARE = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const CARD = ['--use-angle=d3d11', '--ignore-gpu-blocklist'];
/** How long a file run by itself may keep the browser, ms: then it is closed, which ends whatever waits for the page. */
const LONGEST = 10 * 60000;

/** The PC's one place for a test browser, waited for: a named pipe, which Windows frees when its process ends, however it ends. */
async function place() {
  for (let told = false; ; ) {
    const pipe = net.createServer();
    const code = await new Promise((r) => { pipe.once('error', (e) => r(e.code)); pipe.listen('\\\\.\\pipe\\pb-viewer-test-browser', () => r(null)); });
    if (!code) return pipe.unref();
    if (code !== 'EADDRINUSE') throw new Error(`no place for a test browser: ${code}`);
    if (!told) { told = true; console.error('Another test run has the browser: waiting for it to finish.'); }
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** A browser others connect to: { address, close }. */
export async function serve({ software = !!process.env.PB_SOFTWARE } = {}) {
  const pipe = await place(), server = await chromium.launchServer({ args: software ? SOFTWARE : CARD });
  spawn(process.execPath, [path.join(import.meta.dirname, 'browser-guard.mjs'), process.pid, server.process().pid], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return { address: server.wsEndpoint(), close: async () => { await server.close(); pipe.close(); } };
}

/** A Playwright Browser. close() closes its pages, and the browser itself when it is this file's own. */
export async function launch(how) {
  if (process.env.PB_BROWSER) return chromium.connect(process.env.PB_BROWSER);
  const server = await serve(how), browser = await chromium.connect(server.address), leave = browser.close.bind(browser);
  const late = setTimeout(() => { console.error(`The browser was closed after ${LONGEST / 60000} minutes: a test hangs.`); server.close(); }, LONGEST).unref();
  browser.close = async () => { clearTimeout(late); await leave(); await server.close(); };
  return browser;
}

/** The process ids of test browsers nobody has any more: who started them is gone. */
export function leftovers() {
  const ids = execFileSync('powershell', ['-NoProfile', '-Command', `$all = @(Get-CimInstance Win32_Process); $ids = @($all.ProcessId)
    $all | Where-Object { $_.Name -eq 'chrome-headless-shell.exe' -and $ids -notcontains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }`], { windowsHide: true });
  return String(ids).trim().split(/\s+/).filter(Boolean).map(Number);
}

/** What was downloaded. */
export async function downloaded(download) {
  const parts = [];
  for await (const p of await download.createReadStream()) parts.push(p);
  return Buffer.concat(parts);
}
