// Full screen button in the header: toggles the whole page (header included) in and out of full screen.
// Hidden on browsers without the Fullscreen API (e.g. Safari on iPhone), on touch devices (phones and tablets, where the
// app already fills the screen), and when installed and running in its own window.
(function () {
	const btn = document.getElementById('fullscreenToggle');
	if (!btn) return;
	const root = document.documentElement;

	// Standard API, with the webkit-prefixed fallback for older Safari
	const enabled = document.fullscreenEnabled || document.webkitFullscreenEnabled;
	if (!enabled) return;
	const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
	const installed = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
	if (touch || installed) return;
	btn.hidden = false;

	const current = () => document.fullscreenElement || document.webkitFullscreenElement;
	const enter = () => (root.requestFullscreen ? root.requestFullscreen() : root.webkitRequestFullscreen());
	const exit = () => (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen());

	function update() {
		const on = !!current();
		root.classList.toggle('is-fullscreen', on);
		const label = on ? 'Exit full screen' : 'Enter full screen';
		btn.setAttribute('aria-label', label);    // also the button's tooltip (styles.css)
	}

	btn.addEventListener('click', () => {
		const result = current() ? exit() : enter();
		if (result && result.catch) result.catch(() => {});    // e.g. denied by the browser; the button just stays as it was
	});
	document.addEventListener('fullscreenchange', update);
	document.addEventListener('webkitfullscreenchange', update);
	update();
})();
