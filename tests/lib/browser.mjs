// A small driver for headless Chrome over the DevTools protocol (no dependencies): launch it, open a page, run code in
// the page, and send real mouse and keyboard input. Chrome is found automatically, or set CHROME_PATH.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
	process.env.CHROME_PATH,
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	'/Applications/Chromium.app/Contents/MacOS/Chromium',
	'/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
	'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch({ width = 1300, height = 800, mobile = false } = {}) {
	const exe = CANDIDATES.find(p => existsSync(p));
	if (!exe) throw new Error('Chrome not found: set CHROME_PATH to its executable');
	const profile = mkdtempSync(join(tmpdir(), 'planetscope-test-'));
	const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
		'--no-default-browser-check', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });

	// Chrome writes the port it picked into the profile
	let port = null;
	for (let i = 0; i < 100 && !port; i++) {
		try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { await sleep(100); }
	}
	if (!port) { proc.kill(); throw new Error('Chrome did not start'); }
	let target = null;
	for (let i = 0; i < 50 && !target; i++) {
		try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { /* not ready */ }
		if (!target) await sleep(100);
	}
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

	let id = 0;
	const pending = new Map(), exceptions = [];
	ws.onmessage = e => {
		const m = JSON.parse(e.data);
		if (m.method === 'Runtime.exceptionThrown') {
			const d = m.params.exceptionDetails;
			exceptions.push(d.exception?.description?.split('\n')[0] || d.text);
		}
		if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
	};
	const send = (method, params = {}) => new Promise((resolve, reject) => {
		const i = ++id;
		pending.set(i, m => m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result));
		ws.send(JSON.stringify({ id: i, method, params }));
	});
	await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
	await send('Emulation.setFocusEmulationEnabled', { enabled: true });
	if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
	await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
	await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});

	const page = {
		exceptions,
		send,
		// Run an expression (or an async function body's value) in the page and return its value
		async eval(expression) {
			const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
			if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
			return r.result.value;
		},
		async goto(url) {
			const loaded = new Promise(resolve => {
				const prev = ws.onmessage;
				ws.onmessage = e => { prev(e); if (JSON.parse(e.data).method === 'Page.loadEventFired') { ws.onmessage = prev; resolve(); } };
			});
			await send('Page.navigate', { url });
			await loaded;
		},
		// Wait until an expression is truthy in the page (polling), or fail after timeout ms
		async waitFor(expression, timeout = 5000) {
			const t0 = Date.now();
			for (;;) {
				const v = await page.eval(expression).catch(() => false);
				if (v) return v;
				if (Date.now() - t0 > timeout) throw new Error(`timed out waiting for: ${expression}`);
				await sleep(50);
			}
		},
		async mouse(type, x, y, buttons = 0) {
			await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
		},
		async click(x, y) { await page.mouse('mouseMoved', x, y); await page.mouse('mousePressed', x, y, 1); await page.mouse('mouseReleased', x, y); },
		async key(key, { code = key, keyCode = 0, text } = {}) {
			for (const type of ['keyDown', 'keyUp']) {
				await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, text: type === 'keyDown' ? (text ?? (key.length === 1 ? key : undefined)) : undefined });
			}
		},
		async offline(on) { await send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); },
		async close() { try { ws.close(); } catch { /* closed */ } proc.kill(); await sleep(200); rmSync(profile, { recursive: true, force: true }); },
	};
	return page;
}
