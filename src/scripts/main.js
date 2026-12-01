// Night Orrery: an animated, stylized solar system drawn on a single <canvas>.
// Reads body data from SOLAR_DATA (scripts/data.js), generates planet surfaces once at startup,
// then redraws the whole scene every animation frame.
//
// Coordinate system: heliocentric, Sun at the origin, the orbital plane is x/y and z points "up"
// out of that plane. Distances are in stylized scene units, not real AU.
// Everything is wrapped in an IIFE so nothing leaks into the global scope.
(() => {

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

	// Label font size (CSS pixels) and family, read each frame from the control bar's buttons so the two always match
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

	// ----- Procedural surface maps (equirectangular albedo, generated once) -----
	// Each map is MW x MH texels covering longitude 0-360° by latitude +90° to -90°.
	// Surfaces are made from 3D noise sampled on the unit sphere, so there are no seams at the poles or date line.
	const MW = SURF.width, MH = SURF.height;

	// Integer hash of a 3D lattice point -> pseudo-random number in [0, 1)
	function hash3(x, y, z) {
		let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
		h = Math.imul(h ^ (h >>> 13), 1274126177);
		return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
	}

	// Smooth 3D value noise: random values at lattice corners, blended with a smoothstep curve
	function vnoise(x, y, z) {
		const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
		const xf = x - xi, yf = y - yi, zf = z - zi;
		const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
		const l = (a, b, t) => a + (b - a) * t;
		return l(
			l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
			l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
	}

	// Fractal noise: sums `oct` octaves of value noise at doubling frequency and halving strength.
	// `seed` offsets the sample point so different features get unrelated patterns. Result is roughly 0.2-0.8, centred on 0.5.
	function fbm(x, y, z, oct, seed) {
		let a = 0.5, f = 1, s = 0, n = 0;
		for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + seed * 17.3, y * f - seed * 7.1, z * f + seed * 3.9); n += a; a *= 0.5; f *= 2.07; }
		return s / n;
	}

	// smoothstep: 0 at e0, 1 at e1, smooth in between (works with e0 > e1 to fade the other way)
	const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

	// Linear blend between two RGB colors (components 0-1)
	const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

	// Wrap an angle into [-π, π), used to measure longitude distance across the date line
	const wrapPi = a => a - TAU * Math.floor((a + Math.PI) / TAU);

	// Random craters on the unit sphere: center direction, angular radius r (mostly small), and cos of the search radius
	const CRATER = SURF.craterLook;
	function craterSet({ seed, count, minRadius: r0, maxRadius: r1 }) {
		let s = seed; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
		return Array.from({ length: count }, () => {
			const z = rnd() * 2 - 1, ph = rnd() * TAU, c = Math.sqrt(1 - z * z), r = r0 + (r1 - r0) * rnd() ** 2;
			return { x: c * Math.cos(ph), y: c * Math.sin(ph), z, r, cos: Math.cos(r * CRATER.rimEnd) };
		});
	}

	// Darken the crater floor and brighten a thin rim for every crater covering this point
	function cratered(col, x, y, z, set) {
		for (const c of set) {
			const d = x * c.x + y * c.y + z * c.z;
			if (d < c.cos) continue;
			const k = Math.acos(Math.min(1, d)) / c.r;
			const f = k < CRATER.rimStart ? CRATER.floor + CRATER.floorRise * k : k < CRATER.rimEnd ? CRATER.rim : 1;
			col = [col[0] * f, col[1] * f, col[2] * f];
		}
		return col;
	}
	const CR_MERC = craterSet(SURF.craters.Mercury), CR_MOON = craterSet(SURF.craters.Moon), CR_MARS = craterSet(SURF.craters.Mars);
	const CR_GANY = craterSet(SURF.craters.Ganymede), CR_CALL = craterSet(SURF.craters.Callisto);
	const CR_MIRA = craterSet(SURF.craters.Miranda), CR_ARIE = craterSet(SURF.craters.Ariel), CR_UMBR = craterSet(SURF.craters.Umbriel);
	const CR_TITA = craterSet(SURF.craters.Titania), CR_OBER = craterSet(SURF.craters.Oberon);

	// One function per body. Each receives a point on the unit sphere (x, y, z) plus its latitude and longitude
	// in radians, and returns { c: [r, g, b] } albedo color. Earth also returns e: [ocean shine, city lights, cloud cover].
	// Colors, feature positions and latitude bands come from SOLAR_DATA.surfaces.bodies (see data.js); the noise patterns are here.
	const SB = SURF.bodies;

	// Elliptical feature (storm, plain) from settings { lat, lon, width, height } in degrees: < 1 inside, 1 on the edge
	const ellipse = (f, lat, lon) => (wrapPi(lon - f.lon * DEG) / (f.width * DEG)) ** 2 + ((lat - f.lat * DEG) / (f.height * DEG)) ** 2;

	// Heart shape from settings { lat, lon, width, height, rotation } in degrees: the classic heart curve
	// (u² + v² - 1)³ - u²v³, which is < 0 inside (-1 at the centre) and 0 on the outline. Lobes point north before rotation
	// (degrees, counterclockwise as seen on the map). The point is first projected onto a flat plane touching the sphere at the
	// heart's centre, so the heart keeps its shape at any latitude (even near a pole).
	const heartShape = (f, lat, lon) => {
		const la0 = f.lat * DEG, dl = lon - f.lon * DEG, cl = Math.cos(lat);
		if (Math.sin(la0) * Math.sin(lat) + Math.cos(la0) * cl * Math.cos(dl) <= 0) return 1;    // far side of the sphere
		const px = cl * Math.sin(dl), py = Math.cos(la0) * Math.sin(lat) - Math.sin(la0) * cl * Math.cos(dl);
		const a = (f.rotation || 0) * DEG, x = px / (f.width * DEG), y = py / (f.height * DEG);
		const u = x * Math.cos(a) + y * Math.sin(a), v = -x * Math.sin(a) + y * Math.cos(a), q = u * u + v * v - 1;
		return q * q * q - u * u * v * v * v;
	};

	const SURFACE = {

		// Grey-brown mottled rock covered in craters
		Mercury(x, y, z) {
			const S = SB.Mercury, n = fbm(x * 3, y * 3, z * 3, 5, 1);
			return { c: cratered(mix3(S.dark, S.light, clamp(n * 1.6 - 0.3, 0, 1)), x, y, z, CR_MERC) };
		},

		// Creamy yellow cloud deck with soft, swirling bands
		Venus(x, y, z, lat) {
			const S = SB.Venus, w = fbm(x * 2, y * 2, z * 2, 4, 3), f = fbm(x * 7, y * 7, z * 7, 3, 4);
			const band = 0.5 + 0.5 * Math.sin(lat * S.bands + w * 7 + x * 1.5);
			return { c: mix3(S.pale, S.dark, clamp(band * 0.55 + (f - 0.5) * 0.8, 0, 1)) };
		},

		// Noise "height" above a threshold is land, otherwise ocean. Land colour depends on latitude and moisture
		// (forest, desert band, tundra, ice). Clouds are a separate layer that drifts over the surface.
		Earth(x, y, z, lat) {
			const S = SB.Earth, alat = Math.abs(lat) / DEG;
			const h = fbm(x * 1.8, y * 1.8, z * 1.8, 6, 11);
			const c0 = fbm(x * 2.6, y * 2.6, z * 5.5, 5, 14);
			const cloud = clamp(smooth(S.cloudCover[0], S.cloudCover[1], c0) + S.equatorClouds * Math.exp(-((alat / 7) ** 2)) * smooth(0.45, 0.6, c0), 0, 0.95);
			let col, spec = 0, lights = 0;

			// Land
			if (h > S.land) {
				const veg = fbm(x * 4, y * 4, z * 4, 4, 12), db = S.desertLat;
				const dry = clamp(smooth(db[0], db[1], alat) * (1 - smooth(db[2], db[3], alat)) * 1.2 + (veg - 0.5) * 1.6, 0, 1);
				col = mix3(S.forest, S.desert, dry);
				col = mix3(col, S.mountain, smooth(S.mountainHeight[0], S.mountainHeight[1], h) * S.mountainStrength);
				col = mix3(col, S.tundra, smooth(S.tundraLat[0], S.tundraLat[1], alat));
				if (alat > S.iceCapLat + (veg - 0.5) * 10) col = S.ice;
				else lights = smooth(0.58, 0.72, fbm(x * 16, y * 16, z * 16, 3, 13)) * (1 - dry * 0.6) * (1 - smooth(S.citiesLat[0], S.citiesLat[1], alat));
			} else {

				// Ocean: lighter near coasts, deeper blue offshore, shiny (spec = 1), with polar sea ice
				col = mix3(S.shallow, S.deep, smooth(0.52, 0.42, h));
				spec = 1;
				if (alat > S.seaIceLat) { col = S.seaIce; spec = 0; }
			}
			return { c: col, e: [spec, lights, cloud] };
		},

		// Rust-red surface with darker regions, a few craters and white polar caps
		Mars(x, y, z, lat) {
			const S = SB.Mars, n = fbm(x * 2.5, y * 2.5, z * 2.5, 5, 21), f = fbm(x * 10, y * 10, z * 10, 3, 22);
			let col = mix3(S.light, S.dark, smooth(0.5, 0.64, n) * 0.85);
			col = cratered(col.map(v => v * (0.88 + 0.24 * f)), x, y, z, CR_MARS);
			if (Math.abs(lat) / DEG > (lat > 0 ? S.northCapLat : S.southCapLat) + (f - 0.5) * 8) col = S.cap;
			return { c: col };
		},

		// wl is latitude with a little noise added so band edges wobble; `fine` is noise stretched east-west to make streaks
		Jupiter(x, y, z, lat, lon) {
			const S = SB.Jupiter, alat = Math.abs(lat) / DEG;
			const wl = lat + (fbm(x * 3, y * 3, z * 3, 4, 31) - 0.5) * 0.12;
			const fine = fbm(x * 2.5, y * 2.5, z * 26, 4, 32);

			// Two dominant dark belts (north and south equatorial belts) over a pale, faintly banded body
			const wd = wl / DEG;
			let belt = 0;
			for (const [c, w] of S.belts) belt += Math.exp(-(((wd - c) / w) ** 2));
			belt = clamp(belt, 0, 1);

			// Subtle minor belts at their real latitudes (temperate and higher), then the two main belts on top
			let minor = 0;
			for (const [c, w, k] of S.minorBelts) minor += k * Math.exp(-(((wd - c) / w) ** 2));
			let col = mix3(S.zone, S.minorBelt, clamp(minor, 0, 1) * S.minorStrength);
			col = mix3(col, S.belt, belt * S.beltStrength);

			// Faint warm tint on the equator, then greyer poles and a touch of streaky texture
			col = mix3(col, S.equator, S.equatorTint * (1 - smooth(4, 10, alat)));
			col = mix3(col, S.pole, smooth(S.poleLat[0], S.poleLat[1], alat));
			col = col.map(v => v * (0.95 + 0.1 * fine));

			// Great Red Spot (e < 1 is inside), with a pale collar around it
			const e = ellipse(S.spot, lat, lon);
			if (e < 1) col = mix3(col, S.spot.color, smooth(1, 0.35, e) * 0.95);
			else if (e < 1.5) col = mix3(col, S.spot.collar, smooth(1.5, 1.05, e) * 0.7);
			return { c: col };
		},

		// Soft, low-contrast golden bands and a blue-grey north polar region
		Saturn(x, y, z, lat) {
			const S = SB.Saturn, wl = lat + (fbm(x * 3, y * 3, z * 3, 3, 41) - 0.5) * 0.05, fine = fbm(x * 2, y * 2, z * 30, 3, 42);
			let col = mix3(S.dark, S.light, 0.5 + 0.5 * Math.sin(wl * S.bands));
			col = col.map(v => v * (0.97 + 0.06 * fine));
			col = mix3(col, S.pole, smooth(S.poleLat[0], S.poleLat[1], lat / DEG) * 0.7);
			return { c: col };
		},

		// Almost featureless cyan with very faint banding and a brighter pole
		Uranus(x, y, z, lat) {
			const S = SB.Uranus, f = fbm(x * 2, y * 2, z * 14, 3, 51);
			const col = S.color.map(v => v * (0.97 + 0.04 * Math.sin(lat * S.bands) + 0.05 * (f - 0.5)));
			return { c: mix3(col, S.pole, smooth(S.poleLat[0], S.poleLat[1], lat / DEG) * 0.6) };
		},

		// Deep blue bands, a dark storm spot and bright white cloud streaks at mid-latitudes
		Neptune(x, y, z, lat, lon) {
			const S = SB.Neptune, alat = Math.abs(lat) / DEG, cl = S.cloudLat;
			const w = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 61), streak = fbm(x * 2, y * 2, z * 22, 3, 62);
			let col = mix3(S.dark, S.light, 0.5 + 0.5 * Math.sin(lat * S.bands + (w - 0.5) * 3));
			const e = ellipse(S.spot, lat, lon);
			if (e < 1) col = mix3(col, S.spot.color, smooth(1, 0.4, e));
			col = mix3(col, S.clouds, smooth(0.64, 0.74, streak) * smooth(cl[0], cl[1], alat) * (1 - smooth(cl[2], cl[3], alat)) * 0.8);
			return { c: col };
		},

		// Tan ice with dark reddish-brown equatorial regions and the heart-shaped plain (Tombaugh Regio)
		Pluto(x, y, z, lat, lon) {
			const S = SB.Pluto, n = fbm(x * 2.2, y * 2.2, z * 2.2, 5, 81), f = fbm(x * 9, y * 9, z * 9, 3, 82);
			const dark = smooth(0.48, 0.6, n) * (1 - smooth(S.darkLat[0], S.darkLat[1], Math.abs(lat) / DEG));
			let col = mix3(S.ice, S.dark, dark * 0.9);
			const hf = heartShape(S.heart, lat, lon);
			if (hf < S.heart.edge) col = mix3(col, S.heart.color, smooth(S.heart.edge, -S.heart.edge, hf) * S.heart.strength);
			col = mix3(col, S.pole, smooth(S.poleLat[0], S.poleLat[1], lat / DEG));
			return { c: col.map(v => v * (0.9 + 0.2 * f)) };
		},

		// Light grey highlands, darker maria ("seas") and craters
		Moon(x, y, z) {
			const S = SB.Moon, m = fbm(x * 1.6, y * 1.6, z * 1.6, 4, 71), f = fbm(x * 8, y * 8, z * 8, 3, 72);
			const col = mix3(S.highlands, S.maria, smooth(0.53, 0.6, m)).map(v => v * (0.9 + 0.2 * f));
			return { c: cratered(col, x, y, z, CR_MOON) };
		},

		// Io: sulfur plains with orange and frost patches, dark volcanic spots and darker poles
		Io(x, y, z, lat) {
			const S = SB.Io, n = fbm(x * 2.5, y * 2.5, z * 2.5, 5, 91), f = fbm(x * 6, y * 6, z * 6, 4, 92), v = fbm(x * 14, y * 14, z * 14, 3, 93);
			let col = mix3(S.sulfur, S.orange, smooth(0.45, 0.62, n) * 0.8);
			col = mix3(col, S.frost, smooth(0.6, 0.72, f) * 0.7);
			col = mix3(col, S.volcano, smooth(S.volcanoes, S.volcanoes + 0.06, v));
			return { c: mix3(col, S.pole, smooth(S.poleLat[0], S.poleLat[1], Math.abs(lat) / DEG) * 0.6) };
		},

		// Europa: bright ice with tan patches and two crossing sets of thin reddish cracks (where noise passes through its midpoint)
		Europa(x, y, z) {
			const S = SB.Europa, n = fbm(x * 2, y * 2, z * 2, 4, 94);
			const l1 = fbm(x * 3, y * 3, z * 3, 4, 95), l2 = fbm(x * 5, y * 5, z * 5, 3, 96);
			const crack = Math.max(1 - smooth(0, S.crackWidth, Math.abs(l1 - 0.5)), 0.7 * (1 - smooth(0, S.crackWidth * 0.7, Math.abs(l2 - 0.5))));
			const col = mix3(S.ice, S.tan, smooth(0.45, 0.65, n) * 0.7);
			return { c: mix3(col, S.lineae, crack * 0.8) };
		},

		// Ganymede: dark and light terrain with streaky grooves, craters and frosty poles
		Ganymede(x, y, z, lat) {
			const S = SB.Ganymede, n = fbm(x * 2, y * 2, z * 2, 5, 97), g = fbm(x * 12, y * 12, z * 3, 3, 98);
			let col = mix3(S.dark, S.light, smooth(0.46, 0.56, n)).map(v => v * (0.92 + 0.16 * g));
			col = cratered(col, x, y, z, CR_GANY);
			return { c: mix3(col, S.frost, smooth(S.poleLat[0], S.poleLat[1], Math.abs(lat) / DEG) * 0.6) };
		},

		// Callisto: dark, crater-saturated surface with bright speckles of ice
		Callisto(x, y, z) {
			const S = SB.Callisto, n = fbm(x * 3, y * 3, z * 3, 4, 99), sp = fbm(x * 22, y * 22, z * 22, 3, 100);
			let col = mix3(S.dark, S.light, smooth(0.4, 0.65, n));
			col = mix3(col, S.speckles, smooth(0.66, 0.74, sp) * 0.8);
			return { c: cratered(col, x, y, z, CR_CALL) };
		},

		// Titan: smooth orange haze with faint bands and a darker north polar hood
		Titan(x, y, z, lat) {
			const S = SB.Titan, w = fbm(x * 2, y * 2, z * 2, 3, 101);
			const col = mix3(S.haze, S.dark, (0.5 + 0.5 * Math.sin(lat * S.bands + (w - 0.5) * 2)) * 0.35);
			return { c: mix3(col, S.pole, smooth(S.poleLat[0], S.poleLat[1], lat / DEG) * 0.5) };
		},

		// Miranda: grey cratered ground with patches (coronae) of parallel grooves running in different directions
		Miranda(x, y, z) {
			const S = SB.Miranda, n = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 111), patch = fbm(x * 1.5, y * 1.5, z * 1.5, 3, 112);
			const g1 = 0.5 + 0.5 * Math.sin((x + 0.3 * n) * S.grooves), g2 = 0.5 + 0.5 * Math.sin((y - z + 0.3 * n) * S.grooves);
			const grooves = patch > 0.5 ? g1 : g2, inCorona = smooth(0.38, 0.46, Math.abs(patch - 0.5) * 2 + 0.3);
			let col = mix3(S.grey, S.dark, smooth(0.4, 0.7, n) * 0.5);
			col = mix3(col, S.dark, grooves * inCorona * 0.55);
			return { c: cratered(col, x, y, z, CR_MIRA) };
		},

		// Ariel: pale grey ice crossed by bright-floored canyons, lightly cratered
		Ariel(x, y, z) {
			const S = SB.Ariel, n = fbm(x * 3, y * 3, z * 3, 4, 113), l = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 114);
			const canyon = 1 - smooth(0, S.canyonWidth, Math.abs(l - 0.5));
			const col = mix3(S.ice, S.shade, smooth(0.4, 0.7, n) * 0.6);
			return { c: cratered(mix3(col, S.canyon, canyon * 0.85), x, y, z, CR_ARIE) };
		},

		// Umbriel: even dark grey, saturated with craters
		Umbriel(x, y, z) {
			const S = SB.Umbriel, n = fbm(x * 3, y * 3, z * 3, 4, 115);
			return { c: cratered(mix3(S.dark, S.light, smooth(0.35, 0.7, n)), x, y, z, CR_UMBR) };
		},

		// Titania: faintly reddish grey with craters and long dark canyons
		Titania(x, y, z) {
			const S = SB.Titania, n = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 116), l = fbm(x * 2, y * 2, z * 2, 4, 117);
			const canyon = 1 - smooth(0, S.canyonWidth, Math.abs(l - 0.5));
			const col = mix3(S.grey, S.red, smooth(0.4, 0.65, n));
			return { c: cratered(mix3(col, S.canyon, canyon * 0.8), x, y, z, CR_TITA) };
		},

		// Oberon: reddish grey, heavily cratered, with dark patches
		Oberon(x, y, z) {
			const S = SB.Oberon, n = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 118), p = fbm(x * 9, y * 9, z * 9, 3, 119);
			let col = mix3(S.grey, S.red, smooth(0.4, 0.65, n));
			col = mix3(col, S.patches, smooth(0.66, 0.74, p) * 0.8);
			return { c: cratered(col, x, y, z, CR_OBER) };
		},

		// Triton: pinkish south polar cap with dark geyser streaks; bluish-grey dimpled "cantaloupe" terrain to the north
		Triton(x, y, z, lat) {
			const S = SB.Triton, n = fbm(x * 3, y * 3, z * 3, 4, 120), d = fbm(x * 16, y * 16, z * 16, 2, 121);
			const edge = S.capLat + (n - 0.5) * 30, cap = 1 - smooth(edge - 4, edge + 4, lat / DEG);
			const north = mix3(S.cantaloupe, S.dimples, smooth(0.45, 0.6, d));
			let col = mix3(north, S.cap, cap);
			const streak = fbm(x * 4, y * 4, z * 18, 3, 122);    // stretched noise: short dark streaks
			col = mix3(col, S.streaks, smooth(0.64, 0.7, streak) * cap * 0.7);
			return { c: col };
		},
	};

	// Run a SURFACE function for every texel and store the results.
	// alb = albedo colors (RGB floats); ex = Earth's extra channels, or null for other bodies.
	function buildMap(fn) {
		const alb = new Float32Array(MW * MH * 3); let ex = null;
		for (let j = 0; j < MH; j++) {
			const lat = (0.5 - (j + 0.5) / MH) * Math.PI, cl = Math.cos(lat), z = Math.sin(lat);
			for (let i = 0; i < MW; i++) {
				const lon = (i + 0.5) / MW * TAU, x = cl * Math.cos(lon), y = cl * Math.sin(lon);
				const r = fn(x, y, z, lat, lon), k = (j * MW + i) * 3;
				alb[k] = r.c[0]; alb[k + 1] = r.c[1]; alb[k + 2] = r.c[2];
				if (r.e) { ex = ex || new Float32Array(MW * MH * 3); ex[k] = r.e[0]; ex[k + 1] = r.e[1]; ex[k + 2] = r.e[2]; }
			}
		}
		return { alb, ex };
	}

	// Box-blur a map (wrapping in longitude) so cloud bands blend into each other
	function blurMap(alb, rad, passes) {
		const tmp = new Float32Array(alb.length);
		for (let p = 0; p < passes; p++) {
			for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) for (let c = 0; c < 3; c++) {
				let s = 0;
				for (let k = -rad; k <= rad; k++) s += alb[(j * MW + ((i + k + MW) % MW)) * 3 + c];
				tmp[(j * MW + i) * 3 + c] = s / (2 * rad + 1);
			}
			for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) for (let c = 0; c < 3; c++) {
				let s = 0;
				for (let k = -rad; k <= rad; k++) s += tmp[(clamp(j + k, 0, MH - 1) * MW + i) * 3 + c];
				alb[(j * MW + i) * 3 + c] = s / (2 * rad + 1);
			}
		}
	}

	// Attach shading settings and build every planet's surface map (takes a moment at load). Planets listed in
	// SOLAR_DATA.surfaces.blur (the gas giants) get a light blur so their bands blend softly.
	PLANETS.forEach(p => {
		p.sh = SHADE[p.name]; Object.assign(p, buildMap(SURFACE[p.name]));
		const blur = SURF.blur[p.name];
		if (blur) blurMap(p.alb, blur[0], blur[1]);
	});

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

	// Moons aren't clickable bodies; their settings are in SOLAR_DATA.moons. Equatorial moons share their planet's tilt,
	// so their orbit lies in its equator plane and the same face always points at the planet.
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
	// Fill for the flat look: the same color at FLAT_SHADE of its brightness
	const FLAT_SHADE = 0.5;
	const toRGB = c => c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).slice(0, 3).map(Number);
	const shade = c => `rgb(${toRGB(c).map(v => Math.round(v * FLAT_SHADE)).join(',')})`;
	PLANETS.forEach(p => { p.flat = p.glow; });
	MOONS.forEach(m => { m.flat = averageColor(m.alb); });
	for (const b of [...PLANETS, ...MOONS]) b.flatFill = shade(b.flat);    // the Sun's are set where it's defined, below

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
		const reserve = Math.min(VIEW.barReserve, H * VIEW.barReserveFraction);    // room kept free for the control bar; less on short screens (phones held sideways)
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

	// ----- Drawing -----
	// Sky projection for a direction v (stars are infinitely far away): only the camera's rotation matters, with a fixed
	// field of view (stars.fieldOfView across the screen's diagonal), so zooming and following a planet leave the sky still.
	// Returns null for directions behind the camera. This projection draws great circles as straight lines.
	let skyF = 1;
	function skyProj(v) {
		const z = -(v[0] * TW[0] + v[1] * TW[1] + v[2] * TW[2]);    // how far along the viewing direction
		if (z < 0.02) return null;
		return { x: cx + (v[0] * RW[0] + v[1] * RW[1]) / z * skyF, y: cy - (v[0] * UW[0] + v[1] * UW[1] + v[2] * UW[2]) / z * skyF };
	}

	// Real stars with a gentle twinkle, tinted toward their true colors by --scene-star-tint
	function drawStars(t) {
		skyF = Math.hypot(W, H) / 2 / Math.tan(STAR.fieldOfView * DEG / 2);
		const base = starRGB, k = starTint;
		for (const s of STARS) {
			const q = skyProj(s.v);
			if (!q || q.x < -3 || q.y < -3 || q.x > W + 3 || q.y > H + 3) continue;
			const o = Math.min(1, s.o * starAlpha * (1 - STAR.twinkle + STAR.twinkle * Math.sin(t * s.tw + s.ph))), r = s.r * starSize;
			const c = s.c, ch = i => clamp(base[i] + (c[i] - base[i]) * k, 0, 255) | 0, rgb = `${ch(0)},${ch(1)},${ch(2)}`;    // k > 1 exaggerates the color
			if (s.spike) drawSpikes(q.x, q.y, s.spike, rgb, o);
			ctx.fillStyle = `rgba(${rgb},${o})`;
			if (r < 0.9) ctx.fillRect(q.x - r, q.y - r, 2 * r, 2 * r);    // tiny stars: a square is cheaper and looks the same
			else { ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, TAU); ctx.fill(); }
		}
	}

	// Diffraction spikes around a bright star at (x, y): thin rays fading from the star to their tips. f = 0-1 strength from the
	// star's brightness, rgb / o = the star's color and current (twinkling) opacity, so the spikes twinkle with it.
	function drawSpikes(x, y, f, rgb, o) {
		const SP = STAR.spikes, len = SP.length * f * starSize * (0.75 + 0.25 * o), a0 = SP.angle * DEG;
		ctx.save();
		ctx.lineWidth = SP.width; ctx.lineCap = 'round';
		for (let i = 0; i < SP.count; i++) {
			const a = a0 + i * TAU / SP.count, ex = x + Math.sin(a) * len, ey = y - Math.cos(a) * len;
			const g = ctx.createLinearGradient(x, y, ex, ey);
			g.addColorStop(0, `rgba(${rgb},${Math.min(1, SP.opacity * o)})`); g.addColorStop(1, `rgba(${rgb},0)`);
			ctx.strokeStyle = g;
			ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
		}
		ctx.restore();
	}

	// Constellation stick figures and names, faint, behind everything else
	function drawConstellations() {
		skyF = Math.hypot(W, H) / 2 / Math.tan(STAR.fieldOfView * DEG / 2);
		const C = STAR.constellations;
		ctx.strokeStyle = constColor; ctx.lineWidth = C.lineWidth;
		ctx.beginPath();
		for (const line of CONST_LINES) {
			let prev = null;
			for (const v of line) {
				const q = skyProj(v);
				if (q && prev) { ctx.moveTo(prev.x, prev.y); ctx.lineTo(q.x, q.y); }
				prev = q;
			}
		}
		ctx.stroke();
		ctx.font = `${LABEL.weight} ${C.labelSize}px ${labelFamily}`;
		ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = constLabelColor;
		for (const n of CONST_NAMES) {
			const q = skyProj(n.v);
			if (q && q.x > -60 && q.x < W + 60 && q.y > -20 && q.y < H + 20) ctx.fillText(n.name, q.x, q.y);
		}
	}

	// Faint orbit line (highlighted in the planet's colour on hover) plus a glowing trail behind the planet
	function drawOrbit(p) {
		const sel = state.hover === p;
		ctx.beginPath();
		for (let i = 0; i <= ORB.segments; i++) {
			const E = i / ORB.segments * TAU, q = proj(...orbitPos(p, E));
			i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
		}
		ctx.strokeStyle = sel ? hexA(p.glow, ORB.hoverOpacity) : orbitColor;
		ctx.lineWidth = sel ? ORB.hoverWidth : ORB.width;
		ctx.stroke();

		// Glowing trail behind the planet (ORB.trailLength degrees of its orbit, measured in eccentric anomaly)
		const E0 = p.E, span = ORB.trailLength * DEG, N = ORB.trailSegments;
		let prev = proj(...orbitPos(p, E0 - span));
		for (let i = 1; i <= N; i++) {
			const E = E0 - span + span * i / N, q = proj(...orbitPos(p, E));
			ctx.strokeStyle = hexA(p.glow, ORB.trailOpacity * (i / N) ** 2);
			ctx.lineWidth = 1 + ORB.trailWidth * (i / N) * Math.min(ORB.trailMaxScale, scale);
			ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(q.x, q.y); ctx.stroke();
			prev = q;
		}
	}

	// Asteroid belt: tiny dots, each moving at its own Kepler speed.
	// beltRocks() projects every rock and returns them sorted far-to-near; drawRock() draws one.
	// render() interleaves them with the Sun and planets by depth, so rocks in front of a planet are drawn over it.
	function beltRocks() {
		const rocks = BELT.map(b => {
			const th = (b.L0 + 360 * state.days / b.P) * DEG, R = lerp(b.Rs, b.Rt, orbitMix);
			return { b, q: proj(R * Math.cos(th), R * Math.sin(th), b.z) };
		});
		return rocks.sort((u, v) => v.q.depth - u.q.depth);
	}
	function drawRock({ b, q }) {
		const d = b.s * Math.max(0.7, q.k * sizeF);    // diameter in pixels (shrinks with the bodies when orbits are to scale)
		ctx.fillStyle = `rgba(${BELT_COLOR},${b.o})`;
		ctx.beginPath(); ctx.arc(q.x, q.y, d / 2, 0, TAU); ctx.fill();
	}

	// The Sun's data plus its screen position/radius (sx, sy, sr), which drawSun fills in for hover/click hit-testing
	const SUN = { ...SOLAR_DATA.sun, sx: -1e9, sy: -1e9, sr: 0 };
	SUN.flat = SUN.glow; SUN.flatFill = shade(SUN.glow);    // flat look with Shading off
	SUN.r0 = SUN.r;

	// Body sizes: stylized, or (To scale) true size relative to the Sun times the exaggeration. Moons sit farther out
	// when their planet is drawn bigger than usual, so they don't end up inside it.
	const SCALE = SOLAR_DATA.scale;
	// orbitMix = 0 for the stylized layout, 1 for true distances (eased in between); sizeF = matching size multiplier
	// for the Sun, the planets and the moons' distances (1 stylized, trueOrbits.sizeFactor with true distances)
	// sizeMix = 0 for stylized sizes, 1 for true sizes; in between, each radius eases on a log scale (true sizes can be
	// dozens of times smaller, and a straight blend would leave them big until the very end, then collapse)
	function applyScale() {
		sizeF = lerp(1, TRUE_ORBITS.sizeFactor, orbitMix);
		updateCameraDistance();
		SUN.r = SUN.r0 * sizeF;
		const f = SUN.r / SUN.km * state.exaggeration;
		const size = (stylized, km) => sizeMix <= 0 ? stylized : sizeMix >= 1 ? km * f : Math.exp(lerp(Math.log(stylized), Math.log(km * f), sizeMix));
		for (const p of PLANETS) { p.r = size(p.r0 * sizeF, p.km); p.R = lerp(p.Rs, p.Rt, orbitMix); }
		for (const m of MOONS) {
			m.r = size(m.r0 * sizeF, m.km);
			m.distance = m.d0 * sizeF * Math.max(1, m.parent.r / (m.parent.r0 * sizeF));
		}
	}
	// Ease sizeMix toward the Planets to scale setting (dt = real seconds since the last frame)
	function stepSizeMix(dt) {
		const target = state.toScale ? 1 : 0;
		if (sizeMix === target) return;
		linSize = reduced ? target : clamp(linSize + Math.sign(target - linSize) * dt / SCALE.glide, 0, 1);
		sizeMix = linSize * linSize * (3 - 2 * linSize);
		applyScale();
	}
	// Ease orbitMix toward the Orbits to scale setting (dt = real seconds since the last frame)
	function stepOrbitMix(dt) {
		const target = state.trueOrbits ? 1 : 0;
		if (orbitMix === target) return;
		linMix = reduced ? target : clamp(linMix + Math.sign(target - linMix) * dt / TRUE_ORBITS.glide, 0, 1);
		orbitMix = linMix * linMix * (3 - 2 * linMix);
		if (comet && comet.pass) comet.pass.track = null;    // its cached track was worked out for the old distances
		applyScale();
		if (!state.trueOrbits) state.zoom = clamp(state.zoom, zoomMin(), zoomMax());
	}

	// Corona streamers (SOLAR_DATA.sun.streamers): rays pointing out from the Sun in 3D, so they turn with the view like the planets.
	// Each ray has a direction (a unit vector, spread evenly over the sphere), a length and a base width. Every frame its base
	// (on the Sun's surface) and tip are projected to the screen and one shared soft petal image is stretched between them:
	// rays across the line of sight show their full length, rays toward or away from the viewer shrink and hide behind the disc.
	// Animation (simulated time, capped at maxSpeed days/s): each ray lives for a few seconds, fading in while stretching outward, then
	// fading away, and comes back somewhere new; the whole corona drifts slowly around the Sun's axis.
	const ST = SUN.streamers;
	// Repeatable random number in [0, 1) for ray i, life cycle c and property k
	const hash01 = (i, c, k) => {
		let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(c + 7, 0x85ebca77) ^ Math.imul(k + 13, 0xc2b2ae3d);
		h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
		return (h >>> 0) / 4294967296;
	};
	const corona = ST ? (() => {
		const seed = ST.seed || 0;
		// Each ray's own life length and starting point in its cycle, so they don't all change together
		const rays = Array.from({ length: ST.count }, (_, i) => ({ i: i + seed * 1000, life: lerp(ST.life[0], ST.life[1], hash01(i + seed * 1000, -1, 0)),
			off: hash01(i + seed * 1000, -1, 1) }));
		return { rays, img: null, col: null };
	})() : null;

	// The petal image for color col ('r,g,b'): base at the left edge (full height), tapering to a point at the right,
	// brightest along its middle. Rebuilt only when the corona's color changes (e.g. the site's theme switches).
	function buildPetal(col) {
		const SW = 256, SH = 128, img = document.createElement('canvas');
		img.width = SW; img.height = SH;
		const g = img.getContext('2d');
		g.globalCompositeOperation = 'lighter';
		if ('filter' in g) g.filter = 'blur(3px)';    // extra softening where supported
		for (const k of [1, 0.7, 0.45, 0.22]) {
			const gr = g.createLinearGradient(0, 0, SW, 0);
			gr.addColorStop(0, `rgba(${col},0.25)`); gr.addColorStop(0.3, `rgba(${col},0.11)`); gr.addColorStop(1, `rgba(${col},0)`);
			g.fillStyle = gr;
			const h = SH / 2 * 0.92 * k;
			g.beginPath();
			g.moveTo(0, SH / 2 - h);
			g.quadraticCurveTo(SW * 0.5, SH / 2 - h * 0.55, SW, SH / 2);
			g.quadraticCurveTo(SW * 0.5, SH / 2 + h * 0.55, 0, SH / 2 + h);
			g.closePath(); g.fill();
		}
		return img;
	}

	// Any CSS color string -> 'r,g,b' (null if it can't be read), using a scratch canvas to parse it
	const colorProbe = document.createElement('canvas').getContext('2d');
	function cssRGB(str) {
		if (!str) return null;
		colorProbe.fillStyle = '#000'; colorProbe.fillStyle = str;
		const v = colorProbe.fillStyle;
		if (v[0] === '#') return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)).join(',');
		const m = v.match(/[\d.]+/g);
		return m ? m.slice(0, 3).join(',') : null;
	}

	// The corona's current color: the CSS variable colorVar if the page defines it, else color. Called once per frame.
	function updateCoronaColor(css) {
		if (!corona) return;
		const col = (ST.colorVar && cssRGB(css.getPropertyValue(ST.colorVar).trim())) || ST.color.join(',');
		if (col !== corona.col) { corona.col = col; corona.img = buildPetal(col); }
	}

	// Draw the corona (streamers and the bright ring at the limb) around the Sun at screen (X, Y) with radius r pixels.
	// t = the corona's clock in simulated days (state.coronaDays): it follows the speed slider and stops when paused.
	function drawCorona(X, Y, r, t, hl) {
		if (!corona) return;
		const col = corona.col, base = hl ? ST.hoverOpacity : ST.opacity, blend = glowBlend || ST.blend || 'lighter';
		ctx.save();
		ctx.globalCompositeOperation = blend;
		for (const ray of corona.rays) {
			const u = t / ray.life + ray.off, c = Math.floor(u), f = u - c;    // life cycle number and progress through it (0-1)
			const H = k => hash01(ray.i, c, k);
			// This life's ray: a direction spread evenly over the whole sphere (poles included), or, if spread is set,
			// latitudes clustered at the equator (sum of three randoms ~ bell curve)
			const lat = ST.spread ? (H(0) + H(1) + H(2) - 1.5) * 1.6 * ST.spread * DEG : Math.asin(2 * H(0) - 1);
			const lon = H(3) * TAU + ST.drift * t + ST.sway * Math.sin(t * ST.swayRate + H(4) * TAU);
			const L = lerp(ST.length[0], ST.length[1], H(5) ** 1.5), w = lerp(ST.width[0], ST.width[1], H(6));
			const env = Math.sin(Math.PI * f) ** 1.5;    // fade in, then out
			const grow = 1 - ST.grow * (1 - smooth(0, 0.6, f));    // stretches outward as it appears
			const cl = Math.cos(lat), n = [cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat)];
			const dx = dot3(n, RW), dy = -dot3(n, UW), sn = Math.hypot(dx, dy);    // screen direction; sn = 1 across the view, 0 along it
			const r0 = r * sn, r1 = r * (1 + (L - 1) * grow) * sn;    // projected base (on the surface) and tip
			if (r1 < r * 1.02 || env < 0.01) continue;    // tip hidden behind the disc, or faded out
			ctx.globalAlpha = Math.min(1, base * 2.2 * (0.5 + 0.5 * H(7)) * env
				* (1 - ST.shimmer * (0.5 + 0.5 * Math.sin(t * ST.shimmerRate + H(8) * TAU))));
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.translate(X, Y); ctx.rotate(Math.atan2(dy, dx));
			const hw = r * w;    // half-width at the base
			ctx.drawImage(corona.img, r0, -hw, r1 - r0, 2 * hw);
		}
		ctx.restore();
		// Bright inner corona hugging the limb (the same from every direction)
		const R = ST.ring, gr = ctx.createRadialGradient(X, Y, r * 0.97, X, Y, r * (1 + R.width));
		gr.addColorStop(0, `rgba(${col},${R.opacity})`); gr.addColorStop(0.35, `rgba(${col},${R.opacity * 0.3})`); gr.addColorStop(1, `rgba(${col},0)`);
		ctx.save(); ctx.globalCompositeOperation = blend;
		ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X, Y, r * (1 + R.width), 0, TAU); ctx.fill();
		ctx.restore();
	}

	// Sun: a pulsing outer glow (bigger and brighter on hover), corona streamers, the gradient-filled disc, hover outline and label.
	// With Shading off it's a flat disc of its own color (its glow), like the planets, with no glow, corona or sunspots.
	function drawSun(t) {
		const q = proj(0, 0, 0);
		const r = SUN.r * q.k;
		const hl = state.hover === SUN;
		SUN.sx = q.x; SUN.sy = q.y; SUN.sr = r;
		if (state.lighting) drawSunLit(q, r, hl, t);
		else drawFlat(SUN, q.x, q.y, r, hl);

		// Same hover outline as the planets: solid, just outside the disk (the flat look shows hover by filling the disc instead)
		if (hl && state.lighting) {
			const ow = HL.outlineWidth;
			ctx.strokeStyle = hexA(SUN.glow, 1); ctx.lineWidth = ow;
			ctx.beginPath(); ctx.arc(q.x, q.y, r + ow / 2, 0, TAU); ctx.stroke();
		}
		if (state.labels || hl) label(SUN.label || SUN.name, q.x, q.y + r + LABEL.sunGap, labelColors[LABEL.sunColor] || labelColors.hover, hl, SUN);
	}
	function drawSunLit(q, r, hl, t) {
		const C = SUN.corona;
		const pulse = (1 + C.pulse * Math.sin(t * C.pulseRate)) * (hl ? C.hoverScale : 1);
		let g = ctx.createRadialGradient(q.x, q.y, r * 0.5, q.x, q.y, r * C.radius * pulse);
		C.stops.forEach(([at, color], i) => g.addColorStop(at, hl && i === 0 ? C.hoverInner : color));
		ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, r * C.radius * pulse, 0, TAU); ctx.fill();
		drawCorona(q.x, q.y, r, state.coronaDays, hl);
		g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
		for (const [at, color] of SUN.disc) g.addColorStop(at, color);
		ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, TAU); ctx.fill();
		drawSunspots(q.x, q.y, r);
	}

	// Sunspots (SOLAR_DATA.sun.spots): points on the Sun's sphere, turning about its axis (world z) once every rotationDays.
	// Each visible spot is drawn as a dark penumbra with a darker umbra, squashed toward the edge of the disc (foreshortening)
	// and faded near the limb. (X, Y) = screen centre of the Sun, r = its radius in pixels.
	function drawSunspots(X, Y, r) {
		const spots = SUN.spots || [];
		if (!spots.length) return;
		const turn = state.days / (SUN.rotationDays || 25.4) * TAU, SL = SUN.spotLook;
		ctx.save();
		ctx.beginPath(); ctx.arc(X, Y, r, 0, TAU); ctx.clip();
		spots.forEach((s, i) => {
			const life = spotLife(s, i);
			if (life.size <= 0.01) return;
			const lat = (s.lat + life.dLat) * DEG, lon = (s.lon + life.dLon) * DEG + turn;
			const n = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
			const mu = dot3(n, TW);    // 1 = facing the viewer, 0 = on the edge, < 0 = far side
			if (mu <= 0.02) return;
			const x = X + dot3(n, RW) * r, y = Y - dot3(n, UW) * r;
			const a = s.size * life.size * r, ang = Math.atan2(y - Y, x - X), fade = Math.min(1, mu * 3), u = a * SL.umbraSize;
			ctx.fillStyle = `rgba(${SL.penumbra.join(',')},${SL.penumbraOpacity * fade})`;
			ctx.beginPath(); ctx.ellipse(x, y, a * mu, a, ang, 0, TAU); ctx.fill();
			ctx.fillStyle = `rgba(${SL.umbra.join(',')},${SL.umbraOpacity * fade})`;
			ctx.beginPath(); ctx.ellipse(x, y, u * mu, u, ang, 0, TAU); ctx.fill();
		});
		ctx.restore();
	}

	// Where a sunspot is in its life cycle (SOLAR_DATA.sun.spotLife), on the capped spin clock (state.spinDays).
	// Returns size = 0-1 multiplier on the spot's size, and dLon / dLat = how far (degrees) its group has wandered
	// this cycle. Every random choice comes from hash3(group, cycle number, ...), so it's repeatable, and spots in
	// the same group share their cycle length, timing and wander.
	function spotLife(s, i) {
		const L = SUN.spotLife;
		if (!L) return { size: 1, dLon: 0, dLat: 0 };
		const g = s.group ?? i + 1000;
		const len = L.life[0] + (L.life[1] - L.life[0]) * hash3(g, 0, 91);
		const tt = state.spinDays + hash3(g, 0, 92) * len, cycle = Math.floor(tt / len), f = tt / len - cycle;
		// Visible part of the cycle (0-1), shifted a little for each member so a group doesn't pop in all at once
		const member = spotMember(s, i, g);
		const v = (f / (1 - L.rest)) - member * L.stagger;
		const size = v <= 0 || v >= 1 ? 0 : smooth(0, L.grow, v) * (1 - smooth(1 - L.fade, 1, v));
		const W = L.wander || { lon: 0, lat: 0 };
		return { size, dLon: (hash3(g, cycle, 93) - 0.5) * 2 * W.lon, dLat: (hash3(g, cycle, 94) - 0.5) * 2 * W.lat };
	}

	// Position of a spot within its group (0 for the first listed, 1 for the second...), used to stagger their start
	function spotMember(s, i, g) {
		let k = 0;
		for (let j = 0; j < i; j++) if ((SUN.spots[j].group ?? j + 1000) === g) k++;
		return k;
	}

	// Small 3D vector helpers
	const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
	const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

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

	// Each pixel's view ray is intersected with the ring plane. The hit point gives the ring radius (opacity, color),
	// which side of the planet it is on (drawn behind or in front), and an exact soft-edged test against the planet's shadow.
	// Renders into two offscreen canvases: p.rb (ring behind the planet) and p.rf (in front).
	// rp = planet radius in pixels, L = unit vector toward the Sun. Returns the ring extent in planet radii.
	function renderRings(p, rp, L) {
		const kind = p.rings, lut = RING_LUT[kind], ext = RING_EXT[kind];
		const n = Math.max(8, Math.min(RENDER.maxRingTexture, Math.ceil(2 * rp * ext * dpr) + 2));
		if (!p.rb || p.rb.cv.width !== n) {
			const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d'); return { cv, g, img: g.createImageData(n, n) }; };
			p.rb = mk(); p.rf = mk();
		}
		const db = p.rb.img.data, df = p.rf.img.data;
		db.fill(0); df.fill(0);

		// Ring plane normal = the planet's spin axis
		const Nr = p.frame.n;
		const rn = dot3(RW, Nr), un = dot3(UW, Nr), tn = dot3(TW, Nr);

		// Skip when the rings are seen exactly edge-on (they'd be invisible anyway)
		if (Math.abs(tn) > 0.004) {

			// Are we looking at the sunlit face of the rings? The unlit face is much darker.
			const lit = dot3(L, Nr), sunlit = lit * tn > 0, sunAng = Math.min(1, Math.abs(lit) * RING_LIGHT.sunAngleGain);
			const { sunlitMin, unlit, unlitThin, shadow, shadowSoftness } = RING_LIGHT;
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
					const bright = !state.lighting ? 1 : sunlit ? sunlitMin + (1 - sunlitMin) * sunAng : unlit + unlitThin * (1 - op);    // Shading off: evenly lit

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

	// ----- Per-pixel sphere renderer -----
	// For each pixel: reconstruct the surface normal, rotate it into the planet's tilted, spinning frame to
	// sample its map, then light it from the Sun's true direction.
	// b = body (planet or moon), (X, Y) = screen centre, rp = radius in pixels, L = unit vector toward the Sun,
	// spin = rotation angle, t = time in seconds (drifts Earth's clouds).
	function renderBody(b, X, Y, rp, L, spin, t) {
		const sh = b.sh, atmo = sh.atmo, aK = sh.atmoK, limb = sh.limb, E = atmo ? LIGHT.atmosphereExtent : 1.0; // how far the atmosphere glow extends past the edge (in planet radii)
		const { gamma, ambient, ringShadow, rimPower, rimDaySide, haloPower, haloDaySide, haloStrength } = LIGHT;
		const { cloudColor: CC, glint, glintSharpness, glintColor: GC, lightsColor: LC, lightsDusk, lightsUnderCloud } = EARTH_FX;

		// Offscreen canvas size in device pixels, capped at render.maxBodyTexture so close zooms stay fast (it's scaled up when drawn)
		const n = Math.max(6, Math.min(RENDER.maxBodyTexture, Math.ceil(2 * rp * E * dpr) + 2));
		if (!b.cv || b.cv.width !== n) {
			b.cv = document.createElement('canvas'); b.cv.width = b.cv.height = n;
			b.g = b.cv.getContext('2d'); b.img = b.g.createImageData(n, n);
		}
		const d = b.img.data, px = 2 * E / n;
		const Lx = L[0], Ly = L[1], Lz = L[2];
		const fE1 = b.frame.e1, fE2 = b.frame.e2, fN = b.frame.n;    // the body's spin frame (see Spin axes)

		// Half-way vector between the Sun and the viewer, for the sun glint on Earth's oceans
		const Hv = norm3([Lx + TW[0], Ly + TW[1], Lz + TW[2]]);
		const RL = dot3(RW, L), UL = dot3(UW, L);
		const alb = b.alb, ex = b.ex, rk = b.rings;

		// Ring plane normal, for casting the ring shadow onto the planet
		const Nr = fN, LN = dot3(L, Nr);
		const cloudSpin = spin * EARTH_FX.cloudSpeed + (t || 0) * EARTH_FX.cloudDrift; // Earth's clouds drift slightly faster than the ground
		let o = 0;
		for (let j = 0; j < n; j++) {
			const sy = -E + (j + 0.5) * px;
			for (let i = 0; i < n; i++, o += 4) {
				const sx = -E + (i + 0.5) * px, rr = Math.sqrt(sx * sx + sy * sy);
				let R = 0, G = 0, B = 0;

				// Pixel coverage of the disc (anti-aliases the edge)
				const ab = clamp((1 - rr) / px + 0.5, 0, 1);
				if (ab > 0) {
					const k = rr > 0.999 ? 0.999 / rr : 1, ux = sx * k, uy = sy * k;

					// Surface normal (nx, ny, nz) in world space; mu = how directly the surface faces the viewer (1 at centre, 0 at the edge)
					const mu = Math.sqrt(Math.max(0, 1 - ux * ux - uy * uy));
					const nx = ux * RW[0] - uy * UW[0] + mu * TW[0];
					const ny = ux * RW[1] - uy * UW[1] + mu * TW[1];
					const nz = ux * RW[2] - uy * UW[2] + mu * TW[2];
					const nl = nx * Lx + ny * Ly + nz * Lz;

					// Rotate the normal into the body's own frame (its equator and spin axis), then subtract the spin to get map coordinates
					const bx = nx * fE1[0] + ny * fE1[1] + nz * fE1[2], by = nx * fE2[0] + ny * fE2[1] + nz * fE2[2], bz = nx * fN[0] + ny * fN[1] + nz * fN[2];
					const lonA = Math.atan2(by, bx), lat = Math.asin(clamp(bz, -1, 1));
					let u = (lonA - spin) / TAU; u -= Math.floor(u);
					const tj = clamp(((0.5 - lat / Math.PI) * MH) | 0, 0, MH - 1);
					const idx = (tj * MW + Math.min(MW - 1, (u * MW) | 0)) * 3;
					let ar = alb[idx], ag = alb[idx + 1], abl = alb[idx + 2];

					// Diffuse sunlight; if the ring plane lies between this point and the Sun, dim it by the ring's opacity there
					let diff = Math.max(0, nl);
					if (rk && diff > 0 && LN !== 0) {
						const tt = -(nx * Nr[0] + ny * Nr[1] + nz * Nr[2]) / LN;
						if (tt > 0) {
							const hx = nx + tt * Lx, hy = ny + tt * Ly, hz = nz + tt * Lz;
							diff *= 1 - ringShadow * ringOpacity(rk, Math.sqrt(hx * hx + hy * hy + hz * hz), Math.abs(LN));    // sunlight crosses the rings at slant |LN|
						}
					}

					// Brightness: lighting with gamma correction (softer day/night line), limb darkening toward the edge, tiny ambient term
					const lum = Math.pow(diff, gamma) * (1 - limb * (1 - mu)) + ambient;
					let sr = 0, sg = 0, sb = 0;

					// Earth only: blend in clouds, add the ocean sun glint and city lights on the night side
					if (ex) {
						let uc = (lonA - cloudSpin) / TAU; uc -= Math.floor(uc);
						const cl = ex[(tj * MW + Math.min(MW - 1, (uc * MW) | 0)) * 3 + 2];
						ar += (CC[0] - ar) * cl; ag += (CC[1] - ag) * cl; abl += (CC[2] - abl) * cl;
						const spec = ex[idx], lights = ex[idx + 1];
						if (spec > 0 && nl > 0) {
							const nh = nx * Hv[0] + ny * Hv[1] + nz * Hv[2];
							if (nh > 0) { const s = Math.pow(nh, glintSharpness) * glint * spec * (1 - cl); sr += s * GC[0]; sg += s * GC[1]; sb += s * GC[2]; }
						}
						if (lights > 0) { const nt = smooth(lightsDusk[0], lightsDusk[1], nl) * lights * (1 - cl * lightsUnderCloud); sr += nt * LC[0]; sg += nt * LC[1]; sb += nt * LC[2]; }
					}
					R = ar * lum + sr; G = ag * lum + sg; B = abl * lum + sb;

					// Atmosphere: coloured scattering that brightens near the edge on the day side
					if (atmo) {
						const rim = Math.pow(1 - mu, rimPower) * aK * clamp(nl + rimDaySide, 0, 1);
						R += atmo[0] * rim; G += atmo[1] * rim; B += atmo[2] * rim;
					}
				}

				// Final alpha; outside the disc only the atmosphere halo can contribute
				let A = ab;
				if (atmo && rr > 1 - px && rr < E) {

					// Thin scattering halo just past the limb, brightest on the day side
					const hk = clamp((E - rr) / (E - 1), 0, 1);
					const ha = Math.pow(hk, haloPower) * aK * clamp((sx * RL - sy * UL) / rr + haloDaySide, 0, 1) * haloStrength;
					A = ab + ha * (1 - ab);
					if (A > 0) {
						const w = ha * (1 - ab);
						R = (R * ab + atmo[0] * w) / A; G = (G * ab + atmo[1] * w) / A; B = (B * ab + atmo[2] * w) / A;
					}
				}
				d[o] = R * 255; d[o + 1] = G * 255; d[o + 2] = B * 255; d[o + 3] = A * 255;
			}
		}
		b.g.putImageData(b.img, 0, 0);
		ctx.drawImage(b.cv, X - E * rp, Y - E * rp, 2 * E * rp, 2 * E * rp);
	}

	// Spin angle for planet p (L = unit vector toward the Sun). Normally it turns steadily; with shading.faceSunLon it's turned so
	// that surface longitude points at the Sun (the Sun's longitude in the planet's tilted frame, minus the chosen longitude).
	function planetSpin(p, L) {
		const sh = p.sh;
		if (sh.faceSunLon == null) return state.spinDays * sh.spin;
		return Math.atan2(dot3(L, p.frame.e2), dot3(L, p.frame.e1)) - sh.faceSunLon * DEG;
	}

	// A planet's radius on screen (pixels), at least scale.minPixels so tiny true-scale planets stay visible
	const planetPx = p => Math.max(SCALE.minPixels, p.r * p.q.k);

	// Draw order for one planet: rings behind, soft halo, the shaded sphere, hover outline, rings in front.
	// Also records the planet's screen position/radius (sx, sy, sr) for hit-testing.
	function drawPlanet(p, t) {
		const q = p.q, r = planetPx(p);
		p.sx = q.x; p.sy = q.y; p.sr = Math.max(r, HL.minHitRadius);
		const L = norm3([-p.x, -p.y, -p.z]);
		const rext = p.rings ? renderRings(p, r, L) : 0;
		if (rext) ctx.drawImage(p.rb.cv, q.x - rext * r, q.y - rext * r, 2 * rext * r, 2 * rext * r);

		// Soft glow so small planets stay findable; stronger when hovered
		const hl = state.hover === p;
		const hr = r * (hl ? HL.hoverHalo : HL.halo);
		const halo = ctx.createRadialGradient(q.x, q.y, r * 0.9, q.x, q.y, hr);
		halo.addColorStop(0, hexA(p.glow, hl ? HL.hoverHaloOpacity : HL.haloOpacity)); halo.addColorStop(1, hexA(p.glow, 0));
		ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(q.x, q.y, hr, 0, TAU); ctx.fill();
		if (state.lighting) renderBody(p, q.x, q.y, r, L, planetSpin(p, L), state.spinDays);
		else drawFlat(p, q.x, q.y, r, state.hover === p);

		// Outline appears only while the mouse is over the planet; drawn just outside the disk so it doesn't cover the surface.
		// The flat look (Shading off) shows hover by filling the disc with its outline color instead.
		if (state.hover === p && state.lighting) {
			const ow = HL.outlineWidth;
			ctx.strokeStyle = hexA(p.glow, 1); ctx.lineWidth = ow;
			ctx.beginPath(); ctx.arc(q.x, q.y, r + ow / 2, 0, TAU); ctx.stroke();
		}
		if (rext) ctx.drawImage(p.rf.cv, q.x - rext * r, q.y - rext * r, 2 * rext * r, 2 * rext * r);
	}

	// Where moon m is: its angle th around its orbit (from the ascending node) and world position P, from its real orbit
	// elements (data.js): the node turns and the periapsis advances over their periods (nodes of orbits tilted past 90°
	// advance instead), the mean longitude grows at the moon's mean motion, and e adds the main eccentricity term. It circles
	// at a fixed stylized distance. Also sets m.frame to the orbit's frame, the axis the tidally locked moon spins about.
	function moonAt(m) {
		const days = m.realSpeed ? state.days : state.moonDays;    // realSpeed moons keep true time; others use the capped moon clock
		const o = m.orbit, { X, Y, Z } = m.ref, years = days / 365.25, inc = o.i * DEG;
		const node = (o.node + (o.Pnode ? 360 / o.Pnode * (Math.cos(inc) < 0 ? 1 : -1) * years : 0)) * DEG;
		const peri = (o.w + (o.Papsis ? 360 / o.Papsis * years : 0)) * DEG;
		const lam = (o.node + o.w + o.M + (o.n ?? 360 / o.P) * days) * DEG;    // mean longitude (node + w + M)
		const th = lam - node + 2 * o.e * Math.sin(lam - node - peri);    // argument of latitude, with the equation of the center
		const cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(inc), si = Math.sin(inc);
		const e1 = [X[0] * cn + Y[0] * sn, X[1] * cn + Y[1] * sn, X[2] * cn + Y[2] * sn];    // ascending node of the orbit
		const zxn = cross3(Z, e1), e2 = zxn.map((v, k) => v * ci + Z[k] * si), n = zxn.map((v, k) => -v * si + Z[k] * ci);
		m.frame = { e1, e2, n };
		const R = m.distance, p = m.parent, c = R * Math.cos(th), s = R * Math.sin(th);
		return { th, P: [p.x + c * e1[0] + s * e2[0], p.y + c * e1[1] + s * e2[1], p.z + c * e1[2] + s * e2[2]] };
	}

	function drawMoon(m, t) {
		const { th, P } = moonAt(m), q = proj(...P);

		// Tidally locked: the same face always points at its planet
		const r = Math.max(m.minPixels, m.r * q.k), hl = state.hover === m;
		m.sx = q.x; m.sy = q.y; m.sr = Math.max(r, 4);    // for hit-testing (moons can be clicked for their information card)
		if (state.lighting) renderBody(m, q.x, q.y, r, norm3([-P[0], -P[1], -P[2]]), th + Math.PI, t);
		else drawFlat(m, q.x, q.y, r, hl);

		// Hovered: an outline (lit view) and its name below it
		if (hl) {
			const ow = HL.outlineWidth;
			if (state.lighting) {
				ctx.strokeStyle = labelColors.hover; ctx.lineWidth = ow;
				ctx.beginPath(); ctx.arc(q.x, q.y, r + ow / 2, 0, TAU); ctx.stroke();
			}
			label(m.label || m.name, q.x, q.y + r + LABEL.gap, labelColors.hover, true);
		}
	}

	// Shading off: a flat disc filled with a darker shade of the body's color (b.flatFill), outlined in the color itself (b.flat).
	// The outline is up to 2px wide, thinner on tiny bodies so it doesn't swallow them. hl = hovered: filled with the outline
	// color (the outline stays the same width).
	function drawFlat(b, x, y, r, hl) {
		const w = Math.min(2, r * 0.4);
		ctx.fillStyle = hl ? b.flat : b.flatFill;
		ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
		ctx.strokeStyle = b.flat; ctx.lineWidth = w;
		ctx.beginPath(); ctx.arc(x, y, Math.max(0, r - w / 2), 0, TAU); ctx.stroke();
	}

	// Text label with a dark outline so it stays readable over anything
	// body = the Sun or planet the label belongs to; its on-screen box is saved as body.lb so the label can be clicked
	function label(text, x, y, color, strong, body) {
		ctx.font = `${LABEL.weight} ${labelSize}px ${labelFamily}`;    // same font and size as the control buttons (labels.matchControls); hovering changes only the color
		ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
		ctx.fillStyle = color; ctx.fillText(text, x, y);
		if (body) {
			const w = ctx.measureText(text).width;
			body.lb = { x0: x - w / 2 - LABEL.hitPadX, x1: x + w / 2 + LABEL.hitPadX, y0: y - LABEL.hitPadY, y1: y + LABEL.hitPadY };
		}
	}

	// Scene colors that change with the light / dark theme, read each frame from the scene's CSS variables (styles.css, .orrery).
	// Any variable that's missing keeps the data.js default (the dark look).
	let orbitColor = ORB.color, glowBlend = null;
	function readSceneColors(css) {
		const v = name => css.getPropertyValue(name).trim();
		STAR_COLOR = cssRGB(v('--scene-star')) || STAR.color.join(',');
		starRGB = STAR_COLOR.split(',').map(Number);
		starAlpha = parseFloat(v('--scene-star-opacity')) || 1;
		starTint = parseFloat(v('--scene-star-tint')) || 0;
		starSize = parseFloat(v('--scene-star-size')) || 1;
		constColor = v('--scene-constellation') || STAR.constellations.lineColor;
		constLabelColor = v('--scene-constellation-label') || STAR.constellations.labelColor;
		BELT_COLOR = cssRGB(v('--scene-belt')) || BELT_CFG.color.join(',');
		orbitColor = v('--scene-orbit') || ORB.color;
		glowBlend = v('--scene-glow-blend') || null;    // 'lighter' adds light (dark sky); 'source-over' paints normally (light sky)
	}

	// '#rrggbb' + alpha -> 'rgba(...)' string
	function hexA(hex, a) {
		const n = parseInt(hex.slice(1), 16);
		return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
	}

	// Move the view center to the chosen body (planet positions must be current), easing in after a change of body
	function updateCenter(t) {
		const c = state.center, T = c ? [c.x, c.y, c.z] : [0, 0, 0];
		if (centerFrom) {
			const u = reduced ? 1 : clamp((t - centerT0) / CENTER_GLIDE, 0, 1), e = u * u * (3 - 2 * u);
			O = T.map((v, i) => centerFrom[i] + (v - centerFrom[i]) * e);
			if (u >= 1) centerFrom = null;
		} else O = T;
	}
	function setCenter(body) {
		if (body === state.center) return;
		centerFrom = O.slice(); centerT0 = performance.now() / 1000;
		state.center = body;
		centerSel.value = body ? body.name : '';
	}

	// Draw one complete frame. t = real time in seconds (drives twinkle, pulse and spin).
	function render(t) {
		camera();
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

		// Label boxes are re-recorded as labels are drawn this frame (hidden labels can't be clicked)
		for (const b of [...PLANETS, SUN]) b.lb = null;
		ctx.clearRect(0, 0, W, H);    // transparent, so the page's background color (set in CSS) shows through
		const css = getComputedStyle(stage);
		labelColors.normal = css.getPropertyValue(LABEL.colorVar).trim() || labelColors.normal;
		labelColors.hover = css.getPropertyValue(LABEL.hoverColorVar).trim() || labelColors.hover;
		readSceneColors(css);
		updateCoronaColor(css);
		if (sizeRef && LABEL.matchControls) {
			const bs = getComputedStyle(sizeRef);
			labelSize = parseFloat(bs.fontSize) || labelSize;
			labelFamily = bs.fontFamily || labelFamily;
		}
		if (state.constellations) drawConstellations();
		if (state.stars) drawStars(t);

		for (const p of PLANETS) {
			p.E = anomalyAt(p, state.days);
			[p.x, p.y, p.z] = orbitPos(p, p.E);
		}
		updateCenter(t);
		for (const p of PLANETS) p.q = proj(p.x, p.y, p.z);
		// Orbit lines and trails; with Orbits off, only the hovered planet's (like its label)
		for (const p of PLANETS) if (state.orbits || state.hover === p) drawOrbit(p);
		if (state.comets && state.orbits) drawCometTrack();

		// Sun, planets, moons and asteroid belt rocks are drawn far-to-near so nearer things correctly overlap farther ones
		const bodies = [{ depth: proj(0, 0, 0).depth, draw: () => drawSun(t) }];
		for (const p of PLANETS) bodies.push({ depth: p.q.depth, draw: () => drawPlanet(p, t) });
		if (state.moons) for (const m of MOONS) bodies.push({ depth: proj(...moonAt(m).P).depth, draw: () => drawMoon(m, t) });
		const cb = state.comets ? cometBody() : null;    // hidden comets keep moving; they reappear wherever they've got to
		if (cb) bodies.push(cb);
		const rocks = beltRocks();
		let ri = 0;
		for (const body of bodies.sort((a, b) => b.depth - a.depth)) {
			while (ri < rocks.length && rocks[ri].q.depth > body.depth) drawRock(rocks[ri++]);
			body.draw();
		}
		while (ri < rocks.length) drawRock(rocks[ri++]);

		// Labels go on top of everything; the hovered planet's label shows even when labels are switched off
		if (state.labels || state.hover) {
			for (const p of PLANETS) {
				const hl = state.hover === p;
				if (!state.labels && !hl) continue;
				const extra = p.rings ? planetPx(p) * (RING_STYLES[p.rings].labelClearance || 0) : 0;
				label(p.label || p.name, p.q.x, p.q.y + planetPx(p) + LABEL.gap + extra, hl ? labelColors.hover : labelColors.normal, hl, p);
			}
		}
	}

	// ----- Comet -----
	// An occasional long-period comet (settings in SOLAR_DATA.comet). Its clock runs in simulated days, so it follows the speed slider.
	// Each pass is the stretch of a real Kepler orbit (AU, days) inside visibleAU, centred on perihelion, in a random direction;
	// distances are drawn on the planets' stylized scale. Like a real comet it crawls when far out and races past the Sun.
	const COMET = SOLAR_DATA.comet;
	const comet = (() => {
		if (!COMET) return null;
		const e = COMET.eccentricity, a = COMET.perihelionAU / (1 - e);    // semi-major axis, AU
		const n = TAU / (Math.pow(a, 1.5) * 365.256);    // mean motion, radians per day (Kepler's third law)
		const Ecut = Math.acos(clamp((1 - COMET.visibleAU / a) / e, -1, 1));
		const halfDays = (Ecut - e * Math.sin(Ecut)) / n;    // days from visibleAU in to perihelion
		return { e, a, n, Ecut, halfDays, timeScale: COMET.timeScale || 1, clock: 0, next: COMET.firstDelay, pass: null, color: COMET.color.join(',') };
	})();

	// days can be negative (Reverse): a pass then rewinds along its path and ends once it's back before its start, and no
	// new comet arrives until time runs forward again
	function updateComet(days) {
		if (!comet) return;
		comet.clock += days;
		if (comet.pass && comet.clock < comet.pass.t0) {
			comet.pass = null;
			comet.next = comet.clock + COMET.minGap + Math.random() * (COMET.maxGap - COMET.minGap);
		}
		if (comet.pass && (comet.clock - comet.pass.t0) * comet.timeScale > 2 * comet.halfDays) {
			comet.pass = null;
			comet.next = comet.clock + COMET.minGap + Math.random() * (COMET.maxGap - COMET.minGap);
		}
		if (!comet.pass && comet.clock >= comet.next) {
			comet.pass = {
				t0: comet.clock, dir: Math.random() < 0.5 ? 1 : -1,
				w: Math.random() * TAU, node: Math.random() * TAU,
				inc: (Math.random() * 2 - 1) * COMET.maxInclination * DEG,
			};
		}
	}

	// Comet at tp days from perihelion (negative = arriving): returns its scene position P and its real distance from the Sun rAU
	function cometAt(tp) {
		const { e, a, n } = comet, ps = comet.pass;
		const M = n * tp * ps.dir;

		// Solve Kepler's equation M = E - e sin E (Newton's method; the cube-root start handles e close to 1)
		let E = Math.abs(M) < 1 ? Math.sign(M) * Math.cbrt(6 * Math.abs(M)) : M;
		for (let i = 0; i < 50; i++) {
			const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
			E -= dE;
			if (Math.abs(dE) < 1e-12) break;
		}
		return cometAtE(E);
	}

	// Comet at eccentric anomaly E on the current pass's orbit: scene position P and real distance rAU
	function cometAtE(E) {
		const { e, a } = comet;
		return cometAtNu(2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)));
	}

	// Comet at true anomaly nu (its angle around the Sun, measured from perihelion) on the current pass's orbit
	function cometAtNu(nu) {
		const { e, a } = comet, ps = comet.pass;
		const rAU = a * (1 - e * e) / (1 + e * Math.cos(nu));
		const r = lerp(auToSceneSmooth(rAU), rAU * AU_TRUE, orbitMix);

		// In its own orbital plane, then tilted by the inclination and turned by the node
		const x = r * Math.cos(nu + ps.w), y0 = r * Math.sin(nu + ps.w);
		const y = y0 * Math.cos(ps.inc), z = y0 * Math.sin(ps.inc);
		return { P: [x * Math.cos(ps.node) - y * Math.sin(ps.node), x * Math.sin(ps.node) + y * Math.cos(ps.node), z], rAU };
	}

	// The comet's track: a faint line along its whole visible path, drawn with the planets' orbits. The line fades toward its far
	// ends, and the whole track fades in and out around the comet's closest approach to the Sun. Points are worked out once per pass, spaced evenly by
	// angle around the Sun (so the tight hairpin at perihelion is as smooth as the rest), and projected each frame.
	function drawCometTrack() {
		if (!comet || !comet.pass || COMET.showTrack === false || !COMET.trackOpacity) return;
		const ps = comet.pass;
		if (!ps.track) {
			const { e, Ecut } = comet, N = 400;
			const nuCut = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(Ecut / 2), Math.sqrt(1 - e) * Math.cos(Ecut / 2));
			ps.track = Array.from({ length: N + 1 }, (_, i) => cometAtNu((i / N * 2 - 1) * nuCut));
		}
		const tp = (comet.clock - ps.t0) * comet.timeScale - comet.halfDays;
		// The track only shows around closest approach: it fades in as the comet comes within trackAU of the Sun and out as it leaves
		const trackAU = COMET.trackAU || COMET.visibleAU;
		const fade = clamp((trackAU - cometAt(tp).rAU) / (trackAU * COMET.fadeRange), 0, 1);
		if (fade <= 0) return;
		ctx.save();
		ctx.lineWidth = 1; ctx.lineCap = 'round';    // round ends hide the joins between the separately-faded pieces
		let prev = null;
		for (const pt of ps.track) {
			const q = proj(pt.P[0], pt.P[1], pt.P[2]);
			if (prev) {
				const along = clamp((COMET.visibleAU - (pt.rAU + prev.rAU) / 2) / (COMET.visibleAU * COMET.trackEndFade), 0, 1);
				ctx.strokeStyle = `rgba(${comet.color},${COMET.trackOpacity * fade * along})`;
				ctx.beginPath(); ctx.moveTo(prev.q.x, prev.q.y); ctx.lineTo(q.x, q.y); ctx.stroke();
			}
			prev = { q, rAU: pt.rAU };
		}
		ctx.restore();
	}

	// Returns { depth, draw } for render()'s far-to-near list while a comet is passing, else null
	function cometBody() {
		if (!comet || !comet.pass) return null;
		const tp = (comet.clock - comet.pass.t0) * comet.timeScale - comet.halfDays;    // orbit days from perihelion
		const { P, rAU } = cometAt(tp), r = Math.hypot(P[0], P[1], P[2]) || 1;
		const qh = proj(P[0], P[1], P[2]);
		return { depth: qh.depth, draw: () => drawComet(P, r, rAU, tp, qh) };
	}

	// Ion tail: straight, pointing directly away from the Sun. Dust tail: broader and fainter, bending back along the path.
	// Both grow as the comet nears the Sun. The head is a soft coma with a bright nucleus. It fades in and out with distance from the Sun.
	// r = scene distance from the Sun, rAU = real distance, tp = days from perihelion.
	function drawComet(P, r, rAU, tp, qh) {
		const fade = clamp((COMET.visibleAU - rAU) / (COMET.visibleAU * COMET.fadeRange), 0, 1);
		if (fade <= 0) return;
		const away = [P[0] / r, P[1] / r, P[2] / r];
		const L0 = Math.min(COMET.maxTail, COMET.tailScale / auToSceneSmooth(rAU)), L = L0 * sizeF;    // tail length as in the stylized layout, shrunk with the bodies
		const heat = clamp(L0 / COMET.maxTail, COMET.minHeat, 1);    // brighter close to the Sun
		const { coma, ionTail: ion, dustTail: dt } = COMET;

		// Direction of travel (from a moment earlier), for the dust tail's backward bend
		const Pb = cometAt(tp - 1).P, back = norm3([Pb[0] - P[0], Pb[1] - P[1], Pb[2] - P[2]]);
		const bend = dt.bend;
		const dust = norm3([away[0] * (1 - bend) + back[0] * bend, away[1] * (1 - bend) + back[1] * bend, away[2] * (1 - bend) + back[2] * bend]);

		const tail = (dir, len, w0, w1, rgb, alpha) => {
			const qt = proj(P[0] + dir[0] * len, P[1] + dir[1] * len, P[2] + dir[2] * len);
			const dx = qt.x - qh.x, dy = qt.y - qh.y, dl = Math.hypot(dx, dy);
			if (dl < 1) return;
			const nx = -dy / dl, ny = dx / dl;
			const g = ctx.createLinearGradient(qh.x, qh.y, qt.x, qt.y);
			g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(1, `rgba(${rgb},0)`);
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.moveTo(qh.x + nx * w0, qh.y + ny * w0); ctx.lineTo(qt.x + nx * w1, qt.y + ny * w1);
			ctx.lineTo(qt.x - nx * w1, qt.y - ny * w1); ctx.lineTo(qh.x - nx * w0, qh.y - ny * w0);
			ctx.closePath(); ctx.fill();
		};
		const k = Math.max(COMET.minScale, qh.k * sizeF);
		tail(dust, L * dt.length, dt.width * k, dt.endWidth * k, dt.color.join(','), dt.opacity * heat * fade);
		tail(away, L, ion.width * k, ion.endWidth * k, comet.color, ion.opacity * heat * fade);

		const cr = (coma.size + coma.growth * heat) * k;
		const g = ctx.createRadialGradient(qh.x, qh.y, 0, qh.x, qh.y, cr);
		g.addColorStop(0, `rgba(255,255,255,${coma.coreOpacity * fade})`);
		g.addColorStop(0.25, `rgba(${comet.color},${coma.opacity * fade})`);
		g.addColorStop(1, `rgba(${comet.color},0)`);
		ctx.fillStyle = g; ctx.beginPath(); ctx.arc(qh.x, qh.y, cr, 0, TAU); ctx.fill();
	}

	// ----- Loop -----
	const SPIN_MAX_SPEED = CTRL.maxSpinSpeed;
	let last = performance.now();

	// Advance simulation time by real elapsed time x speed (capped so a background tab doesn't jump far), then draw
	// Date changes (the arrows, Today, typing a date) glide to the new date instead of jumping: state.days eases out to the
	// target over 0.35 s for a day, growing with the size of the jump to at most 1.5 s. Another change mid-glide carries on
	// from wherever it has got to (so holding an arrow runs smoothly). Instant with reduced motion.
	let timeGlide = null;
	function glideTo(days) {
		if (reduced) { const d = days - state.days; state.days = days; state.moonDays += d; updateComet(d); timeGlide = null; return; }
		const dist = Math.abs(days - state.days);
		timeGlide = { from: state.days, to: days, t0: performance.now(), dur: clamp(0.35 + 0.3 * Math.log10(1 + dist), 0.35, 1.5) * 1000 };
	}
	const glideTarget = () => timeGlide ? timeGlide.to : state.days;
	function stepGlide(now) {
		if (!timeGlide) return;
		const g = timeGlide, u = clamp((now - g.t0) / g.dur, 0, 1), e = 1 - (1 - u) ** 3;    // ease out
		const d = g.from + (g.to - g.from) * e - state.days;
		state.days += d; state.moonDays += d;
		updateComet(d);
		if (u >= 1) timeGlide = null;
	}

	// Keyboard turns, tilts and zooms, and Reset view, glide the camera to its new angle and zoom instead of snapping: each
	// frame the view closes a share of the gap to viewTarget (most of it within a quarter second), zoom in proportion. Held
	// keys keep moving the target, so the view turns steadily. Dragging, scrolling or pinching cancels it. Instant with
	// reduced motion.
	let viewTarget = null;
	function aimView(change) {
		const t = viewTarget || { az: state.az, el: state.el, zoom: state.zoom };
		change(t);
		t.el = clamp(t.el, TILT_MIN, TILT_MAX); t.zoom = clamp(t.zoom, zoomMin(), zoomMax());
		if (reduced) { Object.assign(state, { az: t.az, el: t.el, zoom: t.zoom }); viewTarget = null; }
		else viewTarget = t;
	}
	function stepView(dt) {
		if (!viewTarget) return;
		const t = viewTarget, k = 1 - Math.exp(-dt * 12);
		state.az += (t.az - state.az) * k;
		state.el += (t.el - state.el) * k;
		state.zoom = Math.exp(Math.log(state.zoom) + (Math.log(t.zoom) - Math.log(state.zoom)) * k);
		if (Math.abs(t.az - state.az) < 1e-4 && Math.abs(t.el - state.el) < 1e-4 && Math.abs(Math.log(t.zoom / state.zoom)) < 1e-4) {
			Object.assign(state, { az: t.az, el: t.el, zoom: t.zoom }); viewTarget = null;
		}
	}

	function frame(now) {
		const dt = Math.min(0.1, (now - last) / 1000); last = now;
		stepOrbitMix(dt); stepSizeMix(dt); stepGlide(now); stepView(dt);
		if (state.playing && !timeGlide) {    // the clock waits while a date change glides
			const dir = state.reverse ? -1 : 1;    // Reverse runs every clock backwards
			state.days += dir * dt * state.speed;
			updateComet(dir * dt * state.speed);

			// Planet spin follows simulated time, but above SPIN_MAX_SPEED days/s it stops speeding up:
			// faster than that, surfaces turn so far between frames that they flicker or appear to spin backwards
			state.spinDays += dir * dt * Math.min(state.speed, SPIN_MAX_SPEED);

			// The corona's streamers follow simulated time too, capped at sun.streamers.maxSpeed days/s so they don't flicker
			if (ST) state.coronaDays += dir * dt * Math.min(state.speed, ST.maxSpeed);

			// Moons run on their own clock, capped at controls.maxMoonSpeed days/s so the fast inner moons don't whirl
			state.moonDays += dir * dt * Math.min(state.speed, CTRL.maxMoonSpeed);
		}
		render(now / 1000);
		syncDate();
		if (infoBody) updateInfo();
		requestAnimationFrame(frame);
	}
	requestAnimationFrame(frame);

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

	// Human-readable speed, e.g. "6 hours/s", "1 day/s", "2.5 months/s", "1 year/s"
	function fmtSpeed(d) {
		if (d < 1) return `${Math.round(d * 24)} hours/s`;
		if (d < 60) { const n = Math.round(d); return `${n} day${n === 1 ? '' : 's'}/s`; }
		if (d < 360) return `${(d / 30.44).toFixed(d < 300 ? 1 : 0)} months/s`;
		const y = +(d / 365.25).toFixed(1);
		return `${y} year${y === 1 ? '' : 's'}/s`;
	}
	function syncSpeed() {

		// Slider runs on a log scale from controls.minSpeed (~4 hours/s) up to controls.maxSpeed (1 year/s)
		const lo = Math.log10(CTRL.minSpeed), hi = Math.log10(CTRL.maxSpeed);
		state.speed = Math.pow(10, lo + speedIn.value / 100 * (hi - lo));
		speedOut.textContent = fmtSpeed(state.speed);
	}
	{
		const lo = Math.log10(CTRL.minSpeed), hi = Math.log10(CTRL.maxSpeed);
		speedIn.value = clamp((Math.log10(INITIAL.speed) - lo) / (hi - lo), 0, 1) * 100;    // slider position for initial.speed
	}
	speedIn.addEventListener('input', syncSpeed); syncSpeed();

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
	// Shading toggle (id "lighting"): sunlit, shaded planets and moons, or flat discs of solid color (remembered like the others)
	// Moons, Comets and Orbits toggles (remembered like the others)
	for (const [id, key] of [['moons', 'moons'], ['comets', 'comets'], ['orbits', 'orbits']]) {
		const btn = document.getElementById(id);
		btn.setAttribute('aria-pressed', state[key]);
		btn.addEventListener('click', () => { state[key] = !state[key]; saveFlag('orrery.' + key, state[key]); btn.setAttribute('aria-pressed', state[key]); });
	}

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
	// Reset view glides back to the starting angle and zoom (turning the short way round) and recenters
	document.getElementById('reset').addEventListener('click', () => {
		aimView(t => {
			const turn = ((DEFAULT_VIEW.az - t.az) % TAU + TAU + Math.PI) % TAU - Math.PI;
			t.az += turn; t.el = DEFAULT_VIEW.el; t.zoom = DEFAULT_VIEW.zoom;
		});
		setCenter(START_CENTER);
	});

	// Center selector: the Sun (value '') or any planet
	const centerSel = document.getElementById('centerOn');
	for (const b of [SUN, ...PLANETS]) centerSel.add(new Option(b.label || b.name, b === SUN ? '' : b.name));
	centerSel.addEventListener('change', () => setCenter(PLANETS.find(p => p.name === centerSel.value) || null));
	const START_CENTER = PLANETS.find(p => p.name === INITIAL.center) || null;    // initial.center ('Sun' or unknown = the Sun)
	state.center = START_CENTER; centerSel.value = START_CENTER ? START_CENTER.name : '';    // no glide on load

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
		p.set('scale', [state.trueOrbits && 'orbits', state.toScale && 'planets'].filter(Boolean).join(','));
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
			state.trueOrbits = on.has('orbits'); state.toScale = on.has('planets');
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
	document.getElementById('shareView').addEventListener('click', async () => {
		const url = viewLink();
		if (navigator.share && window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
			try { await navigator.share({ title: 'PlanetScope', url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
		}
		try { await navigator.clipboard.writeText(url); showToast('Link to this view copied'); }
		catch (err) { window.prompt('Copy this link to share the view:', url); }
	});

	// ----- Information card -----
	// Shown when a body without a url (data.js) is clicked: its name, type, facts from SOLAR_DATA.info and the planet data,
	// and the current distance from Earth, which follows the simulated date (it's refreshed every frame, but the page only
	// changes when the shown value does).
	const INFO = SOLAR_DATA.info || {};
	const infoEl = document.getElementById('info'), infoFacts = document.getElementById('infoFacts');
	let infoBody = null, infoDistEl = null;
	const AU_KM = 149597871;
	const fmt = (n, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
	const sig3 = n => { const d = Math.max(0, 2 - Math.floor(Math.log10(Math.abs(n)))); return fmt(n, Math.min(d, 2)); };

	// Where a body really is (AU, heliocentric, on its elliptical orbit): the Sun at the center, planets at their true distance.
	// (Uses a copy of the planet's elements, so the drawing's p.el is left alone.)
	function realPos(b, days) {
		if (b === SUN) return [0, 0, 0];
		const saved = b.el, E = anomalyAt(b, days), pos = orbitPos(b, E, b.el.a);
		b.el = saved;
		return pos;
	}
	const EARTH = PLANETS.find(p => p.name === 'Earth');
	// A moon's real position: its planet's, plus its real distance (orbit.a) in the direction it really is (moonAt)
	function moonRealPos(m) {
		const P = moonAt(m).P, p = m.parent, dx = P[0] - p.x, dy = P[1] - p.y, dz = P[2] - p.z, len = Math.hypot(dx, dy, dz) || 1;
		const base = realPos(p, state.days), s = m.orbit.a / AU_KM / len;
		return [base[0] + dx * s, base[1] + dy * s, base[2] + dz * s];
	}
	function distanceFromEarth(b) {
		const a = b.parent ? moonRealPos(b) : realPos(b, state.days), e = realPos(EARTH, state.days);
		const au = Math.hypot(a[0] - e[0], a[1] - e[1], a[2] - e[2]);
		if (au < 0.01) return `${fmt(Math.round(au * AU_KM / 100) * 100)} km`;    // the Moon: in km
		return `${sig3(au)} AU (${sig3(au * AU_KM / 1e6)} million km)`;
	}

	function showInfo(b) {
		const i = INFO[b.name] || {};
		infoBody = b;
		document.getElementById('infoName').textContent = b.label || b.name;
		document.getElementById('infoName').style.color = b.glow || '';
		document.getElementById('infoType').textContent = i.type || '';
		document.getElementById('infoAbout').textContent = i.about || '';
		const rows = [], moon = !!b.parent, planetName = moon ? (b.parent.label || b.parent.name) : '';
		if (b.km) rows.push(['Diameter', `${fmt(2 * b.km)} km`]);
		if (moon) {
			const P = b.orbit.P;
			rows.push([`From ${planetName}`, `${fmt(Math.round(b.orbit.a / 100) * 100)} km`]);
			rows.push(['Orbit', P < 2 ? `${fmt(P * 24, 1)} hours` : `${fmt(P, P < 10 ? 2 : 1)} days${b.orbit.i > 90 ? ', backwards' : ''}`]);
			if (b.parent !== EARTH) rows.push(['From Earth now', '']);    // (the Moon's is the row above)
			rows.push(['Day', `Same as its orbit: it always shows ${planetName} the same face`]);
		} else {
			if (b.a) rows.push(['From the Sun', `${sig3(b.a)} AU (${sig3(b.a * AU_KM / 1e6)} million km)`]);
			if (b !== EARTH) rows.push(['From Earth now', '']);
			if (b.P) rows.push(['Year', b.P < 1000 ? `${fmt(b.P)} days` : `${fmt(b.P / 365.25, 1)} years`]);
		}
		if (!moon && i.day) rows.push(['Day', i.day]);
		if (i.temperature) rows.push(['Temperature', i.temperature]);
		if (i.moons != null) rows.push(['Moons', fmt(i.moons)]);
		infoFacts.replaceChildren(...rows.flatMap(([k, v]) => {
			const dt = document.createElement('dt'), dd = document.createElement('dd');
			dt.textContent = k; dd.textContent = v;
			return [dt, dd];
		}));
		const distRow = [...infoFacts.querySelectorAll('dt')].find(dt => dt.textContent === 'From Earth now');
		infoDistEl = distRow ? distRow.nextElementSibling : null;
		updateInfo();
		infoEl.classList.remove('closing'); clearTimeout(infoCloseTimer);    // reopened while closing: stay open
		infoEl.hidden = false;    // showing it starts its opening animation (styles.css)
	}
	// Closing plays the same fade-and-shrink as the About dialog, then hides the card (at once with reduced motion; a timer
	// makes sure it hides even if the animation's end never arrives)
	let infoCloseTimer = 0;
	function hideInfo() {
		infoBody = null; infoDistEl = null;
		if (infoEl.hidden || infoEl.classList.contains('closing')) return;
		if (reduced) { infoEl.hidden = true; return; }
		const finish = () => { clearTimeout(infoCloseTimer); if (!infoEl.classList.contains('closing')) return; infoEl.classList.remove('closing'); infoEl.hidden = true; };
		infoEl.classList.add('closing');
		infoEl.addEventListener('animationend', e => { if (e.target === infoEl) finish(); }, { once: true });
		infoCloseTimer = setTimeout(finish, 400);
	}
	function updateInfo() {
		if (!infoDistEl) return;
		const text = distanceFromEarth(infoBody);
		if (infoDistEl.textContent !== text) infoDistEl.textContent = text;
	}
	document.getElementById('infoClose').addEventListener('click', hideInfo);

	// Hit-test: the body whose label is under the pointer, else the nearest planet, moon (when shown) or Sun within its radius +
	// controls.hitMargin px, or null. Labels are drawn on top, so a pointer over a label picks that label's body first.
	function pick(x, y) {
		for (const p of [...PLANETS, SUN]) {
			const b = p.lb;
			if (b && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return p;
		}
		let best = null, bd = Infinity;
		for (const p of [...PLANETS, SUN, ...(state.moons ? MOONS : [])]) {
			if (p.sx == null) continue;
			const d = Math.hypot(x - p.sx, y - p.sy);
			if (d < p.sr + CTRL.hitMargin && d < bd) { bd = d; best = p; }
		}
		return best;
	}

	// Drag to orbit, wheel / pinch to zoom
	// Active pointers (mouse, pen or fingers) by id; two at once = pinch zoom
	const pointers = new Map();
	let drag = null, pinch0 = null;
	canvas.addEventListener('pointerdown', e => {
		viewTarget = null;    // a drag or pinch takes over from any keyboard / reset glide
		canvas.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
		if (pointers.size === 1) drag = { x: e.offsetX, y: e.offsetY, az: state.az, el: state.el, moved: false,

			// Sideways and up/down drag directions. Both flip when the camera is below the orbital plane, and drags that start
			// in the upper half of the view (above the Sun) reverse both. Decided when the drag starts, so a drag that crosses
			// the plane keeps going the same way instead of reversing (and sticking) at the crossing.
			dir: (state.el >= 0 ? -1 : 1) * (e.offsetY < cy ? -1 : 1),
			vdir: (state.el >= 0 ? 1 : -1) * (e.offsetY < cy ? -1 : 1) };
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: state.zoom }; drag = null;
		}
	});

	// Pinch zooms, drag rotates the camera (left/right = around the Sun, up/down = height), otherwise update hover.
	// Touch works the same as the mouse: one finger rotates, two fingers pinch to zoom.
	canvas.addEventListener('pointermove', e => {
		if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
		if (pinch0 && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			state.zoom = clamp(pinch0.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d, zoomMin(), zoomMax());
			return;
		}
		if (drag) {
			const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
			if (!drag.moved && Math.abs(dx) + Math.abs(dy) > CTRL.dragThreshold) { drag.moved = true; canvas.classList.add('dragging'); }
			if (drag.moved) {
				state.az = drag.az - drag.dir * dx * CTRL.dragSpeed;
				state.el = clamp(drag.el + drag.vdir * dy * CTRL.tiltSpeed, TILT_MIN, TILT_MAX);    // above or below the orbital plane, within the limits in data.js
			}
			return;
		}
		const h = pick(e.offsetX, e.offsetY);
		state.hover = h; canvas.classList.toggle('hovering', !!h);    // every body can be clicked: its page (url) or its information card
	});
	const endPointer = e => {
		pointers.delete(e.pointerId);
		if (pointers.size < 2) pinch0 = null;

		// A click (not a drag) on a body opens its page in the same tab
		if (drag && !drag.moved && e.type === 'pointerup') {
			const h = pick(e.offsetX, e.offsetY);
			if (h && h.url) window.location.href = h.url;
			else if (h) showInfo(h);
			else hideInfo();    // a click on empty space closes the card
		}
		if (pointers.size === 0) { drag = null; canvas.classList.remove('dragging'); }
	};
	canvas.addEventListener('pointerup', endPointer);
	canvas.addEventListener('pointercancel', endPointer);
	canvas.addEventListener('pointerleave', () => { if (!drag) state.hover = null; });

	// Mouse wheel / trackpad swipe (and trackpad pinch) zooms, except while a drag is rotating the view
	canvas.addEventListener('wheel', e => {
		viewTarget = null;
		e.preventDefault();
		if (drag && drag.moved) return;
		state.zoom = clamp(state.zoom * Math.exp(-e.deltaY * CTRL.wheelZoom), zoomMin(), zoomMax());
	}, { passive: false });

	// Controls panel: starts collapsed, with just the Controls button showing. It slides up when the Controls button is clicked
	// or tapped (or with the H key) and closes again by itself: with a mouse, once the pointer leaves it (below); on touch
	// screens, with a tap outside the cards; from the keyboard, with H or Escape. A closed panel is inert, so its controls
	// can't be tabbed to while off screen.
	const panel = document.getElementById('panel'), showBtn = document.getElementById('showHud');
	const hudOpen = () => panel.classList.contains('open');
	function setHud(visible) {
		panel.classList.toggle('open', visible); panel.inert = !visible;
		showBtn.classList.toggle('away', visible); showBtn.inert = visible;
		showBtn.setAttribute('aria-expanded', visible);
	}
	// Closing moves focus that was inside the panel back to the Controls button (preventScroll: the panel is sliding, and
	// scrolling something into view would shift the scene)
	const focusQuiet = el => el.focus({ preventScroll: true });
	function closeHud() {
		if (!hudOpen()) return;
		const hadFocus = panel.contains(document.activeElement);
		setHud(false);
		if (hadFocus) focusQuiet(showBtn);
	}
	// Opened from the keyboard, focus goes to the first control (the date); opened with a click or tap, it stays put
	showBtn.addEventListener('click', e => { setHud(true); if (e.detail === 0) focusQuiet(dateOut); });
	setHud(false);
	requestAnimationFrame(() => stage.classList.add('hud-ready'));    // from here on sliding is animated (see the CSS)

	// A tap or click on the scene outside the cards closes the panel
	stage.addEventListener('pointerdown', e => {
		if (hudOpen() && !e.target.closest('.panel, .card, .show-hud')) closeHud();    // the panel itself takes touches on touch screens (styles.css)
	});

	// With a mouse: pointing at the Controls button opens the panel, and it closes again once the pointer has been outside
	// the cards for controls.hoverCloseDelay ms. "Outside" means outside the box around all the cards, gaps included: the
	// gaps let the mouse through to the scene, and the Controls button sits under the middle one, so a pointer resting there
	// would otherwise close the panel, see the button reappear under it, reopen it, and loop. The position is checked again
	// when the delay is up (the cards may still have been sliding into place when it started).
	// It stays open while a control is in use: during a drag that started in the panel (e.g. a slider), while the date field
	// is being edited, and while the Center on dropdown list is open (the list isn't part of the page, so the pointer looks
	// like it left; the page gets no pointer events while it's open, so the next one means it has closed).
	if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
		let px = -1, py = -1, pressed = false, listOpen = false, closeTimer = 0;
		const cards = [...panel.querySelectorAll('.card')];
		function pointerInside() {
			if (px < 0) return false;    // pointer outside the window
			const r = showBtn.getBoundingClientRect();
			if (!showBtn.classList.contains('away') && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) return true;
			let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
			for (const c of cards) {
				const cr = c.getBoundingClientRect();
				x0 = Math.min(x0, cr.left); y0 = Math.min(y0, cr.top); x1 = Math.max(x1, cr.right); y1 = Math.max(y1, cr.bottom);
			}
			return px >= x0 && px <= x1 && py >= y0 && py <= y1;
		}
		const busy = () => pressed || listOpen || document.activeElement === dateIn;
		const cancelClose = () => { clearTimeout(closeTimer); closeTimer = 0; };
		function scheduleClose() {
			if (closeTimer) return;
			closeTimer = setTimeout(() => {
				closeTimer = 0;
				if (!hudOpen()) return;
				if (pointerInside() || busy()) return;    // checked again now the cards are in place
				closeHud();
			}, CTRL.hoverCloseDelay);
		}
		function track(e) {
			if (e.pointerType !== 'mouse') return;
			px = e.clientX; py = e.clientY;
			if (!hudOpen()) return;
			if (pointerInside()) cancelClose(); else scheduleClose();
		}
		showBtn.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !hudOpen()) setHud(true); });
		window.addEventListener('pointermove', track);
		document.addEventListener('pointerout', e => { if (!e.relatedTarget && e.pointerType === 'mouse') { px = py = -1; if (hudOpen()) scheduleClose(); } });    // left the window
		panel.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') pressed = true; });
		const released = () => { if (pressed) { pressed = false; if (!pointerInside()) scheduleClose(); } };
		window.addEventListener('pointerup', released);
		panel.addEventListener('focusout', () => { if (!pointerInside()) scheduleClose(); });    // e.g. the date field was closed
		centerSel.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') listOpen = true; });
		const listClosed = () => { if (listOpen) { listOpen = false; if (!pointerInside()) scheduleClose(); } };
		centerSel.addEventListener('change', listClosed);
		// A button released over the dropdown list never reaches the page, so a move with no button held also ends a press
		window.addEventListener('pointermove', e => { if (e.buttons === 0) { released(); listClosed(); } });
	}

	// Keyboard, anywhere on the page except while typing in or adjusting a field (text, the date field, sliders, the Center
	// on list) or with the About dialog open; shortcuts with Ctrl / Cmd / Alt are left to the browser.
	//   ← →  rotate the view around the Sun      ↑ ↓  tilt it          (Shift: bigger steps)
	//   + −  zoom in / out                        , .  one day back / forward
	//   I    the centered body's information card (the Sun by default), again to close it
	//   R    reset the view    Space  play / pause    H  show / hide the controls    Esc  close the card or the controls
	const KEY_TURN = 3 * DEG, KEY_ZOOM = 1.12;
	document.addEventListener('keydown', e => {
		if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
		const t = e.target, typing = t instanceof Element && t.matches('input, select, textarea, [contenteditable]');
		if (e.key === 'Escape') {
			if (typing) return;    // the date field handles its own Escape
			if (infoBody) { hideInfo(); return; }
			if (hudOpen()) closeHud();
			return;
		}
		if (typing) return;
		const big = e.shiftKey ? 4 : 1;
		let handled = true;
		switch (e.key) {
			case 'ArrowLeft': aimView(v => { v.az -= KEY_TURN * big; }); break;
			case 'ArrowRight': aimView(v => { v.az += KEY_TURN * big; }); break;
			case 'ArrowUp': aimView(v => { v.el += KEY_TURN * big; }); break;
			case 'ArrowDown': aimView(v => { v.el -= KEY_TURN * big; }); break;
			case '+': case '=': aimView(v => { v.zoom *= KEY_ZOOM ** big; }); break;
			case '-': case '_': aimView(v => { v.zoom /= KEY_ZOOM ** big; }); break;
			case ',': case '<': stepDays(-1); break;
			case '.': case '>': stepDays(1); break;
			case 'i': case 'I': if (infoBody) hideInfo(); else showInfo(state.center || SUN); break;
			case 'r': case 'R': document.getElementById('reset').click(); break;
			case 'h': case 'H': if (hudOpen()) closeHud(); else { setHud(true); focusQuiet(dateOut); } break;
			case ' ':
				// Space on a button presses that button; elsewhere (the scene, the page) it plays / pauses
				if (t instanceof Element && t.closest('button, a')) { handled = false; break; }
				playBtn.click(); break;
			default: handled = false;
		}
		if (handled) e.preventDefault();
	});
	function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
})();
