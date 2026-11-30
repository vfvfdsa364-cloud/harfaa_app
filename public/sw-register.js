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
    const start = () => {
      const script = owner ? "/owner/sw.js" : captain ? "/captain/sw.js" : "/sw.js";
      const options = owner ? { scope: "/owner", updateViaCache: "none" } : captain ? { scope: "/captain", updateViaCache: "none" } : { updateViaCache: "none" };
      navigator.serviceWorker.register(script, options).catch(() => undefined);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start);
  }
}
