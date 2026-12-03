// PlanetScope: Drawing: the sky (stars, diffraction spikes, constellations), orbits and trails, the asteroid belt, the Sun and its
// corona, planets, moons and labels.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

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

// Highlighted: hovered, or the body whose information card is open (infoBody, info.js): outlined, with its label and orbit shown
const highlighted = b => state.hover === b || infoBody === b;

// Faint orbit line (highlighted in the planet's colour on hover) plus a glowing trail behind the planet
function drawOrbit(p) {
	const sel = highlighted(p);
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
// Rocks off screen are left out (zoomed in on one planet, nearly all of them are).
function beltRocks() {
	const rocks = [];
	for (const b of BELT) {
		const th = (b.L0 + 360 * state.days / b.P) * DEG, R = lerp(b.Rs, b.Rt, orbitMix);
		const q = proj(R * Math.cos(th), R * Math.sin(th), b.z), d = rockSize(b, q);
		if (onScreen(q.x, q.y, d / 2)) rocks.push({ b, q, d });
	}
	return rocks.sort((u, v) => v.q.depth - u.q.depth);
}
const rockSize = (b, q) => b.s * Math.max(0.7, q.k * sizeF);    // diameter in pixels (shrinks with the bodies when orbits are to scale)
function drawRock({ b, q, d }) {
	ctx.fillStyle = `rgba(${BELT_COLOR},${b.o})`;
	ctx.beginPath(); ctx.arc(q.x, q.y, d / 2, 0, TAU); ctx.fill();
}

// The Sun's data plus its screen position/radius (sx, sy, sr), which drawSun fills in for hover/click hit-testing
const SUN = { ...SOLAR_DATA.sun, sx: -1e9, sy: -1e9, sr: 0 };
SUN.flat = SUN.glow;    // flat look with Shading off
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
	const light = glowBlend === 'source-over', fade = light ? ST.lightTheme ?? 1 : 1;    // light theme: streamers.lightTheme of their strength
	if (!(fade > 0)) return;
	const col = corona.col, base = (hl ? ST.hoverOpacity : ST.opacity) * fade, blend = glowBlend || ST.blend || 'lighter';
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
	const R = ST.ring, ro = R.opacity * fade, gr = ctx.createRadialGradient(X, Y, r * 0.97, X, Y, r * (1 + R.width));
	gr.addColorStop(0, `rgba(${col},${ro})`); gr.addColorStop(0.35, `rgba(${col},${ro * 0.3})`); gr.addColorStop(1, `rgba(${col},0)`);
	ctx.save(); ctx.globalCompositeOperation = blend;
	ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X, Y, r * (1 + R.width), 0, TAU); ctx.fill();
	ctx.restore();
}

// Sun: a pulsing outer glow (bigger and brighter on hover), corona streamers, the gradient-filled disc, hover outline and label.
// With Shading off it's a flat disc of its own color (its glow), like the planets, with no glow, corona or sunspots.
function drawSun(t) {
	const q = proj(0, 0, 0);
	const r = SUN.r * q.k;
	const hl = highlighted(SUN);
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

// Lens flare (SOLAR_DATA.sun.flare, with Shading on): a white-hot core and streaks at the Sun, drawn after the bodies so it shines over them. Its strength follows how much of the Sun shows: points
// across the disc are checked against the screen's edges and against nearer planets' discs.
function drawFlare(t) {
	const F = SUN.flare;
	if (!F || !state.lighting) return;
	const light = glowBlend === 'source-over';
	let k = F.strength * (light ? F.lightTheme : 1);
	if (!(k > 0)) return;
	const X = SUN.sx, Y = SUN.sy, r = SUN.sr, depth = proj(0, 0, 0).depth;
	const near = PLANETS.filter(p => p.q.depth < depth);
	let seen = 0, total = 0;
	for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
		if (a * a + b * b > 5) continue;
		const x = X + a / 2.2 * r, y = Y + b / 2.2 * r;
		total++;
		if (x < 0 || y < 0 || x > W || y > H) continue;
		if (near.some(p => { const pr = planetPx(p); return (x - p.q.x) ** 2 + (y - p.q.y) ** 2 < pr * pr; })) continue;
		seen++;
	}
	k *= seen / total;
	if (k <= 0.001) return;
	ctx.save();
	ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
	const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

	// White-hot core over the middle of the disc
	const C = F.core;
	if (C && C.opacity > 0) {
		const cr = r * C.radius, g = ctx.createRadialGradient(X, Y, 0, X, Y, cr);
		g.addColorStop(0, rgba(C.color, C.opacity * k)); g.addColorStop(0.4, rgba(C.color, C.opacity * k * 0.5)); g.addColorStop(1, rgba(C.color, 0));
		ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, cr, 0, TAU); ctx.fill();
	}

	// Streaks through the Sun, spread evenly around it, each gently breathing in length and brightness (two slow waves,
	// each streak out of step with the others)
	const S = F.streaks;
	if (S && S.opacity > 0) for (let i = 0; i < S.count; i++) {
		const phase = i * 2.4, ang = ((S.angle || 0) + i * 180 / S.count) * DEG, c = Math.cos(ang), s = Math.sin(ang);
		const wave = Math.sin(t * S.shimmerRate + phase) * 0.6 + Math.sin(t * S.shimmerRate * 2.3 + phase * 1.7) * 0.4;
		const len = (Math.abs(c) * W + Math.abs(s) * H) * S.length * (1 + S.shimmer * wave), a = S.opacity * k * (1 + S.flicker * wave);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.translate(X, Y); ctx.rotate(-ang);    // counterclockwise on screen
		const g = ctx.createLinearGradient(-len, 0, len, 0);
		g.addColorStop(0, rgba(S.color, 0)); g.addColorStop(0.5, rgba(S.color, a)); g.addColorStop(1, rgba(S.color, 0));
		ctx.fillStyle = g;
		ctx.beginPath(); ctx.ellipse(0, 0, len, S.width, 0, 0, TAU); ctx.fill();
	}
	ctx.restore();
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
