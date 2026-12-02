// PlanetScope: State (everything that changes while the page runs, with saved choices) and the camera: projection, field of view.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- State -----
// Respect the OS "reduce motion" setting by starting paused
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const nowDays = () => (Date.now() - J2000) / DAY;

// Camera settings, all from SOLAR_DATA.view (see data.js). Angles are converted to radians.
// Starting camera ("Reset view" returns here): az = rotation around the Sun, el = height above the orbital plane,
// zoom = multiplier on the fit-to-screen scale.
const VIEW = SOLAR_DATA.view;
const DEFAULT_VIEW = { az: VIEW.azimuth * DEG, el: VIEW.tilt * DEG, zoom: VIEW.zoom };

// Zoom limits (multipliers on the fit-to-screen scale) and tilt limits for dragging
// Zoom limits blend toward trueOrbits.minZoom / maxZoom with true distances: zooming out further fits the outer planets'
// far orbits, zooming in further reaches the inner planets
const zoomMin = () => lerp(VIEW.minZoom, TRUE_ORBITS.minZoom, orbitMix);
const zoomMax = () => lerp(VIEW.maxZoom, TRUE_ORBITS.maxZoom, orbitMix);
const TILT_MIN = VIEW.minTilt * DEG, TILT_MAX = VIEW.maxTilt * DEG;

// Everything that changes while the page runs. days = simulation time (days since J2000), speed = days per real second,
// hover = the body under the mouse (or null).
// Saved choices (play / pause, labels on / off) are remembered in this browser across reloads
function loadFlag(key, fallback) {
	let v = null;
	try { v = localStorage.getItem(key); } catch (err) { /* storage unavailable */ }
	return v === '1' ? true : v === '0' ? false : fallback;
}
function loadNumber(key, fallback) {
	let v = NaN;
	try { v = parseFloat(localStorage.getItem(key)); } catch (err) { /* storage unavailable */ }
	return Number.isFinite(v) ? v : fallback;
}
function saveFlag(key, on) {
	try { localStorage.setItem(key, on ? '1' : '0'); } catch (err) { /* storage unavailable */ }
}

// Starting values come from SOLAR_DATA.initial (data.js), unless this browser saved a different choice
const INITIAL = SOLAR_DATA.initial;
const state = { days: nowDays(), spinDays: 0, moonDays: nowDays(), coronaDays: 0,
	playing: loadFlag('orrery.playing', INITIAL.playing && !reduced), speed: INITIAL.speed,
	labels: loadFlag('orrery.labels', INITIAL.labels), stars: loadFlag('orrery.stars', INITIAL.stars), constellations: loadFlag('orrery.constellations', INITIAL.constellations),
	lighting: loadFlag('orrery.lighting', INITIAL.lighting !== false),
	moons: loadFlag('orrery.moons', INITIAL.moons !== false), comets: loadFlag('orrery.comets', INITIAL.comets !== false),
	orbits: loadFlag('orrery.orbits', INITIAL.orbits !== false),
	fov: clamp(loadNumber('orrery.fieldOfView', INITIAL.fieldOfView ?? 45), 0, 90),
	toScale: loadFlag('orrery.toScale', INITIAL.planetsToScale), trueOrbits: loadFlag('orrery.trueOrbits', INITIAL.trueOrbits),
	rotationsToScale: loadFlag('orrery.rotationsToScale', INITIAL.rotationsToScale),
	exaggeration: loadNumber('orrery.exaggeration', INITIAL.exaggeration),
	az: DEFAULT_VIEW.az, el: DEFAULT_VIEW.el, zoom: DEFAULT_VIEW.zoom, hover: null, center: null };

// Orbit layout and body size blends (see applyScale): start at the saved settings without gliding.
// linMix / linSize run linearly from 0 to 1; orbitMix / sizeMix are the eased values used for drawing.
let linMix = state.trueOrbits ? 1 : 0, orbitMix = linMix, sizeF = 1;
let linSize = state.toScale ? 1 : 0, sizeMix = linSize;

// ----- Camera and projection -----
// W/H = canvas size in CSS pixels, dpr = device pixel ratio (capped at render.maxPixelRatio for speed),
// scale = scene units -> pixels, (cx, cy) = screen position of the view center
let W = 0, H = 0, dpr = 1, scale = 1, cx = 0, cy = 0;

// World point drawn at the middle of the screen: the Sun (origin) or the body picked in the Center selector.
// When the choice changes, the view glides from the old center (centerFrom) to the new body over CENTER_GLIDE seconds.
const CENTER_GLIDE = 0.8;
let O = [0, 0, 0], centerFrom = null, centerT0 = 0;

// Height of the site header in CSS pixels; the scene's center is raised by half of it
let headerH = 0;

// Camera distance from the field of view: the whole (stylized) system, FOV_EXTENT across from the center, spans the
// field of view at the normal zoom. Stored as its inverse, invD, so a 0° field of view (camera infinitely far away) is
// just invD = 0, a flat orthographic view. With true distances the outer orbits reach much farther out (Pluto ~3x), so
// the camera backs off by as much (see applyScale), keeping the far orbits in front of it.
const FOV_EXTENT = PLUTO.Rs + VIEW.fitPadding, FAR_RATIO = Math.max(1, PLUTO.Rt / PLUTO.Rs);
let invD = 0;
function updateCameraDistance() {
	const fov = clamp(state.fov, 0, 90) * DEG;
	invD = Math.tan(fov / 2) / FOV_EXTENT / lerp(1, FAR_RATIO, orbitMix);
}

// Match the canvas's backing store to its displayed size so drawing stays sharp on high-DPI screens
function resize() {
	dpr = Math.min(window.devicePixelRatio || 1, RENDER.maxPixelRatio);
	W = canvas.clientWidth; H = canvas.clientHeight;
	const header = document.querySelector('.site-header');
	headerH = header ? header.offsetHeight : 0;
	canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
resize();

// Cached sin/cos of the camera angles, plus the camera's right (RW), up (UW) and toward-viewer (TW) unit vectors in world space
let ca, sa, ce, se, RW, UW, TW;

// Recompute the camera basis and the scale that fits Pluto's orbit on screen, then apply the zoom.
// The fit uses the default camera height, not the current one, so tilting the view doesn't change the scale (only zoom does).
function camera() {
	ca = Math.cos(state.az); sa = Math.sin(state.az); ce = Math.cos(state.el); se = Math.sin(state.el);
	RW = [ca, -sa, 0]; UW = [sa * se, ca * se, ce]; TW = [-sa * ce, -ca * ce, se];
	const extent = PLUTO.Rs + VIEW.fitPadding;    // the stylized system's size, so the orbit layout doesn't change the zoom
	const reserve = Math.min(VIEW.barReserve, H * VIEW.barReserveFraction);    // height left out of the fit (view.barReserve); less on short screens (phones held sideways)
	const fit = Math.min(W / (2 * extent + VIEW.fitMarginX), (H - reserve) / (2 * extent * Math.abs(Math.sin(DEFAULT_VIEW.el)) + VIEW.fitMarginY));
	scale = Math.max(VIEW.minScale, fit) * state.zoom;
	cx = W / 2; cy = H / 2 - headerH / 2;    // centered in the whole window, header included
}

// Project a world point to the screen with simple perspective.
// Returns screen x/y, k (pixels per scene unit at that depth) and depth (larger = farther away, used to sort drawing order).
function proj(x, y, z) {
	x -= O[0]; y -= O[1]; z -= O[2];
	const x1 = x * ca - y * sa, y1 = x * sa + y * ca;
	const depth = y1 * ce - z * se;    // relative to the view center: larger = farther away
	const up = y1 * se + z * ce;
	// Perspective: farther = smaller, by camera distance / its distance from the camera (1 at the view center). Points that
	// come right up to the camera (very wide fields of view) are held at 20x so nothing blows up or flips behind it.
	const k = scale / Math.max(1 + depth * invD, 0.05);
	return { x: cx + x1 * k, y: cy - up * k, k, depth };
}

// Where a planet is on its orbit at a date: its eccentric anomaly (also sets p.el for that date)
const anomalyAt = (p, days) => eccentricAnomaly(orbitElements(p, days).M, p.el.e);
