import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { MapPin, Search } from "lucide-react";
import {
  HarfaaBookmarkIcon,
  HarfaaClipboardIcon,
  HarfaaHomeIcon,
  HarfaaInboxIcon,
  HarfaaPinIcon,
  HarfaaSettingsIcon,
  HarfaaWalletIcon,
  HarfaaWrenchIcon,
} from "@/components/artisan-icons";
import { GateExit } from "@/components/exit-mark";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CITIES, inCity, sameTrade } from "@/data/catalog";
import { captainsLabel, norm } from "@/lib/format";
import { AppMark, markSrc, useBrand } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { RegisterDialog } from "@/components/register-dialog";
import { CaptainAlarm } from "@/components/captain-alarm";
import { SafetyButton } from "@/components/safety";
import { pullLiveJobs } from "@/lib/live-jobs";
import { readGps } from "@/lib/geo";
import { enableCaptainPush, enableLivePush } from "@/lib/wake-push";
import { getControl, getRelease } from "@/lib/control";
import { applyFactoryWipe } from "@/lib/factory-wipe";
import { APP_BUILD_ID, APP_VERSION } from "@/lib/app-admin";
import { applySeamlessUpdate, stripFreshQueryParam } from "@/lib/fresh-load";
import { formWarn } from "@/lib/form-warn";
import { deviceKey } from "@/lib/device-key";
import { useT } from "@/lib/i18n";
import { droppedName, useApp } from "@/lib/store";

const NAV = [
  { to: "/", label: "nav.home", icon: HarfaaHomeIcon },
  { to: "/sub", label: "nav.sub", icon: HarfaaPinIcon },
  { to: "/requests", label: "nav.requests", icon: HarfaaClipboardIcon },
  { to: "/wallet", label: "nav.wallet", icon: HarfaaWalletIcon },
  { to: "/saved", label: "nav.saved", icon: HarfaaBookmarkIcon },
] as const;

const CAPTAIN_NAV = [
  { to: "/captain", label: "nav.board", icon: HarfaaWrenchIcon },
  { to: "/captain/jobs", label: "nav.jobs", icon: HarfaaInboxIcon },
  { to: "/captain/earn", label: "nav.pay", icon: HarfaaWalletIcon },
] as const;

const HEADER_TOOLS_HIDE_MS = 3000;

export function Mark({ className, captain = false }: { className?: string; captain?: boolean }) {
  return <AppMark captain={captain} className={cn("size-12 shrink-0 rounded-2xl object-cover shadow-sm", className)} />;
}

function CityButton({
  onOpenChange,
  tabIndex,
}: {
  onOpenChange?: (open: boolean) => void;
  tabIndex?: number;
}) {
  const cityId = useApp((s) => s.cityId);
  const setCity = useApp((s) => s.setCity);
  const city = CITIES.find((c) => c.id === cityId) ?? CITIES[0];
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const n = norm(q);
    if (n.length < 1) return CITIES;
    return CITIES.filter((c) => norm(c.name).includes(n) || c.areas.some((a) => norm(a).includes(n)));
  }, [q]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
    if (!next) setQ("");
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={handleOpenChange}
    >
      <Dialog.Trigger asChild>
        <button
          type="button"
          tabIndex={tabIndex}
          className="harfaa-tap inline-flex h-10 max-w-16 items-center gap-1 rounded-full bg-paper px-2 text-xs font-medium ring-1 ring-line sm:h-11 sm:max-w-44 sm:px-3 sm:text-sm"
        >
          <MapPin className="size-4 shrink-0 text-copper" />
          <span className="truncate">{city.name}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="harfaa-backdrop-in fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content className="harfaa-sheet-in sheet-max fixed inset-x-0 bottom-0 z-50 overflow-y-auto rounded-t-3xl bg-paper p-5 text-ink shadow-xl sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line sm:hidden" />
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-bold">{t("city.title")}</Dialog.Title>
              <Dialog.Description className="text-sm text-stone">{t("city.hint")}</Dialog.Description>
            </div>
            <GateExit />
          </div>
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-stone" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("city.search")}
              className="h-11 w-full rounded-xl bg-sand ps-10 pe-3 text-sm outline-none ring-1 ring-line"
            />
          </div>
          <ul className="grid gap-1">
            {list.map((c) => {
              const active = c.id === cityId;
              const count = inCity(c.id).length;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setCity(c.id);
                      handleOpenChange(false);
                    }}
                    className={cn("flex w-full items-center justify-between rounded-2xl px-3 py-3 text-start", active ? "bg-[#146c36] text-white" : "text-[#c62828] ring-1 ring-[#c62828]")}
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-sm text-stone">{captainsLabel(count)}</span>
                  </button>
                </li>
              );
            })}
            {list.length === 0 && <li className="px-3 py-6 text-center text-sm text-stone">—</li>}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Shell({ children, docked = false }: { children: ReactNode; docked?: boolean }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const role = useApp((s) => s.role);
  const setRole = useApp((s) => s.setRole);
  const captainMode = path.startsWith("/captain") || ((path.startsWith("/settings") || path.startsWith("/profile")) && role === "captain");
  const brand = useBrand();
  const items = captainMode ? CAPTAIN_NAV : NAV;
  const t = useT();
  const requests = useApp((s) => s.requests.filter((req) => req.status !== "done").length);
  const hidden = useApp((s) => s.hidden);
  const captainTrade = useApp((s) => s.captain?.tradeId ?? "");
  const freshJobs = useApp((s) =>
    s.captainJobs.filter(
      (job) =>
        job.status === "new" &&
        !hidden.includes(job.id) &&
        !droppedName(job.customerName) &&
        (job.source === "customer" || !job.tradeId || sameTrade(job.tradeId, captainTrade)),
    ).length,
  );
  const openOffersCount = useApp((s) =>
    s.openOffers.filter(
      (offer) => !s.captainJobs.some((job) => job.requestId === offer.orderId && (job.status === "accepted" || job.status === "done")),
    ).length,
  );
  const badge = captainMode ? freshJobs + openOffersCount : requests;
  const badgeTo = captainMode ? "/captain/jobs" : "/requests";
  const phone = useApp((s) => s.phone);
  const captainCity = useApp((s) => s.captain?.cityId ?? "");
  const away = useApp((s) => s.away);
  const tracking = useApp(
    (s) =>
      s.role === "captain" &&
      s.captainJobs.some((job) => job.status === "accepted" && (job.stage === "ask" || job.stage === "go" || job.stage === "arrived")),
  );
  const setAway = useApp((s) => s.setAway);
  const liveError = useApp((s) => s.liveError);
  const lang = useApp((s) => s.lang);
  const [ready, setReady] = useState(false);
  const [tools, setTools] = useState(true);
  const [cityOpen, setCityOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const toolModalOpen = cityOpen || safetyOpen;
  const toolsVisible = tools || toolModalOpen;
  useEffect(() => {
    if (!tools || toolModalOpen) return;
    const timer = window.setTimeout(() => setTools(false), HEADER_TOOLS_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [tools, toolModalOpen]);
  const [release, setRelease] = useState<"check" | "ok" | "old">("ok");
  const [latest, setLatest] = useState(APP_VERSION);
  const [noteOpen, setNoteOpen] = useState(false);
  const customerOnTrip = useApp(
    (s) => s.role === "customer" && s.requests.some((req) => req.status === "accepted" || req.status === "arrived" || req.status === "working"),
  );
  const needGps = tracking || customerOnTrip || role === "captain";

  useEffect(() => {
    if (useApp.persist.hasHydrated()) setReady(true);
    const stop = useApp.persist.onFinishHydration(() => setReady(true));
    const timer = window.setTimeout(() => setReady(true), 200);
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    function lock() {
      const root = document.scrollingElement;
      if (root && root.scrollLeft !== 0) root.scrollLeft = 0;
    }
    lock();
    window.addEventListener("scroll", lock, { passive: true });
    window.addEventListener("resize", lock);
    window.addEventListener("orientationchange", lock);
    return () => {
      window.removeEventListener("scroll", lock);
      window.removeEventListener("resize", lock);
      window.removeEventListener("orientationchange", lock);
    };
  }, []);

  useEffect(() => {
    stripFreshQueryParam();
  }, []);

  useEffect(() => {
    if (!ready) return;
    let stop = false;
    let lastEntryCheck = 0;

    const syncOnEntry = (force = false) => {
      if (stop) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastEntryCheck < 6000) return;
      lastEntryCheck = now;

      void getControl()
        .then((row) => {
          if (stop) return;
          useApp.getState().setFeeRate(row.feeRate);
          useApp.getState().setTrialOpen(row.trialOpen);
          applyFactoryWipe(row.customerWipe, row.captainWipe);
        })
        .catch(() => undefined);

      void getRelease()
        .then(async (row) => {
          if (stop) return;
          const remote = row.version || APP_VERSION;
          const remoteBuild = "buildId" in row && typeof row.buildId === "string" ? row.buildId : remote;
          setLatest(remote);
          let waiting = false;
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            await reg?.update().catch(() => undefined);
            waiting = Boolean(reg?.waiting);
          }
          if (stop) return;
          const buildChanged = Boolean(remoteBuild && APP_BUILD_ID !== "dev" && remoteBuild !== APP_BUILD_ID);
          const old = waiting || behind(APP_VERSION, remote) || buildChanged;
          setRelease(old ? "old" : "ok");
          if (old) {
            const updated = await applySeamlessUpdate(`${remote}:${remoteBuild}`);
            if (!updated && !stop) setNoteOpen(true);
          }
        })
        .catch(() => {
          if (!stop) setRelease("ok");
        });
    };

    syncOnEntry(true);

    const onVisible = () => {
      if (document.visibilityState === "visible") syncOnEntry(false);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      syncOnEntry(Boolean(event.persisted));
    };
    const onFocus = () => syncOnEntry(false);
    const onOnline = () => syncOnEntry(true);
    const onAppResume = () => syncOnEntry(true);

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("harfaa:app-resume", onAppResume);
    return () => {
      stop = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("harfaa:app-resume", onAppResume);
    };
  }, [ready]);

  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!icon) return;
    icon.href = markSrc(captainMode, brand);
  }, [captainMode, brand]);

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : lang === "ckb" ? "ckb" : "ar";
    document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
  }, [lang]);

  useEffect(() => {
    if (!ready || !needGps || away) return;
    let stop = false;
    let timer = 0;
    const once = () => {
      if (stop || document.visibilityState === "hidden") return;
      void readGps()
        .then((fix) => {
          if (!stop) useApp.getState().setFix(fix);
        })
        .catch(() => undefined);
    };
    const loop = () => {
      if (stop) return;
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") return;
      once();
      const hunting = useApp.getState().requests.some((item) => !item.status || item.status === "sent");
      timer = window.setTimeout(loop, role === "captain" ? 2000 : hunting ? 3000 : 12000);
    };
    loop();
    document.addEventListener("visibilitychange", loop);
    return () => {
      stop = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", loop);
    };
  }, [ready, needGps, away, role]);

  useEffect(() => {
    if (!ready || !role || away) return;
    let stop = false;
    let busy = false;
    let delay = 1500;
    let timer = 0;
    let since = 0;
    async function tick() {
      if (stop || busy) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        delay = Math.min(2000, delay + 400);
        schedule();
        return;
      }
      busy = true;
      const state = useApp.getState();
      const actorPhone = (state.role === "captain" ? state.captain?.phone : state.phone) ?? "";
      if (!/^07\d{9}$/.test(actorPhone.replace(/\s/g, ""))) {
        const current = useApp.getState().liveError;
        if (current.includes("تثبيت هذا الجهاز")) useApp.setState({ liveError: "" });
        busy = false;
        return;
      }
      const key = deviceKey(state.role === "captain" ? "captain" : "customer");
      const slow = window.setTimeout(() => {
        busy = false;
      }, 8000);
      try {
        const rows = await Promise.race([
          state.role === "captain"
            ? pullLiveJobs({
                data: {
                  tradeId: state.captain?.tradeId ?? "",
                  cityId: state.captain?.cityId ?? "",
                  wide: true,
                  captainPhone: state.captain?.phone ?? "",
                  since,
                  deviceKey: key,
                },
              })
            : pullLiveJobs({ data: { phone: state.phone, since, deviceKey: key } }),
          new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("slow")), 7000)),
        ]);
        if (stop) return;
        const current = useApp.getState().liveError;
        if (current.startsWith("⚠️") && !current.includes("اشحن")) useApp.setState({ liveError: "" });
        if (rows.length) {
          useApp.getState().ingestLive(rows);
          const newest = rows.reduce((max, row) => Math.max(max, row.updatedAt || 0), 0);
          if (newest) since = Math.max(0, newest - 1500);
        }
        if (document.visibilityState !== "hidden") {
          if (state.role === "captain") useApp.getState().pingTrip();
          else useApp.getState().pingCustomer();
        }
        const activeOrder =
          state.captainJobs.some((job) => job.status === "accepted") ||
          state.requests.some((job) => job.status === "sent" || job.status === "accepted" || job.status === "arrived" || job.status === "working");
        delay = activeOrder ? 2000 : state.role === "captain" ? 5000 : 8000;
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : "";
        if (message && message !== "slow") {
          const shown = formWarn(message);
          if (shown) useApp.setState({ liveError: shown });
        }
        delay = Math.min(12_000, Math.max(2500, delay + 1500));
      } finally {
        window.clearTimeout(slow);
        busy = false;
        schedule();
      }
    }
    function schedule() {
      if (stop) return;
      window.clearTimeout(timer);
      const hidden = document.visibilityState === "hidden";
      const state = useApp.getState();
      const activeOrder =
        state.captainJobs.some((job) => job.status === "accepted") ||
        state.requests.some((job) => job.status === "sent" || job.status === "accepted" || job.status === "arrived" || job.status === "working");
      const wait = hidden ? (activeOrder ? 20_000 : state.role === "captain" ? 35_000 : 45_000) : delay;
      timer = window.setTimeout(() => void tick(), wait);
    }
    function onShow() {
      if (document.visibilityState !== "visible") {
        schedule();
        return;
      }
      delay = 2000;
      void tick();
    }
    function onOnline() {
      delay = 2000;
      void tick();
    }
    function onMsg(event: MessageEvent) {
      const data = event.data as { type?: string } | null;
      if (!data || (data.type !== "hirfa-pull" && data.type !== "hirfa-open" && data.type !== "harfaa-pull" && data.type !== "harfaa-open")) return;
      if (data.type === "hirfa-open" || data.type === "harfaa-open") {
        useApp.getState().setRole("captain");
        if (!window.location.pathname.startsWith("/captain")) void navigate({ to: "/captain/jobs", replace: true });
      }
      delay = 2000;
      void tick();
    }
    void tick();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", onOnline);
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => {
      stop = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", onOnline);
      navigator.serviceWorker?.removeEventListener("message", onMsg);
    };
  }, [ready, role, away, phone, captainTrade, captainCity, navigate]);

  useEffect(() => {
    if (!ready) return;
    if (path.startsWith("/captain")) {
      if (role !== "captain") setRole("captain");
      return;
    }
    if (path === "/" || path.startsWith("/c/") || path.startsWith("/requests") || path.startsWith("/wallet") || path.startsWith("/saved") || path.startsWith("/m/")) {
      if (role !== "customer") setRole("customer");
    }
  }, [ready, path, role, setRole]);

  useEffect(() => {
    if (!ready || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    if (role === "captain") {
      const captain = useApp.getState().captain;
      if (!captain) return;
      void enableCaptainPush(captain, true).catch(() => undefined);
      return;
    }
    const own = (useApp.getState().phone || "").replace(/\s/g, "");
    if (!/^07\d{9}$/.test(own)) return;
    void enableLivePush({ phone: own, cityId: useApp.getState().cityId }, true).catch(() => undefined);
  }, [ready, role, phone, captainTrade, captainCity]);

  const update = noteOpen ? (
    <ReleaseNote state={release} local={APP_VERSION} latest={latest} onHide={() => setNoteOpen(false)} />
  ) : null;
  if (away) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#fbfaf6] px-6 text-center text-[#123524]">
        <p className="text-2xl font-bold">تم الخروج</p>
        <p className="mt-2 max-w-xs text-sm text-stone">حسابك محفوظ. الرجوع يفتح نسختك ويحدّث موقعك.</p>
        <button
          type="button"
          onClick={() => {
            setAway(false);
            window.dispatchEvent(new Event("harfaa:app-resume"));
            void useApp.getState().locate(true);
          }}
          className="mt-6 h-12 rounded-xl bg-[#146c36] px-6 font-bold text-white"
        >
          رجوع
        </button>
      </div>
    );
  }

  return (
    <div className={cn("phone-fit mx-auto w-full max-w-full overflow-x-hidden min-h-dvh", docked ? "pb-dock" : "pb-nav")}>
      {update}
      <CaptainAlarm active={captainMode} />
      {liveError && (
        <div className="bg-[#9f1d1d] px-4 py-2 text-center text-sm font-semibold text-white">
          <p>{liveError.startsWith("⚠️") ? liveError : `⚠️ ${liveError}`}</p>
          {liveError.includes("اشحن رصيدك") && (
            <Link to="/captain/earn" className="mt-2 inline-flex h-10 items-center rounded-xl bg-white px-4 font-bold text-[#9f1d1d]">
              اشحن رصيدك
            </Link>
          )}
        </div>
      )}
      <header
        onClick={() => {
          if (!toolsVisible) setTools(true);
        }}
        className="sticky top-0 z-20 w-full min-w-0 overflow-hidden border-b border-[#d7e8dc] bg-white/95 pt-[env(safe-area-inset-top,0px)] text-[#123524] backdrop-blur"
      >
        <div
          className={cn(
            "mx-auto flex w-full min-w-0 max-w-6xl items-center justify-between gap-2 px-3 transition-[padding] duration-300",
            toolsVisible ? "py-2" : "py-1.5",
          )}
        >
          <Link
            replace
            to={captainMode ? "/captain" : "/"}
            onClick={(event) => {
              if (!toolsVisible) {
                event.preventDefault();
                setTools(true);
              }
            }}
            className="flex min-w-0 items-center gap-2"
          >
            <Mark
              captain={captainMode}
              className={cn(
                "shrink-0 transition-all duration-300",
                toolsVisible ? "size-11 rounded-[1rem] sm:size-14 sm:rounded-[1.1rem]" : "size-9 rounded-[0.85rem] sm:size-11 sm:rounded-[1rem]",
              )}
            />
            <span className="min-w-0">
              <span className="block leading-none">
                <span className="text-xl font-bold">حرفة</span>
              </span>
              <span className="block truncate text-[11px] text-[#3d6b52]">{captainMode ? t("edition.captain") : t("edition.customer")} · {APP_VERSION}</span>
            </span>
          </Link>
          <div className="flex min-w-0 items-center gap-1 overflow-hidden">
            <nav className="hidden items-center gap-1 md:flex">
              {items.map((item) => {
                const active = item.to === "/" || item.to === "/captain" ? path === item.to : path.startsWith(item.to);
                return (
                  <Link
                    replace
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "harfaa-tap inline-flex h-10 items-center gap-2 rounded-full px-2.5 text-sm font-medium",
                      active ? "bg-[#146c36] text-white shadow-xs" : "text-[#c62828] hover:bg-[#fdeceb]/60",
                    )}
                  >
                    <item.icon className={cn("size-4", active ? "text-white" : "text-[#c62828]")} strokeWidth={2.15} />
                    {t(item.label)}
                    {item.to === badgeTo && badge > 0 && (
                      <span className={cn("rounded-full px-1.5 text-xs", active ? "bg-white text-[#146c36]" : "bg-white text-[#c62828]")}>{badge}</span>
                    )}
                  </Link>
                );
              })}
            </nav>
            <div
              aria-hidden={!toolsVisible}
              className={cn(
                "flex items-center gap-1 transition-all duration-300 ease-out",
                toolsVisible
                  ? "max-w-60 translate-x-0 scale-100 opacity-100"
                  : "pointer-events-none max-w-0 translate-x-2 scale-90 overflow-hidden opacity-0",
              )}
            >
              <SafetyButton
                role={captainMode ? "captain" : "customer"}
                onOpenChange={setSafetyOpen}
                tabIndex={toolsVisible ? 0 : -1}
              />
              <CityButton onOpenChange={setCityOpen} tabIndex={toolsVisible ? 0 : -1} />
              <Link
                replace
                to="/settings"
                tabIndex={toolsVisible ? 0 : -1}
                aria-label={t("settings.title")}
                className={cn(
                  "harfaa-tap group relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full transition-all duration-300 sm:size-11",
                  path.startsWith("/settings")
                    ? "bg-gradient-to-br from-[#f0c014] via-[#e2ae12] to-[#c98f06] text-[#10233d] ring-2 ring-[#146c36]/35 shadow-[0_4px_14px_rgba(240,192,20,0.45)]"
                    : "bg-gradient-to-br from-[#198242] via-[#146c36] to-[#0d4a25] text-[#fff8e1] ring-1 ring-[#f0c014]/70 shadow-[0_3px_10px_rgba(20,108,54,0.28)] hover:brightness-110",
                )}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0.5 rounded-full border border-white/25"
                />
                <HarfaaSettingsIcon className="relative z-10 size-[21px] transition-transform duration-500 ease-out group-hover:rotate-90 group-active:rotate-45" />
              </Link>
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full min-w-0 max-w-none overflow-x-hidden px-3 py-3 sm:max-w-6xl sm:px-5 sm:py-4">{children}</main>
      <InstallBar />
      <nav className="fixed inset-x-0 bottom-0 z-40 w-full overflow-hidden border-t border-line bg-paper nav-safe md:hidden">
        <ul className={cn("grid", items.length >= 5 ? "grid-cols-5" : items.length > 3 ? "grid-cols-4" : "grid-cols-3")}>
          {items.map((item) => {
            const active = item.to === "/" || item.to === "/captain" ? path === item.to : path.startsWith(item.to);
            return (
              <li key={item.to}>
                <Link
                  replace
                  to={item.to}
                  className={cn("harfaa-tap relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium", active ? "text-[#146c36]" : "text-[#c62828]")}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="harfaa-chip-in absolute top-0 h-0.5 w-8 rounded-b-full bg-[#146c36]"
                    />
                  )}
                  <item.icon className={cn("size-5 transition-transform duration-200", active && "scale-110")} strokeWidth={2.15} />
                  {t(item.label)}
                  {item.to === badgeTo && badge > 0 && (
                    <span className={cn("absolute top-2 end-1/4 rounded-full px-1.5 text-[10px] text-white", active ? "bg-[#146c36]" : "bg-[#c62828]")}>{badge}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <RegisterDialog />
    </div>
  );
}

function installedApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  );
}

function InstallBar() {
  const [mode, setMode] = useState<"android" | "ios" | null>(null);
  const prompt = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (installedApp() || localStorage.getItem("harfaa-install-hide") === "1" || localStorage.getItem("hirfa-install-hide") === "1") return;
    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const safari = ios && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
    if (safari) setMode("ios");
    const onPrompt = (event: Event) => {
      event.preventDefault();
      prompt.current = event as BeforeInstallPromptEvent;
      setMode("android");
    };
    const onInstalled = () => setMode(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!mode) return null;

  return (
    <div
      className="fixed inset-x-3 z-50 rounded-2xl bg-[#C89612] px-3 py-3 text-[#10233d] shadow-lg"
      style={{ bottom: "calc(5.4rem + env(safe-area-inset-bottom, 0px))" }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">ثبّت تطبيق حرفة</p>
          {mode === "ios" ? (
            <ol className="mt-2 grid gap-1.5 text-xs font-medium leading-5">
              <li className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#10233d] text-[11px] font-bold text-white">1</span>
                اضغط زر المشاركة ↑ في سفاري
              </li>
              <li className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#10233d] text-[11px] font-bold text-white">2</span>
                ثم «إضافة إلى الشاشة الرئيسية»
              </li>
            </ol>
          ) : (
            <p className="mt-0.5 text-xs font-medium leading-5">يفتح التثبيت الرسمي على هاتفك.</p>
          )}
        </div>
        {mode === "android" && (
          <button
            type="button"
            onClick={() => {
              const event = prompt.current;
              if (!event) return;
              void event.prompt().then(() => event.userChoice).then((choice) => {
                if (choice.outcome === "accepted") setMode(null);
              });
            }}
            className="h-10 shrink-0 rounded-xl bg-[#10233d] px-4 text-sm font-bold text-white"
          >
            تثبيت
          </button>
        )}
        <button
          type="button"
          aria-label="إغلاق"
          onClick={() => {
            localStorage.setItem("harfaa-install-hide", "1");
            setMode(null);
          }}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-black/15 text-sm font-bold"
        >
          ×
        </button>
      </div>
    </div>
  );
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function behind(local: string, remote: string) {
  const a = local.split(".").map((part) => Number(part) || 0);
  const b = remote.split(".").map((part) => Number(part) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) < (b[i] ?? 0)) return true;
    if ((a[i] ?? 0) > (b[i] ?? 0)) return false;
  }
  return false;
}

function ReleaseNote({
  state,
  local,
  latest,
  onHide,
}: {
  state: "check" | "ok" | "old";
  local: string;
  latest: string;
  onHide: () => void;
}) {
  const old = state === "old";
  return (
    <div className={old ? "bg-[#9f1d1d] px-4 py-3 text-white" : state === "ok" ? "bg-[#146c36] px-4 py-3 text-white" : "bg-[#1a4f86] px-4 py-3 text-white"}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <p className="text-sm font-bold">
          {state === "check"
            ? "جاري التأكد: هل التطبيق محدّث؟"
            : old
              ? `التطبيق غير محدّث. نسختك ${local} والمتوفر ${latest}.`
              : `التطبيق محدّث · ${local}`}
        </p>
        <div className="flex shrink-0 gap-2">
          {old && (
            <button
              type="button"
              onClick={() => {
                void applySeamlessUpdate(`${latest}:${Date.now()}`).then((ok) => {
                  if (!ok) window.location.reload();
                });
              }}
              className="h-9 rounded-lg bg-white px-3 text-sm font-bold text-[#9f1d1d]"
            >
              تحديث
            </button>
          )}
          {state !== "check" && (
            <button type="button" onClick={onHide} className="h-9 rounded-lg bg-black/20 px-3 text-sm font-bold">
              إغلاق
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
