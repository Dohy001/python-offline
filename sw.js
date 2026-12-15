// Đổi số v1 thành v2, v3... mỗi khi bạn sửa file để điện thoại cập nhật
const SHELL_CACHE = 'shell-v1';
const CDN_CACHE = 'pyodide-cdn-v1'; // phải trùng với index.html
const SHELL = ['./', './index.html', './worker.js', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== SHELL_CACHE && k !== CDN_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first cho CDN Pyodide; ép mode cors để không lưu phản hồi "opaque" (tốn dung lượng)
async function cdnFirst(url) {
  const cache = await caches.open(CDN_CACHE);
  const hit = await cache.match(url);
  if (hit) return hit;
  const res = await fetch(url, { mode: 'cors' });
  if (res.ok) await cache.put(url, res.clone());
  return res;
}

async function shellFirst(req) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try { return await fetch(req); }
  catch (err) {
    if (req.mode === 'navigate') return caches.match('./index.html');
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/pyodide/')) {
    e.respondWith(cdnFirst(req.url));
  } else if (url.origin === self.location.origin) {
    e.respondWith(shellFirst(req));
  }
});
