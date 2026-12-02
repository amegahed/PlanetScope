// PlanetScope: Input: hit-testing, mouse and touch (drag, pinch, wheel, clicks), the controls panel's open / close, and the keyboard.
// Last file: starts the animation loop.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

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

	// A click (not a drag) on a body opens its page in the same tab if it has one (url), or else centers the view on it (on its
	// planet, for a moon), or, if the view is already centered there, opens its information card. A click on empty space
	// closes the card.
	if (drag && !drag.moved && e.type === 'pointerup') {
		const h = pick(e.offsetX, e.offsetY);
		if (!h) hideInfo();
		else if (h.url) window.location.href = h.url;
		else {
			const target = h.parent || h, body = target === SUN ? null : target;
			if (body === state.center) showInfo(h);    // already centered there: the click opens its card instead
			else setCenter(body);
		}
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

// Start drawing, now that every file has loaded
requestAnimationFrame(frame);
