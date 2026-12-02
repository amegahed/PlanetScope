// PlanetScope: Information cards for the Sun, planets and moons.
// One of the scripts in scripts/orrery, loaded in order by index.html; they share their top-level names.

// ----- Information card -----
// Shown when a body without a url (data.js) is clicked: its name, type, facts from SOLAR_DATA.info and the planet data,
// and the current distance from Earth, which follows the simulated date (it's refreshed every frame, but the page only
// changes when the shown value does).
const INFO = SOLAR_DATA.info || {};
const infoEl = document.getElementById('info'), infoFacts = document.getElementById('infoFacts');
let infoBody = null, infoDistEl = null;
const AU_KM = 149597871;
const fmt = (n, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const sig3 = n => { const d = Math.max(0, 2 - Math.floor(Math.log10(Math.abs(n)))); return fmt(n, Math.min(d, 2)); };

// Where a body really is (AU, heliocentric, on its elliptical orbit): the Sun at the center, planets at their true distance.
// (Uses a copy of the planet's elements, so the drawing's p.el is left alone.)
function realPos(b, days) {
	if (b === SUN) return [0, 0, 0];
	const saved = b.el, E = anomalyAt(b, days), pos = orbitPos(b, E, b.el.a);
	b.el = saved;
	return pos;
}
const EARTH = PLANETS.find(p => p.name === 'Earth');
// A moon's real position: its planet's, plus its real distance (orbit.a) in the direction it really is (moonAt)
function moonRealPos(m) {
	const P = moonAt(m).P, p = m.parent, dx = P[0] - p.x, dy = P[1] - p.y, dz = P[2] - p.z, len = Math.hypot(dx, dy, dz) || 1;
	const base = realPos(p, state.days), s = m.orbit.a / AU_KM / len;
	return [base[0] + dx * s, base[1] + dy * s, base[2] + dz * s];
}
function distanceFromEarth(b) {
	const a = b.parent ? moonRealPos(b) : realPos(b, state.days), e = realPos(EARTH, state.days);
	const au = Math.hypot(a[0] - e[0], a[1] - e[1], a[2] - e[2]);
	if (au < 0.01) return `${fmt(Math.round(au * AU_KM / 100) * 100)} km`;    // the Moon: in km
	return `${sig3(au)} AU (${sig3(au * AU_KM / 1e6)} million km)`;
}

function showInfo(b) {
	const i = INFO[b.name] || {};
	infoBody = b;
	document.getElementById('infoName').textContent = b.label || b.name;
	document.getElementById('infoName').style.color = b.glow || '';
	document.getElementById('infoType').textContent = i.type || '';
	document.getElementById('infoAbout').textContent = i.about || '';
	showPhoto(b);
	const rows = [], moon = !!b.parent, planetName = moon ? (b.parent.label || b.parent.name) : '';
	if (b.km) rows.push(['Diameter', `${fmt(2 * b.km)} km`]);
	if (moon) {
		const P = b.orbit.P;
		rows.push([`From ${planetName}`, `${fmt(Math.round(b.orbit.a / 100) * 100)} km`]);
		rows.push(['Orbit', P < 2 ? `${fmt(P * 24, 1)} hours` : `${fmt(P, P < 10 ? 2 : 1)} days${b.orbit.i > 90 ? ', backwards' : ''}`]);
		if (b.parent !== EARTH) rows.push(['From Earth now', '']);    // (the Moon's is the row above)
		rows.push(['Day', `Same as its orbit: it always shows ${planetName} the same face`]);
	} else {
		if (b.a) rows.push(['From the Sun', `${sig3(b.a)} AU (${sig3(b.a * AU_KM / 1e6)} million km)`]);
		if (b !== EARTH) rows.push(['From Earth now', '']);
		if (b.P) rows.push(['Year', b.P < 1000 ? `${fmt(b.P)} days` : `${fmt(b.P / 365.25, 1)} years`]);
	}
	if (!moon && i.day) rows.push(['Day', i.day]);
	if (i.temperature) rows.push(['Temperature', i.temperature]);
	if (i.moons != null) rows.push(['Moons', fmt(i.moons)]);
	infoFacts.replaceChildren(...rows.flatMap(([k, v]) => {
		const dt = document.createElement('dt'), dd = document.createElement('dd');
		dt.textContent = k; dd.textContent = v;
		return [dt, dd];
	}));
	const distRow = [...infoFacts.querySelectorAll('dt')].find(dt => dt.textContent === 'From Earth now');
	infoDistEl = distRow ? distRow.nextElementSibling : null;
	updateInfo();
	infoEl.classList.remove('closing'); clearTimeout(infoCloseTimer);    // reopened while closing: stay open
	infoEl.hidden = false;    // showing it starts its opening animation (styles.css)
}
// A photo of the body (SOLAR_DATA.photos): images/photos/<name>.jpg, with what took it, and its credit linking to the source.
// Hidden for a body without one.
const PHOTOS = SOLAR_DATA.photos || {};
const photoEl = document.getElementById('infoPhoto'), photoImg = document.getElementById('infoPhotoImg');
function showPhoto(b) {
	const ph = PHOTOS[b.name];
	if (!photoEl) return;
	photoEl.hidden = !ph;
	if (!ph) { photoImg.removeAttribute('src'); return; }
	photoImg.src = `images/photos/${b.name.toLowerCase()}.jpg`;
	photoImg.alt = `Photo of ${b.label || b.name}: ${ph.caption}`;
	document.getElementById('infoPhotoCaption').textContent = ph.caption;
	const credit = document.getElementById('infoPhotoCredit');
	credit.textContent = ph.credit; credit.href = ph.source || '';
}
// Closing plays the same fade-and-shrink as the About dialog, then hides the card (at once with reduced motion; a timer
// makes sure it hides even if the animation's end never arrives)
let infoCloseTimer = 0;
function hideInfo() {
	infoBody = null; infoDistEl = null;
	if (infoEl.hidden || infoEl.classList.contains('closing')) return;
	if (reduced) { infoEl.hidden = true; return; }
	const finish = () => { clearTimeout(infoCloseTimer); if (!infoEl.classList.contains('closing')) return; infoEl.classList.remove('closing'); infoEl.hidden = true; };
	infoEl.classList.add('closing');
	infoEl.addEventListener('animationend', e => { if (e.target === infoEl) finish(); }, { once: true });
	infoCloseTimer = setTimeout(finish, 400);
}
function updateInfo() {
	if (!infoDistEl) return;
	const text = distanceFromEarth(infoBody);
	if (infoDistEl.textContent !== text) infoDistEl.textContent = text;
}
document.getElementById('infoClose').addEventListener('click', hideInfo);
