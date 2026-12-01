// About dialog: the brand logo in the header opens it (its link to the home page stays as a fallback without scripts).
// A native <dialog>: Escape and the close button close it, and focus stays inside while it's open. A click on the dimmed
// backdrop outside the box also closes it.
(function () {
	const dialog = document.getElementById('about');
	const brand = document.querySelector('.site-header .brand');
	if (!dialog || !brand || typeof dialog.showModal !== 'function') return;

	brand.addEventListener('click', e => {
		e.preventDefault();
		dialog.showModal();
	});

	// The backdrop counts as the dialog element itself, outside its content box
	dialog.addEventListener('click', e => {
		if (e.target !== dialog) return;
		const r = dialog.getBoundingClientRect();
		if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
	});
})();
