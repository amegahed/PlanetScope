// PlanetScope: The occasional long-period comet: its Kepler orbit, track, tails and coma.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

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
