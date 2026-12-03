// PlanetScope: The per-pixel sphere renderer (planets and moons), and render(), which draws one whole frame.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- Per-pixel sphere renderer -----
// For each pixel: reconstruct the surface normal, rotate it into the planet's tilted, spinning frame to
// sample its map, then light it from the Sun's true direction.
// b = body (planet or moon), (X, Y) = screen centre, rp = radius in pixels, L = unit vector toward the Sun,
// spin = rotation angle.
function renderBody(b, X, Y, rp, L, spin) {
	const sh = b.sh, atmo = sh.atmo, aK = sh.atmoK, limb = sh.limb, E = atmo ? LIGHT.atmosphereExtent : 1.0; // how far the atmosphere glow extends past the edge (in planet radii)
	const { gamma, ringShadow, rimPower, rimDaySide, haloPower, haloDaySide, haloStrength } = LIGHT;
	const ambient = sceneAmbient;    // light on the night side: follows the theme (readSceneColors)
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
	const cloudSpin = spin * (state.rotationsToScale ? EARTH_FX.realCloudSpeed : EARTH_FX.cloudSpeed);    // Earth's clouds turn at their own rate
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
					// Clouds, from their own (drifting) longitude, read smoothly: the four nearest map cells blended (wrapping in
					// longitude), so they look soft rather than blocky up close (the ground keeps its crisp cells)
					let uc = (lonA - cloudSpin) / TAU; uc -= Math.floor(uc);
					const fv = clamp((0.5 - lat / Math.PI) * MH - 0.5, 0, MH - 1), j0 = fv | 0, wv = fv - j0;
					const r0 = j0 * MW, r1 = Math.min(j0 + 1, MH - 1) * MW;
					let fc = uc * MW - 0.5; if (fc < 0) fc += MW;
					const c0 = fc | 0, c1 = c0 + 1 === MW ? 0 : c0 + 1, wc = fc - c0;
					const cl = (ex[(r0 + c0) * 3 + 2] * (1 - wc) + ex[(r0 + c1) * 3 + 2] * wc) * (1 - wv) + (ex[(r1 + c0) * 3 + 2] * (1 - wc) + ex[(r1 + c1) * 3 + 2] * wc) * wv;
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
	if (sh.faceSunLon == null) {
		// Rotations to scale: the real prime meridian for the date and time, so the real rate at any speed and the right side to the Sun
		// (not wrapped to one turn: Earth's clouds turn at a different rate from the ground, so a wrap would make them jump once a day)
		if (state.rotationsToScale && sh.meridian && p.frame.node != null) return p.frame.node + (sh.meridian[0] + sh.meridian[1] * state.days) * DEG;
		return state.spinDays * sh.spin;
	}
	return Math.atan2(dot3(L, p.frame.e2), dot3(L, p.frame.e1)) - sh.faceSunLon * DEG;
}

// Does a circle at screen (x, y) with radius reach (pixels) touch the screen?
const onScreen = (x, y, reach) => x + reach >= 0 && x - reach <= W && y + reach >= 0 && y - reach <= H;

// How far a body's rendered image reaches, in its radii: past the disc by its atmosphere glow, if it has one (see renderBody)
const bodyExtent = b => b.sh.atmo ? LIGHT.atmosphereExtent : 1;

// A planet's radius on screen (pixels), at least scale.minPixels so tiny true-scale planets stay visible
const planetPx = p => Math.max(SCALE.minPixels, p.r * p.q.k);

// Draw order for one planet: rings behind, soft halo, the shaded sphere, hover outline, rings in front.
// Also records the planet's screen position/radius (sx, sy, sr) for hit-testing.
function drawPlanet(p, t) {
	const q = p.q, r = planetPx(p);
	p.sx = q.x; p.sy = q.y; p.sr = Math.max(r, HL.minHitRadius);

	// Off screen (disc, halo and rings all outside the view): skip it. Rendering a surface costs a few milliseconds, and
	// zoomed in on one planet the others can be large but out of sight.
	if (!onScreen(q.x, q.y, r * Math.max(HL.hoverHalo, p.rings ? RING_EXT[p.rings] : 0))) return;
	const L = norm3([-p.x, -p.y, -p.z]);

	// The halo can reach the screen while the rings or the disc are still off it: then skip those (they're the costly part)
	const rext = p.rings && onScreen(q.x, q.y, r * RING_EXT[p.rings]) ? renderRings(p, r, L) : 0;
	const disc = onScreen(q.x, q.y, r * bodyExtent(p));
	if (rext) ctx.drawImage(p.rb.cv, q.x - rext * r, q.y - rext * r, 2 * rext * r, 2 * rext * r);

	// Soft glow so small planets stay findable; stronger when hovered
	const hl = highlighted(p);
	const hr = r * (hl ? HL.hoverHalo : HL.halo);
	const halo = ctx.createRadialGradient(q.x, q.y, r * 0.9, q.x, q.y, hr);
	halo.addColorStop(0, hexA(p.glow, hl ? HL.hoverHaloOpacity : HL.haloOpacity)); halo.addColorStop(1, hexA(p.glow, 0));
	ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(q.x, q.y, hr, 0, TAU); ctx.fill();
	if (disc && state.lighting) renderBody(p, q.x, q.y, r, L, planetSpin(p, L));
	else if (disc) drawFlat(p, q.x, q.y, r, highlighted(p));

	// Outline appears only while the mouse is over the planet; drawn just outside the disk so it doesn't cover the surface.
	// The flat look (Shading off) shows hover by filling the disc with its outline color instead.
	if (highlighted(p) && state.lighting) {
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
	const r = Math.max(m.minPixels, m.r * q.k), hl = highlighted(m);
	m.sx = q.x; m.sy = q.y; m.sr = Math.max(r, 4);    // for hit-testing (moons can be clicked for their information card)

	// Off screen: nothing to draw (zoomed in on one planet, the other planets' moons would still cost a surface render each)
	if (!onScreen(q.x, q.y, Math.max(r * bodyExtent(m), m.sr) + HL.outlineWidth)) return;
	if (state.lighting) renderBody(m, q.x, q.y, r, norm3([-P[0], -P[1], -P[2]]), th + Math.PI);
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

// Shading off: a flat disc filled with a darker shade of the body's color (flatFill), outlined in the color itself (b.flat).
// The outline is up to 2px wide, thinner on tiny bodies so it doesn't swallow them. hl = hovered: filled with the outline
// color (the outline stays the same width).
function drawFlat(b, x, y, r, hl) {
	const w = Math.min(2, r * 0.4);
	ctx.fillStyle = hl ? b.flat : flatFill(b);
	ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
	ctx.strokeStyle = b.flat; ctx.lineWidth = w;
	ctx.beginPath(); ctx.arc(x, y, Math.max(0, r - w / 2), 0, TAU); ctx.stroke();
}

// The flat look's fill: the body's color at the theme's shade of its brightness (flatShade), worked out again only when that changes
function flatFill(b) {
	if (b.flatFillShade !== flatShade) {
		b.flatFillShade = flatShade;
		b.flatFill = `rgb(${toRGB(b.flat).map(v => Math.round(v * flatShade)).join(',')})`;
	}
	return b.flatFill;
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
let orbitColor = ORB.color, glowBlend = null, sceneAmbient = LIGHT.ambient, flatShade = FLAT_SHADE;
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
	const amb = parseFloat(v('--scene-ambient'));
	sceneAmbient = Number.isFinite(amb) ? amb : LIGHT.ambient;    // night-side light (data.js lighting.ambient unless the theme sets it)
	const fs = parseFloat(v('--scene-flat-shade'));
	flatShade = Number.isFinite(fs) ? fs : FLAT_SHADE;    // Shading off: the fill's brightness (bodies.js FLAT_SHADE unless the theme sets it)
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
		if (LABEL.matchControls !== 'size') labelFamily = bs.fontFamily || labelFamily;    // 'size': keep labels.family
	}
	if (state.constellations) drawConstellations();
	if (state.stars) drawStars(t);

	for (const p of PLANETS) {
		p.E = anomalyAt(p, state.days);
		[p.x, p.y, p.z] = orbitPos(p, p.E);
	}
	updateCenter(t);
	for (const p of PLANETS) p.q = proj(p.x, p.y, p.z);
	// Orbit lines and trails; with Orbits off, only the highlighted planet's (like its label)
	for (const p of PLANETS) if (state.orbits || highlighted(p)) drawOrbit(p);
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
	drawFlare(t);    // the Sun's lens flare shines over everything but the labels

	// Labels go on top of everything; the highlighted planet's label shows even when labels are switched off
	if (state.labels || state.hover || infoBody) {
		for (const p of PLANETS) {
			const hl = highlighted(p);
			if (!state.labels && !hl) continue;
			const extra = p.rings ? planetPx(p) * (RING_STYLES[p.rings].labelClearance || 0) : 0;
			label(p.label || p.name, p.q.x, p.q.y + planetPx(p) + LABEL.gap + extra, hl ? labelColors.hover : labelColors.normal, hl, p);
		}
	}
}
