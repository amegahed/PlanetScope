// Solar system data: the Sun, the planets' orbits, stylized layout and shading parameters.
// Loaded before main.js, which reads it from the SOLAR_DATA global.
const SOLAR_DATA = (() => {
	const DEG = Math.PI / 180;
	return {
		// Heading shown at the top left of the scene
		title: null,

		// Camera.
		// Starting view ("Reset view" returns here): azimuth = rotation around the Sun (degrees),
		// tilt = how far above the orbital plane the camera looks down from (degrees; 0 = edge-on, 90 = straight down, negative = from below),
		// zoom = multiplier on the fit-to-screen scale (1 = whole system fits, lower = farther out).
		// (How strong the perspective is comes from the field of view slider; its starting value is initial.fieldOfView.)
		// minZoom / maxZoom = zoom limits for the wheel, trackpad and pinch.
		// minTilt / maxTilt = how far dragging can tilt the camera below / above the orbital plane (degrees; keep inside -90..90).
		view: {
			azimuth: 50, tilt: 15, zoom: 2,
			minZoom: 0.5, maxZoom: 20,
			minTilt: -90, maxTilt: 90,
			// Fitting the system to the screen: fitPadding = extra room past Pluto's orbit (scene units);
			// barReserve = screen height left out when fitting the system (pixels; it frames the default view a little smaller and
			// higher, clear of the Controls button), at most barReserveFraction of the height;
			// fitMarginX / fitMarginY = extra margin around the fitted system (pixels); minScale = smallest fit scale (pixels per scene unit)
			fitPadding: 30, barReserve: 150, barReserveFraction: 0.18, fitMarginX: 40, fitMarginY: 90, minScale: 0.15,
		},

		// Mouse, touch and speed controls.
		// dragSpeed / tiltSpeed = camera rotation per pixel dragged (radians; sideways / up-down);
		// dragThreshold = pixels the pointer must move before a press counts as a drag rather than a click;
		// wheelZoom = zoom change per wheel unit; hitMargin = extra pixels around a body that still count as pointing at it;
		// minSpeed / maxSpeed = speed slider range (simulated days per real second, log scale; 1 / 24 is 1 hour/s);
		// maxSpinSpeed = above this many days/s the planets stop spinning faster (faster looks like flicker or backwards spin);
		// maxMoonSpeed = the moons' clock never runs faster than this many days/s, so fast inner moons like Io stay easy to follow
		// (they all slow by the same factor; at 1, Io takes about 1.8 s per orbit). Moons with realSpeed: true ignore it.
		// Controls panel: it starts collapsed. With a mouse it opens when the pointer is over the Controls button and closes once
		// the pointer has been outside the panel's cards for hoverCloseDelay milliseconds (the delay lets it cross the gaps between
		// them). On touch screens it opens with a tap on the Controls button and closes with a tap outside the cards.
		controls: {
			dragSpeed: 0.006, tiltSpeed: 0.005, dragThreshold: 4, wheelZoom: 0.0015, hitMargin: 10,
			minSpeed: 1 / 24, maxSpeed: 365.25, maxSpinSpeed: 10, maxMoonSpeed: 1,
			hoverCloseDelay: 350,
		},

		// Starting state of the controls, used on a first visit. Choices a visitor makes with the play button, Labels, Stars,
		// Constellations, Moons, Comets, Orbits, Shading, the speed and field of view sliders, Orbits, Rotations and Planets to scale, and
		// the size exaggeration slider are remembered in their browser and win over these.
		// playing = animation running (on a first visit, visitors whose system asks for reduced motion start paused);
		// speed = simulated days per real second (between controls.minSpeed and maxSpeed);
		// labels / stars / constellations = planet labels / background stars / constellation lines and names shown;
		// moons / comets = the moons and the occasional comet shown; orbits = the planets' orbit lines and trails shown (a
		// hovered planet's orbit shows either way);
		// lighting = the Shading button: the Sun, planets and moons lit and shaded (true) or drawn as flat outlined discs (false);
		// center = body the view is centered on ('Sun' or a planet's name; Reset view returns to it; not remembered);
		// fieldOfView = how wide the camera's view is (degrees, 0-90): the angle the whole solar system spans at the normal zoom.
		// Wider brings the camera closer for stronger perspective; 0 is a flat (orthographic) view where size doesn't change
		// with distance; 36 matches the original look. trueOrbits / rotationsToScale / planetsToScale = the Scale card's toggles;
		// exaggeration = size exaggeration (between scale.minExaggeration and maxExaggeration).
		initial: {
			playing: true, speed: 1,
			labels: true, stars: true, constellations: false, moons: true, comets: true, orbits: true,
			center: 'Sun', fieldOfView: 45, lighting: true,
			trueOrbits: false, rotationsToScale: false, planetsToScale: false, exaggeration: 5,
		},

		// Rendering quality: maxPixelRatio = cap on the screen's device pixel ratio (lower = faster, blurrier);
		// maxBodyTexture / maxRingTexture = largest offscreen image (pixels across) for a planet / its rings
		render: { maxPixelRatio: 2, maxBodyTexture: 256, maxRingTexture: 560 },

		// Background sky: the real stars and constellations (catalog in stars.js), in their true directions. They're infinitely
		// far away, so they turn with the camera but don't move when it zooms or follows a planet.
		// fieldOfView = how much sky fits across the screen's diagonal (degrees; larger = smaller, denser stars);
		// maxMagnitude = faintest stars drawn (6 = about the naked-eye limit); brightRadius / faintRadius = radius (pixels) of a
		// magnitude -1.5 star (Sirius) / a maxMagnitude star, in between by magnitude; brightOpacity / faintOpacity = likewise;
		// twinkle = how far brightness dips while twinkling (0-1); twinkleRate = [min, max] twinkle speed (radians per second);
		// color = [r, g, b] (0-255) fallback for the --scene-star CSS variable; stars are tinted toward their real color
		// (blue-white to orange, from their B-V index) by the --scene-star-tint CSS variable (0-1, 0 in the light theme).
		// spikes: diffraction spikes (the cross of light a telescope's mirror supports make around bright stars) on stars brighter
		// than maxMagnitude; length = length of each spike (pixels) on a magnitude -1.5 star (Sirius), shorter for fainter ones
		// (gently at first, so stars a little dimmer than Sirius still have clear spikes), down to nothing at maxMagnitude; width = line width at the star (pixels); opacity = strength at the star (they fade to
		// nothing at the tip); angle = rotation of the cross (degrees; 0 = upright +, 45 = x); count = number of spikes (4 or 6).
		// constellations: lineWidth (pixels); labelSize (pixels); line and label colors are the --scene-constellation and
		// --scene-constellation-label CSS variables (lineColor / labelColor if missing).
		stars: {
			fieldOfView: 75, maxMagnitude: 6,
			brightRadius: 2.6, faintRadius: 0.45,
			brightOpacity: 1, faintOpacity: 0.35,
			twinkle: 0.25, twinkleRate: [0.5, 2.5],
			color: [220, 228, 255],
			spikes: { maxMagnitude: 4, length: 10, width: 1, opacity: 0.8, angle: 0, count: 4 },
			constellations: { lineWidth: 1, labelSize: 11, lineColor: 'rgba(130,150,220,0.22)', labelColor: 'rgba(150,165,220,0.45)' },
		},

		// Orbit lines and the glowing trail behind each planet.
		// color / width = normal orbit line; hoverOpacity / hoverWidth = line in the planet's glow color while hovered;
		// segments = straight pieces per orbit line; trailLength = trail length (degrees of orbit); trailSegments = pieces per trail;
		// trailOpacity = trail opacity at the planet; trailWidth = extra trail width at the planet (pixels, scaled with zoom up to trailMaxScale)
		orbits: {
			color: 'rgba(150,165,220,0.16)', width: 1, hoverOpacity: 0.55, hoverWidth: 1.4, segments: 160,
			trailLength: 55, trailSegments: 30, trailOpacity: 0.7, trailWidth: 1.6, trailMaxScale: 1.6,
		},

		// Planet halo and hover outline.
		// halo / hoverHalo = halo radius (planet radii) normally / while hovered; haloOpacity / hoverHaloOpacity = its strength;
		// outlineWidth = hover outline width (pixels; the Sun's too); minHitRadius = smallest clickable planet radius (pixels)
		highlight: { halo: 2.2, hoverHalo: 3.2, haloOpacity: 0.13, hoverHaloOpacity: 0.4, outlineWidth: 2, minHitRadius: 6 },

		// Labels under the Sun and planets (the text itself is each body's label field).
		// gap / sunGap = space between a planet's / the Sun's edge and its label (pixels; Saturn's rings add labelClearance, see rings).
		// Colors follow the light / dark theme: colorVar / hoverColorVar = CSS variables for the normal / hovered color,
		// with color / hoverColor used if they're missing; sunColor = which one the Sun's label uses ('normal' or 'hover').
		// matchControls = take the font size and family from the control buttons so they match (size / family are the fallbacks;
		// 'size' = take only the size, and use family; false = always use size / family); weight = font weight.
		// hitPadX / hitPadY = clickable area around the text (pixels: extra left and right / half-height)
		labels: {
			gap: 14, sunGap: 16,
			colorVar: '--scene-label', hoverColorVar: '--scene-label-hover', color: '#7f9bff', hoverColor: '#ff8a3d', sunColor: 'hover',
			matchControls: 'size', size: 14, family: "'Orbitron', system-ui, sans-serif", weight: 700,    // Orbitron, like the brand name
			hitPadX: 4, hitPadY: 10,
		},

		// r: stylized radius (scene units; Mercury's orbit is at 62, so keep it well under that)
		sun: { name: 'Sun', label: 'Sun', r: 30, km: 695700, glow: '#ffc768', url: null,
			// Sunspots: lat / lon on the Sun's surface (degrees), size = radius as a fraction of the Sun's radius,
			// group = spots with the same number appear, wander and disappear together.
			// They turn with the Sun (rotationDays = one turn, in simulated days) and fade toward the edge of the disc.
			rotationDays: 25.4,
			spots: [
				{ lat: 18, lon: 0, size: 0.135, group: 1 }, { lat: 21, lon: 9, size: 0.068, group: 1 }, { lat: 15, lon: 14, size: 0.045, group: 1 },
				{ lat: -12, lon: 120, size: 0.09, group: 2 }, { lat: -16, lon: 128, size: 0.054, group: 2 },
				{ lat: 24, lon: 230, size: 0.09, group: 3 },
			],
			// Sunspot life cycle, in simulated days (follows the speed slider, stops when paused, and stops speeding up past
			// 10 days/s so spots don't flicker). Each group repeats: grow, hold, fade away, stay hidden, then return.
			// life = [min, max] days for one full cycle (each group picks its own); grow / fade = fraction of the visible
			// time spent growing and fading; rest = fraction of the cycle spent hidden; stagger = how far apart (fraction
			// of the visible time) spots in a group start; wander = degrees of longitude / latitude a group can move each
			// time it returns (0 = always reappears in the same place)
			spotLife: { life: [14, 32], grow: 0.2, fade: 0.45, rest: 0.25, stagger: 0.12, wander: { lon: 180, lat: 6 } },
			// Sunspot look: penumbra / umbra = [r, g, b] (0-255) of the outer and inner part, with their opacities;
			// umbraSize = inner part's size as a fraction of the spot
			spotLook: { penumbra: [190, 95, 30], penumbraOpacity: 0.35, umbra: [125, 50, 12], umbraOpacity: 0.55, umbraSize: 0.5 },
			// Corona = the pulsing glow around the Sun. radius = its reach (Sun radii); pulse = how much its size wobbles (fraction);
			// pulseRate = wobble speed (radians per second); hoverScale = how much it grows on hover;
			// stops = gradient [position, color] from the disc outward; hoverInner = the first stop's color on hover
			corona: {
				radius: 5.5, pulse: 0.03, pulseRate: 1.3, hoverScale: 1.3,
				stops: [[0, 'rgba(255,205,110,0.6)'], [0.3, 'rgba(255,150,60,0.16)'], [1, 'rgba(255,120,40,0)']],
				hoverInner: 'rgba(255,205,110,0.75)',
			},
			// Streamers = the wispy, pearly corona seen during eclipses: soft tapered rays reaching out from the Sun, drawn over the glow
			// with additive light. They point in real 3D directions, spread evenly over the whole Sun (poles included), so they turn
			// with the view, and rays aimed toward or away from the camera look shorter. They're animated in simulated time, so they
			// follow the speed slider and stop when paused:
			// each ray fades in while stretching outward, fades away, and returns in a new direction.
			// count = number of rays at any moment; seed = changes their random layout; length = [min, max] reach from the Sun's centre
			// (Sun radii); width = [min, max] half-width at the base (Sun radii);
			// spread = 0 spreads rays evenly over the whole Sun; a number (degrees) instead clusters them around the equator, as at
			// solar minimum, typically this far from it (at most about 2.4 times this);
			// life = [min, max] simulated days each ray lasts before it fades and reappears elsewhere; grow = how much shorter a ray starts
			// (fraction of its length) before stretching out; drift = slow turn of the whole corona around the Sun's axis (radians per day);
			// timeScale = how much faster than the simulation the rays live, fade and drift (1 = in step with it; 2 = twice as fast);
			// maxSpeed = the corona's clock never runs faster than this many days/s (faster makes the rays flicker);
			// opacity / hoverOpacity = strength of each ray normally / while hovered (more rays = more light overall);
			// colorVar = CSS variable for the color (follows the site's theme), with color = [r, g, b] (0-255) used if it's missing;
			// blend = how rays mix with what's behind: 'source-over' keeps the color vivid, 'lighter' adds light (overlaps glow toward white);
			// sway / swayRate = extra back-and-forth swing of each ray around the Sun's axis (radians / radians per day);
			// shimmer / shimmerRate = brightness breathing of each ray (strength / radians per day);
			// ring = bright inner corona hugging the limb: width (Sun radii past the edge) and opacity;
			// lightTheme = their strength in the light theme, where they're painted solid orange on the pale sky (0 = hidden, 1 = full)
			streamers: {
				count: 110, seed: 5,
				length: [1.25, 1.8], width: [0.15, 0.35], spread: 0,
				life: [8, 16], grow: 0.35, drift: 0.035, timeScale: 5, maxSpeed: 20,
				opacity: 0.8, hoverOpacity: 1, colorVar: '--secondary', color: [255, 138, 61], blend: 'lighter',
				sway: 0.06, swayRate: 0.26, shimmer: 0.25, shimmerRate: 0.6,
				ring: { width: 0.22, opacity: 0.8 }, lightTheme: 0,
			},
			// The disc's gradient [position, color], from the centre out to the edge (darker toward the edge, like the real Sun)
			disc: [[0, '#ffe7a0'], [0.5, '#ffdd85'], [0.82, '#ffb84a'], [1, '#ff8c2a']],
			// Lens flare: makes the Sun look dazzlingly bright, as if seen through a camera lens. Drawn over the planets (under the
			// labels) while Shading is on. It dims as the Sun goes behind a planet or off the screen. strength = overall strength
			// (0 = off); lightTheme = strength in the light theme (where light can't be added to the pale sky, so it's drawn as
			// paint);
			// core = a white-hot glow over the middle of the disc: radius (Sun radii), opacity, color [r, g, b] (0-255);
			// streaks = long streaks through the Sun, spread evenly around it: count = how many (2 = a cross, 3 = a six-pointed
			// star, 0 = none), angle = the first one's angle (degrees counterclockwise from horizontal; 90 = vertical), length =
			// reach each way, as a fraction of the screen's size in that direction (its width for a horizontal streak, its height
			// for a vertical one), width = half-thickness (pixels), opacity, color [r, g, b] (0-255), shimmer / flicker = how much
			// each one's length / brightness breathes (fraction; 0 = still), shimmerRate = how fast (radians per real second, so
			// they keep moving when paused; the streaks breathe out of step with each other)
			flare: {
				strength: 1, lightTheme: 0.5,
				core: { radius: 2, opacity: 0.25, color: [255, 250, 235] },
				streaks: { count: 4, angle: 0, length: 0.1, width: 2, opacity: 0.05, color: [255, 200, 140], shimmer: 0.5, flicker: 0.25, shimmerRate: 5 },
			},
		},

		// name: identifier used to match orbitRadius and shading entries (don't change), label: text shown on screen,
		// P: sidereal period (days; shown in the information card), r: stylized radius (exaggerated size differences: Jupiter largest, Pluto smallest),
		// km: true mean radius (km; used by the To scale option), glow: halo/label color,
		// rings: ring style (a key of the rings section below), ringOpacity: multiplier on the rings' optical depth (0 = invisible, 1 = real; defaults to 1),
		// url: page opened (in the same tab) when the body is clicked; leave it out to show the body's information card instead (see info)
		// elements: the orbit at J2000, as [a, e, I, L, long. perihelion, long. ascending node]: a = semi-major axis (AU),
		// e = eccentricity, I = inclination to the ecliptic, L = mean longitude, plus the longitudes of perihelion and of the
		// ascending node (all deg); rates: how much each changes per Julian century (36525 days). From JPL's "Approximate
		// Positions of the Planets" (E. M. Standish, table 1; for 1800-2050, good to a fraction of a degree there and drifting
		// slowly outside it); Earth's are for the Earth-Moon barycenter. Each planet moves on this ellipse by Kepler's laws.
		planets: [
			{ name: 'Mercury', label: 'Mercury', url: null, P: 87.969, r: 9.8, km: 2440, glow: '#d9c8b4',
				elements: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
				rates: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] },
			{ name: 'Venus', label: 'Venus', url: null, P: 224.701, r: 12.9, km: 6052, glow: '#ffd892',
				elements: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
				rates: [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418] },
			{ name: 'Earth', label: 'Earth', url: null, P: 365.256, r: 13.2, km: 6371, glow: '#6cc0ff',
				elements: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
				rates: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0] },
			{ name: 'Mars', label: 'Mars', url: null, P: 686.98, r: 11.3, km: 3390, glow: '#ff8a5c',
				elements: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
				rates: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] },
			{ name: 'Jupiter', label: 'Jupiter', url: null, P: 4332.59, r: 18.8, km: 69911, glow: '#f0c08c',
				elements: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
				rates: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106] },
			{ name: 'Saturn', label: 'Saturn', url: null, P: 10759.22, r: 16.7, km: 58232, glow: '#f2d898', rings: 'saturn',
				elements: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
				rates: [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794] },
			{ name: 'Uranus', label: 'Uranus', url: null, P: 30688.5, r: 15.1, km: 25362, glow: '#9ee8ee', rings: 'uranus',
				elements: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503],
				rates: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589] },
			{ name: 'Neptune', label: 'Neptune', url: null, P: 60182, r: 14.9, km: 24622, glow: '#6d8dff',
				elements: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
				rates: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664] },
			{ name: 'Pluto', label: 'Pluto', url: null, P: 90560, r: 8.8, km: 1188, glow: '#e8cfae',
				elements: [39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684],
				rates: [-0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482] },
		],

		// Compressed but proportioned spacing (scene units). Real distances span 100x (0.39 to 39.5 AU), too much to show with
		// visible planets, so this keeps the real pattern instead: the gaps between neighbouring orbits rank in the same order as
		// the real ones (Venus-Earth smallest, then Mercury-Venus, Earth-Mars, Mars-Jupiter, Jupiter-Saturn, Neptune-Pluto,
		// Saturn-Uranus, and Uranus-Neptune largest), so the rocky planets huddle near the Sun and the giants spread far out.
		// The inner gaps stay wide enough for the planets (and Earth's Moon) not to overlap.
		// To scale option (Controls panel): planets and moons are drawn at their true size relative to the Sun (whose drawn size,
		// r, stays the same), times the exaggeration slider. min / maxExaggeration = slider range (log scale);
		// minPixels = smallest drawn planet radius (pixels), so planets far below a pixel stay visible as dots;
		// glide = seconds to ease between the stylized and true sizes when the option is switched.
		// Orbit spacing stays stylized; moons move outward as their planet grows past its usual size so they stay outside it.
		scale: { minExaggeration: 1, maxExaggeration: 20, minPixels: 1.5, glide: 1.2 },

		// Orbits to scale option (Controls panel): planets, the asteroid belt and the comet sit at their true relative distances
		// (linear in AU). anchor = the planet whose orbit keeps its usual size on screen; the planets beyond it move out past
		// the edges of the view (zoom out to see them), and the camera backs off to match so the far orbits stay undistorted.
		// sizeFactor = how much the Sun, the planets and the moons' distances from their planets shrink in this mode, so the Sun
		// fits inside Mercury's orbit; minZoom / maxZoom = zoom limits in this mode (lower than view.minZoom, to fit the outer
		// planets' orbits; higher than view.maxZoom, to reach the crowded inner planets); glide = seconds to ease between layouts.
		trueOrbits: { anchor: 'Jupiter', sizeFactor: 0.28, minZoom: 0.15, maxZoom: 80, glide: 1.2 },

		// Information card, shown when a body with no url (or a moon) is clicked. type = kind of body; day = how long one turn on its axis
		// takes; temperature = typical surface (or cloud-top) temperature; moons = number of known moons (NASA, as of 2026;
		// discoveries add more from time to time, Jupiter's and Saturn's especially, so check before relying on it); about = one-line description.
		// The card also shows the diameter (from km), distance from the Sun (from a) and length of year (from P), plus the
		// current distance from Earth, which follows the simulated date.
		info: {
			Sun: { type: 'Star', day: 'About 25 days at the equator', temperature: '5,500 °C at the surface', moons: null,
				about: 'A middle-aged yellow dwarf star holding 99.8% of the solar system\'s mass.' },
			Mercury: { type: 'Rocky planet', day: '58.6 days', temperature: '−180 to 430 °C', moons: 0,
				about: 'The smallest planet and the closest to the Sun, with almost no atmosphere to hold heat.' },
			Venus: { type: 'Rocky planet', day: '243 days (spins backwards)', temperature: '464 °C', moons: 0,
				about: 'The hottest planet: its thick carbon dioxide atmosphere traps heat in a runaway greenhouse.' },
			Earth: { type: 'Rocky planet', day: '23.9 hours', temperature: '15 °C on average', moons: 1,
				about: 'Our home, and the only world known to have liquid water on its surface and life.' },
			Mars: { type: 'Rocky planet', day: '24.6 hours', temperature: '−65 °C on average', moons: 2,
				about: 'A cold desert world with the largest volcano in the solar system, Olympus Mons.' },
			Jupiter: { type: 'Gas giant', day: '9.9 hours', temperature: '−110 °C at the cloud tops', moons: 115,
				about: 'The largest planet, more than twice as massive as all the others combined, with its Great Red Spot storm.' },
			Saturn: { type: 'Gas giant', day: '10.7 hours', temperature: '−140 °C at the cloud tops', moons: 293,
				about: 'Famous for its bright rings of ice and rock; it is the least dense planet.' },
			Uranus: { type: 'Ice giant', day: '17.2 hours (spins backwards)', temperature: '−195 °C at the cloud tops', moons: 29,
				about: 'Tipped on its side, so each pole spends 42 years in sunlight and then 42 in darkness.' },
			Neptune: { type: 'Ice giant', day: '16.1 hours', temperature: '−200 °C at the cloud tops', moons: 16,
				about: 'The windiest planet, with storms of up to 2,000 km/h, found by mathematics before it was seen.' },
			Pluto: { type: 'Dwarf planet', day: '6.4 days (spins backwards)', temperature: '−225 °C', moons: 5,
				about: 'An icy world in the Kuiper Belt with a heart-shaped glacier of nitrogen ice.' },

			// Moons (temperatures are approximate surface averages)
			Moon: { type: 'Moon of Earth', temperature: 'About −20 °C on average (−173 to 127 °C)',
				about: 'Earth\'s only natural satellite, probably formed from debris when a Mars-sized body struck the young Earth.' },
			Io: { type: 'Moon of Jupiter', temperature: 'About −143 °C (lava up to 1,600 °C)',
				about: 'The most volcanically active world known, heated by Jupiter\'s tides; hundreds of volcanoes keep repaving it.' },
			Europa: { type: 'Moon of Jupiter', temperature: 'About −160 °C',
				about: 'A shell of ice over a global ocean of salty water, one of the most promising places to look for life.' },
			Ganymede: { type: 'Moon of Jupiter', temperature: 'About −163 °C',
				about: 'The largest moon in the solar system, bigger than Mercury, and the only one with its own magnetic field.' },
			Callisto: { type: 'Moon of Jupiter', temperature: 'About −139 °C',
				about: 'One of the most heavily cratered surfaces known, ancient and almost unchanged for four billion years.' },
			Mimas: { type: 'Moon of Saturn', temperature: 'About −209 °C',
				about: 'Scarred by the crater Herschel, a third as wide as Mimas itself; its pull clears the Cassini Division in Saturn\'s rings.' },
			Enceladus: { type: 'Moon of Saturn', temperature: 'About −198 °C',
				about: 'The brightest world in the solar system: geysers from "tiger stripe" cracks near its south pole spray its hidden ocean into space.' },
			Tethys: { type: 'Moon of Saturn', temperature: 'About −187 °C',
				about: 'Almost pure water ice, with the huge crater Odysseus and the canyon Ithaca Chasma, which runs most of the way around it.' },
			Dione: { type: 'Moon of Saturn', temperature: 'About −186 °C',
				about: 'Cratered ice, its trailing side laced with bright cliffs of fractured ice; it may hide an ocean beneath its crust.' },
			Rhea: { type: 'Moon of Saturn', temperature: 'About −197 °C',
				about: 'Saturn\'s second-largest moon, an old, cratered ball of ice and a little rock, with bright fractures on its trailing side.' },
			Titan: { type: 'Moon of Saturn', temperature: 'About −179 °C',
				about: 'The only moon with a thick atmosphere, and the only other world known to have lakes and rain, of methane.' },
			Iapetus: { type: 'Moon of Saturn', temperature: 'About −173 °C (warmer on its dark side)',
				about: 'Two-toned: the side facing forward along its orbit is as dark as coal, the other as bright as snow, and a ridge 20 km high runs along its equator.' },
			Miranda: { type: 'Moon of Uranus', temperature: 'About −187 °C',
				about: 'A patchwork of strange terrains, with Verona Rupes, a cliff about 20 km high, perhaps the tallest in the solar system.' },
			Ariel: { type: 'Moon of Uranus', temperature: 'About −213 °C',
				about: 'The brightest of Uranus\'s moons, with a young surface cut by long canyons.' },
			Umbriel: { type: 'Moon of Uranus', temperature: 'About −198 °C',
				about: 'The darkest of Uranus\'s large moons, old and heavily cratered, with a mysterious bright ring.' },
			Titania: { type: 'Moon of Uranus', temperature: 'About −203 °C',
				about: 'Uranus\'s largest moon, crossed by huge faults and canyons.' },
			Oberon: { type: 'Moon of Uranus', temperature: 'About −198 °C',
				about: 'The outermost of Uranus\'s large moons, old and heavily cratered, with dark-floored craters.' },
			Triton: { type: 'Moon of Neptune', temperature: 'About −235 °C, among the coldest surfaces measured',
				about: 'Orbits backwards, so it is probably a captured Kuiper Belt object; nitrogen geysers erupt from its icy surface.' },
			Charon: { type: 'Moon of Pluto', temperature: 'About −220 °C',
				about: 'Half as wide as Pluto, so big that the two circle a point between them, each always showing the other the same face. Its red north pole is stained by gas escaping from Pluto.' },
		},

		// Photos on the information card: images/photos/<name in lower case>.jpg (at most 400 pixels tall; public domain, from
		// NASA missions, via Wikimedia Commons). caption = what took it and when; credit = who to credit; source = where it's from.
		photos: {
			Sun: { caption: 'Solar Dynamics Observatory, 2010 (ultraviolet)', credit: 'NASA/SDO',
				source: 'https://commons.wikimedia.org/wiki/File:The_Sun_by_the_Atmospheric_Imaging_Assembly_of_NASA%27s_Solar_Dynamics_Observatory_-_20100819.jpg' },
			Mercury: { caption: 'MESSENGER, 2008 (enhanced color)', credit: 'NASA/JHUAPL/Carnegie Institution',
				source: 'https://commons.wikimedia.org/wiki/File:Mercury_in_color_-_Prockter07-edit1.jpg' },
			Venus: { caption: 'Mariner 10, 1974 (enhanced contrast)', credit: 'NASA/JPL-Caltech',
				source: 'https://commons.wikimedia.org/wiki/File:PIA23791-Venus-NewlyProcessedView-20200608.jpg' },
			Earth: { caption: 'Apollo 17, 1972: "The Blue Marble"', credit: 'NASA',
				source: 'https://commons.wikimedia.org/wiki/File:The_Earth_seen_from_Apollo_17.jpg' },
			Mars: { caption: 'Viking 1 Orbiter mosaic, 1980', credit: 'NASA/USGS',
				source: 'https://commons.wikimedia.org/wiki/File:Mars_Valles_Marineris.jpeg' },
			Jupiter: { caption: 'Hubble Space Telescope, 2014', credit: 'NASA, ESA, A. Simon (GSFC)',
				source: 'https://commons.wikimedia.org/wiki/File:Jupiter_and_its_shrunken_Great_Red_Spot.jpg' },
			Saturn: { caption: 'Cassini, 2008', credit: 'NASA/JPL/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:Saturn_during_Equinox.jpg' },
			Uranus: { caption: 'Voyager 2, 1986', credit: 'NASA/JPL',
				source: 'https://commons.wikimedia.org/wiki/File:Uranus_as_seen_by_NASA%27s_Voyager_2_(remastered)_-_JPEG_converted.jpg' },
			Neptune: { caption: 'Voyager 2, 1989', credit: 'NASA/JPL; processed by Aster Cowart',
				source: 'https://commons.wikimedia.org/wiki/File:Neptune_-_Voyager_2_(29347980845)_flatten_crop.jpg' },
			Pluto: { caption: 'New Horizons, 2015', credit: 'NASA/JHUAPL/SwRI',
				source: 'https://commons.wikimedia.org/wiki/File:Pluto_in_True_Color_-_High-Res.jpg' },
			Moon: { caption: 'Artemis II crew, 2026', credit: 'NASA',
				source: 'https://commons.wikimedia.org/wiki/File:The_Nearside_of_the_Moon_(art002e009057)_(cropped).jpg' },
			Io: { caption: 'Galileo, 1999', credit: 'NASA/JPL/University of Arizona',
				source: 'https://commons.wikimedia.org/wiki/File:Io_highest_resolution_true_color.jpg' },
			Europa: { caption: 'Galileo, 1996', credit: 'NASA/JPL/DLR',
				source: 'https://commons.wikimedia.org/wiki/File:Europa-moon-with-margins.jpg' },
			Ganymede: { caption: 'Galileo, 1996 (enhanced contrast)', credit: 'NASA/JPL',
				source: 'https://commons.wikimedia.org/wiki/File:Ganymede_g1_true-edit1.jpg' },
			Callisto: { caption: 'Galileo, 2001', credit: 'NASA/JPL/DLR',
				source: 'https://commons.wikimedia.org/wiki/File:Callisto.jpg' },
			Mimas: { caption: 'Cassini, 2010', credit: 'NASA/JPL-Caltech/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:Mimas_Cassini.jpg' },
			Enceladus: { caption: 'Cassini, 2015', credit: 'NASA/JPL-Caltech/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:PIA17202_-_Approaching_Enceladus.jpg' },
			Tethys: { caption: 'Cassini, 2015', credit: 'NASA/JPL-Caltech/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:PIA18317-SaturnMoon-Tethys-Cassini-20150411.jpg' },
			Dione: { caption: 'Cassini, 2008', credit: 'NASA/JPL/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:Dione_in_natural_light.jpg' },
			Rhea: { caption: 'Cassini, 2005', credit: 'NASA/JPL/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:PIA07763_Rhea_full_globe5.jpg' },
			Titan: { caption: 'Cassini, 2012', credit: 'NASA/JPL-Caltech/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:Titan_in_true_color.jpg' },
			Iapetus: { caption: 'Cassini, 2007', credit: 'NASA/JPL/Space Science Institute',
				source: 'https://commons.wikimedia.org/wiki/File:Iapetus_as_seen_by_the_Cassini_probe_-_20071008.jpg' },
			Miranda: { caption: 'Voyager 2, 1986', credit: 'NASA/JPL-Caltech',
				source: 'https://commons.wikimedia.org/wiki/File:PIA18185_Miranda%27s_Icy_Face.jpg' },
			Ariel: { caption: 'Voyager 2, 1986', credit: 'NASA/JPL',
				source: 'https://commons.wikimedia.org/wiki/File:Ariel_(moon).jpg' },
			Umbriel: { caption: 'Voyager 2, 1986', credit: 'NASA/JPL',
				source: 'https://commons.wikimedia.org/wiki/File:PIA00040_Umbrielx2.47.jpg' },
			Titania: { caption: 'Voyager 2, 1986', credit: 'NASA/JPL',
				source: 'https://commons.wikimedia.org/wiki/File:Titania_(moon)_color,_cropped.jpg' },
			Oberon: { caption: 'Voyager 2, 1986', credit: 'NASA/JPL',
				source: 'https://commons.wikimedia.org/wiki/File:Voyager_2_picture_of_Oberon.jpg' },
			Triton: { caption: 'Voyager 2, 1989', credit: 'NASA/JPL/USGS',
				source: 'https://commons.wikimedia.org/wiki/File:Triton_moon_mosaic_Voyager_2_(large).jpg' },
			Charon: { caption: 'New Horizons, 2015', credit: 'NASA/JHUAPL/SwRI',
				source: 'https://commons.wikimedia.org/wiki/File:Charon_in_True_Color_-_High-Res.jpg' },
		},

		orbitRadius: { Mercury: 62, Venus: 94, Earth: 124, Mars: 166, Jupiter: 238, Saturn: 316, Uranus: 422, Neptune: 534, Pluto: 620 },

		// Ring styles, referenced by a planet's rings field. All radii are in planet radii, measured from the planet's centre.
		// extent: how far the ring system reaches (sets the size of the ring image; keep it just past the outermost band).
		// bands: rings, each running from inner to outer with soft edges of width edge, and how much light they block, given either as
		//   tau = optical depth (the real measure: a ring seen face-on blocks 1 - e^-tau of the light behind it, so 0.1 lets ~90%
		//   through and 2.5 blocks ~92%) or as opacity = the fraction blocked when seen face-on (0-1).
		//   Seen at a slant, light crosses more of the ring, so it looks more solid: the opacity drawn is 1 - e^(-tau / sin(angle)),
		//   with angle = how steeply the view (or, for the rings' shadow on the planet, the sunlight) crosses the ring plane.
		//   ripple / rippleFreq (optional): varies the band's optical depth by ripple * sin(radius * rippleFreq) (relative to tau;
		//   to opacity for opacity bands) for fine ringlet streaks. These are evenly spaced, like a ringlet pattern.
		//   texture (optional): irregular variation instead, like the uneven structure seen in photos: { amount, scale, seed }
		//   varies the optical depth by up to about ±amount (relative), with features about 1 / scale planet radii across
		//   (finer detail layered on top); seed picks the pattern.
		// gaps: narrow dark lanes cut through the bands: at = radius, width = half-width, depth = fraction removed (0-1).
		// color: RGB (0-1) at the inner edge; colorShifts: blend smoothly to color between radius from and radius to (applied in order).
		// labelClearance (optional): extra space below the planet for its label, so it clears the rings (planet radii)
		rings: {
			// Faint C ring, bright B ring, Cassini Division, A ring with the Encke gap
			saturn: {
				extent: 2.3,
				labelClearance: 0.9,
				bands: [
					// Real optical depths (approximate, Voyager / Cassini): the C ring and Cassini Division are mostly see-through,
					// the B ring nearly opaque (thicker still in its core), the A ring in between
					{ name: 'C ring', inner: 1.24, outer: 1.53, edge: 0.01, tau: 0.1, ripple: 0.4, rippleFreq: 80 },
					{ name: 'B ring', inner: 1.53, outer: 1.95, edge: 0.01, tau: 1, texture: { amount: 0.35, scale: 30, seed: 7 } },
					{ name: 'Cassini Division', inner: 1.95, outer: 2.03, edge: 0.1, tau: 0.1 },
					{ name: 'A ring', inner: 2.03, outer: 2.27, edge: 0.008, tau: 0.6, ripple: 0.15, rippleFreq: 90 },
				],
				gaps: [
					{ name: 'Encke gap', at: 2.214, width: 0.005, depth: 0.85 },
				],
				color: [0.62, 0.58, 0.52],
				colorShifts: [
					{ from: 1.5, to: 1.56, color: [0.94, 0.87, 0.72] },
					{ from: 1.93, to: 2.0, color: [0.84, 0.77, 0.63] },
				],
			},
			// Faint, narrow, dark rings (the outer epsilon ring is the most visible)
			uranus: {
				extent: 1.75,
				bands: [
					{ name: 'inner rings', inner: 1.51, outer: 1.53, edge: 0.006, opacity: 0.08 },
					{ name: 'epsilon ring', inner: 1.65, outer: 1.68, edge: 0.006, opacity: 0.22 },
				],
				gaps: [],
				color: [0.5, 0.54, 0.57],
				colorShifts: [],
			},
		},

		// Ring lighting (all ring styles). Sunlit face: brightness runs from sunlitMin (Sun grazing the rings) up to 1,
		// reaching full brightness quickly as the Sun climbs (sunAngleGain). Unlit face: lit only by sunlight that filters
		// through, by the physics of single scattering, so thin rings glow almost as brightly as from the sunlit side and dense
		// ones (Saturn's B ring) stay dark; unlitGain scales it (1 = as calculated; ring particles scatter more light back
		// toward the Sun than through, so the real figure is somewhat lower); planetshine = light reflected onto the rings from
		// the planet (brightness at the planet's edge, fading with the square of the distance).
		// shadow = how dark the planet's shadow on the rings is (0-1); shadowSoftness = width of the shadow's edge (planet radii)
		ringLighting: { sunlitMin: 0.4, sunAngleGain: 5, unlitGain: 0.8, planetshine: 0.04, shadow: 0.9, shadowSoftness: 0.02 },

		// Long-period comet that now and then dives in, whips around the Sun and heads back out.
		// Its motion is physically real: a Kepler orbit in AU and days (like the planets' periods), with its distance drawn on the same
		// stylized scale as the planets (between their orbitRadius values). So it crawls when far out and races past the Sun.
		// Timing is in simulated days, so it follows the speed slider and stops when paused (at the default 1 day/s, 1 day = 1 second):
		// firstDelay = wait before the first one, minGap / maxGap = random wait between passes.
		// Orbit: perihelionAU = closest approach to the Sun (AU; Mercury is at 0.39), eccentricity = how stretched the orbit is
		// (just under 1 for a long-period comet), visibleAU = distance (AU) at which it appears / disappears, fading in and out like a
		// real comet brightening near the Sun (Jupiter is at 5.2; larger = longer passes), maxInclination = largest random tilt of its
		// path from the planets' plane (degrees). Each pass gets a new random direction.
		// timeScale = how much faster than real the comet moves along its orbit (1 = physically real; doesn't change the gaps).
		// Look: tailScale / maxTail = tail length (grows as it nears the Sun, up to maxTail), color = [r, g, b] of the ion tail and coma,
		// showTrack = whether to draw a faint line showing its path (true / false), trackOpacity = the line's strength, trackAU = the track only shows while the comet is
		// within this distance of the Sun (AU), fading in as it approaches and out as it leaves (Earth is at 1)
		// Fine look: fadeRange = fraction of visibleAU (or trackAU) over which the comet and its track fade in / out;
		// trackEndFade = fraction of visibleAU over which the track fades toward its far ends;
		// minHeat = how bright it stays far from the Sun (0-1; 1 = at its brightest); minScale = smallest size scale (pixels per scene unit);
		// coma = head size (pixels: size far out, plus growth near the Sun), coreOpacity = white nucleus, opacity = the colored glow;
		// ionTail / dustTail: width / endWidth = width at the head / tip (pixels), opacity = strength at the head;
		// the dust tail also has length (fraction of the ion tail), bend (how much it trails back along the path, 0-1) and color
		comet: {
			firstDelay: 10, minGap: 120, maxGap: 250,
			perihelionAU: 0.3, eccentricity: 0.999, visibleAU: 5, maxInclination: 40, timeScale: 2,
			tailScale: 9000, maxTail: 240, color: [190, 225, 255], showTrack: false, trackOpacity: 0.35, trackAU: 1.5,
			fadeRange: 0.5, trackEndFade: 0.6, minHeat: 0.15, minScale: 0.6,
			coma: { size: 4, growth: 6, coreOpacity: 0.95, opacity: 0.6 },
			ionTail: { width: 1.2, endWidth: 3.5, opacity: 0.55 },
			dustTail: { length: 0.7, width: 2, endWidth: 9, opacity: 0.28, bend: 0.25, color: [255, 236, 200] },
		},

		// Asteroid belt between Mars and Jupiter.
		// count = number of rocks; minAU / maxAU = distance range from the Sun (AU). This sets both each rock's orbital speed
		// (Kepler's third law) and where the band is drawn: AU is scaled linearly between Mars's orbit (1.524 AU, drawn at 166)
		// and Jupiter's (5.203 AU, drawn at 238), so keep it inside that range;
		// thickness = vertical scatter above / below the orbital plane (scene units);
		// minSize / maxSize = rock diameter (pixels at the default scale); minOpacity / maxOpacity = rock opacity (0-1);
		// color = rock color as [r, g, b] (0-255)
		belt: {
			count: 1000,
			minAU: 2.5, maxAU: 4.0,
			thickness: 5,
			minSize: 0.5, maxSize: 2,
			minOpacity: 0.25, maxOpacity: 1,
			color: [196, 182, 160],
		},

		// Spin axis, spin rate (radians per simulated day; stylized, not real day lengths), limb darkening, atmosphere color and strength.
		// meridian = [W0, Wdot]: where the planet's prime meridian (map longitude 0) really points, W = W0 + Wdot × days since J2000
		// (degrees, measured from where its equator crosses Earth's; IAU WGCCRE values). Used instead of spin when Rotations to scale
		// is on, so each planet turns at its real rate (360 / Wdot days a turn) at any speed, with the right side facing the Sun
		// (Earth's real continents in daylight for the date and time). Venus and Uranus use the IAU values with their poles flipped
		// (W0 -> 180 - W0, Wdot -> -Wdot), matching the flipped poles above.
		// pole = the direction the spin axis points, as [right ascension, declination] (degrees, J2000, the stars' coordinates):
		// the pole the planet spins counterclockwise around (IAU WGCCRE values; for Venus and Uranus, which spin backwards, the
		// IAU north pole flipped). It sets the axial tilt and seasons for any date, including which face of Saturn's rings the
		// Sun lights, and the plane of moons that orbit its equator. Tilts: Mercury 0.03°, Venus 177.4°, Earth 23.4°, Mars 25.2°,
		// Jupiter 3.1°, Saturn 26.7°, Uranus 97.8°, Neptune 28.3°, Pluto 119.6°. (Neptune's: its J2000 value, without the
		// small periodic wobble.) tilt (instead of pole) = a simple tilt about the vernal equinox direction.
		// faceSunLon (optional) = a surface longitude (degrees) kept turned toward the Sun; replaces the spin, so the planet stops spinning
		// and that side stays lit (e.g. faceSunLon: 180 on Pluto, the heart's longitude in surfaces.bodies.Pluto, keeps the heart facing the Sun)
		shading: {
			Mercury: { pole: [281.0103, 61.4155], spin: 0.06, meridian: [329.5988, 6.1385108], limb: 0.12, atmo: null, atmoK: 0 },
			Venus: { pole: [92.76, -67.16], spin: 0.1, meridian: [19.8, 1.4813688], limb: 0.35, atmo: [1, 0.88, 0.62], atmoK: 0.55 },
			Earth: { pole: [0, 90], spin: 0.32, meridian: [190.147, 360.9856235], limb: 0.08, atmo: [0.38, 0.62, 1], atmoK: 0.95 },
			Mars: { pole: [317.68143, 52.88650], spin: 0.3, meridian: [176.63, 350.89198226], limb: 0.1, atmo: [1, 0.66, 0.46], atmoK: 0.28 },
			Jupiter: { pole: [268.056595, 64.495303], spin: 0.64, meridian: [284.95, 870.536], limb: 0.42, atmo: [1, 0.93, 0.8], atmoK: 0.22 },
			Saturn: { pole: [40.589, 83.537], spin: 0.6, meridian: [38.9, 810.7939024], limb: 0.42, atmo: [1, 0.93, 0.76], atmoK: 0.18 },
			Uranus: { pole: [77.311, 15.175], spin: 0.4, meridian: [336.19, 501.1600928], limb: 0.38, atmo: [0.72, 0.96, 1], atmoK: 0.45 },
			Neptune: { pole: [299.33, 42.95], spin: 0.44, meridian: [253.18, 536.3128492], limb: 0.38, atmo: [0.5, 0.7, 1], atmoK: 0.5 },
			Pluto: { pole: [132.993, -6.163], spin: 0.12, meridian: [302.695, 56.3625225], limb: 0.1, atmo: [0.62, 0.76, 1], atmoK: 0.15 },
		},

		// Moons (not clickable). name = matches its surfaces.bodies entry; parent = the planet it circles;
		// orbit = its real orbit, from JPL's planetary satellite mean elements (ssd.jpl.nasa.gov/sats/elem, epoch J2000), so it is
		// where the real moon is on any date: ref = the reference plane ('ecliptic', 'equator' = the planet's equator, or a Laplace
		// plane given by its pole [right ascension, declination]); node = longitude of the ascending node, measured from where the
		// reference plane crosses Earth's equator (ICRF); i = inclination to it (over 90 = orbits backwards, like Triton);
		// w = argument of periapsis; M = mean anomaly at J2000; e = eccentricity (degrees, except e); P = sidereal period (days);
		// a = real average distance from the planet (km; shown in the information card and used for its distance from Earth);
		// n = mean motion (deg/day), where the measured rate differs from the table's period (Jupiter's moons, Triton);
		// Papsis / Pnode = periods (years) over which the periapsis advances and the node turns (0 = not given).
		// Accuracy: the Moon to within a few degrees (its main eccentricity term only; full moons and eclipses land within hours),
		// the others to within a few degrees over decades. Their orbits are drawn circular, at a stylized distance:
		// r = radius (scene units); minPixels = smallest drawn radius (pixels);
		// realSpeed = true to move at the true simulated speed, ignoring controls.maxMoonSpeed (needed for real positions);
		// false to use the capped moon clock;
		// shading = as in the shading section above (tilt and pole are ignored: each moon spins about its orbit's axis, once per
		// orbit, so it is tidally locked, always showing its planet the same face)
		moons: [
			{ name: 'Moon', parent: 'Earth', distance: 19, r: 2.2, km: 1737, minPixels: 1.8, realSpeed: true,
				orbit: { a: 384400, ref: 'ecliptic', e: 0.0554, w: 318.15, M: 135.27, i: 5.16, node: 125.08, P: 27.322, Papsis: 5.997, Pnode: 18.600 },
				shading: { spin: 0, limb: 0.05, atmo: null, atmoK: 0 } },

			// Jupiter's Galilean moons (Io, Europa and Ganymede are in a 1:2:4 orbital resonance)
			{ name: 'Io', parent: 'Jupiter', distance: 25.5, r: 1.9, km: 1822, minPixels: 1.5, realSpeed: true,
				orbit: { a: 421800, ref: [268.1, 64.5], e: 0.004, w: 49.1, M: 330.9, i: 0.0, node: 0.0, P: 1.769138, n: 203.4889538, Papsis: 1.333, Pnode: 0 },
				shading: { spin: 0, limb: 0.1, atmo: null, atmoK: 0 } },
			{ name: 'Europa', parent: 'Jupiter', distance: 29.5, r: 1.7, km: 1561, minPixels: 1.4, realSpeed: true,
				orbit: { a: 671100, ref: [268.1, 64.5], e: 0.009, w: 45.0, M: 345.4, i: 0.5, node: 184.0, P: 3.551181, n: 101.3747235, Papsis: 1.394, Pnode: 30.202 },
				shading: { spin: 0, limb: 0.06, atmo: null, atmoK: 0 } },
			{ name: 'Ganymede', parent: 'Jupiter', distance: 34, r: 2.5, km: 2634, minPixels: 1.8, realSpeed: true,
				orbit: { a: 1070400, ref: [268.2, 64.6], e: 0.001, w: 198.3, M: 324.8, i: 0.2, node: 58.5, P: 7.154553, n: 50.3176081, Papsis: 68.301, Pnode: 137.812 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
			{ name: 'Callisto', parent: 'Jupiter', distance: 40, r: 2.3, km: 2410, minPixels: 1.7, realSpeed: true,
				orbit: { a: 1882700, ref: [268.7, 64.8], e: 0.007, w: 43.8, M: 87.4, i: 0.3, node: 309.1, P: 16.689018, n: 21.5710715, Papsis: 277.921, Pnode: 577.264 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },

			// Saturn's seven largest moons. All but Iapetus orbit in the rings' plane, outside them (the inner five are packed
			// closer together than they really are); Iapetus's orbit is tilted about 15° to it. Their Laplace planes are given.
			{ name: 'Mimas', parent: 'Saturn', distance: 40, r: 0.8, km: 198, minPixels: 1, realSpeed: true,
				orbit: { a: 186000, ref: [40.6, 83.5], e: 0.020, w: 160.4, M: 275.3, i: 1.6, node: 66.2, P: 0.942422, Papsis: 0.493, Pnode: 0.986 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
			{ name: 'Enceladus', parent: 'Saturn', distance: 42.5, r: 0.9, km: 252, minPixels: 1, realSpeed: true,
				orbit: { a: 238400, ref: [40.6, 83.5], e: 0.005, w: 119.5, M: 57.0, i: 0.0, node: 0.0, P: 1.370218, Papsis: 2.916, Pnode: 0 },
				shading: { spin: 0, limb: 0.05, atmo: null, atmoK: 0 } },
			{ name: 'Tethys', parent: 'Saturn', distance: 45, r: 1.25, km: 531, minPixels: 1.2, realSpeed: true,
				orbit: { a: 295000, ref: [40.6, 83.5], e: 0.001, w: 335.3, M: 0.0, i: 1.1, node: 273.0, P: 1.887802, Papsis: 0.005, Pnode: 4.982 },
				shading: { spin: 0, limb: 0.06, atmo: null, atmoK: 0 } },
			{ name: 'Dione', parent: 'Saturn', distance: 48, r: 1.3, km: 561, minPixels: 1.2, realSpeed: true,
				orbit: { a: 377700, ref: [40.6, 83.5], e: 0.002, w: 116.0, M: 212.0, i: 0.0, node: 0.0, P: 2.736916, Papsis: 11.698, Pnode: 0 },
				shading: { spin: 0, limb: 0.07, atmo: null, atmoK: 0 } },
			{ name: 'Rhea', parent: 'Saturn', distance: 51.5, r: 1.55, km: 764, minPixels: 1.3, realSpeed: true,
				orbit: { a: 527200, ref: [40.6, 83.5], e: 0.001, w: 44.3, M: 31.5, i: 0.3, node: 133.7, P: 4.517503, Papsis: 33.939, Pnode: 35.775 },
				shading: { spin: 0, limb: 0.07, atmo: null, atmoK: 0 } },
			// The largest, wrapped in thick orange haze
			{ name: 'Titan', parent: 'Saturn', distance: 56, r: 2.5, km: 2575, minPixels: 1.8, realSpeed: true,
				orbit: { a: 1221900, ref: [36.4, 84.0], e: 0.029, w: 78.3, M: 11.7, i: 0.3, node: 78.6, P: 15.945448, Papsis: 346.680, Pnode: 687.370 },
				shading: { spin: 0, limb: 0.3, atmo: [1, 0.72, 0.38], atmoK: 0.6 } },
			{ name: 'Iapetus', parent: 'Saturn', distance: 63, r: 1.5, km: 735, minPixels: 1.3, realSpeed: true,
				orbit: { a: 3561700, ref: [288.7, 78.9], e: 0.028, w: 254.5, M: 74.8, i: 7.6, node: 86.5, P: 79.331002, Papsis: 1662.900, Pnode: 3130.302 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },

			// Uranus's five large moons. They orbit in its equator plane, so they share its extreme tilt (97.8°) and circle it
			// almost at right angles to its orbit. Distances are stylized (outside the rings).
			{ name: 'Miranda', parent: 'Uranus', distance: 31, r: 0.8, km: 236, minPixels: 1, realSpeed: true,
				orbit: { a: 129846, ref: 'equator', e: 0.001, w: 154.8, M: 73.0, i: 4.4, node: 100.9, P: 1.413479, Papsis: 8.939, Pnode: 17.787 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
			{ name: 'Ariel', parent: 'Uranus', distance: 35, r: 1.25, km: 579, minPixels: 1.2, realSpeed: true,
				orbit: { a: 190929, ref: 'equator', e: 0.001, w: 9.6, M: 193.5, i: 0.0, node: 0.0, P: 2.520379, Papsis: 28.901, Pnode: 0 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
			{ name: 'Umbriel', parent: 'Uranus', distance: 39, r: 1.25, km: 585, minPixels: 1.2, realSpeed: true,
				orbit: { a: 265986, ref: 'equator', e: 0.004, w: 183.4, M: 253.0, i: 0.1, node: 174.8, P: 4.144177, Papsis: 64.126, Pnode: 129.945 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
			{ name: 'Titania', parent: 'Uranus', distance: 45, r: 1.5, km: 789, minPixels: 1.3, realSpeed: true,
				orbit: { a: 436298, ref: 'equator', e: 0.002, w: 184.0, M: 68.1, i: 0.1, node: 29.5, P: 8.705869, Papsis: 579.928, Pnode: 1644.649 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
			{ name: 'Oberon', parent: 'Uranus', distance: 51, r: 1.45, km: 761, minPixels: 1.3, realSpeed: true,
				orbit: { a: 583511, ref: 'equator', e: 0.002, w: 132.2, M: 143.6, i: 0.1, node: 76.8, P: 13.463237, Papsis: 158.604, Pnode: 192.798 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },

			// Neptune's largest moon, probably a captured Kuiper Belt object: it orbits backwards (retrograde), tilted 157° to
			// Neptune's equator. Its table period (5.8792 days) is replaced by the measured one.
			{ name: 'Triton', parent: 'Neptune', distance: 30, r: 2.0, km: 1353, minPixels: 1.5, realSpeed: true,
				orbit: { a: 354800, ref: 'equator', e: 0.000, w: 0.0, M: 63.0, i: 157.3, node: 177.7, P: 5.876854, Papsis: 675.2, Pnode: 299.4 },
				shading: { spin: 0, limb: 0.12, atmo: [0.75, 0.85, 1], atmoK: 0.08 } },

			// Pluto's largest moon, half its size. They are locked face to face: Charon orbits in Pluto's equator in the time
			// Pluto takes to turn (6.387 days), always over the same side (Pluto's prime meridian, the sub-Charon meridian), so its
			// mean longitude is Pluto's meridian angle (shading.meridian: 302.695° at J2000, 56.3625225°/day).
			// Drawn to scale with Pluto (r = Pluto's r × 606 / 1188), not with the other moons, so the pair looks as it really does.
			{ name: 'Charon', parent: 'Pluto', distance: 19, r: 4.5, km: 606, minPixels: 1.2, realSpeed: true,
				orbit: { a: 19591, ref: 'equator', e: 0.000, w: 0.0, M: 302.695, i: 0.0, node: 0.0, P: 6.3872273, n: 56.3625225, Papsis: 0, Pnode: 0 },
				shading: { spin: 0, limb: 0.08, atmo: null, atmoK: 0 } },
		],

		// Planet and moon lighting.
		// gamma = exponent applied to sunlight (lower = softer, wider day/night line; 0.4545 = standard 1/2.2 gamma);
		// ambient = faint light on the night side; ringShadow = how dark the rings' shadow on the planet is (0-1).
		// Atmosphere (planets with atmo in shading): atmosphereExtent = how far the halo reaches past the planet (planet radii);
		// rimPower = how tightly the glow hugs the edge (higher = thinner); rimDaySide = how far the rim glow wraps onto the night side;
		// haloPower = how fast the halo fades outward; haloDaySide = how far it wraps onto the night side; haloStrength = its overall strength
		lighting: {
			gamma: 0.4545, ambient: 0.1, ringShadow: 0.9,
			atmosphereExtent: 1.24, rimPower: 3, rimDaySide: 0.25, haloPower: 2.5, haloDaySide: 0.35, haloStrength: 0.85,
		},

		// Earth's extras. cloudColor = [r, g, b] (0-1); cloudSpeed = cloud spin relative to the ground (1 = same, above 1 = the
		// clouds run ahead of it, eastward, below 1 = they lag behind); realCloudSpeed = the same with Rotations to scale on
		// (1.03 = about 11° of longitude a day eastward, like real weather systems); glint = ocean sun-glint strength, glintSharpness = how small
		// the glint is (higher = tighter), glintColor = its tint; lightsColor = city-light tint; lightsDusk = [start, end] of the
		// sunlight level over which city lights fade in after dusk; lightsUnderCloud = how much clouds hide the lights (0-1)
		earth: {
			cloudColor: [0.97, 0.98, 1], cloudSpeed: 0.75, realCloudSpeed: 0.75,
			glint: 0.8, glintSharpness: 70, glintColor: [1, 0.95, 0.85],
			lightsColor: [1, 0.72, 0.38], lightsDusk: [0.05, -0.12], lightsUnderCloud: 0.8,
		},

		// Procedural surface maps. width / height = map size (texels; generated once at load, so larger = slower start);
		// blur = { planet: [radius, passes] } box blur that softens gas-giant bands;
		// craters = { body: { seed, count, minRadius, maxRadius } } (angular radius in radians; most craters are small);
		// craterLook: floor = brightness at a crater's centre, floorRise = how much it brightens toward the rim, rim = rim brightness,
		// rimStart / rimEnd = where the bright rim starts / ends (crater radii)
		surfaces: {
			width: 256, height: 128,
			blur: { Jupiter: [2, 2], Saturn: [2, 2] },
			craters: {
				Mercury: { seed: 11, count: 90, minRadius: 0.03, maxRadius: 0.2 },
				Moon: { seed: 23, count: 70, minRadius: 0.025, maxRadius: 0.16 },
				Mars: { seed: 37, count: 25, minRadius: 0.02, maxRadius: 0.08 },
				Ganymede: { seed: 41, count: 45, minRadius: 0.02, maxRadius: 0.12 },
				Callisto: { seed: 53, count: 140, minRadius: 0.02, maxRadius: 0.14 },
				Mimas: { seed: 131, count: 110, minRadius: 0.025, maxRadius: 0.14 },
				Enceladus: { seed: 137, count: 30, minRadius: 0.02, maxRadius: 0.08 },
				Tethys: { seed: 139, count: 90, minRadius: 0.02, maxRadius: 0.13 },
				Dione: { seed: 149, count: 80, minRadius: 0.02, maxRadius: 0.12 },
				Rhea: { seed: 151, count: 120, minRadius: 0.02, maxRadius: 0.13 },
				Iapetus: { seed: 157, count: 70, minRadius: 0.025, maxRadius: 0.16 },
				Miranda: { seed: 61, count: 30, minRadius: 0.03, maxRadius: 0.12 },
				Ariel: { seed: 67, count: 35, minRadius: 0.02, maxRadius: 0.1 },
				Umbriel: { seed: 71, count: 110, minRadius: 0.025, maxRadius: 0.15 },
				Titania: { seed: 79, count: 70, minRadius: 0.02, maxRadius: 0.13 },
				Oberon: { seed: 83, count: 120, minRadius: 0.025, maxRadius: 0.15 },
				Charon: { seed: 89, count: 80, minRadius: 0.02, maxRadius: 0.12 },
			},
			craterLook: { floor: 0.78, floorRise: 0.12, rim: 1.12, rimStart: 0.85, rimEnd: 1.2 },

			// Each body's surface look. Colors are [r, g, b] (0-1). Latitudes are in degrees (north positive);
			// a pair like poleLat: [70, 80] means the effect fades in from 70° to 80°. bands = number of light / dark bands (higher = narrower).
			// Spots and plains are ellipses: lat / lon = centre, width / height = half-size (degrees of longitude / latitude).
			bodies: {
				// Mottled rock: light and dark patches
				Mercury: { light: [0.68, 0.65, 0.6], dark: [0.36, 0.34, 0.32] },

				// Swirling cloud deck
				Venus: { pale: [0.96, 0.88, 0.7], dark: [0.8, 0.62, 0.38], bands: 5 },

				// The land is Earth's real continents (earth-land.js); coastNoise = how much noise roughens the coastlines (0 = smooth);
				// shallowSea = how far the lighter shallow water reaches from the coast (degrees);
				// desertLat = [rise start, rise end, fall start, fall end] of the dry band; mountainHeight / mountainStrength = rocky high ground;
				// iceCapLat = land ice above this latitude; seaIceLat = sea ice above this latitude; citiesLat = city lights fade out over this range;
				// cloudCover = [start, end] of noise turning into cloud (lower = cloudier); equatorClouds = extra cloud along the equator
				Earth: {
					coastNoise: 0.5, shallowSea: 3,
					forest: [0.15, 0.34, 0.13], desert: [0.76, 0.64, 0.44], desertLat: [10, 20, 32, 42],
					mountain: [0.46, 0.41, 0.35], mountainHeight: [0.6, 0.72], mountainStrength: 0.6,
					tundra: [0.46, 0.46, 0.4], tundraLat: [52, 62],
					ice: [0.94, 0.96, 1], iceCapLat: 66,
					shallow: [0.1, 0.33, 0.56], deep: [0.03, 0.1, 0.3],
					seaIce: [0.92, 0.95, 1], seaIceLat: 74,
					citiesLat: [55, 65],
					cloudCover: [0.52, 0.72], equatorClouds: 0.3,
				},

				// Rust-red plains, darker regions, polar caps above northCapLat / southCapLat
				Mars: { light: [0.82, 0.47, 0.27], dark: [0.46, 0.25, 0.15], cap: [0.95, 0.93, 0.9], northCapLat: 80, southCapLat: 77 },

				// zone = pale body color; belts = main dark belts as [latitude, half-width]; minorBelts = [latitude, half-width, strength];
				// equatorTint = strength of the warm equator color; spot = the Great Red Spot, with a pale collar around it
				Jupiter: {
					zone: [0.93, 0.88, 0.79],
					belt: [0.68, 0.49, 0.36], belts: [[13, 5.5], [-14, 6]], beltStrength: 0.85,
					minorBelt: [0.78, 0.65, 0.53], minorStrength: 0.38,
					minorBelts: [[24, 3.5, 1], [-27, 3.5, 1], [35, 3, 0.8], [-38, 3, 0.8], [45, 3, 0.6], [-47, 3, 0.6]],
					equator: [0.9, 0.78, 0.62], equatorTint: 0.12,
					pole: [0.6, 0.58, 0.56], poleLat: [50, 70],
					spot: { lat: -22, lon: 57.3, width: 14.9, height: 5.73, color: [0.8, 0.32, 0.2], collar: [0.97, 0.92, 0.84] },
				},

				// Soft golden bands and a blue-grey north pole
				Saturn: { light: [0.94, 0.88, 0.71], dark: [0.86, 0.77, 0.58], bands: 13, pole: [0.55, 0.62, 0.66], poleLat: [70, 80] },

				// Nearly featureless cyan with faint bands and a brighter north pole
				Uranus: { color: [0.64, 0.85, 0.88], bands: 12, pole: [0.84, 0.95, 0.96], poleLat: [40, 70] },

				// Blue bands, a dark storm spot, white cloud streaks between cloudLat [rise start, rise end, fall start, fall end]
				Neptune: {
					dark: [0.18, 0.32, 0.78], light: [0.3, 0.5, 0.93], bands: 9,
					spot: { lat: -20, lon: 114.6, width: 12.6, height: 5.16, color: [0.08, 0.14, 0.42] },
					clouds: [0.92, 0.95, 1], cloudLat: [15, 25, 45, 55],
				},

				// Reddish-tan ice, dark red-brown regions within darkLat of the equator (fading over [start, end]), and the heart (Tombaugh Regio):
				// lat / lon = centre (degrees; its real place, as in the New Horizons images: the western lobe, Sputnik Planitia, centred
				// near 20° N 180° E, the eastern lobe around 220° E, on the side facing away from Charon, so with Rotations to scale on it
				// turns toward and away from the Sun as the real one does); width / height = half-size (degrees; about 1,600 km across);
				// rotation = turn on the map (degrees, counterclockwise; 0 = lobes toward Pluto's north pole. -20 leans the top toward
				// the east, with the point below Sputnik Planitia's southern end, just south of the equator, as in the images);
				// strength = how strongly its color shows (0-1); edge = softness of its outline (higher = softer)
				Pluto: {
					ice: [0.82, 0.56, 0.42], dark: [0.44, 0.19, 0.12], darkLat: [20, 35],
					heart: { lat: 18, lon: 198, width: 33.5, height: 26, rotation: -20, color: [0.97, 0.93, 0.82], strength: 0.9, edge: 0.01 },
					pole: [0.78, 0.66, 0.6], poleLat: [55, 75],
				},

				// Light highlands and darker maria ("seas")
				Moon: { highlands: [0.74, 0.72, 0.69], maria: [0.36, 0.35, 0.34] },

				// Sulfur-yellow volcanic moon: orange and white frost patches, dark volcanic spots, reddish-brown poles
				Io: {
					sulfur: [0.93, 0.86, 0.45], orange: [0.86, 0.56, 0.24], frost: [0.96, 0.94, 0.84], volcano: [0.24, 0.16, 0.1],
					volcanoes: 0.7,    // noise level above which the dark volcanic spots appear (higher = fewer)
					pole: [0.6, 0.44, 0.3], poleLat: [45, 80],
				},

				// Bright ice with tan patches, crossed by long reddish-brown cracks (lineae); crackWidth = how thick they are
				Europa: { ice: [0.92, 0.9, 0.84], tan: [0.78, 0.66, 0.52], lineae: [0.58, 0.38, 0.26], crackWidth: 0.022 },

				// Dark, old terrain and lighter grooved terrain, craters, frosty poles
				Ganymede: { dark: [0.42, 0.38, 0.33], light: [0.72, 0.69, 0.64], frost: [0.86, 0.86, 0.86], poleLat: [55, 80] },

				// Dark, heavily cratered surface with bright ice speckles
				Callisto: { dark: [0.3, 0.27, 0.23], light: [0.42, 0.38, 0.32], speckles: [0.8, 0.78, 0.74] },

				// Saturn's icy moons. A tidally locked moon's leading side (the one facing forward along its orbit) is centred on
				// longitude 90° W and its trailing side on 270° W; positions here are in degrees west, as on the moons' maps.
				// big = { lat, lon, radius } a giant crater (degrees), with a central peak; peak = its peak's size (crater radii)

				// Grey, crater-saturated, with the giant crater Herschel on its leading side
				Mimas: { grey: [0.7, 0.69, 0.67], dark: [0.5, 0.49, 0.48], big: { lat: 1.7, lon: 111.8, radius: 20 }, peak: 0.15 },

				// Brilliant white ice, smooth plains and faint craters in the north, and four bluish "tiger stripe" cracks near the
				// south pole (stripeLat = the latitude the stripe region reaches up to; stripeWidth = their width)
				Enceladus: { ice: [0.98, 0.98, 0.98], shade: [0.88, 0.9, 0.92], stripes: [0.55, 0.7, 0.78], stripeLat: -55, stripeWidth: 0.04 },

				// Bright ice with the giant crater Odysseus and the canyon Ithaca Chasma (canyon = its width, degrees), which runs
				// along the great circle 90° from Odysseus; its trailing side is slightly darker
				Tethys: { ice: [0.88, 0.87, 0.85], trailing: [0.74, 0.73, 0.72], canyon: [0.6, 0.59, 0.58], canyonWidth: 3,
					big: { lat: 32.8, lon: 128.9, radius: 24 }, peak: 0.12 },

				// Bright, cratered leading side; darker trailing side with bright wispy ice cliffs
				Dione: { ice: [0.84, 0.83, 0.81], trailing: [0.54, 0.53, 0.52], wisps: [0.92, 0.92, 0.92] },

				// Like Dione, but brighter, more heavily cratered and with fainter wisps
				Rhea: { ice: [0.82, 0.81, 0.79], trailing: [0.62, 0.61, 0.6], wisps: [0.9, 0.9, 0.9] },

				// Two-toned: Cassini Regio, coal-dark and reddish-brown, covers the leading side (reaching darkLat° from the
				// equator); the trailing side and poles are bright ice; a thin ridge runs along the equator
				Iapetus: { bright: [0.86, 0.84, 0.8], dark: [0.2, 0.13, 0.09], darkLat: 50, ridge: [0.32, 0.24, 0.18] },

				// Featureless orange haze with faint bands and a darker north polar hood
				Titan: { haze: [0.88, 0.64, 0.32], dark: [0.74, 0.5, 0.24], bands: 4, pole: [0.66, 0.44, 0.24], poleLat: [50, 80] },

				// Grey ice with patches of parallel grooves and ridges (coronae) cutting across older cratered ground
				Miranda: { grey: [0.66, 0.65, 0.63], dark: [0.4, 0.39, 0.38], grooves: 18 },

				// The brightest of Uranus's moons: pale grey ice crossed by bright-floored canyons, few craters
				Ariel: { ice: [0.76, 0.75, 0.73], shade: [0.58, 0.57, 0.55], canyon: [0.88, 0.88, 0.86], canyonWidth: 0.018 },

				// The darkest: an even charcoal-grey surface saturated with craters
				Umbriel: { dark: [0.3, 0.29, 0.28], light: [0.38, 0.37, 0.35] },

				// Grey with a faint reddish tint, craters and long dark canyons
				Titania: { grey: [0.6, 0.57, 0.54], red: [0.56, 0.5, 0.46], canyon: [0.36, 0.34, 0.32], canyonWidth: 0.014 },

				// Reddish grey, heavily cratered, with dark patches on crater floors
				Oberon: { grey: [0.5, 0.46, 0.43], red: [0.52, 0.42, 0.36], patches: [0.26, 0.23, 0.21] },

				// Pinkish south polar cap of nitrogen ice with dark streaks from geysers; bluish-grey "cantaloupe" terrain to the north.
				// capLat = latitude (degrees) where the cap ends (it reaches up to here from the south pole, with a ragged edge)
				Triton: { cap: [0.88, 0.78, 0.72], cantaloupe: [0.66, 0.7, 0.7], dimples: [0.56, 0.6, 0.62], streaks: [0.42, 0.34, 0.3], capLat: -5 },

				// Grey ice with a red-brown north polar cap (Mordor Macula, tholins from Pluto's escaping atmosphere), from about capLat
				// to the pole; a belt of dark canyons near beltLat (canyonWidth = how wide (degrees of latitude)); smoother plains south of it
				Charon: { grey: [0.62, 0.61, 0.6], dark: [0.5, 0.5, 0.49], plains: [0.56, 0.55, 0.54], canyon: [0.3, 0.29, 0.28],
					canyonWidth: 2.5, beltLat: 5, cap: [0.44, 0.33, 0.27], capLat: 62 },
			},
		},
	};
})();
