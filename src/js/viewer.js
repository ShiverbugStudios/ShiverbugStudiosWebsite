/* Work, seen large. Every piece of one kind stands in a row: swipe, step with the arrow keys, or zoom in and look round.
   Without this file, pressing a piece opens its picture on its own. */
const one = (q, at = document) => at.querySelector(q);
const all = (q, at = document) => [...at.querySelectorAll(q)];

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const STRIDE = 160; // how far an arrow key moves a picture that is zoomed in, in pixels

const icon = (size, shape) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${shape}</svg>`;
const LENS = '<circle cx="10" cy="10" r="7"/><path d="M15.2 15.2 22 22M6.6 10h6.8"/><path class="viewer-plus" d="M10 6.6v6.8"/>';
const INSIDE = `
<ul class="viewer-track" tabindex="0" aria-label="Pieces of work"></ul>
<button class="viewer-back" type="button" aria-label="Previous">${icon(28, '<path d="M17 3 6 12l11 9z" fill="currentColor"/>')}</button>
<button class="viewer-on" type="button" aria-label="Next">${icon(28, '<path d="M7 3l11 9-11 9z" fill="currentColor"/>')}</button>
<button class="viewer-near" type="button">${icon(26, `<g fill="none" stroke="currentColor" stroke-width="3">${LENS}</g>`)}</button>
<button class="viewer-shut" type="button" aria-label="Close">${icon(24, '<path d="M4 4l16 16M20 4 4 20" stroke="currentColor" stroke-width="3.4"/>')}</button>
<p class="say" aria-live="polite"></p>`;

/* pieces: the links on the page that open here. still: whether movement is switched off. */
export function start(pieces, { still }) {
  const box = document.createElement('dialog');
  box.className = 'viewer';
  box.setAttribute('aria-label', 'Work, seen large');
  box.innerHTML = INSIDE;
  document.body.append(box);

  const track = one('.viewer-track', box);
  const heard = one('.say', box);
  const lens = one('.viewer-near', box);
  let at = 0; // the piece that is showing
  let from; // the link that opened it, which gets the focus back

  const frame = () => one('.viewer-look', track.children[at]);
  const isNear = () => box.classList.contains('near');
  const glide = () => (still() ? 'instant' : 'smooth');

  /* ---------- opening and closing ---------- */
  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-view]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const row = pieces.filter((piece) => piece.dataset.view === link.dataset.view);
    const i = row.indexOf(link);
    from = link;
    sayNear(false);
    track.replaceChildren(...row.map(slide));
    box.setAttribute('aria-label', row.length > 1 ? 'Work, seen large' : link.dataset.title);
    box.showModal();
    dispatchEvent(new CustomEvent('cover')); // the films on the page rest while this covers them
    track.scrollTo({ left: i * track.clientWidth, behavior: 'instant' });
    at = i;
    show(i);
    (row.length > 1 ? track : one('video', track) || track).focus(); // a film on its own takes the keys
  });
  one('.viewer-shut', box).addEventListener('click', () => box.close());
  box.addEventListener('close', () => {
    all('video', track).forEach((video) => video.pause());
    track.replaceChildren();
    dispatchEvent(new CustomEvent('cover'));
    from?.focus();
  });

  /* ---------- one piece at a time, for eyes and for screen readers ---------- */
  function show(i) {
    if (isNear()) zoom(false);
    const slides = [...track.children];
    const before = slides[at];
    const current = slides[i];
    at = i;
    slides.forEach((s, k) => { s.inert = k !== i; });

    hide('.viewer-back', i <= 0);
    hide('.viewer-on', i >= slides.length - 1);
    hide('.viewer-near', !one('img', current));

    const title = one('b', current).textContent;
    const maker = one('.viewer-words', current).lastChild.textContent.trim().replace(/\.$/, '');
    heard.textContent = `${title}. ${maker}.${slides.length > 1 ? ` ${i + 1} of ${slides.length}.` : ''}`;

    /* A film stops when it is left, and goes on when they come back, unless they had stopped it themselves. */
    const left = before !== current && one('video', before);
    if (left) {
      left.dataset.stopped = left.paused ? 1 : '';
      left.pause();
    }
    const now = one('video', current);
    if (now?.paused && (!now.loop || !still()) && !now.dataset.stopped) now.play().catch(() => {}); // one that runs once was asked for by name
  }

  /* A button that goes away while it has the focus hands it to the row. */
  function hide(name, away) {
    const button = one(name, box);
    if (away && button === document.activeElement) track.focus();
    button.hidden = away;
  }

  /* Counted from the piece it is on its way to, so quick presses all count. */
  function step(by) {
    const to = Math.min(track.children.length - 1, Math.max(0, at + by));
    if (to !== at) show(to);
    track.scrollTo({ left: to * track.clientWidth, behavior: glide() });
  }
  one('.viewer-back', box).addEventListener('click', () => step(-1));
  one('.viewer-on', box).addEventListener('click', () => step(1));

  /* A swipe counts once it comes to rest. */
  let rest;
  track.addEventListener('scroll', () => {
    clearTimeout(rest);
    rest = setTimeout(() => {
      const i = Math.round(track.scrollLeft / track.clientWidth);
      if (i !== at && track.children[i]) show(i);
    }, 90);
  }, { passive: true });

  /* The arrow keys go from piece to piece, or round a picture that is zoomed in. */
  box.addEventListener('keydown', (e) => {
    const way = ARROWS[e.key];
    if (!way || e.target.localName === 'video') return; // a film has arrow keys of its own
    if (isNear()) {
      e.preventDefault();
      frame().scrollBy({ left: way[0] * STRIDE, top: way[1] * STRIDE, behavior: glide() });
    } else if (way[0]) {
      e.preventDefault();
      step(way[0]);
    }
  });

  /* ---------- closer to: two to three times the size, or the picture's own ---------- */
  function sayNear(on) {
    box.classList.toggle('near', on);
    lens.setAttribute('aria-label', on ? 'Zoom out' : 'Zoom in');
  }

  function zoom(on, x, y) {
    const img = one('img', frame());
    if (on && !img?.naturalWidth) return;
    const was = img?.getBoundingClientRect();
    sayNear(on);
    if (!img) return;
    const times = Math.min(3, Math.max(2, img.naturalWidth / was.width));
    img.style.width = on ? `${Math.round(was.width * times)}px` : '';
    if (on) keepUnder(img, was, x ?? was.x + was.width / 2, y ?? was.y + was.height / 2);
    if (!still()) growFrom(img, was);
  }
  lens.addEventListener('click', () => zoom(!isNear()));

  /* The place that was pressed stays under the finger. */
  function keepUnder(img, was, x, y) {
    const look = frame().getBoundingClientRect();
    const is = img.getBoundingClientRect();
    const left = ((x - was.x) / was.width) * is.width - (x - look.x);
    const top = ((y - was.y) / was.height) * is.height - (y - look.y);
    frame().scrollTo({ left, top, behavior: 'instant' });
  }

  function growFrom(img, was) {
    const now = img.getBoundingClientRect();
    const small = `translate(${was.x - now.x}px,${was.y - now.y}px) scale(${was.width / now.width})`;
    img.animate(
      [{ transformOrigin: '0 0', transform: small }, { transformOrigin: '0 0', transform: 'none' }],
      { duration: 240, easing: 'cubic-bezier(.3,0,.1,1)' },
    );
  }

  /* A press zooms in or out. A mouse drags the picture about; a finger does it by scrolling. */
  let hold = null;
  let pressed = 0;
  track.addEventListener('pointerdown', (e) => {
    hold = null;
    if (!e.target.closest('img') || e.button) return;
    hold = {
      x: e.clientX,
      y: e.clientY,
      left: frame().scrollLeft,
      top: frame().scrollTop,
      mouse: e.pointerType === 'mouse',
      moved: false,
    };
  });
  track.addEventListener('pointermove', (e) => {
    if (!hold?.mouse || !e.buttons || !isNear()) return;
    const x = e.clientX - hold.x;
    const y = e.clientY - hold.y;
    if (!hold.moved && Math.hypot(x, y) < 5) return;
    hold.moved = true;
    frame().scrollTo({ left: hold.left - x, top: hold.top - y, behavior: 'instant' });
  });
  track.addEventListener('dragstart', (e) => e.preventDefault());
  track.addEventListener('click', (e) => {
    if (!isNear() && e.target.matches('li,.viewer-look')) {
      box.close(); // the dark beside a picture
      return;
    }
    const tooSoon = e.timeStamp - pressed < 400;
    if (!e.target.closest('img') || hold?.moved || tooSoon) return;
    pressed = e.timeStamp;
    zoom(!isNear(), e.clientX, e.clientY);
  });
}

/* ---------- what stands in the row ---------- */
function slide(link) {
  const { clip, alt = '', plain, title, by } = link.dataset;
  const look = document.createElement('div');
  look.className = 'viewer-look';
  look.append(clip ? film(link.dataset, alt) : picture(link.href, alt, plain));

  const name = document.createElement('b');
  name.textContent = title;
  const words = document.createElement('p');
  words.className = 'viewer-words';
  words.append(name, ` ${by}`);

  const li = document.createElement('li');
  li.append(look, words);
  return li;
}

/* A long film runs once, has a still to stand there while it loads, and comes in three sizes: small for phones, light for
   browsers that know AV1, and the plain one. */
function film({ clip, light, small, still }, alt) {
  const video = document.createElement('video');
  const tiny = small && matchMedia('(max-width: 45em)').matches;
  const src = tiny ? small : light && video.canPlayType('video/mp4; codecs="av01.0.09M.10"') ? light : clip;
  Object.assign(video, { src, controls: true, muted: true, loop: !still, playsInline: true, preload: 'metadata' });
  video.setAttribute('aria-label', alt);
  if (still) { // Safari takes a poster away as soon as it is told to play
    video.style.background = `url("${still}") center / contain no-repeat`;
    video.addEventListener('playing', () => { video.style.background = ''; }, { once: true });
  }
  video.onerror = () => {
    video.onerror = null;
    video.src = clip;
    video.play().catch(() => {});
  };
  return video;
}

/* A browser that can't read the small modern file gets the plain one. */
function picture(src, alt, plain) {
  const img = new Image();
  img.loading = 'lazy';
  img.alt = alt;
  img.onerror = () => {
    img.onerror = null;
    img.src = plain;
  };
  img.src = src;
  return img;
}
