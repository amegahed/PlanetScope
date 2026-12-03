// About dialog: the brand logo in the header opens it (its link to the home page stays as a fallback without scripts).
// A native <dialog>: focus stays inside while it's open. It closes with its close button, Escape, or a click on the
// backdrop outside the box.
// It animates in and out (styles.css, .about-dialog): opening is pure CSS, but a dialog vanishes the moment close() is
// called, so each way of closing goes through closeAnimated(), which plays the closing animation first.
(function () {
	const dialog = document.getElementById('about');
	const brand = document.querySelector('.site-header .brand');
	if (!dialog || !brand || typeof dialog.showModal !== 'function') return;
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

	brand.addEventListener('click', e => {
		e.preventDefault();
		dialog.classList.remove('closing');
		dialog.showModal();
		dialog.focus();    // the box itself, not its close button (which would show highlighted on phones)
	});

	// Play the closing animation, then close. Closes at once with reduced motion, and has a fallback in case the
	// animation's end never arrives (e.g. the tab was hidden).
	function closeAnimated() {
		if (!dialog.open || dialog.classList.contains('closing')) return;
		if (reduced.matches) { dialog.close(); return; }
		dialog.classList.add('closing');
		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			dialog.classList.remove('closing');
			dialog.close();
		};
		dialog.addEventListener('animationend', e => { if (e.target === dialog) finish(); }, { once: true });
		setTimeout(finish, 400);
	}

	// Escape
	dialog.addEventListener('cancel', e => { e.preventDefault(); closeAnimated(); });

	// The close button (it submits the dialog's form)
	dialog.addEventListener('submit', e => { e.preventDefault(); closeAnimated(); });

	// The backdrop counts as the dialog element itself, outside its content box
	dialog.addEventListener('click', e => {
		if (e.target !== dialog) return;
		const r = dialog.getBoundingClientRect();
		if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeAnimated();
	});
})();
