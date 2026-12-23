/* Keeps a live pair going in place of their picture: only while they can be seen and movement is on, as sharp as the computer
   can manage, and set up afresh when the window changes size. If anything goes wrong the picture comes back.

   box      what the canvas fills
   still    whether movement is off
   make     given the canvas, brings a stage (src/js/stage.js)
   show     called with true when the live pair is on show and false when it isn't, and the canvas
   frame    called after each frame with the seconds it took and the stage */

const AWAY = 2000; // milliseconds out of sight before they greet someone who comes back

export function live(box, { still, make, show, frame = () => {} }) {
  let canvas = box.querySelector('canvas');
  let stage;
  let seen = false;
  let wanted = false;
  let running = false;
  let lost = false;
  let due = 0;
  let before = 0;
  let left = 0;
  let loading;

  /* The 3D is fetched here and not before, so nobody who has movement off pays for it. */
  const load = () => {
    if (settling) renew();
    loading ??= make(canvas).then((made) => {
      if (lost) return; // the graphics card let go while the pair were still on their way
      stage = made;
      stage.frame(0.001);
      if (still()) return;
      show(true, canvas);
      run();
    }).catch(fail);
  };
  const fail = () => {
    lost = true;
    stage = null;
    run();
    show(false, canvas);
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
    due = requestAnimationFrame(tick);
    /* Asleep, half the frames will do. */
    if (stage.sleeping && now - before < 30) return;
    const dt = Math.min(0.05, before ? (now - before) / 1000 : 0.016);
    if (before && !stage.sleeping) pace(now - before);
    before = now;
    stage.frame(dt);
    frame(dt, stage);
  };
  const run = () => {
    const should = Boolean(stage && seen && !still() && !document.hidden);
    if (should === running) return;
    /* A frame asked for before the page was hidden still comes afterwards, so it is called off. Otherwise there would be two. */
    running = should;
    cancelAnimationFrame(due);
    before = 0;
    if (!running) {
      left = performance.now();
      return;
    }
    due = requestAnimationFrame(tick);
    if (left && performance.now() - left > AWAY) stage.acts.back();
  };

  new IntersectionObserver((l) => {
    seen = l[l.length - 1].isIntersecting;
    run();
  }, { threshold: 0.1 }).observe(box);
  document.addEventListener('visibilitychange', run);
  addEventListener('hush', () => {
    if (lost) return;
    if (still()) {
      show(false, canvas);
      run();
    } else if (stage) {
      if (stage.mode !== 'live') stage.together();
      show(true, canvas);
      run();
    } else if (wanted) load();
  });
  /* If the graphics card lets go, the picture comes back and stays. */
  canvas.addEventListener('webglcontextlost', fail);

  /* A new window size, or a phone turned round: the picture stands in, and once it has settled the scene starts again on a
     canvas of its own. Safari's engine can stop showing a canvas that changes size. */
  let wide = innerWidth;
  let settling = 0;
  const renew = () => {
    clearTimeout(settling);
    settling = 0;
    const old = canvas;
    canvas = old.cloneNode();
    old.removeEventListener('webglcontextlost', fail);
    old.replaceWith(canvas);
    old.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); // gives its memory back now, not later
    canvas.addEventListener('webglcontextlost', fail);
  };
  new ResizeObserver(() => {
    const same = innerWidth === wide && matchMedia('(pointer: coarse)').matches; // a phone's address bar, coming or going
    wide = innerWidth;
    if (same || lost || (!stage && !settling)) return;
    if (stage) {
      stage = null;
      loading = null;
      run();
      show(false, canvas);
    }
    clearTimeout(settling);
    settling = setTimeout(() => (still() ? renew() : load()), 250);
  }).observe(box);

  return {
    /* Asks for the pair. While movement is off they come once it's on again. */
    want() {
      wanted = true;
      if (!still() && !lost) load();
    },
    /* The stage, while it is running and has something to answer. */
    get stage() {
      return running ? stage : null;
    }
  };
}
