// PlanetScope: Spin axes (each body's frame from its real pole) and the moons, with their orbits and solid colors.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- Spin axes -----
// Each body's frame: n = its spin axis (the pole it turns counterclockwise around), e1 = where its equator crosses the
// ecliptic (ascending node; the zero of its map longitudes), e2 = 90° on along the equator. Planets take n from their
// real pole direction (shading.pole, in the stars' coordinates); a shading.tilt instead is a tilt about the x axis.
const ICRF_POLE = skyDir(0, 90);    // Earth's celestial pole (the stars' coordinates) in the scene's ecliptic frame
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function frameFromAxis(n) {
	let e1 = cross3([0, 0, 1], n);
	const len = Math.hypot(e1[0], e1[1], e1[2]);
	e1 = len < 1e-9 ? [1, 0, 0] : [e1[0] / len, e1[1] / len, e1[2] / len];    // axis along the ecliptic pole: any direction will do
	return { e1, e2: cross3(n, e1), n };
}
const frameFromTilt = t => ({ e1: [1, 0, 0], e2: [0, Math.cos(t), Math.sin(t)], n: [0, -Math.sin(t), Math.cos(t)] });
PLANETS.forEach(p => { p.frame = p.sh.pole ? frameFromAxis(skyDir(p.sh.pole[0], p.sh.pole[1])) : frameFromTilt(p.sh.tilt || 0); });
// Where each planet's equator crosses Earth's (the IAU zero for its prime meridian, at right ascension pole + 90°), as an
// angle around its axis from e1; Rotations to scale measures the real meridian (shading.meridian) from here
PLANETS.forEach(p => {
	if (!p.sh.pole) return;
	const Q = skyDir(p.sh.pole[0] + 90, 0), { e1, e2 } = p.frame;
	p.frame.node = Math.atan2(Q[0] * e2[0] + Q[1] * e2[1] + Q[2] * e2[2], Q[0] * e1[0] + Q[1] * e1[1] + Q[2] * e1[2]);
});

// The moons (settings in SOLAR_DATA.moons): each with its parent planet, its orbit's reference plane (see moonAt) and its
// surface map. They can be clicked for an information card.
const MOONS = MOON_CFG.map(m => {
	const parent = PLANETS.find(p => p.name === m.parent);
	// Reference plane of its orbit elements: X = where it crosses Earth's equator going north (ascending node on the ICRF
	// equator), Z = its pole (the ecliptic's, the planet's spin axis, or the Laplace pole given in the data)
	const o = m.orbit, Z = o.ref === 'ecliptic' ? [0, 0, 1] : o.ref === 'equator' ? parent.frame.n : skyDir(o.ref[0], o.ref[1]);
	const xr = cross3(ICRF_POLE, Z), xl = Math.hypot(xr[0], xr[1], xr[2]), X = xr.map(v => v / xl), Y = cross3(Z, X);
	return { ...m, parent, sh: m.shading, ref: { X, Y, Z }, frame: frameFromTilt(0), r0: m.r, d0: m.distance, ...buildMap(SURFACE[m.name]) };
});

// Solid colors for when Shading is off: each planet's own color (its glow, as used for its halo and orbit), and for
// moons (which have none) the average color of their surface map
function averageColor(alb) {
	const sum = [0, 0, 0];
	for (let i = 0; i < alb.length; i += 3) { sum[0] += alb[i]; sum[1] += alb[i + 1]; sum[2] += alb[i + 2]; }
	const n = alb.length / 3;
	return `rgb(${sum.map(v => Math.round(v / n * 255)).join(',')})`;
}
// Colors for the flat look (Shading off): the outline is a planet's glow color or a moon's average surface color (the Sun's
// is set where it's defined, in draw.js). The fill is the same color at FLAT_SHADE of its brightness, or at the theme's
// --scene-flat-shade (render.js, flatFill).
const FLAT_SHADE = 0.5;
const toRGB = c => c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).slice(0, 3).map(Number);
PLANETS.forEach(p => { p.flat = p.glow; });
MOONS.forEach(m => { m.flat = averageColor(m.alb); });
