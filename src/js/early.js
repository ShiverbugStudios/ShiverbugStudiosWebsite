// Runs before anything is drawn: says scripts work, and whether movement is off.
(function (root) {
  root.classList.add('js');
  let kept = null;
  try { kept = localStorage.getItem('still'); } catch (e) { /* private window */ }
  if (kept === '1' || (kept === null && matchMedia('(prefers-reduced-motion: reduce)').matches)) root.classList.add('still');
  // If the main script never arrives, or the browser can't read it, the page goes back to the way it is without scripts.
  const plain = () => { if (root.dataset.ready === undefined) root.classList.remove('js'); };
  addEventListener('error', (e) => { if (e.target.localName === 'script') plain(); }, true);
  addEventListener('load', plain);
  // A press on the first screen's button before the script is there isn't lost. 0 means it came from a keyboard.
  addEventListener('click', (e) => { if (e.target.className === 'meet-do') root.dataset.asked = e.detail; });
  // Movement off means the sweep between pages too.
  addEventListener('pagereveal', (e) => { if (e.viewTransition && root.classList.contains('still')) e.viewTransition.skipTransition(); });
})(document.documentElement);
