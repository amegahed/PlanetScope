// PlanetScope: The animation loop: advances simulated time and the glides (orbit / size / date / view), then draws each frame.
// The loop is started at the end of input.js, once every file has loaded.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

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
// keys keep moving the target, so the view turns steadily. Given a duration (seconds), the glide instead eases in and out
// over that time, as Reset view does to match the change of center (CENTER_GLIDE). Dragging, scrolling or pinching
// cancels it. Instant with reduced motion.
let viewTarget = null;
function aimView(change, duration) {
	const t = viewTarget || { az: state.az, el: state.el, zoom: state.zoom };
	change(t);
	t.el = clamp(t.el, TILT_MIN, TILT_MAX); t.zoom = clamp(t.zoom, zoomMin(), zoomMax());
	if (reduced) { Object.assign(state, { az: t.az, el: t.el, zoom: t.zoom }); viewTarget = null; return; }
	if (duration) { t.from = { az: state.az, el: state.el, zoom: state.zoom }; t.t0 = performance.now() / 1000; t.duration = duration; }
	else t.from = null;    // a key pressed during a timed glide eases from where the view is
	viewTarget = t;
}
function stepView(dt) {
	if (!viewTarget) return;
	const t = viewTarget;
	if (t.from) {
		const u = clamp((performance.now() / 1000 - t.t0) / t.duration, 0, 1), e = u * u * (3 - 2 * u), f = t.from;
		state.az = f.az + (t.az - f.az) * e;
		state.el = f.el + (t.el - f.el) * e;
		state.zoom = Math.exp(Math.log(f.zoom) + (Math.log(t.zoom) - Math.log(f.zoom)) * e);
		if (u >= 1) viewTarget = null;
		return;
	}
	const k = 1 - Math.exp(-dt * 12);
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

		// The corona's streamers follow simulated time too, sun.streamers.timeScale times as fast, capped at its maxSpeed days/s so they don't flicker
		if (ST) state.coronaDays += dir * dt * Math.min(state.speed * (ST.timeScale ?? 1), ST.maxSpeed);

		// Moons run on their own clock, capped at controls.maxMoonSpeed days/s so the fast inner moons don't whirl
		state.moonDays += dir * dt * Math.min(state.speed, CTRL.maxMoonSpeed);
	}
	render(now / 1000);
	syncDate();
	if (infoBody) updateInfo();
	requestAnimationFrame(frame);
}
