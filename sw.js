/* Rafiq Al-Din service worker — offline-first shell, cached Quran API, cached audio. */

const VERSION = "rafiq-v69";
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
  /* ملف تحقّق Search Console لازم يتقدّم من الشبكة زي ما هو، من غير كاش
     ومن غير أي معالجة — الكاش ممكن يخزّن نسخة قديمة. */
  try {
    if (new URL(event.request.url).pathname === "/googlece6d9ac24b6d1e18.html") return;
  } catch (e) {}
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
          /* نفس درس السور: الصوت بيترجع الأول، والتخزين بعدين بحاله. لو
             الكتابة فشلت (وiOS بيفشل) الصوت مش هيضيع — كان await cache.put
             جوه نفس الـtry، فأي فشل في التخزين كان بيرجّع 504 لملف صوته سليم. */
          if (res.status === 200) {
            const copy = res.clone();
            void (async () => {
              try {
                await cache.put(req.url, copy);
              } catch {
                /* مفيش مساحة: الصوت وصل خلاص. */
              }
            })();
          } else if (res.status === 206) {
            void (async () => {
              try {
                const full = await fetch(req.url, { headers: { Range: "" } });
                if (full.ok && full.status === 200) {
                  const whole = full.clone();
                  try {
                    await cache.put(req.url, whole);
                  } catch {
                    /* مفيش مساحة: الملف الكامل اتجاب والرد اللي اتسلّم مش متأثر. */
                  }
                }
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
          if (res.ok) {
            const copy = res.clone();
            void (async () => {
              try {
                await runtime.put(req, copy);
              } catch {
                /* التخزين فشل: الرد نفسه سليم ومش هيضيع عشانه. */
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

  if (isQuranApi(req.url) || isPrayerApi(req.url)) {
    event.respondWith(
      (async () => {
        /* الرد بيترجع أولًا، والتخزين بيمشي في الخلفية بحالُه.
           قبل كده كان await cache.put جوه نفس الـtry: لو الكتابة فشلت (حصة
           تخزين خلصت، أو iOS سايب مساحة قليلة لـweb app على الشاشة الرئيسية)
           الـcatch كان بيشتغل والرد الناجح بيتحوّل لـ503 "offline"، فالتطبيق
           يقول "تعذّر تحميل السورة. تأكد من الاتصال" وشبكته سليمة. */
        let res;
        try {
          res = await fetch(req);
        } catch {
          const hit = await caches.match(req);
          if (hit) return hit;
          return new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (res && res.ok) {
          const copy = res.clone();
          void (async () => {
            try {
              const cache = await caches.open(RUNTIME);
              await cache.put(req, copy);
            } catch {
              /* مفيش مساحة أو التخزين مقفول: الرد وصل خلاص، وده اللي يهم. */
            }
          })();
        }
        return res;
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
        if (res.ok) {
          const copy = res.clone();
          void (async () => {
            try {
              await cache.put(req, copy);
            } catch {
              /* التخزين فشل: الملف نفسه اتسلّم. */
            }
          })();
        }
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
          if (res.ok) {
            const copy = res.clone();
            void (async () => {
              try {
                await cache.put(req, copy);
              } catch {
                /* التخزين فشل: الصفحة نفسها اتسلّمت. */
              }
            })();
          }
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
