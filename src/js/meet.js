/* The first screen, live: brings the real pair in over their pictures, and tells acts.js what the visitor does. */
import { live } from './live.js';

export function start(scene, { still, thrifty }) {
  let words;
  const met = () => scene.classList.contains('met');
  /* While the live pair is on show the pictures are hidden, so the canvas takes over their words. */
  const describe = (canvas) => canvas.setAttribute('aria-label', [...scene.querySelectorAll(met() ? '.meet-pair' : '.meet-koopa,.meet-kiko')].map((i) => i.alt).join(' '));

  const pair = live(scene, {
    still,
    async make(canvas) {
      const [{ openStage }, { Words }] = await Promise.all([import('./stage.js'), import('./words.js')]);
      const stage = await openStage(canvas, {
        onstate(now) {
          scene.dataset.now = now;
          if (now !== 'together') return;
          scene.classList.add('met');
          describe(canvas);
        }
      });
      words = new Words(scene);
      if (met()) stage.together();
      return stage;
    },
    show(on, canvas) {
      scene.classList.toggle('live', on);
      if (on) {
        canvas.setAttribute('role', 'img');
        canvas.removeAttribute('aria-hidden');
        describe(canvas);
      } else {
        scene.classList.add('met');
        canvas.removeAttribute('role');
        canvas.setAttribute('aria-hidden', 'true');
        words?.rest();
      }
    },
    frame: (dt, stage) => words.step(dt, stage)
  });

  /* What the visitor does, as places in the scene. */
  const spot = (x, y) => {
    const r = scene.getBoundingClientRect();
    return [x - r.left, y - r.top];
  };
  addEventListener('pointermove', (e) => {
    const acts = pair.stage?.acts;
    if (!acts) return;
    const open = e.target === scene || e.target.localName === 'canvas';
    if (e.pointerType === 'mouse') acts.point(...spot(e.clientX, e.clientY), open);
    scene.style.cursor = open && acts.over ? 'pointer' : '';
  }, { passive: true });
  /* A finger is seen as soon as it lands. What it asks for waits until it lifts, in case it was a scroll. */
  scene.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') pair.stage?.acts.point(...spot(e.clientX, e.clientY), false);
  }, { passive: true });
  /* Press the sea or the sky and one of them comes. Dragging a finger down the page still scrolls it. */
  scene.addEventListener('click', (e) => {
    if (!e.target.closest('a') && !String(getSelection())) pair.stage?.acts.press(...spot(e.clientX, e.clientY));
  });
  let last;
  const notice = (e) => {
    const link = e.target.closest?.('a,button');
    if (link === last) return;
    last = link;
    if (!link || e.pointerType === 'touch') return;
    const r = link.getBoundingClientRect();
    pair.stage?.acts.notice(...spot(r.left + r.width / 2, r.top + r.height / 2), link.pathname === '/out-of-water');
  };
  document.addEventListener('pointerover', notice);
  document.addEventListener('focusin', notice);
  let at = scrollY;
  addEventListener('scroll', () => {
    pair.stage?.acts.scroll(scrollY - at);
    at = scrollY;
  }, { passive: true });

  if (still() || thrifty) scene.classList.add('met');
  if (!thrifty) pair.want();
}
