<p align="center" style="text-align:center">
	<img src="images/logos/logo.svg" width="200">
</p>

# PlanetScope

PlanetScope is a simulation of planetary positions, a digital ["orrery"](https://en.wikipedia.org/wiki/Orrery).   It was created for illustrative purposes, so by default the planetary sizes and distances are exaggerated and not to scale, but they can also be shown to scale.  


![Screen Shot](images/screen-shots/initial-view.png)
*Initial View*

![Screen Shot](images/screen-shots/closeup-view.png)
*Close Up View*

![Screen Shot](images/screen-shots/info-view.png)
*Planet Information View*

<div align="center">
	<img src="images/screen-shots/mobile-view.png" width="33%">
	<p><em>Mobile View</em></p>
	<br />
</div>

PlanetScope was inspired by a book that I remember from my childhood that contained a similar illustration of the solar system viewed from overhead.  I remember the sunlight glinting off the particles in the asteroid belt and the warmth of the light from the sun and I wanted to duplicate that experience in modern interactive form.

## Features

PlanetScope was intended to show the current planetary positions and also to be pleasing to look at.   

### Animation

- View the current planetary positions, or click the date to jump to any date
- Play, pause and change the speed of the animation

### Viewing

- Planets have an illustrative, stylized appearance, and Earth shows its real continents
- The largest moons are depicted, in their real positions: our moon, the Galilean moons, Saturn's seven largest (Titan, Rhea, Iapetus, Dione, Tethys, Enceladus and Mimas), the five large moons of Uranus, Triton (which orbits Neptune backwards) and Pluto's Charon
- A lens flare makes the Sun look dazzlingly bright, dimming as it passes behind a planet
- Saturn's rings block light by their real optical depths, looking more solid when seen at a slant
- The real night sky in the background: the stars visible to the naked eye in their true positions and colors, with diffraction spikes on the brightest
- Click a body to center on it, and again for an information card: a photo of it, its size, distance from the Sun and from Earth, year, day, temperature and moons
- Zoom in and out
- Rotate the view
- Center the view on the Sun or any planet (or click it)
- Adjust the field of view, from a flat view with no perspective up to a 90° wide angle

### Display

- Show or hide the planet labels, background stars, moons, comets and orbits
- Show the constellations, with their lines and names
- Turn shading off to draw the Sun, planets and moons as flat, outlined discs

### Scaling

- Show the orbits to scale (true relative distances)
- Show the planets' rotations to scale: real day lengths, with the right side facing the Sun for the date and time (day and night over Earth's real continents)
- Show the planets to scale (true relative sizes), with an adjustable size exaggeration

### Interface

- Light and dark themes, and a full screen mode
- A reset button that returns the view and display options to their starting settings (leaving the date and speed alone)
- Controls slide up from the bottom of the screen when needed and tuck away when not
- Works on phones and tablets, and can be added to the home screen as an app
- An About box (click the logo) with tips on using the app and credits

## Running the Tests

The smoke tests load the app in headless Chrome and check that the essentials still work: it loads and keeps animating, the planets, seasons and Moon match real events, and the controls, date stepping, keyboard, information cards, shared links and offline mode behave. They need [Node.js](https://nodejs.org/) 22 or later and Google Chrome (or Chromium), and nothing else to install:

```
npm test
```

If Chrome isn't found, set `CHROME_PATH` to its executable.

## Live Demo

You can view the simulation at [https://planetscope.org](https://planetscope.org).

## License

Distributed under the <a href="https://en.wikipedia.org/wiki/MIT_License">MIT License</a> which allows unrestricted use of the software. See [LICENSE](LICENSE) for more information.

The photos on the information cards (src/images/photos) are public domain, from NASA missions, via Wikimedia Commons. Each card credits its photo and links to its source, and they are listed in `photos` in src/scripts/data.js.

## Contact

mailto:admin@sharedigm.com
