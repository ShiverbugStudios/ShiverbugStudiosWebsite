/* The two of them at the foot of every page: a picture, asleep, until the visitor gets there. */
import { live } from './live.js';

export function start(foot, { still }) {
  const picture = foot.querySelector('.foot-pair');
  const box = document.createElement('div');
  box.className = 'foot-live';
  box.innerHTML = '<i data-line></i><canvas aria-hidden="true"></canvas>';
  picture.before(box);

  const pair = live(box, {
    still,
    async make(canvas) {
      const { openStage } = await import('./stage.js');
      return openStage(canvas, {
        foot: true,
        at: () => picture.getBoundingClientRect().left - box.getBoundingClientRect().left,
        onstate: (now) => { foot.dataset.now = now; }
      });
    },
    show: (on) => foot.classList.toggle('live', on)
  });

  const spot = (x, y) => {
    const r = box.getBoundingClientRect();
    return [x - r.left, y - r.top];
  };
  const middle = (el) => {
    const r = el.getBoundingClientRect();
    return spot(r.left + r.width / 2, r.top + r.height / 2);
  };
  foot.addEventListener('pointermove', (e) => {
    const acts = pair.stage?.acts;
    if (!acts || e.pointerType !== 'mouse') return;
    acts.point(...spot(e.clientX, e.clientY));
    foot.style.cursor = acts.over && !e.target.closest('a,button,input,label') ? 'pointer' : '';
  }, { passive: true });
  foot.addEventListener('click', (e) => {
    if (!e.target.closest('a,button,input,label')) pair.stage?.acts.press(...spot(e.clientX, e.clientY));
  });
  foot.addEventListener('focusin', (e) => pair.stage?.acts.notice(...middle(e.target)));
  /* They follow what is typed, and they are delighted when it is sent. */
  foot.addEventListener('input', (e) => pair.stage?.acts.notice(...middle(e.target), true));
  foot.addEventListener('submit', () => pair.stage?.acts.start('dance'));

  pair.want();
}
