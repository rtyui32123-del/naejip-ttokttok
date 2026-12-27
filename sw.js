// 두껍아 새집다오 서비스 워커: 항상 최신을 먼저 받고, 인터넷이 끊기면 마지막으로 본 화면과 공고를 보여 줍니다.
const CACHE = 'naejip-v5';
const SHELL = ['./', 'index.html', 'data/listings.json', 'manifest.webmanifest', 'icons/icon-192.png', 'privacy.html', 'about.html'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.pathname.endsWith('listings.json') ? u.origin + u.pathname : e.request;
  const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); } return r; });
  const saved = () => caches.match(key).then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined));
  // 연결은 됐는데 응답이 없을 때: 3초 기다린 뒤 저장본이 있으면 그것을 먼저 보여 줍니다.
  const slow = new Promise((ok) => setTimeout(() => saved().then((r) => { if (r) ok(r); }), 3000));
  e.respondWith(Promise.race([net.catch(() => saved().then((r) => r || Response.error())), slow]));
});
