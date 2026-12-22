import { live } from './live.js?v=e94d73df';
export function start(scene, { still, thrifty }) {
let words;
const met = () => scene.classList.contains('met');
const describe = (canvas) => canvas.setAttribute('aria-label', [...scene.querySelectorAll(met() ? '.meet-pair' : '.meet-koopa,.meet-kiko')].map((i) => i.alt).join(' '));
const pair = live(scene, {
still,
async make(canvas) {
const [{ openStage }, { Words }] = await Promise.all([import('./stage.js?v=71d1a743'), import('./words.js?v=6288e9a3')]);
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
const spot = (x, y) => {
const r = scene.getBoundingClientRect();
return [x - r.left, y - r.top];
};
addEventListener('pointermove', (e) => {
if (e.pointerType === 'mouse') pair.stage?.acts.point(...spot(e.clientX, e.clientY), e.target === scene || e.target.localName === 'canvas');
}, { passive: true });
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
