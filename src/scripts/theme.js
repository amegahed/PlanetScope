// Light / dark theme. Loaded in <head> so the theme is applied before the page paints (no flash).
// The choice is saved in localStorage; with no saved choice, the theme follows the system setting.
(function () {
	const KEY = 'planetscope-theme';
	const root = document.documentElement;
	const media = window.matchMedia('(prefers-color-scheme: light)');

	function saved() {
		try { return localStorage.getItem(KEY); } catch (e) { return null; }
	}

	function apply(theme) {
		root.dataset.theme = theme;
		const btn = document.getElementById('themeToggle');
		if (btn) {
			const next = theme === 'dark' ? 'light' : 'dark';
			btn.setAttribute('aria-label', 'Switch to ' + next + ' theme');
			btn.title = 'Switch to ' + next + ' theme';
		}
	}

	apply(saved() || (media.matches ? 'light' : 'dark'));

	// Follow system changes until the user picks a theme
	media.addEventListener('change', e => { if (!saved()) apply(e.matches ? 'light' : 'dark'); });

	document.addEventListener('DOMContentLoaded', () => {
		const btn = document.getElementById('themeToggle');
		if (!btn) return;
		apply(root.dataset.theme);
		btn.addEventListener('click', () => {
			const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
			try { localStorage.setItem(KEY, theme); } catch (e) { /* storage unavailable: still switch for this visit */ }
			apply(theme);
		});
	});
})();
