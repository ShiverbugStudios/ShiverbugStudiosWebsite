/* The first screen, live. The pictures are already there; this brings the real pair in over them. */

const LABEL = { meet: 'Bring them together', leap: 'Make them leap', dive: 'Make them dive', dance: 'Make them dance' };
const HEARD = {
  together: 'They met. Kiko is riding on Koopa\'s back.',
  leap: 'They leap out of the water and glide down.',
  dive: 'Koopa dives. Kiko takes off to wait for him.',
  dance: 'They dance.',
  asleep: 'They fall asleep.'
};
const KEYS = {
  ArrowLeft: ['kiko', 'x', -1],
  ArrowRight: ['kiko', 'x', 1],
  ArrowUp: ['kiko', 'y', -1],
  ArrowDown: ['kiko', 'y', 1],
  a: ['koopa', 'x', -1],
  d: ['koopa', 'x', 1],
  w: ['koopa', 'y', -1],
  s: ['koopa', 'y', 1]
};

export async function start(scene, { still, thrifty }) {
  let canvas = scene.querySelector('canvas');
  const button = scene.querySelector('.meet-do');
  const heard = scene.querySelector('[data-heard]');
  const keysNote = scene.querySelector('.meet-keys');
  let stage;
  let seen = true;
  let running = false;
  let frame = 0;
  let before = 0;
  let loading;
  let touched = false;
  let playing = false;

  /* The label waits for the meeting to finish before it offers anything new. */
  const say = () => {
    if (stage?.mode !== 'meet') button.textContent = LABEL[stage ? stage.next : scene.classList.contains('met') ? 'leap' : 'meet'];
  };
  const onstate = (state) => {
    scene.classList.toggle('busy', state === 'meet');
    if (state !== 'meet') scene.classList.add('met');
    if (HEARD[state] && touched) heard.textContent = HEARD[state];
    say();
    describe();
  };
  /* While the live pair is on show the pictures are hidden, so the canvas takes over their words. */
  const describe = () => canvas.setAttribute('aria-label', [...scene.querySelectorAll(scene.classList.contains('met') ? '.meet-pair' : '.meet-koopa,.meet-kiko')].map((i) => i.alt).join(' '));
  const show = (on) => {
    scene.classList.toggle('live', on);
    if (on) {
      canvas.setAttribute('role', 'img');
      canvas.removeAttribute('aria-hidden');
      describe();
    } else {
      canvas.removeAttribute('role');
      canvas.setAttribute('aria-hidden', 'true');
    }
  };

  /* The 3D is fetched here and not before, so nobody who has movement off pays for it. */
  const load = () => {
    if (settling) renew();
    loading ??= import('./stage.js').then((m) => m.openStage(canvas, scene.dataset.rigs, scene.dataset.sheet, { onstate })).then((s) => {
      stage = s;
      if (scene.classList.contains('met')) stage.together();
      stage.frame(0.001);
      show(true);
      run();
      setTimeout(() => {
        if (stage?.mode === 'apart' && !still() && seen) stage.meet();
      }, 3200);
    });
    return loading;
  };

  /* If it can't keep up, fewer dots are drawn. When that is no help, as on a phone that saves power by showing half the frames, it goes back to sharp for good. */
  let took = 0;
  let frames = 0;
  let was = 0;
  let settled = false;
  const pace = (gap) => {
    if (settled) return;
    took += Math.min(gap, 100);
    frames += 1;
    if (frames < 30) return;
    const each = took / frames;
    took = 0;
    frames = 0;
    if (was && each > was * 0.85) {
      stage.sharpness(1);
      settled = true;
    } else if (each > 26 && stage.scale > 0.55) {
      was = each;
      stage.sharpness(stage.scale * 0.8);
    } else was = 0;
  };

  const tick = (now) => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    /* Asleep, half the frames will do. */
    if (stage.sleeping && now - before < 30) return;
    const dt = Math.min(0.05, before ? (now - before) / 1000 : 0.016);
    if (before && !stage.sleeping) pace(now - before);
    before = now;
    stage.frame(dt);
  };
  const run = () => {
    const should = Boolean(stage && seen && !still() && !document.hidden);
    if (should === running) return;
    /* A frame asked for before the page was hidden still comes afterwards, so it is called off. Otherwise there would be two. */
    running = should;
    cancelAnimationFrame(frame);
    before = 0;
    if (running) frame = requestAnimationFrame(tick);
  };

  new IntersectionObserver((l) => {
    seen = l[l.length - 1].isIntersecting;
    run();
  }).observe(scene);
  document.addEventListener('visibilitychange', run);
  addEventListener('hush', () => {
    if (lost) return;
    if (still()) {
      scene.classList.add('met');
      show(false);
      stop();
      run();
    } else if (stage) {
      if (stage.mode === 'apart') stage.together();
      show(true);
      run();
    } else load().catch(fail);
  });
  /* If the graphics card lets go, the pictures come back and stay. */
  let lost = false;
  const gone = () => {
    lost = true;
    fail();
  };
  canvas.addEventListener('webglcontextlost', gone);

  /* A new window size, or a phone turned round: the pictures stand in, and once it has settled the scene starts again on a
     canvas of its own. Safari's engine can stop showing a canvas that changes size. */
  let wide = innerWidth;
  let settling = 0;
  const renew = () => {
    clearTimeout(settling);
    settling = 0;
    const old = canvas;
    canvas = old.cloneNode();
    old.removeEventListener('webglcontextlost', gone);
    old.replaceWith(canvas);
    old.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); // gives its memory back now, not later
    canvas.addEventListener('webglcontextlost', gone);
  };
  new ResizeObserver(() => {
    const same = innerWidth === wide && matchMedia('(pointer: coarse)').matches; // a phone's address bar, coming or going
    wide = innerWidth;
    if (same || lost || (!stage && !settling)) return;
    if (stage) {
      letGo();
      show(false);
      scene.classList.remove('busy');
      stage = null;
      loading = null;
      run();
    }
    clearTimeout(settling);
    settling = setTimeout(() => (still() ? renew() : load().catch(fail)), 250);
  }).observe(scene);

  /* One button does it all, so nobody needs to know the keys. */
  const press = async (byKey) => {
    touched = true;
    if (!stage) {
      await load().catch(fail);
      if (!stage) return;
    }
    stage.act();
    if (byKey) play();
  };
  button.addEventListener('click', (e) => press(e.detail === 0));

  /* Press the sea or the sky and one of them comes. Dragging a finger down the page still scrolls it. */
  const spot = (e) => {
    const r = scene.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  scene.addEventListener('click', (e) => {
    if (!stage || still() || e.target.closest('a,button')) return;
    if (String(getSelection())) return;
    touched = true;
    stage.send(...spot(e));
  });
  scene.addEventListener('pointermove', (e) => {
    if (stage && e.pointerType === 'mouse') stage.point(...spot(e));
  }, { passive: true });

  /* Two players on one keyboard, once someone has chosen to play. */
  const play = () => {
    if (playing || !keysNote) return;
    playing = true;
    keysNote.hidden = false;
    heard.textContent = keysNote.textContent;
  };
  const letGo = () => {
    for (const [who, axis] of Object.values(KEYS))
      if (stage) stage.keys[who][axis] = 0;
  };
  const stop = () => {
    if (!playing) return;
    playing = false;
    keysNote.hidden = true;
    letGo();
  };
  const act = (e, on) => {
    if (!stage || still()) return;
    if (e.metaKey || e.ctrlKey || e.altKey) {
      letGo();
      return;
    } /* a shortcut, and the key that was held may never be heard of again */
    const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (e.key === 'Escape') {
      stop();
      return;
    }
    if (!k || !playing) return;
    e.preventDefault();
    const [who, axis, v] = k;
    const now = stage.keys[who][axis];
    if (on) stage.key(who, axis, v);
    else if (now === v) stage.key(who, axis, 0);
    if (on && !e.repeat && who === 'koopa' && axis === 'y' && v < 0) stage.jump();
  };
  button.addEventListener('keydown', (e) => act(e, true));
  button.addEventListener('keyup', (e) => act(e, false));
  button.addEventListener('blur', stop);

  function fail() {
    stop();
    stage = null;
    run();
    scene.classList.add('met');
    show(false);
    button.hidden = true;
  }

  const { asked } = document.documentElement.dataset;
  if (still() || (thrifty && asked === undefined)) scene.classList.add('met');
  say();
  if (still()) return;
  if (asked !== undefined) {
    press(asked === '0');
    return;
  }
  if (thrifty) return;
  /* After the page itself: the words and pictures come first. */
  if (document.readyState === 'complete') load().catch(fail);
  else addEventListener('load', () => load().catch(fail), { once: true });
}
