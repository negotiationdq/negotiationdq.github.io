/* Rafiq Al-Din service worker — offline-first shell, cached Quran API, cached audio. */

const VERSION = "rafiq-v91";
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const AUDIO = "rafiq-audio-v1";

/* المسارات بالشكل اللي التنقّل بيطلبه فعلاً: بسلاش في الآخر.
   قبل كده كانت مكتوبة من غير سلاش (/quran)، وجيت هاب بيحوّل الطلب لـ/quran/ بـ301،
   والكاش بيحفظ الرد تحت المفتاح اللي الطلب بدأ بيه — يعني /quran. فوقتها أي تنقّل
   حقيقي بيسأل عن /quran/ مش بيلاقي حاجة، والفل باك القديم كان بيرجّع الرئيسية.
   المفاتيح دلوقتي هي نفسها اللي المتصفح بيطلبها. */
const ROUTES = [
  "/",
  "/quran/",
  "/prayer-times/",
  "/azkar/",
  "/tasbeeh/",
  "/routine/",
  "/settings/",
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

/* الملفات الصغيرة اللي لازم تكون على الجهاز من أول مرة. الصوت مش هنا
   غير الأذان اللي كان موجود أصلاً — مش بنزوّد أي ملف كبير. */
const ASSETS = [
  "/manifest.json",
  "/data/daily.json",
  "/favicon.ico",
  "/icons/icon-192.png",
  "/icons/icon-384.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/favicon-32.png",
  "/sounds/adhan.mp3",
];

const SHELL_URLS = [...ROUTES, ...ASSETS];

/* أسماء الشاشات لصفحة "مش متصل" — عشان الصفحة تقول اسم الشاشة اللي طلبها
   بدل ما تسكت أو ترجّعه للرئيسية. */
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

/* الشبكة اللي بتتلكأ مش زي الشبكة اللي قطعت: لو الشاشة محفوظة عندنا،
   بنستنى الشبكة شوية وبعدها بنقدّم المحفوظ بدل ما التنقّل يعلّق. */
const NETWORK_GRACE_MS = 5000;

const routeKey = (pathname) => (pathname.endsWith("/") ? pathname : `${pathname}/`);
const delay = (ms) => new Promise((resolve) => setTimeout(() => resolve(null), ms));

/* أي مفتاح هيكل غير الحالي — بيفضل موجود لو تحديث نزل ناقص. */
async function olderShells() {
  const keys = await caches.keys();
  return keys.filter((k) => k.startsWith("rafiq-v") && k.endsWith("-shell") && k !== SHELL);
}

async function matchRoute(cache, pathname) {
  const key = routeKey(pathname);
  const bare = key.length > 1 ? key.slice(0, -1) : key;
  return (await cache.match(key, { ignoreSearch: true })) || (await cache.match(bare, { ignoreSearch: true })) || null;
}

/* الشاشة من الكاش الحالي، وبعده من أي هيكل قديم لسه موجود. */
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
   مفيش تحويل صامت للرئيسية تاني. */
function offlinePage(pathname) {
  const name = SCREENS[routeKey(pathname)];
  const title = name ? `شاشة «${name}» مش محفوظة على جهازك` : "الشاشة دي مش محفوظة على جهازك";
  const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>مش متصل — رفيق الدين</title><style>html,body{margin:0;height:100%;background:#0B3D2E;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:32px 22px;text-align:center}h1{font-size:19px;line-height:1.7;margin:0;font-weight:700}p{font-size:14px;line-height:1.9;margin:0;color:rgba(255,255,255,.78);max-width:22rem}a{margin-top:10px;display:inline-block;padding:12px 26px;border-radius:999px;background:#fff;color:#0B3D2E;font-weight:700;font-size:14px;text-decoration:none}span{font-size:34px}</style></head><body><main><span>☾</span><h1>${title}</h1><p>دي أول مرة تتفتح وفيها محتاجة نت مرة واحدة بس. لما النت يرجع افتحها، وبعد كده هتشتغل من غير نت.</p><a href="/">رجوع للرئيسية</a></main></body></html>`;
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const htmlTexts = [];
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const res = await fetch(new Request(url, { cache: "reload" }));
              if (!res || !res.ok) continue;
              const isHtml = (res.headers.get("content-type") || "").includes("text/html");
              const text = isHtml ? await res.clone().text() : null;
              /* بنحفظ تحت نفس الـurl اللي طلبناه — وهو المفتاح اللي التنقّل بيطلبه. */
              await cache.put(url, res.clone());
              if (text) htmlTexts.push(text);
              return;
            } catch {
              /* جرّب تاني مرة واحدة، وبعدها كمّل: شاشة واحدة مش هتوقف التنصيب */
            }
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
      const shell = await caches.open(SHELL);
      const keys = await caches.keys();
      const stale = keys.filter((k) => k.startsWith("rafiq-v") && !k.startsWith(VERSION));
      const staleShells = stale.filter((k) => k.endsWith("-shell"));

      /* قبل أي حذف: أي شاشة فشلت في التنزيل بننقلها من الهيكل القديم للجديد.
         كده التحديث ما بينتهيش بشاشات أقل من الأول. */
      let missing = 0;
      for (const route of ROUTES) {
        if (await matchRoute(shell, route)) continue;
        let copied = false;
        for (const name of staleShells) {
          const old = await matchRoute(await caches.open(name), route);
          if (!old) continue;
          try {
            await shell.put(route, old);
            copied = true;
          } catch {
            /* لو النسخ فشل، الكاش القديم بيفضل موجود تحت */
          }
          break;
        }
        if (!copied) missing++;
      }

      /* الهيكل الجديد كامل؟ نحذف القديم. ناقص؟ نسيبه عشان يبقى فيه فل باك. */
      if (missing === 0) await Promise.all(stale.map((k) => caches.delete(k)));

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
        /* الملفات دي بأسماء فيها الهاش، يعني محتواها مايتغيّرش. التنصيب بيحفظها
           في كاش الهيكل، فلازم ندوّر فيه كمان — قبل كده كان بيدوّر في كاش
           الـruntime بس، فالكود المحفوظ في الهيكل كان موجود ومش بيتقدّم. */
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
     من /route/index.txt?_rsc=… . أوفلاين الطلب ده مش في أي كاش ومش بيطابق أي
     فرع، فالتنقّل كان بيقف مكانه. هنا بنرجّع HTML الشاشة نفسها من الكاش؛
     الراوتر بيشوف رد مش RSC فيعمل تنقّل كامل للصفحة، والفرع اللي تحت بيقدّمها. */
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
        /* مفيش نسخة محفوظة: بنحوّل التنقّل لصفحة كاملة، والفرع اللي تحت
           هيرجّع صفحة أوفلاين بتقول اسم الشاشة. */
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
          /* نفس الشاشة محفوظة: لو الشبكة اتأخرت بنقدّمها بدل ما الصفحة تعلّق. */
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
  if (event.data === "skip-waiting") self.skipWaiting();
});
