// Light / dark theme. Loaded in <head> so the theme is applied before the page paints (no flash).
// The choice is saved in localStorage; with no saved choice, the theme defaults to dark.
(function () {
	const KEY = 'orrery.theme';    // saved with the app's other settings (orrery.*), so the Reset button clears it too
	const root = document.documentElement;

	function saved() {
		try { return localStorage.getItem(KEY); } catch (e) { return null; }
	}

	// The phone's status bar / browser bar takes the page's background color (--bg in styles.css)
	const BAR_COLORS = { dark: '#0e1320', light: '#f6f7fb' };

	function apply(theme) {
		root.dataset.theme = theme;
		const meta = document.querySelector('meta[name="theme-color"]');
		if (meta) meta.setAttribute('content', BAR_COLORS[theme]);
		const btn = document.getElementById('themeToggle');
		if (btn) {
			const next = theme === 'dark' ? 'light' : 'dark';
			btn.setAttribute('aria-label', 'Switch to ' + next + ' theme');    // also the button's tooltip (styles.css)
		}
	}

	apply(saved() === 'light' ? 'light' : 'dark');

	document.addEventListener('DOMContentLoaded', () => {
		const btn = document.getElementById('themeToggle');
		if (!btn) return;
		apply(root.dataset.theme);
		document.addEventListener('orrery-reset', () => apply('dark'));    // the header's Reset button (saved choice already cleared)
		btn.addEventListener('click', () => {
			const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
			try { localStorage.setItem(KEY, theme); } catch (e) { /* storage unavailable: still switch for this visit */ }
			apply(theme);
		});
	});
})();
