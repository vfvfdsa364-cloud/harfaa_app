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
  const owner = location.pathname === "/owner" || location.pathname.indexOf("/owner/") === 0;
  const captain = !owner && (captainHost || location.pathname.indexOf("/captain") === 0);
  if (owner) {
    let promptEvent = null;
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      promptEvent = event;
    });
    document.addEventListener(
      "click",
      (event) => {
        const button = event.target && event.target.closest ? event.target.closest("button") : null;
        if (!button || !button.textContent || button.textContent.indexOf("تثبيت") === -1 || !promptEvent) return;
        const pending = promptEvent;
        promptEvent = null;
        pending.prompt();
      },
      true,
    );
  }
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
