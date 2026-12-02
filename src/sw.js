// Service worker: lets PlanetScope open and run offline (e.g. the home-screen app with no signal).
// On install it saves the app's files (APP_FILES) in the browser. Requests for the site's own files go to the network
// first, so a new deploy shows up straight away, with the fresh copy saved; only when the network fails is the saved copy
// used. Other sites' requests (e.g. links) aren't touched. If you add a file the app needs, add it to APP_FILES too;
// change VERSION to clear out the old saved copies.
const VERSION = 'orrery-v4';
const APP_FILES = [
	'./',
	'index.html',
	'manifest.webmanifest',
	'favicon.ico',
	'styles/styles.css',
	'scripts/theme.js',
	'scripts/data.js',
	'scripts/stars.js',
	'scripts/earth-land.js',
	'scripts/orrery/setup.js',
	'scripts/orrery/surfaces.js',
	'scripts/orrery/bodies.js',
	'scripts/orrery/view.js',
	'scripts/orrery/draw.js',
	'scripts/orrery/rings.js',
	'scripts/orrery/render.js',
	'scripts/orrery/comet.js',
	'scripts/orrery/loop.js',
	'scripts/orrery/controls.js',
	'scripts/orrery/share.js',
	'scripts/orrery/info.js',
	'scripts/orrery/input.js',
	'scripts/fullscreen.js',
	'scripts/about.js',
	'fonts/orbitron-latin-700-normal.woff2',
	'fonts/fontawesome/css/fontawesome.min.css',
	'fonts/fontawesome/css/solid.min.css',
	'fonts/fontawesome/css/regular.min.css',
	'fonts/fontawesome/css/brands.min.css',
	'fonts/fontawesome/webfonts/fa-solid-900.woff2',
	'fonts/fontawesome/webfonts/fa-regular-400.woff2',
	'fonts/fontawesome/webfonts/fa-brands-400.woff2',
	'images/logos/logo.svg',
	'images/icons/apple-touch-icon.png',
	'images/icons/icon-192.png',
	'images/icons/icon-512.png',
	'images/icons/icon-maskable-512.png',
];

self.addEventListener('install', event => {
	event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

// Remove saved copies from older versions (this site's only caches are the app's)
self.addEventListener('activate', event => {
	event.waitUntil(
		caches.keys()
			.then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

// Network first, saved copy as the fallback. The page's address can carry a #view (shared links), which never reaches
// here, and ?queries are ignored when looking up the saved copy.
self.addEventListener('fetch', event => {
	const req = event.request;
	if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
	event.respondWith(
		fetch(req)
			.then(res => {
				if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(cache => cache.put(req, copy)); }
				return res;
			})
			.catch(() => caches.match(req, { ignoreSearch: true })
				.then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
	);
});
