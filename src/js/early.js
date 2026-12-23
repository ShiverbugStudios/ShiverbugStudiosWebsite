// Runs before anything is drawn: says scripts work, and whether movement is off.
(function (root) {
  root.classList.add('js');
  const choose = () => {
    let kept = null;
    try { kept = localStorage.getItem('still'); } catch (e) { /* private window */ }
    root.classList.toggle('still', kept === '1' || (kept === null && matchMedia('(prefers-reduced-motion: reduce)').matches));
  };
  choose();
  // A page that opens on the live pair fetches its scripts and models now, all at once, instead of each after the one before.
  // Nobody who has movement off, or who asked to save data, pays for them.
  const ahead = () => {
    if (!root.dataset.scene || root.classList.contains('still') || navigator.connection?.saveData) return;
    for (const href of root.dataset.scene.split(' ')) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));
    // The models are really fetched, and rig.js takes them from here. A preload link would do it in Chrome and Edge only most of
    // the time: on a slow connection, asking for a file that a preload is still bringing can fail.
    window.early = {};
    for (const at of [root.dataset.rigs, root.dataset.sheet]) (early[at] = fetch(at, { priority: 'low' })).catch(() => {});
  };
  // A page made ready out of sight asks again when it is seen: movement may have been paused on the page before.
  if (document.prerendering) document.addEventListener('prerenderingchange', () => { choose(); ahead(); }, { once: true });
  else ahead();
  // If the main script never arrives, or the browser can't read it, the page goes back to the way it is without scripts.
  const plain = () => { if (root.dataset.ready === undefined) root.classList.remove('js'); };
  addEventListener('error', (e) => { if (e.target.localName === 'script') plain(); }, true);
  addEventListener('load', plain);
  // Movement off means the sweep between pages too.
  addEventListener('pagereveal', (e) => { if (e.viewTransition && root.classList.contains('still')) e.viewTransition.skipTransition(); });
})(document.documentElement);
