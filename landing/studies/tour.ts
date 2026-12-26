// Chromium may otherwise prefetch the large app screenshot several screens
// before the reader scrolls. Keep space reserved for every picture.
const reveal = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting) continue;
    const image = target as HTMLImageElement;
    image.src = image.dataset.src!;
    reveal.unobserve(image);
  }
}, {rootMargin:'220px'});
document.querySelectorAll<HTMLImageElement>('img[data-src]').forEach(img => reveal.observe(img));
