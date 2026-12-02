// PlanetScope smoke tests: load the app in headless Chrome (served from src/ by a tiny local server) and check that the
// things most likely to break still work. Run with:  npm test   (or node --test, from the project folder)
// Chrome is found automatically; set CHROME_PATH if it isn't.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './lib/server.mjs';
import { launch } from './lib/browser.mjs';

let server, page;
before(async () => { server = await startServer(); page = await launch(); });
after(async () => { await page?.close(); server?.close(); });

// A fresh page: nothing saved (paused, so the date holds still), optionally opened from a shared-link fragment
async function fresh(hash = '') {
	await page.goto(server.url);
	await page.eval("localStorage.clear(); localStorage.setItem('orrery.playing', '0'); 1");
	await page.goto(server.url + 'index.html' + hash);
	await page.waitFor('typeof frame === "function" && SOLAR_DATA.planets.every(p => Number.isFinite(p.sx))');
	page.exceptions.length = 0;
}
// Where a body is on screen (page coordinates)
const onScreen = body => page.eval(`(() => { const b = ${body}, r = document.getElementById('sky').getBoundingClientRect(); return [r.left + b.sx, r.top + b.sy]; })()`);
const planet = name => `SOLAR_DATA.planets.find(p => p.name === '${name}')`;
const dayNumber = () => page.eval('Math.floor(state.days + 0.5)');
const DEG = 180 / Math.PI;

test('loads without errors and keeps animating', async () => {
	await fresh();
	const t0 = await page.eval('last');
	await page.waitFor(`last > ${t0} + 200`);    // the animation loop keeps running (not just one frame)
	const drawn = await page.eval(`(() => { const c = document.getElementById('sky'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; })()`);
	assert.ok(drawn > 100000, `canvas has ${drawn} drawn pixels`);
	assert.deepEqual(page.exceptions, []);
});

test('Mars is at opposition on 16 Jan 2025', async () => {
	await fresh('#date=2025-01-16');
	const diff = await page.eval(`(() => { const lon = p => Math.atan2(p.y, p.x); const d = lon(${planet('Mars')}) - lon(${planet('Earth')}); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); })()`);
	assert.ok(diff * DEG < 1, `Mars and Earth are ${(diff * DEG).toFixed(2)}° apart in longitude`);
});

test('the seasons follow the real spin axes', async () => {
	const sunLatitude = name => page.eval(`(() => { const p = ${planet(name)}, r = Math.hypot(p.x, p.y, p.z), N = p.frame.n; return Math.asin(-(p.x * N[0] + p.y * N[1] + p.z * N[2]) / r); })()`);
	await fresh('#date=2025-06-21');
	assert.ok(Math.abs(await sunLatitude('Earth') * DEG - 23.44) < 0.3, 'Sun over the Tropic of Cancer at the June solstice');
	await fresh('#date=2017-05-24');
	assert.ok(Math.abs(await sunLatitude('Saturn') * DEG - 26.7) < 0.5, "Sun over Saturn's north at its 2017 solstice (rings lit from the north)");
});

test('the Moon is full on 14 Mar 2025 (a total lunar eclipse)', async () => {
	await fresh('#date=2025-03-14');    // midnight UTC, 7 hours before full
	const elongation = await page.eval(`(() => { const E = ${planet('Earth')}, m = moonAt(MOONS.find(x => x.name === 'Moon')).P; const lon = (x, y) => Math.atan2(y, x); const d = lon(m[0] - E.x, m[1] - E.y) - lon(-E.x, -E.y); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); })()`);
	assert.ok(elongation * DEG > 172, `Moon is ${(elongation * DEG).toFixed(1)}° from the Sun`);
});

test('the controls panel opens on hover and stays open over the Controls button', async () => {
	await fresh();
	const [x, y] = await page.eval(`(() => { const r = document.getElementById('showHud').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
	await page.mouse('mouseMoved', x, 200);
	await page.mouse('mouseMoved', x, y);
	await page.waitFor("document.getElementById('panel').classList.contains('open')");
	await page.eval(`window.__changes = 0; new MutationObserver(() => __changes++).observe(document.getElementById('panel'), { attributes: true, attributeFilter: ['class'] }); 1`);
	await new Promise(r => setTimeout(r, 1500));
	assert.equal(await page.eval('__changes'), 0, 'the panel did not close and reopen while the mouse rested there');
	await page.mouse('mouseMoved', x, 60);
	await page.waitFor("!document.getElementById('panel').classList.contains('open')");
});

test('the date arrows step one day, and typing a date glides there', async () => {
	await fresh();
	await page.eval("document.getElementById('showHud').click(); 1");
	const d0 = await dayNumber();
	await page.eval("document.getElementById('stepBack').click(); 1");
	await page.waitFor('!timeGlide');
	assert.equal(await dayNumber(), d0 - 1);
	await page.eval("document.getElementById('stepForward').click(); document.getElementById('stepForward').click(); 1");
	await page.waitFor('!timeGlide');
	assert.equal(await dayNumber(), d0 + 1);
	await page.eval("document.getElementById('dateOut').click(); { const i = document.getElementById('dateIn'); i.value = '2025-01-01'; i.form.requestSubmit(); } 1");
	await page.waitFor("!timeGlide && document.getElementById('dateOut').textContent === '1 Jan 2025'");
});

test('keyboard: arrows turn the view, I shows the centered body, Escape closes it', async () => {
	await fresh();
	const az0 = await page.eval('state.az');
	await page.key('ArrowRight', { keyCode: 39 });
	await page.waitFor(`!viewTarget && state.az > ${az0}`);
	await page.key('i', { code: 'KeyI', keyCode: 73 });
	await page.waitFor("!document.getElementById('info').hidden && document.getElementById('infoName').textContent === 'Sun'");
	await page.key('Escape', { keyCode: 27 });
	await page.waitFor("document.getElementById('info').hidden");
});

test('clicking a body centers on it, and clicking it again opens its information card', async () => {
	await fresh();
	const [sx, sy] = await onScreen(planet('Saturn'));
	await page.click(sx, sy);
	await page.waitFor("document.getElementById('centerOn').value === 'Saturn'");
	assert.equal(await page.eval("document.getElementById('info').hidden"), true);
	await page.waitFor(`(() => { const s = ${planet('Saturn')}, r = document.getElementById('sky').getBoundingClientRect(); return Math.abs(s.sx - r.width / 2) < 2; })()`);
	const [cx, cy] = await onScreen(planet('Saturn'));
	await page.click(cx, cy);    // Saturn is now the center: clicking it again opens its card
	await page.waitFor("!document.getElementById('info').hidden && document.getElementById('infoName').textContent === 'Saturn'");
	await page.eval("{ const s = document.getElementById('centerOn'); s.value = 'Jupiter'; s.dispatchEvent(new Event('change')); } state.zoom = 8; 1");
	await page.waitFor(`(() => { const j = ${planet('Jupiter')}, r = document.getElementById('sky').getBoundingClientRect(); return Math.abs(j.sx - r.width / 2) < 2; })()`);
	await page.eval('new Promise(r => setTimeout(r, 500))');
	const [ix, iy] = await onScreen("MOONS.find(m => m.name === 'Io')");
	await page.click(ix, iy);    // a moon of the centered planet: its card
	await page.waitFor("document.getElementById('infoName').textContent === 'Io' && document.getElementById('infoType').textContent === 'Moon of Jupiter'");
	assert.equal(await page.eval("document.getElementById('centerOn').value"), 'Jupiter');    // a moon centers on its planet
	await page.key('Escape', { keyCode: 27 });
	await page.waitFor("document.getElementById('info').hidden");
	const [jx, jy] = await onScreen(planet('Jupiter'));
	await page.click(jx, jy);    // a single click on the body already centered opens its card
	await page.waitFor("!document.getElementById('info').hidden && document.getElementById('infoName').textContent === 'Jupiter'");
});

test('a shared link restores the view without changing saved settings', async () => {
	await fresh('#date=2025-01-13&center=Saturn&az=22&tilt=11&zoom=4&fov=60&speed=7&play=0&show=labels,constellations,moons,orbits,shading&scale=orbits');
	const view = await page.eval(`({ date: document.getElementById('dateOut').textContent, center: document.getElementById('centerOn').value,
		fov: document.getElementById('fovOut').textContent, stars: state.stars, constellations: state.constellations, comets: state.comets, trueOrbits: state.trueOrbits,
		saved: Object.keys(localStorage).filter(k => k.startsWith('orrery.') && k !== 'orrery.playing') })`);
	assert.deepEqual(view, { date: '13 Jan 2025', center: 'Saturn', fov: '60°', stars: false, constellations: true, comets: false, trueOrbits: true, saved: [] });
	// The Share button makes a link that reproduces the view
	await page.eval("document.getElementById('shareView').click(); 1");
	const link = await page.waitFor("navigator.clipboard.readText().then(t => t.includes('#date=') && t)");
	assert.match(link, /date=2025-01-13/); assert.match(link, /center=Saturn/); assert.match(link, /scale=orbits/);
});

test('works offline after the first visit', async () => {
	await fresh();
	await page.waitFor('navigator.serviceWorker.getRegistration().then(r => !!(r && r.active))', 10000);
	const listed = await page.eval("fetch('sw.js').then(r => r.text()).then(t => (t.match(/const APP_FILES = \\[([\\s\\S]*?)\\]/)[1].match(/'[^']*'/g) || []).length)");
	await page.waitFor(`caches.keys().then(k => Promise.all(k.map(n => caches.open(n).then(c => c.keys())))).then(a => a.flat().length >= ${listed})`, 10000);
	await page.offline(true);
	try {
		await page.goto(server.url + 'index.html');
		await page.waitFor('!navigator.onLine && !!navigator.serviceWorker.controller && SOLAR_DATA.planets.every(p => Number.isFinite(p.sx))');
		assert.ok(await page.eval("document.fonts.check('900 14px \"Font Awesome 6 Free\"')"), 'icon font loads offline');
	} finally { await page.offline(false); }
});
