/*
 * 밀리로그 서비스 워커: 오프라인에서도 앱을 열 수 있게 해요.
 * - 페이지 이동: 네트워크 먼저, 실패하거나 4초 넘게 응답이 없으면 캐시한 페이지(없으면 홈)를 보여줘요.
 *   앱 안 이동(RSC 요청)이 오프라인에서 실패하면 Next가 브라우저 이동으로 바꾸므로 여기서 받아요.
 * - /_next/static, 아이콘: 파일 이름에 해시가 있어서 캐시 먼저 써요.
 * - /api, 다른 도메인(Supabase), GET 아닌 요청은 건드리지 않아요.
 * 데이터는 localStorage에 있으니 화면 껍데기만 캐시하면 돼요.
 */
const VERSION = "v8";
/** 해시가 붙은 정적 파일은 배포할 때마다 새로 쌓여요. 오래된 것부터 지워 이 개수만 남겨요. */
const MAX_ASSETS = 300;
const PAGES = `mililog-pages-${VERSION}`;
const ASSETS = `mililog-assets-${VERSION}`;
/** 응답 없는 망에서 캐시한 화면으로 넘어가기까지 기다리는 시간 */
const NAVIGATE_TIMEOUT_MS = 4000;
const SHELL_FILES = new Set(["/manifest.webmanifest", "/icon.svg", "/apple-icon.png"]);
const PRECACHE = ["/", "/calendar", "/calendar/import", "/leave", "/merit", "/duty", "/exams", "/settings", "/manifest.webmanifest", "/icon.svg", "/apple-icon.png", "/icons/icon-192.png"];

// 첫 방문은 아직 워커가 제어하지 않으므로 HTML과 함께 각 화면의 JS·CSS도 받아 둬요.
async function precache() {
  const pages = await caches.open(PAGES);
  const assets = await caches.open(ASSETS);
  const paths = new Set();
  await Promise.allSettled(PRECACHE.map(async (url) => {
    const response = await fetch(url, { cache: "reload" });
    if (!cacheable(response)) return;
    if (response.headers.get("content-type")?.includes("text/html")) {
      const html = await response.clone().text();
      for (const [, path] of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css|woff2)(?:\?[^"]*)?)"/g)) {
        paths.add(path);
      }
    }
    await pages.put(url, response);
  }));
  await Promise.allSettled([...paths].map((path) => assets.add(path)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => /^mililog-(pages|assets)-/.test(k) && k !== PAGES && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  if (req.mode === "navigate") {
    event.respondWith(navigate(req, url));
    return;
  }

  // 홈 화면 아이콘·매니페스트: 네트워크 먼저, 오프라인이면 캐시.
  if (SHELL_FILES.has(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (cacheable(res)) {
            const copy = res.clone();
            caches.open(PAGES).then((cache) => cache.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname, { ignoreSearch: true })) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches
                .open(ASSETS)
                .then((cache) => cache.put(req, copy))
                .then(() => trimCache(ASSETS, MAX_ASSETS));
            }
            return res;
          }),
      ),
    );
  }
});

/** 리디렉트된 응답은 페이지 이동에 다시 쓰면 브라우저가 거절해요. */
function cacheable(res) {
  return res.ok && res.type === "basic" && !res.redirected;
}

/**
 * 페이지 이동: 네트워크 먼저. 연결은 됐는데 응답이 없는 망이면 NAVIGATE_TIMEOUT_MS 뒤 캐시한 화면을 먼저 보여 주고,
 * 늦게 온 응답은 캐시만 갱신해요. 캐시가 없으면 네트워크를 끝까지 기다려요.
 */
async function navigate(req, url) {
  const network = fetch(req, { cache: "no-store" }).then((res) => {
    if (cacheable(res)) {
      const copy = res.clone();
      caches.open(PAGES).then((cache) => cache.put(url.pathname, copy));
    }
    return res;
  });
  const cached = () => caches.match(url.pathname).then((hit) => hit || caches.match("/"));
  let timer;
  const slow = new Promise((resolve) => {
    timer = setTimeout(() => cached().then((hit) => hit && resolve(hit)), NAVIGATE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([network, slow]);
  } catch {
    return (await cached()) || Response.error();
  } finally {
    clearTimeout(timer);
  }
}

/** 캐시가 max개를 넘으면 먼저 넣은 것부터 지워요(cache.keys()는 넣은 순서예요). */
async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}
