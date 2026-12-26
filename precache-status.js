/* سطر واحد بيقول إيه اللي اتحمّل للاستخدام من غير نت. مش شاشة، ومش بيعطّل حاجة. */
(function () {
  "use strict";
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    var DONE_KEY = "rafiq.precache.done";
    var el = null;
    var poll = null;

    function remove() {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      el = null;
    }

    function render(text, sticky) {
      if (!el) {
        el = document.createElement("div");
        el.setAttribute("dir", "rtl");
        el.setAttribute("role", "status");
        el.style.cssText =
          "position:fixed;top:0;left:0;right:0;z-index:2147483000;display:flex;align-items:center;" +
          "justify-content:center;gap:6px;padding:calc(7px + env(safe-area-inset-top)) 14px 7px;box-sizing:border-box;" +
          "background:rgba(11,61,46,.97);color:#fff;font-family:system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;" +
          "font-size:11px;font-weight:600;line-height:1.5;text-align:center;box-shadow:0 1px 6px rgba(0,0,0,.18)";
        el.onclick = remove;
        (document.body || document.documentElement).appendChild(el);
      }
      el.textContent = text;
      if (!sticky) {
        clearTimeout(render.hide);
        render.hide = setTimeout(remove, 7000);
      }
    }

    function ask() {
      return new Promise(function (resolve) {
        var settled = false;
        var finish = function (v) {
          if (!settled) {
            settled = true;
            resolve(v);
          }
        };
        setTimeout(function () {
          finish(null);
        }, 4000);
        navigator.serviceWorker.ready
          .then(function (reg) {
            var worker = reg.active || navigator.serviceWorker.controller;
            if (!worker) return finish(null);
            var ch = new MessageChannel();
            ch.port1.onmessage = function (e) {
              finish(e.data);
            };
            try {
              worker.postMessage({ type: "rafiq-status" }, [ch.port2]);
            } catch (e) {
              finish(null);
            }
          })
          .catch(function () {
            finish(null);
          });
      });
    }

    function update(status) {
      if (!status || !status.total) return;

      if (status.complete) {
        if (poll) {
          clearInterval(poll);
          poll = null;
        }
        var seen = null;
        try {
          seen = localStorage.getItem(DONE_KEY);
        } catch (e) {}
        if (seen === "1") {
          remove();
          return;
        }
        try {
          localStorage.setItem(DONE_KEY, "1");
        } catch (e) {}
        render("كل الشاشات (" + status.total + ") جاهزة للاستخدام من غير نت", false);
        return;
      }

      try {
        localStorage.removeItem(DONE_KEY);
      } catch (e) {}

      render(
        navigator.onLine === false
          ? status.ready + " من " + status.total + " شاشة متاحة من غير نت — الباقي محتاج نت مرة واحدة"
          : "بيتحمّل للاستخدام من غير نت: " + status.ready + " من " + status.total + " شاشة",
        true
      );
    }

    function tick() {
      ask().then(update);
    }

    tick();
    poll = setInterval(function () {
      if (!poll) return;
      tick();
    }, 20000);
  } catch (e) {
    /* سطر الحالة مايكسرش التطبيق لو حصل أي حاجة */
  }
})();
