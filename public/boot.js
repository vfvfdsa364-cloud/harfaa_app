(function () {
  var host = location.hostname || "";
  var captainHost = host === "captain.harfaa.com" || host === "captain.herfa.com";
  var ownerHost = host === "owner.harfaa.com" || host === "owner.herfa.com";
  if (ownerHost && location.pathname.indexOf("/owner") !== 0) {
    location.replace("/owner");
    return;
  }
  if (captainHost && (location.pathname === "/" || location.pathname === "")) {
    location.replace("/captain?edition=captain");
    return;
  }
  var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) document.documentElement.classList.add("ios");
  function fitIphone() {
    if (!window.visualViewport) return;
    var view = window.visualViewport;
    var keyboard = Math.max(0, window.innerHeight - view.height - view.offsetTop);
    document.documentElement.style.setProperty("--vvh", Math.round(view.height) + "px");
    document.documentElement.style.setProperty("--kb", Math.round(keyboard) + "px");
  }
  if (ios && window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitIphone);
    window.visualViewport.addEventListener("scroll", fitIphone);
    window.addEventListener("orientationchange", fitIphone);
    fitIphone();
  }
  var owner = ownerHost || location.pathname === "/owner" || location.pathname.indexOf("/owner/") === 0;
  var captain = !owner && (captainHost || location.pathname.indexOf("/captain") === 0 || /(?:\?|&)edition=captain(?:&|$)/.test(location.search));
  var manifest = document.querySelector('link[rel="manifest"]');
  if (manifest) manifest.href = owner ? "/owner.webmanifest" : captain ? "/captain.webmanifest" : "/manifest.json";
  var title = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (title) title.setAttribute("content", owner ? "لوحة حرفة" : captain ? "كابتن حرفة" : "حرفة");
  var theme = document.querySelector('meta[name="theme-color"]');
  if (owner && theme) theme.setAttribute("content", "#10233d");
  else if (captain && theme) theme.setAttribute("content", "#123a66");
  if (owner) document.title = "لوحة حرفة";
  else if (captain) document.title = "كابتن حرفة";
  var requested = /(?:\?|&)edition=captain(?:&|$)/.test(location.search) ? "captain" : /(?:\?|&)edition=customer(?:&|$)/.test(location.search) ? "customer" : "";
  try {
    var standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (requested) sessionStorage.setItem("harfaa-edition", requested);
    else if (standalone) {
      if (!sessionStorage.getItem("harfaa-edition")) sessionStorage.setItem("harfaa-edition", owner ? "team" : captain ? "captain" : "customer");
    } else {
      sessionStorage.removeItem("harfaa-edition");
    }
  } catch (err) {
    /* التثبيت اختياري */
  }
  window.addEventListener("error", function (event) {
    try {
      sessionStorage.setItem(
        "harfaa-fault",
        String((event && event.message) || "تعطل في فتح حرفة").slice(0, 180),
      );
    } catch (err) {
      /* البلاغ اختياري */
    }
  });
  var timer = setInterval(function () {
    if (document.body && document.body.dataset.booted === "1") {
      var stuck = document.getElementById("boot-shield");
      if (stuck) stuck.remove();
      clearInterval(timer);
    }
  }, 500);
  setTimeout(function () {
    if (!document.body || document.body.dataset.booted === "1" || document.getElementById("boot-shield")) return;
    var panel = document.createElement("main");
    panel.id = "boot-shield";
    panel.setAttribute(
      "style",
      "position:fixed;inset:0;z-index:80;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;background:#f4efe6;color:#1c1712;font-family:sans-serif",
    );
    var retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "افتح من جديد";
    retry.setAttribute("style", "margin-top:16px;height:48px;border:0;border-radius:16px;background:#146c36;color:#fff;font-weight:700;padding:0 18px");
    retry.onclick = function () {
      var done = function () {
        location.replace(location.pathname + "?fresh=" + Date.now());
      };
      try {
        if (navigator.serviceWorker) {
          navigator.serviceWorker
            .getRegistrations()
            .then(function (regs) {
              return Promise.all(regs.map(function (reg) { return reg.unregister(); }));
            })
            .then(function () { return caches.keys(); })
            .then(function (keys) {
              return Promise.all(keys.map(function (key) { return caches.delete(key); }));
            })
            .then(done, done);
        } else done();
      } catch (err) {
        done();
      }
    };
    panel.innerHTML =
      '<p style="font-weight:700;color:#146c36">حرفة</p><h1 style="margin-top:12px;font-size:24px">ما انفتحت الشاشة</h1><p style="margin-top:8px;font-size:14px;line-height:1.7">اضغط الزر مرة واحدة. لا يُعاد التحميل وحده.</p>';
    panel.appendChild(retry);
    document.body.appendChild(panel);
  }, 12000);
})();
