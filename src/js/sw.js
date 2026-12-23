/* Keeps the files a visitor already has, so that a second visit, or a second page, fetches next to nothing. GitHub Pages only
   lets a browser keep anything for ten minutes, and gives every file a new date whenever the site changes.

   Every file is asked for with a mark made from what is in it (?v=...), so a copy with the same mark can never be out of date.
   The few very large ones, such as the minute of play, are marked ?big=... instead and never come through here.
   Pages have no mark, so they always come from the network, and the last copy only stands in when there is no connection.
   To take all of this away again, publish a sw.js that only unregisters itself and deletes these two caches. */
const FILES = 'files';
const PAGES = 'pages';
const MOST = 400; // files kept, after which the oldest go

addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(Promise.all([
  clients.claim(),
  registration.navigationPreload?.enable(),
  caches.keys().then((all) => Promise.all(all.filter((name) => name !== FILES && name !== PAGES).map((name) => caches.delete(name)))).catch(() => {}),
])));

/* What is kept here for an address. If the browser's store is broken or full, that is the same as nothing. */
const kept = (at) => caches.match(at).catch(() => {});

/* The page says what it had to fetch before this was running. */
addEventListener('message', (e) => e.waitUntil(Promise.allSettled((e.data?.had ?? []).map(async (at) => {
  if (new URL(at).origin === location.origin && !await kept(at)) await keep(at, await fetch(at));
}))));

addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') e.respondWith(page(e));
  else if (url.searchParams.has('v')) e.respondWith(file(e, url));
});

/* Only a file that is what its mark says it is gets kept. Just after the site changes, a new page can be given an old file. */
async function keep(at, response) {
  if (response.status !== 200) return;
  const body = await response.arrayBuffer();
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  const mark = [...sum.subarray(0, 4)].map((n) => n.toString(16).padStart(2, '0')).join('');
  const url = new URL(at);
  if (mark !== url.searchParams.get('v')) return;
  const files = await caches.open(FILES);
  await files.delete(url.origin + url.pathname, { ignoreSearch: true });
  const { headers } = response;
  const full = await files.put(at, new Response(body, { headers: { 'content-type': headers.get('content-type'), 'content-length': body.byteLength } })).then(() => 0, () => 40);
  const all = await files.keys();
  for (const old of all.slice(0, Math.max(full, all.length - MOST))) await files.delete(old); // no room left on the device makes some as well
}

async function file(e, url) {
  const { request } = e;
  const range = request.headers.get('range');
  const had = await kept(url.href);
  if (had) return range ? piece(had, range) : had;
  /* Film is asked for in pieces. The first request for all of it is answered with all of it, and a copy is kept; any other
     goes straight to the network, as it would without this. */
  if (range && range !== 'bytes=0-') return fetch(request);
  const response = await fetch(range ? url.href : request);
  if (response.status !== 200) return response;
  const size = response.headers.get('content-length');
  if (range && (!size || response.headers.get('content-encoding'))) {
    response.body?.cancel(); // or the next request would wait behind this one
    return fetch(request);
  }
  e.waitUntil(keep(url.href, response.clone()).catch(() => {}));
  return range ? part(response.body, response, 0, size - 1, size) : response;
}

async function piece(had, range) {
  const all = await had.blob();
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? [];
  const start = from ? +from : Math.max(0, all.size - to);
  const end = from && to ? Math.min(+to, all.size - 1) : all.size - 1;
  if (from === undefined || !(start <= end)) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${all.size}` } });
  return part(all.slice(start, end + 1), had, start, end, all.size);
}

const part = (body, { headers }, start, end, size) => new Response(body, {
  status: 206,
  headers: { 'content-type': headers.get('content-type'), 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' }
});

async function page(e) {
  const { request } = e;
  const { origin, pathname } = new URL(request.url);
  const at = origin + pathname;
  try {
    let response = await e.preloadResponse;
    if (!response || response.type === 'error') response = await fetch(request); // Firefox says it like this when there's no connection
    if (response.status === 200 && !response.redirected && response.headers.get('content-type')?.startsWith('text/html')) {
      const copy = response.clone(); // before anybody reads it, or it can't be copied
      e.waitUntil(caches.open(PAGES).then((pages) => pages.put(at, copy)).catch(() => {}));
    }
    return response;
  } catch (wrong) {
    const had = await kept(at);
    if (had) return had;
    throw wrong;
  }
}
