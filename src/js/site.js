/* What every page shares: the header, the phone menu, the pause button and film. At the end it fetches what only some
   pages need: the first screen (meet.js), work seen large (viewer.js) and the forms (forms.js). */
const root = document.documentElement;
const one = (q, at = document) => at.querySelector(q);
const all = (q, at = document) => [...at.querySelectorAll(q)];
const phone = matchMedia('(max-width: 45em)');
const loaded = new Promise((go) => {
  if (document.readyState === 'complete') go();
  else addEventListener('load', go, { once: true });
});
/* A browser may open a page out of sight, when someone looks about to press a link to it. Nothing costly happens until it is seen. */
const shown = new Promise((go) => {
  if (document.prerendering) document.addEventListener('prerenderingchange', go, { once: true });
  else go();
});
const thrifty = navigator.connection?.saveData;
root.dataset.ready = '';

/* ---------- the header comes back when you scroll up ---------- */
const head = one('[data-top]');
let last = scrollY;
addEventListener('scroll', () => {
  const y = scrollY;
  const far = y > innerHeight * 0.9;
  if (far) {
    if (Math.abs(y - last) < 6) return;
    head.classList.add('held');
    head.classList.toggle('back', y < last);
  } else if (y < 90 || !head.classList.contains('back')) {
    head.classList.remove('held', 'back');
  }
  last = y;
}, { passive: true });
head.addEventListener('focusin', () => { if (head.classList.contains('held')) head.classList.add('back'); });

/* ---------- the phone menu ---------- */
const menu = one('.menu');
const opener = one('.top-menu');
opener.setAttribute('role', 'button'); opener.setAttribute('aria-haspopup', 'dialog');
/* An old browser without pop-ups follows the link instead, to the same list at the foot of the page. */
const openMenu = (e) => { if (!menu.showModal) return; e.preventDefault(); menu.showModal(); };
opener.addEventListener('click', openMenu);
opener.addEventListener('keydown', (e) => { if (e.key === ' ') openMenu(e); });
one('.menu-shut').addEventListener('click', () => menu.close());
/* A phone turned on its side, or a window pulled wide, can have room for the pages in the header after all. */
addEventListener('resize', () => { if (menu.open && !opener.offsetWidth) menu.close(); });
/* Going back brings a page as it was left, so nothing is left open over it. */
addEventListener('pagehide', () => all('dialog[open]').forEach((d) => d.close()));

/* ---------- one button stops everything that moves, and is remembered ---------- */
const hush = one('.hush');
const still = () => root.classList.contains('still');
function sayHush() {
  const words = still() ? 'Play movement' : 'Pause movement';
  hush.setAttribute('aria-label', words);
  hush.title = words;
}
sayHush();
const quiet = (on) => {
  root.classList.toggle('still', on);
  sayHush();
  dispatchEvent(new CustomEvent('hush'));
};
hush.addEventListener('click', () => {
  const on = !still();
  try { localStorage.setItem('still', on ? '1' : '0'); } catch { /* private window */ }
  quiet(on);
});
/* A page that the Back button brings back, or that is open in another tab, follows what was chosen since. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const recall = () => {
  let kept;
  try { kept = localStorage.getItem('still'); } catch { return; }
  const on = kept === null ? calm.matches : kept === '1';
  if (on !== still()) quiet(on);
};
addEventListener('pageshow', (e) => { if (e.persisted) recall(); });
addEventListener('storage', (e) => { if (e.key === 'still') recall(); });
calm.addEventListener('change', recall);
if (document.prerendering) shown.then(() => quiet(still())); // early.js has just looked again at what was chosen

/* ---------- film: fetched when it comes on screen, played only while it is ---------- */
function reel(box, src, onready) {
  let video; let seen = false;
  const update = () => {
    const play = seen && !still() && !document.hidden && !one('.viewer[open]');
    if (play && !video) {
      video = document.createElement('video');
      Object.assign(video, { muted: true, loop: true, playsInline: true, disablePictureInPicture: true, tabIndex: -1, preload: 'auto', src });
      video.setAttribute('aria-hidden', 'true');
      video.addEventListener('playing', () => { if (!still()) box.classList.add('on'); });
      onready(video);
    }
    if (!video) return;
    if (play) {
      video.play().catch(() => {});
      box.classList.toggle('on', video.readyState > 2);
    } else {
      video.pause();
      if (still()) box.classList.remove('on');
    }
  };
  // The two that fill the width under a first screen are the heaviest, so they wait until they have really been reached.
  new IntersectionObserver((list) => {
    seen = list[list.length - 1].isIntersecting;
    update();
  }, { threshold: box.matches('.twin, .halves .film') ? 0.14 : 0 }).observe(box);
  addEventListener('hush', update);
  addEventListener('cover', update); // something opened over the page, or shut again
  document.addEventListener('visibilitychange', update);
}
/* AV1 is half the size, but only worth it where the computer has a chip for it. The largest film decides for them all. */
const LARGEST = { contentType: 'video/mp4; codecs="av01.0.12M.10"', width: 1920, height: 2160, bitrate: 5e6, framerate: 60 };
async function canAv1() {
  try {
    const can = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: LARGEST });
    return can.supported && can.smooth && can.powerEfficient;
  } catch {
    return false;
  }
}
async function films() {
  const boxes = all('[data-film],[data-twin]');
  if (!boxes.length || thrifty) return;
  await loaded; // a still stands in, so film never holds up the pictures
  const av1 = !phone.matches && await canAv1();
  for (const box of boxes) {
    const { small, av1: light, film, twin } = box.dataset;
    const src = phone.matches ? small : av1 ? light : film || twin;
    reel(box, src, (video) => (twin ? project(box, video) : box.append(video)));
  }
}
films();

/* The two views are stacked in one file, so they can never drift apart. Each is drawn on its own canvas. */
function project(box, video) {
  const screens = all('canvas', box).map((c) => ({ c, g: c.getContext('2d', { alpha: false }) }));
  const fit = () => {
    const k = Math.min(1920 / box.clientWidth, Math.min(2, devicePixelRatio || 1));
    for (const { c } of screens) {
      c.width = Math.round(box.clientWidth * k);
      c.height = Math.round(box.clientHeight * k);
    }
  };
  const slides = box.classList.contains('twin-slide');
  const draw = () => {
    const w = video.videoWidth;
    const h = video.videoHeight / 2;
    if (!w) return;
    const cut = cutOf(box);
    const lean = Math.abs(LEAN) * box.clientHeight / 2 / box.clientWidth;
    screens.forEach(({ c, g }, i) => {
      const k = Math.max(c.width / w, c.height / h);
      /* Only the part on its own side of the line, and a little over. The two slide as the line moves (.twin-slide in the styles). */
      const slid = slides ? (i ? cut : cut - 1) / 2 : 0;
      const from = Math.max(0, Math.floor(((i ? cut - lean : 0) - slid) * c.width) - 4);
      const to = Math.min(c.width, Math.ceil(((i ? 1 : cut + lean) - slid) * c.width) + 4);
      if (to > from) g.drawImage(video, (from - (c.width - w * k) / 2) / k, i * h, (to - from) / k, h, from, (c.height - h * k) / 2, to - from, h * k);
    });
  };
  box.addEventListener('cut', draw);
  /* A browser that can't say when a new frame is showing is asked at every refresh, but only while the film plays. */
  let due = 0;
  const next = video.requestVideoFrameCallback
    ? () => video.requestVideoFrameCallback(tick)
    : () => {
      cancelAnimationFrame(due);
      if (!video.paused) due = requestAnimationFrame(tick);
    };
  function tick() { draw(); next(); }
  if (!video.requestVideoFrameCallback) video.addEventListener('play', next);
  new ResizeObserver(() => { fit(); draw(); }).observe(box);
  fit(); next();
}

/* The line between two views: drag it, press it, or use the arrow keys. */
const LEAN = parseFloat(getComputedStyle(root).getPropertyValue('--slope')); // how far the line drifts sideways for each pixel down
const cutOf = (box) => parseFloat(box.style.getPropertyValue('--cut') || 0.5); // where it is, from 0 to 1
for (const box of all('.twin')) {
  const grip = one('.twin-grip', box);
  const { a, b } = box.dataset;
  const now = () => cutOf(box);
  const set = (to) => {
    const cut = Math.min(0.88, Math.max(0.12, to));
    const n = Math.round(cut * 100);
    box.style.setProperty('--cut', cut.toFixed(4));
    box.dispatchEvent(new Event('cut'));
    grip.setAttribute('aria-valuenow', n);
    grip.setAttribute('aria-valuetext', n === 50 ? 'Half and half' : `Mostly ${n > 50 ? a : b}`);
  };
  /* Where across the film the pointer is, as if it were level with the middle of the leaning line. */
  const under = (e) => {
    const r = box.getBoundingClientRect();
    return (e.clientX - r.left - (e.clientY - r.top - r.height / 2) * LEAN) / r.width;
  };

  let hold = null;
  box.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const off = e.target.closest('.twin-grip') ? under(e) - now() : 0;
    hold = { id: e.pointerId, x: e.clientX, off, moved: false };
  });
  box.addEventListener('pointermove', (e) => {
    if (!hold || e.pointerId !== hold.id) return;
    if (!e.buttons) { end(e); return; } // let go of somewhere else
    if (!hold.moved) {
      if (Math.abs(e.clientX - hold.x) < 4) return;
      hold.moved = true;
      box.setPointerCapture(e.pointerId);
      box.classList.add('held');
    }
    set(under(e) - hold.off);
  });
  /* A press that never became a drag brings the line to that place. */
  const end = (e) => {
    if (hold && !hold.moved && e.type === 'pointerup' && !e.target.closest('.twin-grip')) set(under(e));
    hold = null;
    box.classList.remove('held');
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);

  grip.addEventListener('keydown', (e) => {
    const steps = { ArrowLeft: -0.04, ArrowDown: -0.04, ArrowRight: 0.04, ArrowUp: 0.04, PageDown: -0.2, PageUp: 0.2 };
    const ends = { Home: 0.12, End: 0.88 };
    const to = ends[e.key] ?? now() + steps[e.key];
    if (Number.isNaN(to)) return;
    e.preventDefault();
    set(to);
  });
}

/* ---------- what only some pages have. Each page still works if one of these never arrives ---------- */
const pieces = all('[data-view]');
if (pieces.length && 'HTMLDialogElement' in window) {
  import('./viewer.js').then((m) => m.start(pieces, { still })).catch(() => {});
}
const forms = all('[data-write]');
if (forms.length) import('./forms.js').then((m) => m.start(forms)).catch(() => {});
const scene = one('.meet');
if (scene) shown.then(() => import('./meet.js')).then((m) => m.start(scene, { still, thrifty })).catch(() => scene.classList.add('met'));
/* The pair at the foot of the page come to life when someone is about to reach them. */
const foot = one('.foot');
if (!thrifty) {
  const soon = new IntersectionObserver((list) => {
    if (!list.some((l) => l.isIntersecting)) return;
    soon.disconnect();
    Promise.all([loaded, shown]).then(() => import('./foot.js')).then((m) => m.start(foot, { still })).catch(() => {});
  }, { rootMargin: '0px 0px 60% 0px' });
  soon.observe(foot);
}

/* ---------- a visit is counted, with no cookie and nothing about the visitor kept ---------- */
if (location.hostname === 'shiverbugstudios.com' && !navigator.webdriver) {
  const visit = new URLSearchParams({
    p: location.pathname,
    t: document.title,
    r: document.referrer,
    s: `${screen.width},${screen.height},${devicePixelRatio || 1}`,
    rnd: Math.random().toString(36).slice(2, 7),
  });
  Promise.all([loaded, shown]).then(() => setTimeout(() => navigator.sendBeacon?.(`https://oliverneal04.goatcounter.com/count?${visit}`), 500));
}

/* ---------- the next page, and the next visit ---------- */
/* sw.js keeps what has been fetched. Not on localhost, where another site may be next to use the same address. */
if (navigator.serviceWorker && location.hostname !== 'localhost') {
  Promise.all([loaded, shown]).then(async () => {
    const first = !navigator.serviceWorker.controller;
    await navigator.serviceWorker.register('/sw.js');
    if (!first) return;
    const { active } = await navigator.serviceWorker.ready;
    /* Once the scene has had time to arrive as well. Film is left out: it was only fetched in pieces. */
    setTimeout(() => active.postMessage({ had: performance.getEntriesByType('resource').map((r) => r.name).filter((name) => /\?v=/.test(name) && !/\.mp4/.test(name)) }), 4000);
  }).catch(() => {});
}
/* Chrome and Edge get the next page ready by themselves, from the rules in each page. Elsewhere it is fetched as soon as someone
   points at a link to it or puts a finger on it. */
if (!thrifty && !HTMLScriptElement.supports?.('speculationrules')) {
  const had = new Set([location.pathname]);
  const ahead = (e) => {
    const link = e.target.closest?.('a[href]');
    if (!link || link.origin !== location.origin || link.pathname.startsWith('/assets/') || had.has(link.pathname)) return;
    had.add(link.pathname);
    fetch(link.pathname, { priority: 'low' }).catch(() => {});
  };
  document.addEventListener('pointerover', ahead, { passive: true });
  document.addEventListener('focusin', ahead);
}
