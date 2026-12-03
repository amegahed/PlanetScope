// PlanetScope: Shareable links: the Share button and restoring a view from the link's #fragment.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- Shareable links -----
// The Share button (header) makes a link to the current view: the date, centered body, camera angle and zoom, field of
// view, speed and play state, and the display and scale options, in the address's #fragment, e.g.
//   #date=2025-01-13&center=Saturn&az=60&tilt=20&zoom=2&fov=45&speed=7&play=0&show=labels,stars,moons,orbits,shading&scale=
// On phones it opens the share sheet; elsewhere it copies the link. Opening a link restores that view on top of the
// visitor's saved settings, without saving it over them. Anything missing from a link keeps its usual value.
const SHOW = { labels: 'labels', stars: 'stars', constellations: 'constellations', moons: 'moons', comets: 'comets', orbits: 'orbits', shading: 'lighting' };
const SHOW_BTN = { labels: labelsBtn, stars: starsBtn, constellations: constBtn, moons: document.getElementById('moons'),
	comets: document.getElementById('comets'), orbits: document.getElementById('orbits'), shading: lightBtn };
const round = (v, digits) => +v.toFixed(digits);
function viewLink() {
	const day = Math.floor(state.days + 0.5), d = new Date(J2000 - DAY / 2 + day * DAY);
	const p = new URLSearchParams();
	p.set('date', isoDate(d) || d.toISOString().slice(0, 10));
	p.set('center', state.center ? state.center.name : 'Sun');
	p.set('az', round(((state.az / DEG) % 360 + 360) % 360, 1));
	p.set('tilt', round(state.el / DEG, 1));
	p.set('zoom', round(state.zoom, 3));
	p.set('fov', round(state.fov, 1));
	p.set('speed', round(state.speed, 3));
	p.set('play', state.playing ? 1 : 0);
	if (state.reverse) p.set('reverse', 1);
	p.set('show', Object.keys(SHOW).filter(k => state[SHOW[k]]).join(','));
	p.set('scale', [state.trueOrbits && 'orbits', state.rotationsToScale && 'rotations', state.toScale && 'planets'].filter(Boolean).join(','));
	if (state.toScale) p.set('exaggeration', round(state.exaggeration, 2));
	return location.href.split('#')[0] + '#' + p.toString().replace(/%2C/g, ',');
}
function applyLink(hash) {
	const p = new URLSearchParams(hash.replace(/^#/, ''));
	if (![...p.keys()].length) return;
	const num = (k, lo, hi) => { const v = parseFloat(p.get(k)); return Number.isFinite(v) ? clamp(v, lo, hi) : null; };
	const m = /^(-?\d{1,6})-(\d{2})-(\d{2})$/.exec(p.get('date') || '');
	if (m) {
		const t = new Date(0);
		t.setUTCFullYear(+m[1], +m[2] - 1, +m[3]); t.setUTCHours(0, 0, 0, 0);
		if (Number.isFinite(t.getTime())) { timeGlide = null; state.days = state.moonDays = (t.getTime() - J2000) / DAY; shownDay = null; }
	}
	if (p.has('center')) {
		const body = PLANETS.find(b => b.name.toLowerCase() === p.get('center').toLowerCase()) || null;
		state.center = body; centerSel.value = body ? body.name : '';
	}
	const az = num('az', -1e6, 1e6), tilt = num('tilt', VIEW.minTilt, VIEW.maxTilt), zoom = num('zoom', TRUE_ORBITS.minZoom, TRUE_ORBITS.maxZoom);
	if (az !== null) state.az = az * DEG;
	if (tilt !== null) state.el = tilt * DEG;
	if (zoom !== null) state.zoom = zoom;
	const fov = num('fov', 0, 90);
	if (fov !== null) { state.fov = fov; syncFov(); }
	const speed = num('speed', CTRL.minSpeed, CTRL.maxSpeed);
	if (speed !== null) {
		const lo = Math.log10(CTRL.minSpeed), hi = Math.log10(CTRL.maxSpeed);
		speedIn.value = (Math.log10(speed) - lo) / (hi - lo) * 100; syncSpeed();
	}
	if (p.has('play')) { state.playing = p.get('play') === '1'; syncPlay(); }
	state.reverse = p.get('reverse') === '1'; syncReverse();
	if (p.has('show')) {
		const on = new Set(p.get('show').split(',').map(s => s.trim().toLowerCase()));
		for (const k of Object.keys(SHOW)) { state[SHOW[k]] = on.has(k); SHOW_BTN[k].setAttribute('aria-pressed', state[SHOW[k]]); }
	}
	if (p.has('scale')) {
		const on = new Set(p.get('scale').split(',').map(s => s.trim().toLowerCase()));
		state.trueOrbits = on.has('orbits'); state.toScale = on.has('planets'); state.rotationsToScale = on.has('rotations');
		rotationsBtn.setAttribute('aria-pressed', state.rotationsToScale);
		linMix = orbitMix = state.trueOrbits ? 1 : 0; linSize = sizeMix = state.toScale ? 1 : 0;    // no glide on load
		orbitsBtn.setAttribute('aria-pressed', state.trueOrbits);
	}
	const ex = num('exaggeration', SCALE.minExaggeration, SCALE.maxExaggeration);
	if (ex !== null) { state.exaggeration = ex; exagIn.value = (Math.log(ex) - exLo) / (exHi - exLo) * 100; }
	syncScale(); updateCameraDistance();
}
applyLink(location.hash);
window.addEventListener('hashchange', () => applyLink(location.hash));

const toast = document.getElementById('toast');
let toastTimer = 0;
function showToast(text) {
	toast.textContent = text; toast.hidden = false; toast.classList.remove('leaving');
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => { toast.classList.add('leaving'); toastTimer = setTimeout(() => { toast.hidden = true; }, 300); }, 1800);
}
// (The Share and Reset buttons are in PlanetScope's header; a page that embeds the orrery without them just skips them.)
document.getElementById('shareView')?.addEventListener('click', async () => {
	const url = viewLink();
	// The share sheet only for a web address: Chrome kills the tab (RESULT_CODE_KILLED_BAD_MESSAGE) when asked to share a
	// file:// link, as when the page is opened from disk with a phone emulated
	const web = /^https?:$/.test(location.protocol);
	if (web && navigator.share && window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
		try { await navigator.share({ title: document.title, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
	}
	try { await navigator.clipboard.writeText(url); showToast('Link to this view copied'); }
	catch (err) { window.prompt('Copy this link to share the view:', url); }
});

// Reset button (header): returns the view to its first-visit defaults (SOLAR_DATA.initial) and forgets the saved choices
// for it: the camera, center and field of view, the scale and display options and the theme. The time is left alone: the
// date, speed, play / pause and Reverse, and their saved settings (TIME_KEYS). It works in place, without reloading the
// page, so the browser stays in full screen (a reload would leave it, and only a click can enter it again). The view glides
// back: the camera, center and field of view together over CENTER_GLIDE seconds (as Reset view does, and as long as
// clicking a body takes to center on it), the scale options with their usual transitions. The display options and theme switch at once.
const FOV_GLIDE = CENTER_GLIDE, TIME_KEYS = ['orrery.speed', 'orrery.playing'];
let fovGlide = 0;
function glideFov(to) {
	cancelAnimationFrame(fovGlide);
	if (reduced) { state.fov = to; syncFov(); return; }
	const from = state.fov, t0 = performance.now();
	const step = now => {
		const u = clamp((now - t0) / (FOV_GLIDE * 1000), 0, 1);
		state.fov = from + (to - from) * u * u * (3 - 2 * u); syncFov();
		if (u < 1) fovGlide = requestAnimationFrame(step);
	};
	fovGlide = requestAnimationFrame(step);
}
document.getElementById('resetAll')?.addEventListener('click', () => {
	try {
		for (const key of Object.keys(localStorage)) if (key.startsWith('orrery.') && !TIME_KEYS.includes(key)) localStorage.removeItem(key);
	} catch (err) { /* storage unavailable: nothing saved to clear */ }
	history.replaceState(null, '', location.pathname + location.search);    // drop any shared link from the address
	const I = INITIAL;

	// Display options: at once
	const on = { labels: I.labels, stars: I.stars, constellations: I.constellations, moons: I.moons !== false,
		comets: I.comets !== false, orbits: I.orbits !== false, shading: I.lighting !== false };
	for (const k of Object.keys(SHOW)) { state[SHOW[k]] = !!on[k]; SHOW_BTN[k].setAttribute('aria-pressed', state[SHOW[k]]); }

	// Scale options: the orbit and size transitions run from where they are (stepOrbitMix / stepSizeMix)
	state.trueOrbits = !!I.trueOrbits; state.toScale = !!I.planetsToScale; state.rotationsToScale = !!I.rotationsToScale;
	orbitsBtn.setAttribute('aria-pressed', state.trueOrbits); rotationsBtn.setAttribute('aria-pressed', state.rotationsToScale);
	state.exaggeration = I.exaggeration; exagIn.value = (Math.log(I.exaggeration) - exLo) / (exHi - exLo) * 100;
	syncScale();

	// The view glides back: camera angle, zoom and center (as Reset view) and field of view
	document.getElementById('reset').click();
	glideFov(I.fieldOfView ?? 45);
	hideInfo();
	document.dispatchEvent(new Event('orrery-reset'));    // theme.js returns to the default theme
});
