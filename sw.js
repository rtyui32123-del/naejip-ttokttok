// 두껍아 새집다오 서비스 워커: 항상 최신을 먼저 받고, 인터넷이 끊기면 마지막으로 본 화면과 공고를 보여 줍니다.
const CACHE = 'naejip-v6';
const SHELL = ['./', 'index.html', 'data/listings.json', 'data/upcoming.json', 'data/results.json', 'manifest.webmanifest', 'icons/icon-192.png', 'privacy.html', 'about.html'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.pathname.endsWith('listings.json') ? u.origin + u.pathname : e.request;
  const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); } return r; });
  // 저장해 두지 않은 공고 안내 주소(data/g/이름.html)는 첫 화면의 그 공고로 보냅니다. 하위 폴더 주소에 첫 화면을 그대로 주면 공고 파일을 찾지 못합니다.
  const home = new URL('./', self.registration.scope), page = u.pathname.match(/\/data\/g\/([\w-]+)\.html$/);
  const away = () => (u.pathname === home.pathname || u.pathname === home.pathname + 'index.html' ? caches.match('index.html') : Response.redirect(home.href + (page ? '#g-' + page[1] : ''), 302));
  const saved = () => caches.match(key).then((r) => r || (e.request.mode === 'navigate' ? away() : undefined));
  // 연결은 됐는데 응답이 없을 때: 3초 기다린 뒤 저장본이 있으면 그것을 먼저 보여 줍니다.
  const slow = new Promise((ok) => setTimeout(() => saved().then((r) => { if (r) ok(r); }), 3000));
  e.respondWith(Promise.race([net.catch(() => saved().then((r) => r || Response.error())), slow]));
});
