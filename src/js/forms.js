/* The contact forms: they send without leaving the page, and a message that doesn't go is never lost.
   Without this file the browser sends them by itself. */
const EMAIL = 'contact@shiverbugstudios.com';
const PATIENCE = 20000; // how long to wait for an answer, in milliseconds

const one = (q, at = document) => at.querySelector(q);

export function start(forms) {
  forms.forEach(prepare);
}

function prepare(form) {
  const said = one('[data-said]', form);
  const button = one('[type=submit]', form);
  let busy = false;
  chooseReason(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    said.textContent = 'Sending';
    const wait = new AbortController();
    const late = setTimeout(() => wait.abort(), PATIENCE);
    let box; // the first one that was turned down, if any

    try {
      await send(form, wait.signal);
      form.classList.add('sent');
      said.textContent = "Sent. It's in our inbox, and we'll reply to the email address you gave.";
    } catch (wrong) {
      const no = turnedDown(form, wrong.told);
      box = no.find((x) => x.box)?.box;
      said.replaceChildren(...whatNow(wait.signal.aborted, no.map((x) => x.words)));
    }

    clearTimeout(late);
    busy = false;
    button.removeAttribute('aria-disabled');
    said.tabIndex = -1;
    if (box) box.reportValidity();
    else said.focus();
  });
}

/* /contact?about=publishing opens with that reason already chosen. */
function chooseReason(form) {
  const reasons = one('select[name=about]', form);
  const asked = new URLSearchParams(location.search).get('about')?.toLowerCase();
  if (!reasons || !asked) return;
  for (const reason of reasons.options) {
    if (reason.text.toLowerCase().startsWith(asked)) reason.selected = true;
  }
}

async function send(form, signal) {
  const answer = await fetch(form.action, {
    method: 'POST',
    body: new FormData(form),
    headers: { Accept: 'application/json' },
    signal,
  });
  if (answer.ok) return;
  const { errors } = await answer.json().catch(() => ({}));
  throw Object.assign(new Error(answer.status), { told: errors });
}

/* Formspree says which box it turned down and why. The box stays marked until someone changes it. */
function turnedDown(form, told) {
  if (!Array.isArray(told)) return [];
  return told.filter((x) => x.message).map((x) => {
    const box = x.field && form.elements[x.field];
    if (!box?.labels) return { words: `${x.message}.` };
    const label = box.labels[0]?.firstChild.textContent.trim();
    const words = `${label ? `${label}: ` : ''}${x.message}.`;
    box.setAttribute('aria-invalid', 'true');
    box.setCustomValidity(words);
    box.addEventListener('input', () => {
      box.removeAttribute('aria-invalid');
      box.setCustomValidity('');
    }, { once: true });
    return { words, box };
  });
}

/* What went wrong, that nothing is lost, and another way to reach us. */
function whatNow(noAnswer, reasons) {
  const link = document.createElement('a');
  link.href = `mailto:${EMAIL}`;
  link.textContent = EMAIL;
  const what = noAnswer ? "We didn't hear back, so that may not have sent." : "That didn't send.";
  const why = reasons.length ? `${reasons.join(' ')} ` : '';
  const then = reasons.length ? 'change that and ' : '';
  return [`${what} ${why}What you wrote is still here, so ${then}try again, or email us at `, link, '.'];
}
