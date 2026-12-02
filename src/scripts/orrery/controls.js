// PlanetScope: The controls panel's controls: play / pause, date, speed, Reverse, scale options, display toggles, field of view,
// Reset view and Center on.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- Controls -----
// Play / Pause button
const playBtn = document.getElementById('play');
// The button shows what a click will do: Pause (with the pause icon) while playing, Play while paused
const playLabel = playBtn.querySelector('.btn-label'), playIcon = playBtn.querySelector('.btn-icon');
const syncPlay = () => {
	playLabel.textContent = state.playing ? 'Pause' : 'Play';
	playIcon.classList.toggle('fa-pause', state.playing); playIcon.classList.toggle('fa-play', !state.playing);
	playBtn.setAttribute('aria-pressed', state.playing);
};
syncPlay();
playBtn.addEventListener('click', () => { state.playing = !state.playing; saveFlag('orrery.playing', state.playing); syncPlay(); });

// Simulated date readout, e.g. "30 Nov 2026" (UTC). Only touches the DOM when the shown day changes.
const dateOut = document.getElementById('dateOut');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let shownDay = null;
function syncDate() {
	const day = Math.floor(state.days + 0.5);    // J2000 is noon, so +0.5 makes the switch happen at midnight UTC
	if (day === shownDay) return;
	shownDay = day;
	const d = new Date(J2000 - DAY / 2 + day * DAY);
	dateOut.textContent = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

}

// Click the date to edit it: it turns into a date field showing the simulated date. Enter or leaving the field (blur)
// jumps the simulation to midnight UTC at the start of the chosen day, if it was changed, and turns it back into the
// display; Escape cancels. It doesn't jump on every change: while a year is being typed the field reports years like 2, 20, 202.
const dateForm = document.getElementById('goDate'), dateIn = document.getElementById('dateIn');
const pad = (n, w) => String(n).padStart(w, '0');
function isoDate(d) {
	const y = d.getUTCFullYear();
	if (y < 1 || y > 9999) return '';    // outside what the date field can show
	return `${pad(y, 4)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
}
let editing = false, startValue = '';
function editDate() {
	editing = true;
	dateIn.value = startValue = isoDate(new Date(J2000 - DAY / 2 + Math.floor(state.days + 0.5) * DAY));
	dateOut.hidden = true; dateIn.hidden = false;
	dateIn.focus();
}
// Leave edit mode; apply = jump to the entered date (when it's a valid, changed date)
function endEdit(apply) {
	if (!editing) return;
	editing = false;
	const m = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(dateIn.value);
	if (apply && m && dateIn.value !== startValue) {
		const t = new Date(0);
		t.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);    // setUTCFullYear, unlike Date.UTC, keeps years 0-99 as written
		t.setUTCHours(0, 0, 0, 0);
		glideTo((t.getTime() - J2000) / DAY);
	}
	const hadFocus = document.activeElement === dateIn;
	dateIn.hidden = true; dateOut.hidden = false;
	if (hadFocus) dateOut.focus({ preventScroll: true });
	shownDay = null; syncDate();
}
dateOut.addEventListener('click', editDate);
dateForm.addEventListener('submit', e => { e.preventDefault(); endEdit(true); });
dateIn.addEventListener('blur', () => endEdit(true));
dateIn.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(false); } });

// Speed slider and its readout
const speedIn = document.getElementById('speed'), speedOut = document.getElementById('speedOut');

// Human-readable speed, e.g. "1 hour/s", "6 hours/s", "1 day/s", "2.5 months/s", "1 year/s"
function fmtSpeed(d) {
	if (d < 1) { const h = Math.round(d * 24); return `${h} hour${h === 1 ? '' : 's'}/s`; }
	if (d < 60) { const n = Math.round(d); return `${n} day${n === 1 ? '' : 's'}/s`; }
	if (d < 360) return `${(d / 30.44).toFixed(d < 300 ? 1 : 0)} months/s`;
	const y = +(d / 365.25).toFixed(1);
	return `${y} year${y === 1 ? '' : 's'}/s`;
}
function syncSpeed() {

	// Slider runs on a log scale from controls.minSpeed (1 hour/s) up to controls.maxSpeed (1 year/s)
	const lo = Math.log10(CTRL.minSpeed), hi = Math.log10(CTRL.maxSpeed);
	state.speed = Math.pow(10, lo + speedIn.value / 100 * (hi - lo));
	speedOut.textContent = fmtSpeed(state.speed);
}
{
	const lo = Math.log10(CTRL.minSpeed), hi = Math.log10(CTRL.maxSpeed);
	const speed = loadNumber('orrery.speed', INITIAL.speed);    // the visitor's last speed, or initial.speed on a first visit
	speedIn.value = clamp((Math.log10(speed) - lo) / (hi - lo), 0, 1) * 100;
}
// Moving the slider remembers the speed (a shared link's speed applies to that visit only)
speedIn.addEventListener('input', () => {
	syncSpeed();
	try { localStorage.setItem('orrery.speed', state.speed); } catch (err) { /* storage unavailable */ }
});
syncSpeed();

// Labels toggle, Today (jump back to the current date) and Reset view
const labelsBtn = document.getElementById('labels');
labelsBtn.setAttribute('aria-pressed', state.labels);
labelsBtn.addEventListener('click', () => { state.labels = !state.labels; saveFlag('orrery.labels', state.labels); labelsBtn.setAttribute('aria-pressed', state.labels); });
// To scale toggle and its exaggeration slider (log scale from scale.minExaggeration to maxExaggeration; only active when on)
const scaleBtn = document.getElementById('toScale');
const exagIn = document.getElementById('exaggeration'), exagOut = document.getElementById('exaggerationOut');
const exLo = Math.log(SCALE.minExaggeration), exHi = Math.log(SCALE.maxExaggeration);
state.exaggeration = clamp(state.exaggeration, SCALE.minExaggeration, SCALE.maxExaggeration);
exagIn.value = (Math.log(state.exaggeration) - exLo) / (exHi - exLo) * 100;
function syncScale() {
	scaleBtn.setAttribute('aria-pressed', state.toScale);
	exagIn.disabled = !state.toScale;
	const x = state.exaggeration;
	exagOut.textContent = (x < 10 ? x.toFixed(1).replace(/\.0$/, '') : Math.round(x)) + '\u00d7';
	applyScale();
}
const orbitsBtn = document.getElementById('trueOrbits');
orbitsBtn.setAttribute('aria-pressed', state.trueOrbits);
orbitsBtn.addEventListener('click', () => {
	state.trueOrbits = !state.trueOrbits; saveFlag('orrery.trueOrbits', state.trueOrbits);
	orbitsBtn.setAttribute('aria-pressed', state.trueOrbits);
});
scaleBtn.addEventListener('click', () => { state.toScale = !state.toScale; saveFlag('orrery.toScale', state.toScale); syncScale(); });
// Rotations to scale: real spin rates (remembered like the others)
const rotationsBtn = document.getElementById('rotationsToScale');
rotationsBtn.setAttribute('aria-pressed', state.rotationsToScale);
rotationsBtn.addEventListener('click', () => { state.rotationsToScale = !state.rotationsToScale; saveFlag('orrery.rotationsToScale', state.rotationsToScale); rotationsBtn.setAttribute('aria-pressed', state.rotationsToScale); });
exagIn.addEventListener('input', () => {
	state.exaggeration = Math.exp(exLo + exagIn.value / 100 * (exHi - exLo));
	try { localStorage.setItem('orrery.exaggeration', state.exaggeration); } catch (err) { /* storage unavailable */ }
	syncScale();
});
syncScale();

// Stars toggle: shows or hides the background starfield (remembered like Labels)
const starsBtn = document.getElementById('stars');
starsBtn.setAttribute('aria-pressed', state.stars);
starsBtn.addEventListener('click', () => { state.stars = !state.stars; saveFlag('orrery.stars', state.stars); starsBtn.setAttribute('aria-pressed', state.stars); });
// Constellations toggle: the stick figures and names (remembered like Stars)
const constBtn = document.getElementById('constellations');
constBtn.setAttribute('aria-pressed', state.constellations);
constBtn.addEventListener('click', () => { state.constellations = !state.constellations; saveFlag('orrery.constellations', state.constellations); constBtn.setAttribute('aria-pressed', state.constellations); });
// Moons, Comets and Orbits toggles (remembered like the others)
for (const [id, key] of [['moons', 'moons'], ['comets', 'comets'], ['orbits', 'orbits']]) {
	const btn = document.getElementById(id);
	btn.setAttribute('aria-pressed', state[key]);
	btn.addEventListener('click', () => { state[key] = !state[key]; saveFlag('orrery.' + key, state[key]); btn.setAttribute('aria-pressed', state[key]); });
}

// Shading toggle (id "lighting"): sunlit, shaded planets and moons, or flat discs of solid color (remembered like the others)
const lightBtn = document.getElementById('lighting');
lightBtn.setAttribute('aria-pressed', state.lighting);
lightBtn.addEventListener('click', () => { state.lighting = !state.lighting; saveFlag('orrery.lighting', state.lighting); lightBtn.setAttribute('aria-pressed', state.lighting); });

// Field of view slider (0-90°; 0 = flat, orthographic): sets the camera distance, remembered like the other settings
const fovIn = document.getElementById('fov'), fovOut = document.getElementById('fovOut');
function syncFov() { fovIn.value = state.fov; fovOut.textContent = `${Math.round(state.fov)}°`; updateCameraDistance(); }
fovIn.addEventListener('input', () => {
	state.fov = +fovIn.value;
	try { localStorage.setItem('orrery.fieldOfView', state.fov); } catch (err) { /* storage unavailable */ }
	syncFov();
});
syncFov();
document.getElementById('today').addEventListener('click', () => glideTo(nowDays()));

// Reverse toggle: runs time backwards at the current speed (not remembered between visits; shared links carry it)
const reverseBtn = document.getElementById('reverse');
const syncReverse = () => reverseBtn.setAttribute('aria-pressed', !!state.reverse);
reverseBtn.addEventListener('click', () => { state.reverse = !state.reverse; syncReverse(); });
syncReverse();

// Back / Forward: one day per press, repeating while held (after a short pause, 12 days a second). Keyboard presses
// (Enter, Space) step once each.
const stepDays = n => glideTo(glideTarget() + n);
for (const [id, n] of [['stepBack', -1], ['stepForward', 1]]) {
	const btn = document.getElementById(id);
	let hold = 0, repeat = 0;
	const stop = () => { clearTimeout(hold); clearInterval(repeat); hold = repeat = 0; };
	btn.addEventListener('pointerdown', e => {
		if (e.button !== 0) return;
		stop(); stepDays(n);
		hold = setTimeout(() => { repeat = setInterval(() => stepDays(n), 1000 / 12); }, 400);
	});
	for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) btn.addEventListener(ev, stop);
	btn.addEventListener('click', e => { if (e.detail === 0) stepDays(n); });    // keyboard (pointer presses already stepped)
}
// Reset view glides back to the starting angle and zoom (turning the short way round) and recenters, all over
// CENTER_GLIDE seconds, as long as clicking a body takes to center on it
document.getElementById('reset').addEventListener('click', () => {
	aimView(t => {
		const turn = ((DEFAULT_VIEW.az - t.az) % TAU + TAU + Math.PI) % TAU - Math.PI;
		t.az += turn; t.el = DEFAULT_VIEW.el; t.zoom = DEFAULT_VIEW.zoom;
	}, CENTER_GLIDE);
	setCenter(START_CENTER);
});

// Center selector: the Sun (value '') or any planet
const centerSel = document.getElementById('centerOn');
for (const b of [SUN, ...PLANETS]) centerSel.add(new Option(b.label || b.name, b === SUN ? '' : b.name));
centerSel.addEventListener('change', () => setCenter(PLANETS.find(p => p.name === centerSel.value) || null));
const START_CENTER = PLANETS.find(p => p.name === INITIAL.center) || null;    // initial.center ('Sun' or unknown = the Sun)
state.center = START_CENTER; centerSel.value = START_CENTER ? START_CENTER.name : '';    // no glide on load
