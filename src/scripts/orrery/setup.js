// PlanetScope: Setup: the canvas, shared constants, the planets' elliptical (Kepler) orbits, the asteroid belt and the real star sky.
// Loaded first: the shared helpers (clamp, lerp, skyDir ...) live here or in the files after it.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// ----- Setup and constants -----
const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');

// The scene's box; its background is the page's background color, and its CSS supplies the label colors
const stage = canvas.closest('.orrery');

// Label text colors, read from the site's CSS each frame so they follow the light / dark theme:
// planets are primary (blue) and turn secondary (orange) when hovered; the Sun's label is always secondary
// Settings in SOLAR_DATA.labels (see data.js)
const LABEL = SOLAR_DATA.labels;
const labelColors = { normal: LABEL.color, hover: LABEL.hoverColor };

// Label font size (CSS pixels) and family, read each frame from the controls panel's buttons so the two always match
// (the site's body font, --font-body)
const sizeRef = document.getElementById('play');
let labelSize = LABEL.size, labelFamily = LABEL.family;

// Title at the top, from SOLAR_DATA.title
const titleEl = document.getElementById('orreryTitle');
if (titleEl) titleEl.textContent = SOLAR_DATA.title || '';
const TAU = Math.PI * 2, DEG = Math.PI / 180;

// Reference epoch for the orbital elements (noon UTC, 1 Jan 2000); simulation time is counted in days since then
const J2000 = Date.UTC(2000, 0, 1, 12);
const DAY = 86400000;

// ----- Orbits -----
const { planets: PLANETS, orbitRadius: ORBIT_R, shading: SHADE } = SOLAR_DATA;

// Look and behavior settings (see data.js)
const { stars: STAR, moons: MOON_CFG, orbits: ORB, highlight: HL, lighting: LIGHT, earth: EARTH_FX, surfaces: SURF,
	ringLighting: RING_LIGHT, render: RENDER, controls: CTRL } = SOLAR_DATA;

// Each planet's semi-major axis (AU) at J2000, from its orbital elements (data.js)
PLANETS.forEach(p => { p.a = p.elements[0]; });

// Scene units per AU when orbits are to scale: the anchor planet's orbit (trueOrbits.anchor) stays the same size on screen
const TRUE_ORBITS = SOLAR_DATA.trueOrbits;
const PLUTO = PLANETS[PLANETS.length - 1];
const ANCHOR = PLANETS.find(p => p.name === TRUE_ORBITS.anchor) || PLUTO, AU_TRUE = ORBIT_R[ANCHOR.name] / ANCHOR.a;

// Give each planet its stylized orbit size
PLANETS.forEach(p => {
	p.r0 = p.r;    // r0 = stylized radius (r changes with the To scale options)
	// Rs = stylized semi-major axis, Rt = true one (linear in AU); R blends between them (see applyScale)
	p.Rs = p.R = ORBIT_R[p.name]; p.Rt = p.a * AU_TRUE;
});

// ----- Elliptical orbits (Kepler) -----
// Each planet's orbital elements for a date (days since J2000): the J2000 values plus their rates per century (data.js).
// Sets p.el = { e, M (mean anomaly), rotation from the orbit's own plane into the scene's ecliptic frame, a (AU) }.
function orbitElements(p, days) {
	const T = days / 36525, E0 = p.elements, R = p.rates;
	const at = i => E0[i] + R[i] * T;
	const a = at(0), e = at(1), I = at(2) * DEG, L = at(3) * DEG, peri = at(4) * DEG, node = at(5) * DEG;
	const w = peri - node;    // argument of perihelion
	const cO = Math.cos(node), sO = Math.sin(node), cw = Math.cos(w), sw = Math.sin(w), cI = Math.cos(I), sI = Math.sin(I);
	let M = (L - peri) % TAU;
	if (M > Math.PI) M -= TAU; else if (M < -Math.PI) M += TAU;
	p.el = { a, e, M, b: Math.sqrt(1 - e * e),
		m: [cO * cw - sO * sw * cI, -cO * sw - sO * cw * cI, sO * cw + cO * sw * cI, -sO * sw + cO * cw * cI, sw * sI, cw * sI] };
	return p.el;
}

// Kepler's equation M = E - e sin E, solved for the eccentric anomaly E (Newton's method)
function eccentricAnomaly(M, e) {
	let E = M + e * Math.sin(M);
	for (let i = 0; i < 20; i++) {
		const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
		E -= dE;
		if (Math.abs(dE) < 1e-10) break;
	}
	return E;
}

// Position on the planet's ellipse (p.el) at eccentric anomaly E, with the Sun at a focus: [x, y, z] in scene units,
// scaled so the semi-major axis is size (the stylized or true orbit size; the shape and tilt are always the real ones).
function orbitPos(p, E, size = p.R) {
	const el = p.el, m = el.m;
	const xp = size * (Math.cos(E) - el.e), yp = size * el.b * Math.sin(E);
	return [m[0] * xp + m[1] * yp, m[2] * xp + m[3] * yp, m[4] * xp + m[5] * yp];
}

// Asteroid belt particles
// Seeded random number generator, so the belt and starfield look the same on every load
const rand = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

// Belt settings from SOLAR_DATA.belt (see data.js). Each rock gets a distance between minAU and maxAU, which sets its orbital speed
// (Kepler's third law: P ∝ a^1.5) and, scaled linearly between Mars's and Jupiter's stylized orbits, where it's drawn;
// plus a small vertical scatter, size and opacity
const BELT_CFG = SOLAR_DATA.belt;
let BELT_COLOR = BELT_CFG.color.join(',');    // follows the theme (see readSceneColors)
// Real distance (AU) -> stylized scene distance, interpolating linearly between the planets' real distances and their
// orbitRadius values (from the Sun at 0 out to Pluto; beyond Pluto it continues at the Neptune-Pluto rate).
// Exact at every planet's orbit; used for the asteroid belt.
const auToScene = (() => {
	const pts = [[0, 0], ...SOLAR_DATA.planets.map(p => [p.a, SOLAR_DATA.orbitRadius[p.name]])].sort((u, v) => u[0] - v[0]);
	return au => {
		let i = 1;
		while (i < pts.length - 1 && au > pts[i][0]) i++;
		const [a0, r0] = pts[i - 1], [a1, r1] = pts[i];
		return r0 + (au - a0) / (a1 - a0) * (r1 - r0);
	};
})();

// A smooth version for long paths like the comet's: the planets' stylized spacing isn't a smooth pattern, so any mapping
// forced exactly through every orbit speeds up and slows down between them, and a long path picks that up as lumps.
// Instead this is one smooth curve, scene = A * ln(1 + (au / B)^p), with A, B and p fitted to the planets when the page
// loads (least relative error). It stays within about 10-15% of every orbit.
const auToSceneSmooth = (() => {
	const pts = SOLAR_DATA.planets.map(p => [p.a, SOLAR_DATA.orbitRadius[p.name]]);
	let best = { err: Infinity, A: 1, B: 1, p: 1 };
	const tryFit = (B, p) => {
		if (B <= 0 || p <= 0) return;
		const f = pts.map(([au]) => Math.log(1 + (au / B) ** p));
		let num = 0, den = 0;
		pts.forEach(([, r], k) => { num += f[k] / r; den += f[k] * f[k] / (r * r); });
		const A = num / den;    // best A for this B and p (least squares on relative error)
		const err = Math.max(...pts.map(([, r], k) => Math.abs(A * f[k] - r) / r));
		if (err < best.err) best = { err, A, B, p };
	};

	// Coarse search, then a fine one around the best coarse result
	for (let B = 0.05; B <= 3; B += 0.05) for (let p = 0.5; p <= 4; p += 0.1) tryFit(B, p);
	const { B: B0, p: p0 } = best;
	for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) tryFit(B0 + i * 0.005, p0 + j * 0.01);
	return au => best.A * Math.log(1 + (au / best.B) ** best.p);
})();
const BELT = Array.from({ length: BELT_CFG.count }, () => {
	const c = BELT_CFG, a = c.minAU + rand() * (c.maxAU - c.minAU);
	return { Rs: auToScene(a), Rt: a * AU_TRUE, R: auToScene(a), L0: rand() * 360, P: 365.256 * Math.pow(a, 1.5), z: (rand() - 0.5) * c.thickness,
		s: c.minSize + rand() * (c.maxSize - c.minSize), o: c.minOpacity + rand() * (c.maxOpacity - c.minOpacity) };
});

// Background stars (SOLAR_DATA.stars) in screen-fraction coordinates; a few are larger. ph/tw set each star's twinkle phase and rate.
const lerp = (a, b, t) => a + (b - a) * t;
// Star color and brightness follow the theme (see readSceneColors); data.js has the dark-theme defaults
let STAR_COLOR = STAR.color.join(','), starAlpha = 1, starTint = 0, starSize = 1, starRGB = STAR.color;
let constColor = STAR.constellations.lineColor, constLabelColor = STAR.constellations.labelColor;

// Real sky (STAR_CATALOG, stars.js): equatorial right ascension / declination -> unit direction in the scene's frame,
// whose x-y plane is the ecliptic (the planets' orbital plane) with x toward the vernal equinox and z toward the north
// ecliptic pole. That's a turn about x by the tilt of Earth's axis (obliquity of the ecliptic, J2000).
const OBLIQUITY = 23.4393 * DEG, cosEps = Math.cos(OBLIQUITY), sinEps = Math.sin(OBLIQUITY);
function skyDir(raDeg, decDeg) {
	const ra = raDeg * DEG, dec = decDeg * DEG;
	const x = Math.cos(dec) * Math.cos(ra), y = Math.cos(dec) * Math.sin(ra), z = Math.sin(dec);
	return [x, y * cosEps + z * sinEps, -y * sinEps + z * cosEps];
}

// Approximate star color from its B-V color index (hot blue-white stars ~ -0.3 to cool orange-red ones ~ 2)
const BV_COLORS = [[-0.4, [155, 176, 255]], [0, [202, 215, 255]], [0.4, [248, 247, 255]], [0.6, [255, 244, 234]],
	[1.0, [255, 216, 170]], [1.5, [255, 187, 120]], [2.0, [255, 160, 90]]];
function bvColor(bv) {
	let i = 1;
	while (i < BV_COLORS.length - 1 && bv > BV_COLORS[i][0]) i++;
	const [b0, c0] = BV_COLORS[i - 1], [b1, c1] = BV_COLORS[i], u = clamp((bv - b0) / (b1 - b0), 0, 1);
	return c0.map((c, k) => c + (c1[k] - c) * u);
}

// Each star: direction, radius and opacity by magnitude (brighter = bigger), real color, twinkle phase / rate
const STARS = [];
{
	const S = STAR_CATALOG.stars, MAG0 = -1.5;
	for (let i = 0; i < S.length; i += 4) {
		const mag = S[i + 2];
		if (mag > STAR.maxMagnitude) continue;
		const u = clamp((mag - MAG0) / (STAR.maxMagnitude - MAG0), 0, 1);
		const SP = STAR.spikes, spike = SP ? clamp((SP.maxMagnitude - mag) / (SP.maxMagnitude - MAG0), 0, 1) ** 0.6 : 0;
		STARS.push({ v: skyDir(S[i], S[i + 1]), r: lerp(STAR.brightRadius, STAR.faintRadius, u), spike,
			o: lerp(STAR.brightOpacity, STAR.faintOpacity, u), c: bvColor(S[i + 3]), ph: rand() * TAU, tw: lerp(...STAR.twinkleRate, rand()) });
	}
}
const CONST_LINES = STAR_CATALOG.lines.map(l => { const pts = []; for (let i = 0; i < l.length; i += 2) pts.push(skyDir(l[i], l[i + 1])); return pts; });
const CONST_NAMES = STAR_CATALOG.names.map(([name, ra, dec]) => ({ name, v: skyDir(ra, dec) }));
