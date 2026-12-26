// Beside a test browser (browser.mjs), by itself: node browser-guard.mjs <pid of who started it> <pid of the browser>.
// A browser whose test is killed closes by itself, but not a page of it that is stuck in a loop: that one would keep a
// core busy for ever. Once either process is gone, what is left of the browser is stopped.
import { execFileSync } from 'node:child_process';

const [owner, browser] = process.argv.slice(2).map(Number);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

while (alive(owner) && alive(browser)) await wait(1000);
await wait(2000);   // (time to close in the ordinary way)
execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='chrome-headless-shell.exe'" |
  Where-Object { $_.ProcessId -eq ${browser} -or $_.ParentProcessId -eq ${browser} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction Ignore }`], { windowsHide: true, stdio: 'ignore' });
