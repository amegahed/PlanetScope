// PlanetScope: Procedural surface maps for every planet and moon (equirectangular albedo maps, generated once at startup).
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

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
const CR_MIMA = craterSet(SURF.craters.Mimas), CR_ENCE = craterSet(SURF.craters.Enceladus), CR_TETH = craterSet(SURF.craters.Tethys);
const CR_DION = craterSet(SURF.craters.Dione), CR_RHEA = craterSet(SURF.craters.Rhea), CR_IAPE = craterSet(SURF.craters.Iapetus);
const CR_CHAR = craterSet(SURF.craters.Charon);

// A point on a moon's map, from latitude and west longitude (degrees), as a unit vector. A tidally locked moon's map has
// longitude 0 facing its planet, and its leading side (90° W) along -y, its trailing side (270° W) along +y.
const westDir = (lat, lonW) => { const a = lat * DEG, o = -lonW * DEG; return [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)]; };

// One giant crater (settings { lat, lon (° W), radius (°) }): a darker floor, a bright rim and a bright central peak
// (peak = its size, in crater radii)
function bigCrater(col, x, y, z, C, R, peak) {
	const k = Math.acos(clamp(x * C[0] + y * C[1] + z * C[2], -1, 1)) / R;
	if (k >= CRATER.rimEnd) return col;
	const f = k < peak ? CRATER.rim : k < CRATER.rimStart ? CRATER.floor + CRATER.floorRise * k : CRATER.rim;
	return col.map(v => v * f);
}

// One function per body. Each receives a point on the unit sphere (x, y, z) plus its latitude and longitude
// in radians, and returns { c: [r, g, b] } albedo color. Earth also returns e: [ocean shine, city lights, cloud cover].
// Colors, feature positions and latitude bands come from SOLAR_DATA.surfaces.bodies (see data.js); the noise patterns are here.
const SB = SURF.bodies;
const MIMAS_BIG = westDir(SB.Mimas.big.lat, SB.Mimas.big.lon), TETHYS_BIG = westDir(SB.Tethys.big.lat, SB.Tethys.big.lon);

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

// Earth's real land (earth-land.js): the fraction of each cell that is land (0-1), and a blurred copy that is high near
// the coast (for the shallow water). landAt reads either one smoothly at any latitude / longitude (radians).
const LAND = (() => {
	const { width: w, height: h, rows } = EARTH_LAND, land = new Float32Array(w * h);
	rows.forEach((r, j) => { for (let i = 0; i < w; i++) land[j * w + i] = parseInt(r[i], 17) / 16; });
	const rad = Math.max(1, Math.round(SB.Earth.shallowSea * w / 360)), near = Float32Array.from(land), tmp = new Float32Array(w * h);
	for (let pass = 0; pass < 2; pass++) {
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
			let s = 0; for (let k = -rad; k <= rad; k++) s += near[j * w + (i + k + w) % w]; tmp[j * w + i] = s / (2 * rad + 1);
		}
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
			let s = 0; for (let k = -rad; k <= rad; k++) s += tmp[clamp(j + k, 0, h - 1) * w + i]; near[j * w + i] = s / (2 * rad + 1);
		}
	}
	return { w, h, land, near };
})();
function landAt(grid, lat, lon) {
	const { w, h } = LAND;
	let u = lon / TAU * w - 0.5; u -= Math.floor(u / w) * w;
	const v = clamp((0.5 - lat / Math.PI) * h - 0.5, 0, h - 1);
	const i0 = Math.floor(u), j0 = Math.floor(v), i1 = (i0 + 1) % w, j1 = Math.min(j0 + 1, h - 1), fu = u - i0, fv = v - j0;
	const top = grid[j0 * w + i0] * (1 - fu) + grid[j0 * w + i1] * fu, bot = grid[j1 * w + i0] * (1 - fu) + grid[j1 * w + i1] * fu;
	return top * (1 - fv) + bot * fv;
}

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

	// The real continents (earth-land.js, coastlines roughened a little by noise). Land colour depends on latitude, moisture
	// and noise "height" (forest, desert band, mountains, tundra, ice). Clouds are a separate layer that drifts over the surface.
	Earth(x, y, z, lat, lon) {
		const S = SB.Earth, alat = Math.abs(lat) / DEG;
		const h = fbm(x * 1.8, y * 1.8, z * 1.8, 6, 11);
		const c0 = fbm(x * 2.6, y * 2.6, z * 5.5, 5, 14);
		const cloud = clamp(smooth(S.cloudCover[0], S.cloudCover[1], c0) + S.equatorClouds * Math.exp(-((alat / 7) ** 2)) * smooth(0.45, 0.6, c0), 0, 0.95);
		let col, spec = 0, lights = 0;

		// Land
		if (landAt(LAND.land, lat, lon) + (h - 0.5) * S.coastNoise > 0.5) {
			const veg = fbm(x * 4, y * 4, z * 4, 4, 12), db = S.desertLat;
			const dry = clamp(smooth(db[0], db[1], alat) * (1 - smooth(db[2], db[3], alat)) * 1.2 + (veg - 0.5) * 1.6, 0, 1);
			col = mix3(S.forest, S.desert, dry);
			col = mix3(col, S.mountain, smooth(S.mountainHeight[0], S.mountainHeight[1], h) * S.mountainStrength);
			col = mix3(col, S.tundra, smooth(S.tundraLat[0], S.tundraLat[1], alat));
			if (alat > S.iceCapLat + (veg - 0.5) * 10) col = S.ice;
			else lights = smooth(0.58, 0.72, fbm(x * 16, y * 16, z * 16, 3, 13)) * (1 - dry * 0.6) * (1 - smooth(S.citiesLat[0], S.citiesLat[1], alat));
		} else {

			// Ocean: lighter near coasts, deeper blue offshore, shiny (spec = 1), with polar sea ice
			col = mix3(S.shallow, S.deep, smooth(0.3, 0.05, landAt(LAND.near, lat, lon) + (h - 0.5) * 0.3));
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

	// Mimas: grey and crater-saturated, with the giant crater Herschel
	Mimas(x, y, z) {
		const S = SB.Mimas, n = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 131), f = fbm(x * 8, y * 8, z * 8, 3, 132);
		const col = mix3(S.grey, S.dark, smooth(0.4, 0.7, n) * 0.5).map(v => v * (0.94 + 0.12 * f));
		return { c: bigCrater(cratered(col, x, y, z, CR_MIMA), x, y, z, MIMAS_BIG, S.big.radius * DEG, S.peak) };
	},

	// Enceladus: brilliant white, lightly cratered in the north, with four parallel bluish tiger stripes near the south pole
	Enceladus(x, y, z, lat) {
		const S = SB.Enceladus, n = fbm(x * 3, y * 3, z * 3, 4, 137), w = fbm(x * 4, y * 4, z * 4, 3, 138);
		let col = mix3(S.ice, S.shade, smooth(0.45, 0.7, n) * 0.6);
		col = mix3(col, cratered(col, x, y, z, CR_ENCE), smooth(0, 30, lat / DEG));    // craters only on the older northern plains
		const south = smooth(S.stripeLat + 5, S.stripeLat - 5, lat / DEG);
		const t = (x * 0.8 + y * 0.6) * 3.5 + 0.5 + (w - 0.5) * 0.5, line = Math.round(t);
		const stripe = line >= -1 && line <= 2 ? 1 - smooth(0, S.stripeWidth, Math.abs(t - line) / 3.5) : 0;
		col = mix3(col, S.stripes, south * (0.15 + 0.85 * stripe));
		return { c: col };
	},

	// Tethys: bright ice, a little darker on its trailing side, with the giant crater Odysseus and the canyon Ithaca Chasma
	// running along the great circle 90° from it
	Tethys(x, y, z) {
		const S = SB.Tethys, n = fbm(x * 2.5, y * 2.5, z * 2.5, 4, 139), w = fbm(x * 3, y * 3, z * 3, 3, 140);
		let col = mix3(S.ice, S.trailing, smooth(-0.3, 0.7, y + (n - 0.5) * 0.6)).map(v => v * (0.95 + 0.1 * n));
		col = cratered(col, x, y, z, CR_TETH);
		const C = TETHYS_BIG, off = Math.abs(Math.asin(clamp(x * C[0] + y * C[1] + z * C[2], -1, 1))) / DEG + (w - 0.5) * 6;
		col = mix3(col, S.canyon, (1 - smooth(S.canyonWidth * 0.5, S.canyonWidth, off)) * smooth(0.35, 0.45, w) * 0.85);
		return { c: bigCrater(col, x, y, z, C, S.big.radius * DEG, S.peak) };
	},

	// Dione: bright, cratered leading side; darker trailing side laced with bright wisps (ice cliffs)
	Dione(x, y, z) { return { c: wispyIce(SB.Dione, x, y, z, CR_DION, 149, 0.9) }; },

	// Rhea: the same, brighter and more cratered, with fainter wisps
	Rhea(x, y, z) { return { c: wispyIce(SB.Rhea, x, y, z, CR_RHEA, 151, 0.6) }; },

	// Iapetus: coal-dark Cassini Regio over the leading side, an oval reaching darkLat° from the equator with a ragged edge;
	// bright ice elsewhere, and a thin equatorial ridge across the dark side
	Iapetus(x, y, z, lat, lon) {
		const S = SB.Iapetus, n = fbm(x * 3, y * 3, z * 3, 5, 157), f = fbm(x * 9, y * 9, z * 9, 3, 158);
		const dl = wrapPi(lon - 1.5 * Math.PI) / DEG, la = lat / DEG;
		const e = (dl / 110) ** 2 + (la / S.darkLat) ** 2 + (n - 0.5) * 1.2;
		const dark = 1 - smooth(0.8, 1.0, e);
		let col = mix3(S.bright, S.dark, dark).map(v => v * (0.92 + 0.16 * f));
		col = cratered(col, x, y, z, CR_IAPE);
		return { c: mix3(col, S.ridge, dark * (1 - smooth(0.6, 1.4, Math.abs(la))) * 0.8) };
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

	// Charon: grey ice, with a dark red-brown north polar cap (Mordor Macula), a belt of canyons just north of the equator
	// (Serenity and Mandjet Chasmata), cratered northern terrain (Oz Terra) and smoother, less cratered plains to the south
	// (Vulcan Planitia)
	Charon(x, y, z, lat) {
		const S = SB.Charon, n = fbm(x * 3, y * 3, z * 3, 4, 171), w = fbm(x * 2, y * 2, z * 2, 3, 172), latD = lat / DEG;
		let col = mix3(S.grey, S.dark, smooth(0.4, 0.7, n) * 0.7);
		const plains = 1 - smooth(S.beltLat - 6, S.beltLat + 2, latD + (w - 0.5) * 16);    // south of the belt, with a wavy edge
		col = mix3(cratered(col, x, y, z, CR_CHAR), mix3(col, S.plains, 0.6), plains * 0.75);    // the plains keep few craters
		const off = latD - S.beltLat - (w - 0.5) * 14, gaps = smooth(0.38, 0.5, fbm(x * 5, y * 5, z * 5, 2, 173));
		col = mix3(col, S.canyon, (1 - smooth(0, S.canyonWidth, Math.abs(off))) * gaps * 0.8);
		const edge = S.capLat + (n - 0.5) * 16;
		return { c: mix3(col, S.cap, smooth(edge - 8, edge + 6, latD) * 0.9) };
	},
};

// Dione and Rhea: leading side bright, trailing side darker with bright wisps (thin, branching lines where noise crosses
// its midpoint), craters everywhere (wisp = how strong the wisps are, 0-1)
function wispyIce(S, x, y, z, craters, seed, wisp) {
	const n = fbm(x * 2.5, y * 2.5, z * 2.5, 4, seed), l = fbm(x * 1.6, y * 1.6, z * 1.6, 3, seed + 1), l2 = fbm(x * 2.6, y * 2.6, z * 2.6, 3, seed + 2);
	const trail = smooth(-0.2, 0.6, y + (n - 0.5) * 0.5);
	let col = mix3(S.ice, S.trailing, trail).map(v => v * (0.94 + 0.12 * n));
	const w = Math.max(1 - smooth(0, 0.012, Math.abs(l - 0.5)), 0.6 * (1 - smooth(0, 0.01, Math.abs(l2 - 0.5))));
	col = mix3(col, S.wisps, w * trail * wisp);
	return cratered(col, x, y, z, craters);
}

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
