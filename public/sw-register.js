if ("serviceWorker" in navigator) {
  const framed = (() => {
    try {
      return window.top !== window.self;
    } catch {
      return true;
    }
  })();
  const host = location.hostname || "";
  const captainHost = host === "captain.harfaa.com" || host === "captain.herfa.com";
  const ownerHost = host === "owner.harfaa.com" || host === "owner.herfa.com";
  const owner = ownerHost || location.pathname === "/owner" || location.pathname.indexOf("/owner/") === 0;
  const captain = !owner && (captainHost || location.pathname.indexOf("/captain") === 0);
  if (framed) {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((reg) => reg.unregister())).catch(() => undefined);
  } else {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let lastCheck = 0;
    let swReg = null;
    let reloading = false;

    const triggerWaiting = (reg) => {
      if (reg && reg.waiting) {
        try {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
        } catch {
          /* ignore */
        }
      }
    };

    const checkNow = (force) => {
      if (!swReg || navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastCheck < 8000) return;
      lastCheck = now;
      triggerWaiting(swReg);
      swReg.update().then(() => triggerWaiting(swReg)).catch(() => undefined);
    };

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading) return;
      if (location.pathname.indexOf("/pay/") === 0) return;
      try {
        const last = Number(sessionStorage.getItem("harfaa-sw-reload") || "0");
        if (Date.now() - last < 15000) return;
        sessionStorage.setItem("harfaa-sw-reload", String(Date.now()));
      } catch {
        /* ignore */
      }
      reloading = true;
      location.replace(location.href);
    });

    const start = () => {
      const script = owner ? "/owner/sw.js" : captain ? "/captain/sw.js" : "/sw.js";
      const options = owner ? { scope: "/owner", updateViaCache: "none" } : captain ? { scope: "/captain", updateViaCache: "none" } : { updateViaCache: "none" };
      navigator.serviceWorker
        .register(script, options)
        .then((reg) => {
          swReg = reg;
          triggerWaiting(reg);
          reg.addEventListener("updatefound", () => {
            const worker = reg.installing;
            if (!worker) return;
            worker.addEventListener("statechange", () => {
              if (worker.state === "installed") triggerWaiting(reg);
            });
          });
          checkNow(true);
        })
        .catch(() => undefined);
    };

    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkNow(false);
    });
    window.addEventListener("pageshow", (event) => {
      checkNow(Boolean(event.persisted));
    });
    window.addEventListener("focus", () => checkNow(false));
    window.addEventListener("online", () => checkNow(true));
    window.addEventListener("harfaa:app-resume", () => checkNow(true));
  }
}
