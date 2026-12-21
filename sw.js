/* Rafiq Al-Din service worker — offline-first shell, cached Quran API, cached audio. */

const VERSION = "rafiq-v44";
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const AUDIO = "rafiq-audio-v1";

const SHELL_URLS = [
  "/",
  "/quran",
  "/prayer-times",
  "/azkar",
  "/tasbeeh",
  "/routine",
  "/settings",
  "/qada",
  "/hifz",
  "/zakat",
  "/sounds/adhan.mp3",
  "/manifest.json",
  "/data/daily.json",
  "/favicon.ico",
  "/icons/icon-192.png",
  "/icons/icon-384.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/favicon-32.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const htmlTexts = [];
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: "reload" }));
            if (!res.ok) return;
            const text = await res.clone().text();
            await cache.put(url, res.clone());
            if (res.headers.get("content-type")?.includes("text/html")) htmlTexts.push(text);
          } catch {
            /* a route may fail while the server builds; ignore */
          }
        }),
      );
      /* صفحات المسارات بتشير لملفات JS بتتحمّل عند الطلب. من غير ما نحفظها
         هنا، فتح أي صفحة أول مرة وأنت أوفلاين بيطلع شاشة فاضية — لأن الكود
         نفسه مش على الجهاز. بنقرا المراجع من الـHTML وبنحفظها مع الهيكل. */
      const chunkUrls = new Set();
      for (const text of htmlTexts) {
        for (const m of text.matchAll(/(?:src|href)="(\/_next\/[^"]+)"/g)) chunkUrls.add(m[1]);
      }
      await Promise.all(
        [...chunkUrls].map(async (url) => {
          try {
            if (await cache.match(url)) return;
            await cache.add(new Request(url, { cache: "reload" }));
          } catch {
            /* ملف واحد ناقص مايوقفش التنصيب */
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("rafiq-v") && !k.startsWith(VERSION)).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

/* أي ملف صوت بنعرفه، على أي مضيف. قبل كده كان بيتعرّف على مضيف واحد بس،
   ولما غيّرناه بقى الصوت مايعديش من هنا خالص والتطبيق بيقول "محفوظ" وهو
   مش قادر يشغّله أوفلاين. */
const isAudio = (url) =>
  /\.mp3(\?|$)/i.test(url) ||
  /(cdn\.islamic\.network|everyayah\.com)/.test(url);
const isQuranApi = (url) => /api\.alquran\.cloud/.test(url);
const isPrayerApi = (url) => /api\.aladhan\.com/.test(url);
const isPrivate = (url) => /\/api\/(admin|auth|vip)/.test(url);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (isPrivate(url.pathname)) return;

  if (isAudio(req.url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(AUDIO);
        const hit = await cache.match(req.url);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          /* مشغّل الصوت بيطلب جزء من الملف (206)، والـCache API بيرفض يخزّن
             ردود 206. فبعد ما الصوت يشتغل، بنجيب الملف كامل في الخلفية عشان
             يبقى محفوظ فعلاً — وإلا "سمعته مرة" مش معناه "هيشتغل أوفلاين". */
          if (res.status === 200) {
            await cache.put(req.url, res.clone());
          } else if (res.status === 206) {
            void (async () => {
              try {
                const full = await fetch(req.url, { headers: { Range: "" } });
                if (full.ok && full.status === 200) await cache.put(req.url, full.clone());
              } catch {
                /* الشبكة قطعت: الملف هيتحفظ في فرصة تانية */
              }
            })();
          }
          return res;
        } catch {
          return new Response("", { status: 504 });
        }
      })(),
    );
    return;
  }

  // Same-origin static assets (app icon, manifest, favicons): serve from the
  // shell cache first, so a cold offline load never shows a broken image.
  const isStaticAsset =
    url.origin === self.location.origin &&
    (/^\/(icons\/|favicon\.ico$|manifest\.json$)/.test(url.pathname) ||
      /\.(png|jpe?g|svg|webp|ico|woff2?)$/.test(url.pathname));

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const shell = await caches.open(SHELL);
        const shellHit = await shell.match(req, { ignoreSearch: true });
        if (shellHit) return shellHit;
        const runtime = await caches.open(RUNTIME);
        const runtimeHit = await runtime.match(req, { ignoreSearch: true });
        if (runtimeHit) return runtimeHit;
        try {
          const res = await fetch(req);
          if (res.ok) await runtime.put(req, res.clone());
          return res;
        } catch {
          return new Response("", { status: 504 });
        }
      })(),
    );
    return;
  }

  if (isQuranApi(req.url) || isPrayerApi(req.url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME);
        try {
          const res = await fetch(req);
          if (res.ok) await cache.put(req, res.clone());
          return res;
        } catch {
          const hit = await cache.match(req);
          if (hit) return hit;
          return new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
      })(),
    );
    return;
  }

  if (url.origin === self.location.origin && /\/_next\/static\//.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      })(),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL);
        try {
          const res = await fetch(req);
          if (res.ok) await cache.put(req, res.clone());
          return res;
        } catch {
          const hit = (await cache.match(req)) || (await cache.match("/"));
          if (hit) return hit;
          return new Response("<h1>أنت غير متصل</h1>", {
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
      })(),
    );
  }
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});
