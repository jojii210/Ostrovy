/* Драконячі острови: сховище файлів на телефоні.
   Телеграм часто не зберігає великі файли сам, тому гра качалася заново щоразу.
   Тут кожен файл лежить у сховищі, а перед показом питаємо сайт лише «чи змінився?» (менше 1 КБ).
   Немає мережі — гра відкривається зі сховища. Сейви тут не зберігаються і не чіпаються. */
const BOX = 'ostrovy-1', TYPES = /(\/|\.(html|json|ogg|mp3))$/, live = new Map();
self.addEventListener('install', e => {
  /* новіші Chrome паралельно качають сторінку «про запас»; просимо цього не робити */
  try { if (e.addRoutes) e.waitUntil(e.addRoutes({ condition: { urlPattern: new URLPattern({}) }, source: 'fetch-event' }).catch(() => {})); } catch (x) {}
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('ostrovy-') && n !== BOX).map(n => caches.delete(n)))).then(() => self.clients.claim())));

const tag = r => (r.headers.get('etag') || '').replace(/^W\//, '').replace(/-gzip/, '') || r.headers.get('last-modified') || '';
const wait = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n('час'), ms))]);

/* повний файл із мережі: одна копія одразу йде в гру, друга — у сховище */
async function load(key) {
  const r = await fetch(key, { cache: 'no-cache', credentials: 'same-origin' });
  if (r.status === 200 && r.type === 'basic') {
    const c = r.clone(), job = caches.open(BOX).then(b => b.put(key, c)).catch(() => {});
    live.set(key, job); job.then(() => live.delete(key));
    return { r, job };
  }
  return { r, job: null };
}
/* шматок файлу для перемотування музики */
async function part(req, res) {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m) return res;
  const b = await res.blob(), n = b.size, a = +m[1], z = Math.min(n - 1, m[2] ? +m[2] : n - 1);
  if (a >= n) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + n } });
  return new Response(b.slice(a, z + 1), { status: 206, headers: { 'Content-Type': res.headers.get('content-type') || '', 'Content-Range': `bytes ${a}-${z}/${n}`, 'Content-Length': String(z - a + 1), 'Accept-Ranges': 'bytes' } });
}
async function serve(e, key) {
  const box = await caches.open(BOX), q = e.request;
  if (live.has(key)) await live.get(key);
  const old = await box.match(key);
  if (old) {
    let same = true;
    /* музику під час гри не перепитуємо на кожен шматок */
    if (!q.headers.get('range') || /bytes=0-/.test(q.headers.get('range')))
      try { const h = await wait(fetch(key, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' }), 3500); if (h.ok && tag(h)) same = tag(h) === tag(old); } catch (x) {}
    if (same) return part(q, old);
    try { const n = await load(key); if (n.job) { e.waitUntil(n.job); return n.r; } } catch (x) {}
    return part(q, old);
  }
  const n = await load(key); if (n.job) e.waitUntil(n.job);
  /* музику віддаємо з цілого файлу: плеєр не приймає суміш «усе» й «шматок». Доки качається, грає вбудоване піаніно */
  if (n.job && q.headers.get('range')) return part(q, n.r);
  return n.r;
}
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin || !TYPES.test(u.pathname) || !u.href.startsWith(self.registration.scope)) return;
  const key = u.origin + u.pathname.replace(/index\.html$/, '');
  e.respondWith(serve(e, key).catch(() => fetch(q)));
});
