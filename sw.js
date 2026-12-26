/* Rafiq Al-Din service worker — offline-first shell, cached Quran API, cached audio. */

const VERSION = "rafiq-v92";
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const AUDIO = "rafiq-audio-v1";

/* المرحلة الحرجة: اللي لازم ينزل قبل التفعيل. صغيرة عن قصد (٣ شاشات + الـCSS)
   عشان تخلص على نت ضعيف. الباقي بيتحمّل بعد التفعيل في الخلفية شاشة شاشة،
   ولو النت قطع بيرجع يكمّل من اللي خلص، مش من الأول. */
const CRITICAL_URLS = ["/", "/quran/", "/settings/", "/precache-status.js"];

/* المسارات بالشكل اللي التنقّل بيطلبه فعلاً: بسلاش في الآخر.
   جيت هاب بيحوّل /quran لـ/quran/ بـ301، والكاش بيحفظ الرد تحت المفتاح اللي
   الطلب بدأ بيه، فالمفاتيح القديمة ما كانتش بتطابق أي تنقّل حقيقي. */
const ROUTES = [
  "/",
  "/quran/",
  "/settings/",
  "/prayer-times/",
  "/azkar/",
  "/tasbeeh/",
  "/routine/",
  "/qada/",
  "/hifz/",
  "/zakat/",
  "/today/",
  "/listen/",
  "/account/",
  "/chat/",
  "/log/",
  "/asma/",
  "/duas/",
  "/calendar/",
  /* شاشات الإعدادات الفرعية — كلها بتتفتح من غير نت */
  "/settings/appearance/",
  "/settings/audio/",
  "/settings/azkar/",
  "/settings/quran/",
  "/settings/notifications/",
  "/settings/language/",
  "/settings/themes/",
  "/settings/privacy/",
  "/settings/storage/",
  "/settings/support/",
  "/settings/diagnostics/",
  "/settings/admin/",
  "/settings/vip/",
];

/* الملفات الصغيرة اللي لازم تكون على الجهاز. مفيش صوت هنا: الأذان (2.2 ميجا)
   خرج من التنزيل لأن الميزة اتلغت، وملفات الصوت بتتحفظ لوحدها أول ما تتشغّل. */
const ASSETS = [
  "/precache-status.js",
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

/* أسماء الشاشات لصفحة "مش متصل". */
const SCREENS = {
  "/": "الرئيسية",
  "/quran/": "القرآن الكريم",
  "/prayer-times/": "مواقيت الصلاة",
  "/azkar/": "الأذكار",
  "/tasbeeh/": "التسبيح",
  "/routine/": "الورد اليومي",
  "/settings/": "الإعدادات",
  "/qada/": "قضاء الصلوات",
  "/hifz/": "خطة الحفظ",
  "/zakat/": "الزكاة",
  "/today/": "يومي",
  "/listen/": "قرآن صوت",
  "/account/": "الحساب",
  "/chat/": "اسأل",
  "/log/": "السجل",
  "/asma/": "أسماء الله الحسنى",
  "/duas/": "الأدعية",
  "/calendar/": "التقويم",
  "/settings/appearance/": "المظهر",
  "/settings/audio/": "الصوت",
  "/settings/azkar/": "الأذكار",
  "/settings/quran/": "القرآن",
  "/settings/notifications/": "التنبيهات",
  "/settings/language/": "اللغة",
  "/settings/themes/": "الثيمات",
  "/settings/privacy/": "الخصوصية",
  "/settings/storage/": "التخزين",
  "/settings/support/": "الدعم",
  "/settings/diagnostics/": "التشخيص",
  "/settings/admin/": "الإدارة",
  "/settings/vip/": "VIP",
};

/* الشبكة اللي بتتلكأ مش زي اللي قطعت: لو الشاشة محفوظة، بنستنى شوية وبعدها
   بنقدّم المحفوظ بدل ما التنقّل يعلّق. */
const NETWORK_GRACE_MS = 5000;

const routeKey = (pathname) => (pathname.endsWith("/") ? pathname : `${pathname}/`);
const delay = (ms) => new Promise((resolve) => setTimeout(() => resolve(null), ms));

async function olderShells() {
  const keys = await caches.keys();
  return keys.filter((k) => k.startsWith("rafiq-v") && k.endsWith("-shell") && k !== SHELL);
}

async function matchRoute(cache, pathname) {
  const key = routeKey(pathname);
  const bare = key.length > 1 ? key.slice(0, -1) : key;
  return (await cache.match(key, { ignoreSearch: true })) || (await cache.match(bare, { ignoreSearch: true })) || null;
}

/* الشاشة من الكاش الجديد، وبعده من أي هيكل قديم لسه موجود — عشان التحديث
   ما يخلّيش شاشة كانت بتفتح تبقى مش موجودة. */
async function matchScreen(pathname) {
  const shell = await caches.open(SHELL);
  const hit = await matchRoute(shell, pathname);
  if (hit) return hit;
  for (const name of await olderShells()) {
    const old = await matchRoute(await caches.open(name), pathname);
    if (old) return old;
  }
  return null;
}

async function matchFile(req) {
  const runtime = await caches.open(RUNTIME);
  let hit = await runtime.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const shell = await caches.open(SHELL);
  hit = await shell.match(req, { ignoreSearch: true });
  if (hit) return hit;
  for (const name of await olderShells()) {
    hit = await (await caches.open(name)).match(req, { ignoreSearch: true });
    if (hit) return hit;
  }
  return null;
}

async function storeScreen(pathname, res) {
  try {
    const cache = await caches.open(SHELL);
    await cache.put(routeKey(pathname), res);
  } catch {
    /* التخزين فشل: الصفحة نفسها اتسلّمت. */
  }
}

/* صفحة أوفلاين صريحة: بتقول اسم الشاشة اللي اتطلبت، وبترجّعك للرئيسية.
   مفيش تحويل صامت للرئيسية. */
function offlinePage(pathname) {
  const name = SCREENS[routeKey(pathname)];
  const title = name ? `شاشة «${name}» مش محفوظة على جهازك` : "الشاشة دي مش محفوظة على جهازك";
  const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>مش متصل — رفيق الدين</title><style>html,body{margin:0;height:100%;background:#0B3D2E;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:32px 22px;text-align:center}h1{font-size:19px;line-height:1.7;margin:0;font-weight:700}p{font-size:14px;line-height:1.9;margin:0;color:rgba(255,255,255,.78);max-width:22rem}a{margin-top:10px;display:inline-block;padding:12px 26px;border-radius:999px;background:#fff;color:#0B3D2E;font-weight:700;font-size:14px;text-decoration:none}span{font-size:34px}</style></head><body><main><span>☾</span><h1>${title}</h1><p>دي أول مرة تتفتح وفيها محتاجة نت مرة واحدة بس. لما النت يرجع افتحها، وبعد كده هتشتغل من غير نت.</p><a href="/">رجوع للرئيسية</a></main></body></html>`;
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/* ---------- التنزيل التدريجي ---------- */

const chunkUrlsIn = (text) => {
  const out = new Set();
  for (const m of text.matchAll(/(?:src|href)="(\/_next\/[^"]+)"/g)) out.add(m[1]);
  return out;
};

async function cachedText(cache, url) {
  try {
    const hit = await cache.match(url, { ignoreSearch: true });
    if (hit) return await hit.text();
  } catch {}
  return null;
}

/* بنجيب الملف لو مش موجود. اللي خلص قبل كده ما بيتنزّلش تاني — يعني التحميل
   بيكمّل من مكانه لو النت قطع في النص. */
async function fetchInto(cache, url) {
  try {
    if (await cache.match(url, { ignoreSearch: true })) return true;
    const res = await fetch(new Request(url, { cache: "reload" }));
    if (!res || !res.ok) return false;
    await cache.put(url, res.clone());
    return true;
  } catch {
    return false;
  }
}

async function precacheRoute(cache, route) {
  const text = await cachedText(cache, route);
  if (text === null) {
    try {
      const res = await fetch(new Request(route, { cache: "reload" }));
      if (!res || !res.ok) return false;
      const html = await res.clone().text();
      await cache.put(route, res.clone());
      for (const url of chunkUrlsIn(html)) await fetchInto(cache, url);
      return true;
    } catch {
      return false;
    }
  }
  /* الصفحة موجودة: بنكمّل أي ملف من ملفاتها لسه ناقص. */
  for (const url of chunkUrlsIn(text)) await fetchInto(cache, url);
  return true;
}

async function snapshot() {
  const shell = await caches.open(SHELL);
  let ready = 0;
  for (const route of ROUTES) {
    if (await shell.match(route, { ignoreSearch: true })) ready++;
  }
  return { total: ROUTES.length, ready, complete: ready === ROUTES.length, filling: !!fillRun };
}

const listeners = new Set();
let fillRun = null;

const broadcast = (status) => {
  for (const fn of listeners) {
    try {
      fn(status);
    } catch {
      /* الصفحة اتقفلت */
    }
  }
};

/* بعد ما الجديد يبقى كامل، ساعتها بس بنحذف الكاش القديم. */
async function cleanupIfComplete() {
  const shell = await caches.open(SHELL);
  for (const route of ROUTES) {
    if (!(await shell.match(route, { ignoreSearch: true }))) return false;
  }
  const keys = await caches.keys();
  const stale = keys.filter((k) => k.startsWith("rafiq-v") && !k.startsWith(VERSION));
  await Promise.all(stale.map((k) => caches.delete(k)));
  return true;
}

async function fillAll() {
  const cache = await caches.open(SHELL);
  for (const route of ROUTES) {
    await precacheRoute(cache, route);
    broadcast(await snapshot());
  }
  for (const asset of ASSETS) await fetchInto(cache, asset);
  await cleanupIfComplete();
  broadcast(await snapshot());
}

function ensureFill() {
  if (!fillRun) {
    fillRun = fillAll()
      .catch(() => {})
      .finally(() => {
        fillRun = null;
      });
  }
  return fillRun;
}

/* ---------- الأحداث ---------- */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SHELL);
        const css = new Set();
        for (const url of CRITICAL_URLS) {
          let text = await cachedText(cache, url);
          if (text === null) {
            try {
              const res = await fetch(new Request(url, { cache: "reload" }));
              if (res && res.ok) {
                text = await res.clone().text();
                await cache.put(url, res.clone());
              }
            } catch {
              /* شاشة واحدة ماوصلتش: مش هنوقف التفعيل عشانها */
            }
          }
          if (text && !/\.css(\?|$)/.test(url)) {
            for (const u of chunkUrlsIn(text)) if (/\.css(\?|$)/.test(u)) css.add(u);
          }
        }
        for (const url of css) await fetchInto(cache, url);
      } catch {
        /* أي فشل هنا مايمنعش التفعيل */
      }
      /* بنفعّل على طول بعد المرحلة الحرجة، والباقي بيكمّل بعدين. */
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
    })(),
  );
  /* مش بنستنى التحميل هنا: التفعيل مايتعلّقش بالنت. */
  void ensureFill();
});

/* أي ملف صوت بنعرفه، على أي مضيف. */
const isAudio = (url) =>
  /\.mp3(\?|$)/i.test(url) ||
  /(cdn\.islamic\.network|everyayah\.com)/.test(url);
const isQuranApi = (url) => /api\.alquran\.cloud/.test(url);
const isPrayerApi = (url) => /api\.aladhan\.com/.test(url);
const isPrivate = (url) => /\/api\/(admin|auth|vip)/.test(url);

self.addEventListener("fetch", (event) => {
  /* ملف تحقّق Search Console لازم يتقدّم من الشبكة زي ما هو. */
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
             ردود 206، فبنجيب الملف كامل في الخلفية بعد ما الصوت يشتغل. */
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
                    /* مفيش مساحة. */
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

  // Same-origin static assets: shell cache first, so a cold offline load never
  // shows a broken image or a missing status line.
  const isStaticAsset =
    url.origin === self.location.origin &&
    (/^\/(icons\/|favicon\.ico$|manifest\.json$|precache-status\.js$)/.test(url.pathname) ||
      /\.(png|jpe?g|svg|webp|ico|woff2?)$/.test(url.pathname));

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const hit = await matchFile(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok) {
            const copy = res.clone();
            void (async () => {
              try {
                const runtime = await caches.open(RUNTIME);
                await runtime.put(req, copy);
              } catch {
                /* التخزين فشل: الرد نفسه سليم. */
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
        /* الرد بيترجع أولًا، والتخزين بيمشي في الخلفية بحالُه: لو التخزين
           فشل الرد الناجح مايتحوّلش لـ503. */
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
              /* مفيش مساحة أو التخزين مقفول: الرد وصل خلاص. */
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
        /* الملفات دي بأسماء فيها الهاش. التنصيب بيحفظها في كاش الهيكل، فلازم
           ندوّر فيه كمان مش في كاش الـruntime بس. */
        const hit = await matchFile(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok) {
            const copy = res.clone();
            void (async () => {
              try {
                const cache = await caches.open(RUNTIME);
                await cache.put(req, copy);
              } catch {
                /* التخزين فشل: الملف نفسه اتسلّم. */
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

  /* تنقّل جوه التطبيق (Next App Router): كل دوسة على لينك بتجيب بيانات الشاشة
     من /route/index.txt?_rsc=… . أوفلاين الطلب ده مش في أي كاش، فبنرجّع HTML
     الشاشة نفسها؛ الراوتر بيشوف رد مش RSC فيعمل تنقّل كامل للصفحة. */
  const isRoutePayload =
    url.origin === self.location.origin &&
    (url.searchParams.has("_rsc") || /\/index\.txt$/.test(url.pathname));

  if (isRoutePayload) {
    event.respondWith(
      (async () => {
        const routePath = url.pathname.replace(/\/index\.txt$/, "/").replace(/\.txt$/, "/");
        const cached = await matchScreen(routePath);
        const network = fetch(req).catch(() => null);
        if (cached) {
          const winner = await Promise.race([network, delay(NETWORK_GRACE_MS)]);
          if (winner) return winner;
          return cached;
        }
        const res = await network;
        if (res) return res;
        return Response.redirect(new URL(routePath, url.origin).href, 302);
      })(),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cached = await matchScreen(url.pathname);
        const network = fetch(req)
          .then((res) => {
            if (res && res.ok && !/\.[a-z0-9]+$/i.test(url.pathname)) {
              const copy = res.clone();
              void storeScreen(url.pathname, copy);
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          const winner = await Promise.race([network, delay(NETWORK_GRACE_MS)]);
          return winner || cached;
        }
        const res = await network;
        /* مفيش نسخة محفوظة ومفيش شبكة: صفحة أوفلاين صريحة، مش الرئيسية. */
        return res || offlinePage(url.pathname);
      })(),
    );
    return;
  }
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data === "skip-waiting") {
    self.skipWaiting();
    return;
  }
  if (!data || data.type !== "rafiq-status") return;

  const port = event.ports && event.ports[0];
  const reply = (status) => {
    if (!port) return;
    try {
      port.postMessage(status);
    } catch {
      /* الصفحة اتقفلت */
    }
  };

  event.waitUntil(
    (async () => {
      const first = await snapshot();
      reply(first);
      if (first.complete) return;
      listeners.add(reply);
      try {
        await ensureFill();
      } finally {
        listeners.delete(reply);
        reply(await snapshot());
      }
    })(),
  );
});
