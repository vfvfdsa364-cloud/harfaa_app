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
  const captain = captainHost || location.pathname.indexOf("/captain") === 0;
  if (framed) {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((reg) => reg.unregister())).catch(() => undefined);
  } else {
    const start = () => {
      const script = captain ? "/captain/sw.js" : "/sw.js";
      const options = captain ? { scope: "/captain", updateViaCache: "none" } : { updateViaCache: "none" };
      navigator.serviceWorker.register(script, options).catch(() => undefined);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start);
  }
}
