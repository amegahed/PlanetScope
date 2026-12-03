// PlanetScope: Rings: each style's optical-depth profile as a lookup table, and the per-pixel ring renderer.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- Rings: smooth radial profile (lookup table), rendered per pixel -----
// Ring radii are measured in planet radii (rho). Each style's profile (SOLAR_DATA.rings, see data.js) is pre-computed
// into a lookup table over rho = RING_MIN to RING_MAX so the per-pixel renderers can read opacity and color cheaply.
const RING_STYLES = SOLAR_DATA.rings;
const RING_LUT_N = 1024, RING_MIN = 1.0;
const RING_MAX = Math.max(...Object.values(RING_STYLES).map(r => r.extent)) + 0.1;

// 1 between radii a and b with soft edges of width w, 0 outside
const band = (rho, a, b, w) => smooth(a - w, a + w, rho) * (1 - smooth(b - w, b + w, rho));

// Smooth 1D noise (0-1) for irregular ring texture: random values at whole numbers, eased in between; ringNoise adds
// three octaves (each twice as fine and half as strong) for broad structure with finer detail
function noise1(x, seed) {
	const h = i => { const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
	const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
	return h(i) + (h(i + 1) - h(i)) * u;
}
const ringNoise = (x, seed) => (noise1(x, seed) + 0.5 * noise1(x * 2.03, seed + 1) + 0.25 * noise1(x * 4.07, seed + 2)) / 1.75;

// Optical depth tau from a face-on opacity (fraction of light blocked), for bands given as opacity
const opacityToTau = op => -Math.log(1 - Math.min(op, 0.999));

// Optical depth and color at radius rho for ring style r: sum of the bands' optical depths (each with its ringlet ripple),
// reduced in the gaps, with the color blended outward
function ringProfile(r, rho) {
	let tau = 0;
	for (const b of r.bands) {
		let ripple = (b.ripple || 0) * Math.sin(rho * (b.rippleFreq || 0));
		if (b.texture) ripple += b.texture.amount * 2 * (ringNoise(rho * b.texture.scale, b.texture.seed || 0) - 0.5);
		const t = b.tau != null ? b.tau * (1 + ripple) : opacityToTau(Math.max(0, b.opacity + ripple));
		tau += band(rho, b.inner, b.outer, b.edge) * Math.max(0, t);
	}
	for (const g of r.gaps) tau *= 1 - g.depth * Math.exp(-(((rho - g.at) / g.width) ** 2));
	let c = r.color;
	for (const cs of r.colorShifts) c = mix3(c, cs.color, smooth(cs.from, cs.to, rho));
	return [tau, c];
}
// Opacity of a ring with optical depth tau crossed at a slant: mu = sine of the angle between the line of sight (or
// sunlight) and the ring plane (1 = face-on). Light crosses 1/mu times as much ring, so it blocks more.
const slantOpacity = (tau, mu) => 1 - Math.exp(-tau / Math.max(mu, 0.01));

// RING_EXT = how far each ring system extends, in planet radii (sets the size of the offscreen ring canvas)
const RING_LUT = {}, RING_EXT = {};
for (const [kind, r] of Object.entries(RING_STYLES)) {
	RING_EXT[kind] = r.extent;
	// Overall optical depth multiplier from data.js (ringOpacity on the planet with this ring style; defaults to 1)
	const scale = PLANETS.find(p => p.rings === kind)?.ringOpacity ?? 1;
	const lut = new Float32Array(RING_LUT_N * 4);    // [optical depth (turned into opacity for the viewing angle when drawn), r, g, b]
	for (let i = 0; i < RING_LUT_N; i++) {
		const [tau, c] = ringProfile(r, RING_MIN + (RING_MAX - RING_MIN) * i / (RING_LUT_N - 1));
		lut[i * 4] = tau * scale; lut[i * 4 + 1] = c[0]; lut[i * 4 + 2] = c[1]; lut[i * 4 + 3] = c[2];
	}
	RING_LUT[kind] = lut;
}

// Index of the [optical depth, r, g, b] entry for radius rho
const lutIndex = rho => Math.round((rho - RING_MIN) / (RING_MAX - RING_MIN) * (RING_LUT_N - 1)) * 4;

// Ring opacity at radius rho crossed at slant mu (see slantOpacity); used to cast the rings' shadow onto the planet
function ringOpacity(kind, rho, mu) {
	return rho <= RING_MIN || rho >= RING_MAX ? 0 : slantOpacity(RING_LUT[kind][lutIndex(rho)], mu);
}

// Opacity lookup for one viewing slant mu, rebuilt only when the view's angle to the rings changes
const RING_VIEW = {};
function ringViewOpacity(kind, mu) {
	let v = RING_VIEW[kind];
	if (!v) v = RING_VIEW[kind] = { mu: -1, op: new Float32Array(RING_LUT_N) };
	if (Math.abs(v.mu - mu) > 1e-4) {
		const lut = RING_LUT[kind];
		for (let i = 0; i < RING_LUT_N; i++) v.op[i] = slantOpacity(lut[i * 4], mu);
		v.mu = mu;
	}
	return v.op;
}

// Brightness of the rings' unlit face, relative to how bright the sunlit face would look from the same angles, for each
// entry of the lookup table (single scattering: sunlight that reaches the far side by bouncing off one ring particle).
// mu0 / mu = sines of the Sun's and the view's angles to the ring plane. Reflected light (the sunlit face) goes as
// mu0 / (mu0 + mu) * (1 - e^(-tau (1/mu0 + 1/mu))); transmitted light (the unlit face) as mu0 / (mu0 - mu) * (e^(-tau/mu0) - e^(-tau/mu)).
// Their ratio is 1 for thin rings (they glow about equally from both sides) and falls toward 0 for dense ones.
const RING_UNLIT = {};
function ringUnlitRatio(kind, mu0, mu) {
	let v = RING_UNLIT[kind];
	if (!v) v = RING_UNLIT[kind] = { mu0: -1, mu: -1, k: new Float32Array(RING_LUT_N) };
	mu0 = Math.max(mu0, 0.01); mu = Math.max(mu, 0.01);
	if (Math.abs(v.mu0 - mu0) > 1e-4 || Math.abs(v.mu - mu) > 1e-4) {
		const lut = RING_LUT[kind], near = Math.abs(mu0 - mu) < 1e-4;
		for (let i = 0; i < RING_LUT_N; i++) {
			const tau = lut[i * 4];
			if (tau < 1e-6) { v.k[i] = 1; continue; }
			const R = mu0 / (mu0 + mu) * (1 - Math.exp(-tau * (1 / mu0 + 1 / mu)));
			const T = near ? tau / mu * Math.exp(-tau / mu) : mu0 / (mu0 - mu) * (Math.exp(-tau / mu0) - Math.exp(-tau / mu));
			v.k[i] = Math.min(1, T / R);
		}
		v.mu0 = mu0; v.mu = mu;
	}
	return v.k;
}

// Each pixel's view ray is intersected with the ring plane. The hit point gives the ring radius (opacity, color),
// which side of the planet it is on (drawn behind or in front), and an exact soft-edged test against the planet's shadow.
// Renders into two offscreen canvases: p.rb (ring behind the planet) and p.rf (in front).
// rp = planet radius in pixels, L = unit vector toward the Sun. Returns the ring extent in planet radii.
const RING_REUSE = 1e-4;    // how far (unit-vector components) the view or Sun may move before the rings are drawn again
function renderRings(p, rp, L) {
	const kind = p.rings, lut = RING_LUT[kind], ext = RING_EXT[kind];
	const n = Math.max(8, Math.min(RENDER.maxRingTexture, Math.ceil(2 * rp * ext * dpr) + 2));
	if (!p.rb || p.rb.cv.width !== n) {
		const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d'); return { cv, g, img: g.createImageData(n, n) }; };
		p.rb = mk(); p.rf = mk(); p.ringKey = null;
	}

	// The images depend only on the view's and the Sun's directions and on Shading (the planet's spin axis is fixed), so
	// they're kept until one of those changes by more than a small fraction of a pixel. With the camera still, that's
	// about once a second at ordinary speeds instead of every frame.
	const key = [...RW, ...UW, ...TW, ...L], old = p.ringKey;
	if (old && old.lighting === state.lighting && key.every((v, i) => Math.abs(v - old.v[i]) < RING_REUSE)) return ext;
	p.ringKey = { v: key, lighting: state.lighting };
	const db = p.rb.img.data, df = p.rf.img.data;
	db.fill(0); df.fill(0);

	// Ring plane normal = the planet's spin axis
	const Nr = p.frame.n;
	const rn = dot3(RW, Nr), un = dot3(UW, Nr), tn = dot3(TW, Nr);

	// Skip when the rings are seen exactly edge-on (they'd be invisible anyway)
	if (Math.abs(tn) > 0.004) {

		// Are we looking at the sunlit face of the rings? The unlit face only gets the light that filters through (see ringUnlitRatio)
		const lit = dot3(L, Nr), sunlit = lit * tn > 0, sunAng = Math.min(1, Math.abs(lit) * RING_LIGHT.sunAngleGain);
		const { sunlitMin, unlitGain, planetshine, shadow, shadowSoftness } = RING_LIGHT;
		const sunK = sunlitMin + (1 - sunlitMin) * sunAng, unlitK = sunlit ? null : ringUnlitRatio(kind, Math.abs(lit), Math.abs(tn));
		const Lx = L[0], Ly = L[1], Lz = L[2], px = 2 * ext / n;
		const opv = ringViewOpacity(kind, Math.abs(tn));    // opacity at this viewing slant (more solid at shallow angles)
		for (let j = 0; j < n; j++) {
			const sy = -ext + (j + 0.5) * px;
			for (let i = 0; i < n; i++) {
				const sx = -ext + (i + 0.5) * px;

				// Where this pixel's view ray crosses the ring plane (s > 0 means the point is nearer the viewer than the planet's centre)
				const s = -(sx * rn - sy * un) / tn;
				const Px = sx * RW[0] - sy * UW[0] + s * TW[0];
				const Py = sx * RW[1] - sy * UW[1] + s * TW[1];
				const Pz = sx * RW[2] - sy * UW[2] + s * TW[2];
				const rho = Math.sqrt(Px * Px + Py * Py + Pz * Pz);
				if (rho <= RING_MIN || rho >= RING_MAX) continue;
				const li = lutIndex(rho), op = opv[li >> 2];
				if (op < 0.005) continue;
				// Shading off: evenly lit. Unlit face: the light that filters through, plus a little light reflected from the planet
				const bright = !state.lighting ? 1 : sunlit ? sunK : sunK * unlitGain * unlitK[li >> 2] + planetshine / (rho * rho);

				// Planet's shadow: points on the night side whose distance from the Sun-planet axis is under one radius, with a soft edge
				const sd = Px * Lx + Py * Ly + Pz * Lz;
				const shade = state.lighting && sd < 0 ? smooth(1 + shadowSoftness, 1 - shadowSoftness, Math.sqrt(Math.max(0, rho * rho - sd * sd))) : 0;
				const k = bright * (1 - shadow * shade) * 255;
				const d = s > 0 ? df : db, o = (j * n + i) * 4;
				d[o] = lut[li + 1] * k; d[o + 1] = lut[li + 2] * k; d[o + 2] = lut[li + 3] * k; d[o + 3] = op * 255;
			}
		}
	}
	p.rb.g.putImageData(p.rb.img, 0, 0);
	p.rf.g.putImageData(p.rf.img, 0, 0);
	return ext;
}
