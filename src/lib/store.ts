import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { askHere, chooseFix, kmBetween, type Point } from "@/lib/geo";
import { CITIES, TRADES, cityPoint, makerById, sameTrade } from "@/data/catalog";
import { APP_FEE_RATE, appFeeSplit } from "@/lib/app-admin";
import { LOW_WALLET_MESSAGE, cashCommission, requestsClosed } from "@/lib/credit";
import { pulseLive, pushLiveJob, saveCaptainScore, type LiveJob } from "@/lib/live-jobs";
import { finishWork, confirmWork } from "@/lib/order-life-api";
import { resumeAccess } from "@/lib/access";
import { deviceKey, forgetEdition } from "@/lib/device-key";
import { forgetKept, readKeptCaptain, readKeptCustomer, rememberPersist } from "@/lib/form-keep";
import { holdCredit, settleCash } from "@/lib/wallet";
import { shouldTakeLive } from "@/lib/live-sync";
import { billUnit, meterDue } from "@/lib/format";
import { saveMember } from "@/lib/members";
import { FREE_GUEST_VISITS, customerVisits, meetOf, shopVisit, type MeetWay } from "@/lib/visit";
import { tripExpired, withoutOldTrip } from "@/lib/trip-keep";
import { pointsNear, RADAR_KM } from "@/lib/match";
import { heartbeat, holdSearch, releaseSearch, setRadar, startSearch } from "@/lib/match-api";
import { reportFault } from "@/lib/faults";
import { type PriceBid } from "@/lib/deal";
import { canFinishStage, distanceFareTrade, normalizeLiveStatus } from "@/lib/order-status";
import type { MatchOfferCard } from "@/lib/match-types";
import {
  enqueueOfflineLive,
  isSealedEnvelope,
  readOfflineLiveQueue,
  removeOfflineLive,
  sealLocalEnvelope,
  unsealLocalEnvelope,
  wipeClientSensitiveState,
} from "@/lib/local-vault";

export const WHEN_OPTIONS = [
  { id: "today", label: "اليوم" },
  { id: "tomorrow", label: "غداً" },
  { id: "week", label: "هذا الأسبوع" },
] as const;

export type WhenId = (typeof WHEN_OPTIONS)[number]["id"];

export type CaptainProfile = {
  name: string;
  phone: string;
  tradeId: string;
  cityId: string;
  area: string;
  price: number;
  years: number;
  bio: string;
  available: boolean;
  offer: number;
  rating: number;
  ratingCount: number;
  age?: number;
  fitness?: string;
  photo?: string;
  revision?: number;
  papersAt?: number;
  wallet?: number;
  pending?: number;
  guestVisits?: number;
  level?: number;
  excellent?: boolean;
  byTime?: boolean;
  vehicle?: {
    kind: string;
    make?: string;
    model: string;
    year?: string;
    color: string;
    plate: string;
    load?: string;
    licenseClass?: string;
    chassis: string;
    holder: "owner" | "driver";
    docName: string;
    sentAt: number;
    service?: string;
  };
};

export type CaptainJob = {
  id: string;
  requestId?: string;
  customerName: string;
  phone: string;
  area: string;
  cityId: string;
  when: WhenId;
  note: string;
  tradeId: string;
  lat: number | null;
  lng: number | null;
  deviceLat?: number | null;
  deviceLng?: number | null;
  pinned?: boolean;
  receiverName?: string;
  receiverPhone?: string;
  captainLat?: number | null;
  captainLng?: number | null;
  rating: number | null;
  guestRating?: number | null;
  prize?: number | null;
  ranked?: boolean;
  failReason: string;
  quote: number | null;
  bids?: PriceBid[];
  hardship?: boolean;
  feeRef?: string;
  entry?: boolean;
  workAt?: number;
  pausedAt?: number | null;
  pausedMs?: number;
  earned?: number | null;
  byTime?: boolean;
  closing?: boolean;
  customerEnd?: boolean;
  disputeBy?: "customer" | "captain";
  disputeReason?: string;
  disputeState?: "" | "open" | "agreed" | "admin";
  cue?: string;
  life?: string;
  finishedAt?: number | null;
  finishedBy?: string;
  confirmedAt?: number | null;
  confirmedBy?: string;
  stage: "confirm" | "offer" | "ask" | "fee" | "go" | "arrived" | "pay" | "work";
  status: "new" | "accepted" | "done" | "declined" | "cancelled";
  createdAt: number;
  source: "seed" | "customer";
  urgent?: boolean;
  meet?: MeetWay;
  syncedAt?: number;
  serverAt?: number;
};

export type JobRequest = {
  id: string;
  makerId: string | null;
  makerName: string | null;
  makerPhone?: string | null;
  makerPhoto?: string | null;
  tradeId: string;
  cityId: string;
  area: string;
  when: WhenId;
  note: string;
  phone: string;
  customerName: string;
  lat: number | null;
  lng: number | null;
  deviceLat?: number | null;
  deviceLng?: number | null;
  pinned?: boolean;
  receiverName?: string;
  receiverPhone?: string;
  status: "sent" | "accepted" | "arrived" | "working" | "done" | "cancelled" | "declined";
  rating: number | null;
  customerRating?: number | null;
  guestRating?: number | null;
  prizeTaken?: boolean;
  failReason: string;
  quote?: number | null;
  bids?: PriceBid[];
  hardship?: boolean;
  offer?: number;
  captainLat?: number | null;
  captainLng?: number | null;
  rig?: string;
  entry?: boolean;
  workAt?: number;
  pausedAt?: number | null;
  pausedMs?: number;
  earned?: number | null;
  byTime?: boolean;
  closing?: boolean;
  customerEnd?: boolean;
  disputeBy?: "customer" | "captain";
  disputeReason?: string;
  disputeState?: "" | "open" | "agreed" | "admin";
  cue?: string;
  life?: string;
  finishedAt?: number | null;
  finishedBy?: string;
  confirmedAt?: number | null;
  confirmedBy?: string;
  stage?: "confirm" | "offer" | "ask" | "fee" | "go" | "arrived" | "pay" | "work";
  wayHeard?: boolean;
  urgent?: boolean;
  meet?: MeetWay;
  paidOnline?: boolean;
  paidOnlineAmount?: number;
  paidOnlineNet?: number;
  paidOnlineFee?: number;
  paidOnlineAt?: number;
  syncedAt?: number;
  serverAt?: number;
  createdAt: number;
};

type Draft = Omit<JobRequest, "id" | "createdAt" | "status" | "rating" | "failReason" | "lat" | "lng"> & {
  pin?: Point | null;
  remote?: boolean;
};

export type WalletTopUp = {
  id: string;
  reference: string;
  image: string;
  createdAt: number;
  status: "pending";
};
export type ThemeMode = "light" | "dark" | "auto";
export type AccountRole = "customer" | "captain" | null;
export type Lang = "ar" | "en" | "ckb";
export type FontSize = "md" | "lg" | "xl";
export type PayMethod = "qi" | "zain" | "asia" | "card" | "cash" | "trial";

export function droppedName(_name: string) {
  return false;
}

export function maskPayRef(method: PayMethod, reference: string) {
  if (method === "card") return "بطاقة";
  if (method === "trial") return "اتفاق";
  const digits = reference.replace(/\D/g, "");
  if (digits.length >= 4) {
    if (method === "qi") return "كي";
    if (method === "zain") return "زين كاش";
    if (method === "asia") return "آسيا حوالة";
    return "مدفوع";
  }
  return reference.replace(/\d/g, "").trim().slice(0, 24) || "مدفوع";
}

export const PAY_METHODS: { id: PayMethod; label: string }[] = [
  { id: "qi", label: "كي كارد" },
  { id: "zain", label: "زين كاش" },
  { id: "asia", label: "آسيا حوالة" },
  { id: "cash", label: "نقداً للكابتن" },
];

export type Payment = {
  id: string;
  makerId: string;
  makerName: string;
  makerPhone: string;
  tradeName: string;
  cityName: string;
  area: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  method: PayMethod;
  reference: string;
  note: string;
  createdAt: number;
  feeRate: number;
  fee: number;
  captainNet: number;
  feeAccount: string;
  feeDeducted: boolean;
  requestId?: string;
};

type Store = {
  cityId: string;
  customerName: string;
  phone: string;
  registeredAt: number | null;
  saved: string[];
  requests: JobRequest[];
  payments: Payment[];
  topUps: WalletTopUp[];
  captain: CaptainProfile | null;
  captainJobs: CaptainJob[];
  openOffers: MatchOfferCard[];
  gateOpen: boolean;
  pendingTrade: string | null;
  theme: ThemeMode;
  lang: Lang;
  font: FontSize;
  qiCard: string;
  hidden: string[];
  preferred: string[];
  sounds: boolean;
  vibrate: boolean;
  smartNotify: boolean;
  searchKm: number;
  nationwide: boolean;
  role: AccountRole;
  feeRate: number;
  trialOpen: boolean;
  customerWallet: number;
  customerScore: number;
  customerVotes: number;
  customerExcellent: boolean;
  here: Point | null;
  hereAccuracy: number | null;
  homePin: Point | null;
  homeLabel: string;
  subPin: Point | null;
  locating: boolean;
  locateError: string;
  liveError: string;
  away: boolean;
  setCity: (id: string) => void;
  toggleSaved: (id: string) => void;
  addRequest: (draft: Draft) => string;
  setMeet: (requestId: string, meet: MeetWay) => void;
  removeRequest: (id: string) => void;
  addPayment: (draft: Omit<Payment, "id" | "createdAt" | "feeRate" | "fee" | "captainNet" | "feeAccount" | "feeDeducted">) => string;
  setCaptain: (captain: CaptainProfile | null) => void;
  setOpenOffers: (offers: MatchOfferCard[]) => void;
  setAvailable: (available: boolean) => void;
  setOffer: (offer: number) => void;
  setSearchKm: (km: number) => void;
  setNationwide: (nationwide: boolean) => void;
  setJobStatus: (id: string, status: CaptainJob["status"]) => void;
  acceptJob: (id: string) => boolean;
  declineJob: (id: string) => void;
  confirmQuote: (id: string, amount: number, hardship?: boolean) => void;
  lockDeal: (requestId: string, amount?: number) => void;
  confirmYes: (id: string) => void;
  signalArrival: (id: string) => void;
  sayCue: (id: string, cue: string) => void;
  submitFeeRef: (id: string, ref: string) => void;
  markArrived: (id: string) => void;
  pauseWork: (id: string) => void;
  repostJob: (id: string) => void;
  allowEntry: (requestId: string) => void;
  noteFail: (requestId: string, reason: string) => void;
  lockForFee: (id: string) => void;
  payWorkFee: (id: string) => void;
  completeJob: (id: string) => void;
  askClose: (id: string) => void;
  agreeEnd: (id: string) => void;
  keepWorking: (id: string) => void;
  openDispute: (id: string, reason: string, by: "customer" | "captain") => void;
  answerDispute: (id: string, agree: boolean, by: "customer" | "captain") => void;
  rateCaptain: (requestId: string, stars: number) => void;
  rateCustomer: (id: string, stars: number) => void;
  cancelJob: (id: string, reason: string) => void;
  breakDeal: (id: string) => void;
  cancelRequest: (id: string) => Promise<void>;
  pingTrip: () => void;
  pingCustomer: () => void;
  setFix: (fix: { lat: number; lng: number; accuracy: number }) => void;
  setHomePin: (pin: Point | null, label?: string) => void;
  setSubPin: (pin: Point | null) => void;
  ingestLive: (rows: LiveJob[]) => boolean;
  resyncRequests: () => void;
  markWayHeard: (id: string) => void;
  openGate: (tradeId?: string | null) => void;
  closeGate: () => void;
  register: (customerName: string, phone: string, address?: string) => void;
  setTheme: (theme: ThemeMode) => void;
  setLang: (lang: Lang) => void;
  setFont: (font: FontSize) => void;
  addTopUp: (draft: { reference: string; image: string }) => string;
  hideCard: (id: string) => void;
  togglePreferred: (name: string) => void;
  setPreferred: (names: string[]) => void;
  setSounds: (sounds: boolean) => void;
  setVibrate: (vibrate: boolean) => void;
  setSmartNotify: (smartNotify: boolean) => void;
  setRole: (role: AccountRole) => void;
  setFeeRate: (feeRate: number) => void;
  setTrialOpen: (trialOpen: boolean) => void;
  buyCard: (amount: number) => string;
  chargeLevel: () => "ok" | "low" | "max";
  setAway: (away: boolean) => void;
  clearDevice: () => void;
  eraseLocal: () => void;
  locate: (force?: boolean) => Promise<Point | null>;
};

function requestAsJob(req: JobRequest): CaptainJob {
  return {
    id: `j${req.id}`,
    requestId: req.id,
    customerName: req.customerName,
    phone: req.phone,
    area: req.area,
    cityId: req.cityId,
    when: req.when,
    note: req.note,
    tradeId: req.tradeId,
    lat: req.lat,
    lng: req.lng,
    deviceLat: req.deviceLat ?? null,
    deviceLng: req.deviceLng ?? null,
    rating: req.rating,
    failReason: req.failReason,
    quote: req.quote ?? null,
    hardship: Boolean(req.hardship),
    stage: req.stage ?? "confirm",
    status: req.status === "sent" ? "new" : req.status === "working" ? "accepted" : req.status === "arrived" ? "accepted" : req.status,
    createdAt: req.createdAt,
    source: "customer",
    urgent: req.urgent,
    meet: req.meet,
    pinned: Boolean(req.pinned),
    receiverName: req.receiverName || "",
    receiverPhone: req.receiverPhone || "",
    entry: req.entry,
    workAt: req.workAt,
    pausedAt: req.pausedAt ?? null,
    pausedMs: req.pausedMs ?? 0,
    earned: req.earned ?? null,
    byTime: req.byTime,
    closing: req.closing,
    customerEnd: req.customerEnd,
    disputeBy: req.disputeBy,
    disputeReason: req.disputeReason,
    disputeState: req.disputeState,
    cue: req.cue,
    life: req.life,
    finishedAt: req.finishedAt ?? null,
    finishedBy: req.finishedBy ?? "",
    confirmedAt: req.confirmedAt ?? null,
    confirmedBy: req.confirmedBy ?? "",
    guestRating: req.guestRating ?? null,
    syncedAt: req.syncedAt,
  };
}

function requestStatusOf(job: { status?: string; stage?: string }): JobRequest["status"] {
  if (job.status === "declined") return "declined";
  if (job.status === "cancelled") return "cancelled";
  if (job.status === "done") return "done";
  if (job.status === "new" || job.status === "searching" || job.status === "offered" || job.status === "matched") return "sent";
  if (job.stage === "arrived") return "arrived";
  if (job.stage === "pay" || job.stage === "work") return "working";
  return "accepted";
}

function ratingPrize(stars: number) {
  if (stars >= 5) return 5000;
  if (stars === 4) return 2500;
  if (stars === 3) return 1000;
  return 0;
}

function publicRig(vehicle: CaptainProfile["vehicle"]) {
  if (!vehicle?.plate) return "";
  const who = vehicle.holder === "driver" ? "سائق بعقد" : "المالك";
  return [
    vehicle.kind,
    vehicle.make,
    vehicle.model,
    vehicle.year,
    vehicle.color,
    `لوحة ${vehicle.plate}`,
    vehicle.load ? `حمولة ${vehicle.load}` : "",
    vehicle.licenseClass ? `إجازة ${vehicle.licenseClass}` : "",
    who,
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 240);
}

function shareLive(job: CaptainJob, maker?: { id: string | null; name: string | null }, ownerPhone?: string) {
  if (typeof window === "undefined" || job.source !== "customer" || !job.requestId) return;
  const state = useApp.getState();
  const captain = state.captain;
  const role = state.role;
  const fallbackPhone = role !== "captain" ? state.phone.replace(/\s/g, "") : "";
  const kept =
    ownerPhone && /^07\d{9}$/.test(ownerPhone)
      ? ownerPhone
      : /^07\d{9}$/.test(job.phone)
        ? job.phone
        : /^07\d{9}$/.test(fallbackPhone)
          ? fallbackPhone
          : "";
  const row: LiveJob = {
    id: job.requestId,
    tradeId: job.tradeId,
    cityId: job.cityId,
    phone: job.phone,
    ownerPhone: kept,
    customerName: job.customerName,
    area: job.area,
    when: job.when,
    note: job.note,
    makerId: role === "captain" ? maker?.id ?? captain?.phone ?? null : maker?.id ?? null,
    makerName: maker?.name ?? captain?.name ?? null,
    urgent: Boolean(job.urgent),
    pinned: Boolean(job.pinned),
    receiverName: job.receiverName || "",
    receiverPhone: job.receiverPhone || "",
    lat: tripExpired(job.createdAt) ? null : job.lat,
    lng: tripExpired(job.createdAt) ? null : job.lng,
    deviceLat: role === "customer" ? state.here?.lat ?? job.lat ?? null : job.deviceLat ?? null,
    deviceLng: role === "customer" ? state.here?.lng ?? job.lng ?? null : job.deviceLng ?? null,
    captainLat: tripExpired(job.createdAt)
      ? null
      : (() => {
          const here = state.here;
          return role === "captain" && here ? here.lat : job.captainLat ?? null;
        })(),
    captainLng: tripExpired(job.createdAt)
      ? null
      : (() => {
          const here = state.here;
          return role === "captain" && here ? here.lng : job.captainLng ?? null;
        })(),
    status: job.status,
    stage: job.stage,
    quote: job.quote,
    bids: job.bids ?? [],
    hardship: Boolean(job.hardship),
    offer: role === "captain" ? captain?.offer ?? 0 : 0,
    failReason: job.failReason,
    rating: job.rating,
    guestRating: job.guestRating ?? null,
    prize: job.prize ?? null,
    feeRef: job.feeRef ?? "",
    entry: Boolean(job.entry),
    workAt: job.workAt ?? null,
    pausedAt: job.pausedAt ?? null,
    pausedMs: job.pausedMs ?? 0,
    earned: job.earned ?? null,
    byTime: job.byTime,
    closing: job.closing,
    customerEnd: job.customerEnd,
    disputeBy: job.disputeBy,
    disputeReason: job.disputeReason,
    disputeState: job.disputeState,
    cue: job.cue,
    life: job.life,
    finishedAt: job.finishedAt ?? null,
    finishedBy: job.finishedBy ?? "",
    confirmedAt: job.confirmedAt ?? null,
    confirmedBy: job.confirmedBy ?? "",
    rig: role === "captain" ? publicRig(captain?.vehicle) : "",
    meet: job.meet,
    touch: role === "captain" ? "captain" : "customer",
    createdAt: job.createdAt,
    updatedAt: job.syncedAt ?? job.createdAt,
  };
  return sendLive(row);
}

export function replayCustomerRequest(id: string) {
  const req = useApp.getState().requests.find((item) => item.id === id);
  if (!req) return Promise.resolve();
  return Promise.resolve(shareLive(requestAsJob(req)));
}

function faultText(reason: unknown) {
  if (reason instanceof Error && reason.message) return reason.message;
  if (typeof reason === "string") return reason;
  if (reason && typeof reason === "object" && "message" in reason) return String((reason as { message: unknown }).message ?? "");
  return "";
}

function isTransientNetworkError(message: string) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return !message || /network|fetch|failed|offline|timeout|aborted|load|اتصال|إنترنت|شبكة|تعذر/i.test(message);
}

let flushingOffline = false;

export async function flushOfflineLiveQueue() {
  if (typeof window === "undefined" || flushingOffline) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const queued = readOfflineLiveQueue<LiveJob>();
  if (!queued.length) return;
  flushingOffline = true;
  try {
    for (const item of [...queued].reverse()) {
      const kind = item.row.touch === "captain" ? "captain" : "customer";
      const key = deviceKey(kind);
      try {
        await pushLiveJob({ data: { ...item.row, deviceKey: key } });
        if (item.startSearchAfterSync) {
          const cleanPhone = String(item.row.phone || item.row.ownerPhone || "").replace(/\s/g, "");
          await startSearch({
            data: { orderId: item.row.id, deviceKey: key, clientKey: item.row.id, phone: cleanPhone },
          }).catch(() => undefined);
        }
        removeOfflineLive(item.id);
        useApp.setState({ liveError: "" });
      } catch (reason) {
        const msg = faultText(reason);
        if (!isTransientNetworkError(msg)) {
          removeOfflineLive(item.id);
        }
      }
    }
  } finally {
    flushingOffline = false;
  }
}

async function sendLive(row: LiveJob, options?: { startSearchAfterSync?: boolean }) {
  const kind = row.touch === "captain" ? "captain" : "customer";
  const push = (key = deviceKey(kind)) => pushLiveJob({ data: { ...row, deviceKey: key } });
  try {
    await push();
    removeOfflineLive(row.id);
    useApp.setState({ liveError: "" });
  } catch (reason) {
    const message = faultText(reason);
    if (/سجل الدخول|غير معروف|أُلغي|الجلسة|مرفوض|مؤمَّن|مقفلة/.test(message)) {
      const state = useApp.getState();
      const phone = (kind === "captain" ? state.captain?.phone : state.phone) || state.phone || "";
      const clean = phone.replace(/\s/g, "");
      if (/^07\d{9}$/.test(clean)) {
        try {
          const nextKey = kind === "captain"
            ? await import("@/lib/device-key").then(({ captainDeviceKey }) => captainDeviceKey(clean).catch(() => deviceKey(kind)))
            : deviceKey(kind);
          await resumeAccess({ data: { phone: clean, deviceKey: nextKey } });
          await push(nextKey);
          removeOfflineLive(row.id);
          useApp.setState({ liveError: "" });
          return;
        } catch {
          /* الجلسة ما رجعت */
        }
      }
    }
    if (isTransientNetworkError(message)) {
      enqueueOfflineLive(row, { startSearchAfterSync: options?.startSearchAfterSync });
      useApp.setState({ liveError: "انقطع الإنترنت مؤقتاً — حُفظ طلبك وسيُرسل تلقائياً عند عودة الشبكة." });
      return;
    }
    const customer = kind !== "captain";
    const shown = !message || message.length >= 160 ? "" : customer && /غير معروف/.test(message) ? "" : message;
    useApp.setState({ liveError: shown });
  }
}

function pulsePoint(
  id: string,
  touch: "captain" | "customer",
  coords: { lat?: number | null; lng?: number | null; captainLat?: number | null; captainLng?: number | null },
  phone: string,
  makerId: string,
) {
  void pulseLive({
    data: {
      id,
      touch,
      phone,
      makerId,
      lat: coords.lat ?? null,
      lng: coords.lng ?? null,
      captainLat: coords.captainLat ?? null,
      captainLng: coords.captainLng ?? null,
      deviceKey: deviceKey(touch),
    },
  }).catch(() => undefined);
}

function storeKey() {
  if (typeof window === "undefined") return "harfaa-customer-v1";
  const host = window.location.hostname;
  const captainHost = host === "captain.harfaa.com" || host === "captain.herfa.com";
  const captain = captainHost || window.location.pathname.startsWith("/captain") || /(?:\?|&)edition=captain(?:&|$)/.test(window.location.search);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return captain && standalone ? "harfaa-captain-v1" : "harfaa-customer-v1";
}

export const useApp = create<Store>()(
  persist(
    (set, get) => ({
      cityId: "baghdad",
      customerName: "",
      phone: "",
      registeredAt: null,
      saved: [],
      requests: [],
      payments: [],
      topUps: [],
      captain: null,
      captainJobs: [],
      openOffers: [],
      gateOpen: false,
      pendingTrade: null,
      theme: "auto",
      lang: "ar",
      font: "md",
      qiCard: "",
      hidden: [],
      preferred: [],
      sounds: true,
      vibrate: false,
      smartNotify: true,
      searchKm: RADAR_KM,
      nationwide: false,
      role: null,
      feeRate: APP_FEE_RATE,
      trialOpen: false,
      customerWallet: 0,
      customerScore: 0,
      customerVotes: 0,
      customerExcellent: false,
      here: null,
      hereAccuracy: null,
      homePin: null,
      homeLabel: "",
      subPin: null,
      locating: false,
      locateError: "",
      liveError: "",
      away: false,
      setCity: (cityId) => set({ cityId }),
      toggleSaved: (id) =>
        set({
          saved: get().saved.includes(id) ? get().saved.filter((x) => x !== id) : [id, ...get().saved],
        }),
      addRequest: (draft) => {
        const id = `r${Date.now().toString(36)}`;
        const createdAt = Date.now();
        const remote = Boolean(draft.remote);
        const pin = remote ? draft.pin ?? get().subPin : draft.pin ?? get().here ?? cityPoint(draft.cityId);
        const isShop = draft.meet === "shop";
        const named = draft.makerId ? makerById(draft.makerId) : undefined;
        const autoAcceptShop = isShop && Boolean(draft.makerId || named);
        const initialStatus = autoAcceptShop ? ("accepted" as const) : ("sent" as const);
        const initialStage = autoAcceptShop ? ("go" as const) : ("confirm" as const);
        const captainLat = named?.lat ?? (draft as { captainLat?: number | null }).captainLat ?? null;
        const captainLng = named?.lng ?? (draft as { captainLng?: number | null }).captainLng ?? null;
        const makerName = named?.name ?? draft.makerName ?? null;
        const makerPhone = named?.phone ?? (draft as { makerPhone?: string | null }).makerPhone ?? null;
        const job: CaptainJob = {
          id: `j${id}`,
          requestId: id,
          customerName: draft.customerName,
          phone: draft.phone,
          area: draft.area,
          cityId: draft.cityId,
          when: draft.when,
          note: draft.note,
          tradeId: draft.tradeId,
          urgent: Boolean(draft.urgent),
          meet: draft.meet,
          lat: pin?.lat ?? null,
          lng: pin?.lng ?? null,
          pinned: remote,
          receiverName: (draft.receiverName || "").trim().slice(0, 80),
          receiverPhone: /^07\d{9}$/.test((draft.receiverPhone || "").replace(/\s/g, "")) ? (draft.receiverPhone || "").replace(/\s/g, "") : "",
          rating: null,
          failReason: "",
          quote: draft.quote ?? null,
          byTime: draft.byTime,
          bids: draft.quote && draft.quote > 0 ? [{ amount: Math.round(draft.quote), by: "customer", at: createdAt, kind: "ask" }] : [],
          stage: initialStage,
          status: autoAcceptShop ? "accepted" : "new",
          createdAt,
          source: "customer",
          syncedAt: createdAt,
          captainLat,
          captainLng,
        };
        set({
          customerName: draft.customerName,
          phone: draft.phone,
          requests: [
            {
              ...draft,
              id,
              createdAt,
              lat: job.lat,
              lng: job.lng,
              pinned: job.pinned,
              status: initialStatus,
              stage: initialStage,
              makerName,
              makerPhone,
              captainLat,
              captainLng,
              rating: null,
              failReason: "",
              syncedAt: createdAt,
            },
            ...get().requests,
          ],
          liveError: "",
        });
        holdSearch(id);
        void Promise.resolve(sendLive({
          id,
          tradeId: job.tradeId,
          cityId: job.cityId,
          phone: job.phone,
          ownerPhone: job.phone,
          customerName: job.customerName,
          area: job.area,
          when: job.when,
          note: job.note,
          makerId: null,
          makerName: makerName,
          urgent: Boolean(job.urgent),
          pinned: Boolean(job.pinned),
          receiverName: job.receiverName || "",
          receiverPhone: job.receiverPhone || "",
          lat: job.lat,
          lng: job.lng,
          deviceLat: get().here?.lat ?? job.lat ?? null,
          deviceLng: get().here?.lng ?? job.lng ?? null,
          captainLat: job.captainLat ?? null,
          captainLng: job.captainLng ?? null,
          status: job.status,
          stage: job.stage,
          quote: job.quote,
          bids: job.bids ?? [],
          hardship: Boolean(job.hardship),
          offer: 0,
          failReason: job.failReason,
          rating: job.rating,
          guestRating: null,
          prize: null,
          feeRef: "",
          entry: false,
          workAt: null,
          pausedAt: null,
          pausedMs: 0,
          earned: null,
          byTime: job.byTime,
          closing: false,
          customerEnd: false,
          cue: "",
          meet: job.meet,
          touch: "customer",
          createdAt: job.createdAt,
          updatedAt: job.createdAt,
        }, { startSearchAfterSync: true }))
          .then(() => {
            if (typeof navigator !== "undefined" && navigator.onLine === false) return;
            return startSearch({ data: { orderId: id, deviceKey: deviceKey(), clientKey: id, phone: draft.phone.replace(/\s/g, "") } });
          })
          .catch((reason) => {
            const message = faultText(reason) || "تعذر بدء البحث.";
            if (isTransientNetworkError(message)) {
              set({ liveError: "حُفظ طلبك محلياً وسيستكمل البحث تلقائياً فور عودة الإنترنت." });
              return;
            }
            set({ liveError: message });
            void reportFault({ data: { message, path: "/requests" } });
          })
          .finally(() => releaseSearch(id));
        return id;
      },
      setMeet: (requestId, meet) => {
        const requests = get().requests.map((item) => (item.id === requestId ? { ...item, meet } : item));
        const captainJobs = get().captainJobs.map((item) => (item.requestId === requestId || item.id === requestId ? { ...item, meet } : item));
        set({ requests, captainJobs });
        const request = requests.find((item) => item.id === requestId);
        const job = captainJobs.find((item) => item.requestId === requestId || item.id === requestId) ?? (request ? requestAsJob({ ...request, meet }) : undefined);
        if (job) shareLive({ ...job, meet });
      },
      removeRequest: (id) => set({ requests: get().requests.filter((r) => r.id !== id) }),
      addPayment: (draft) => {
        const id = `DJIQ-${Date.now().toString(36).toUpperCase()}`;
        const split = appFeeSplit(draft.amount, get().feeRate);
        set({
          payments: [
            {
              ...draft,
              reference: maskPayRef(draft.method, draft.reference),
              id,
              createdAt: Date.now(),
              ...split,
              feeAccount: "",
              feeDeducted: true,
            },
            ...get().payments,
          ],
        });
        return id;
      },
      setCaptain: (captain) => {
        if (!captain) {
          forgetKept("captain");
          const phone = (get().captain?.phone ?? "").replace(/\s/g, "");
          set({ captain: null, role: "customer", captainJobs: [] });
          if (/^07\d{9}$/.test(phone)) {
            void (async () => {
              const { captainDeviceKey } = await import("@/lib/device-key");
              const key = await captainDeviceKey(phone);
              await setRadar({ data: { radarEnabled: false, smartAlertsEnabled: false, deviceKey: key } }).catch(() => undefined);
            })();
          }
          return;
        }
        const jobs = get().captainJobs.filter((job) => job.source !== "seed" && !job.id.startsWith("seed-"));
        set({
          role: "captain",
          captain,
          captainJobs: jobs,
          registeredAt: get().registeredAt ?? Date.now(),
        });
        if (/^07\d{9}$/.test(captain.phone)) {
          void import("@/lib/phone").then(({ rememberCaptainPhone }) => rememberCaptainPhone(captain.phone));
          void (async () => {
            const { captainDeviceKey } = await import("@/lib/device-key");
            const key = await captainDeviceKey(captain.phone);
            void saveCaptainScore({ data: { phone: captain.phone, tradeId: captain.tradeId, deviceKey: key } }).catch(() => undefined);
            try {
              await saveMember({
                data: {
                  phone: captain.phone,
                  name: captain.name,
                  role: "captain",
                  tradeId: captain.tradeId,
                  cityId: captain.cityId,
                  address: captain.area,
                  age: captain.age ?? null,
                  fitness: captain.fitness ?? "",
                  photo: captain.photo ?? "",
                  deviceKey: key,
                },
              });
              await setRadar({ data: { radarEnabled: true, smartAlertsEnabled: true, deviceKey: key } });
              const here = get().here;
              if (here) await heartbeat({ data: { lat: here.lat, lng: here.lng, accuracy: get().hereAccuracy, tradeId: captain.tradeId, deviceKey: key } });
            } catch (reason) {
              const { fileCaptain } = await import("@/lib/members");
              await fileCaptain({
                data: {
                  phone: captain.phone,
                  name: captain.name,
                  tradeId: captain.tradeId,
                  cityId: captain.cityId,
                  address: captain.area,
                  age: captain.age ?? null,
                  deviceKey: key,
                },
              }).catch(() => undefined);
              const message = faultText(reason) || "تعذر إرسال ملف الكابتن إلى اللوحة.";
              set({ liveError: message });
              void reportFault({ data: { message, path: "/captain" } });
            }
          })();
        }
      },
      setOpenOffers: (openOffers) => {
        const prev = get().openOffers;
        if (
          prev.length === openOffers.length &&
          prev.every((item, i) => item.id === openOffers[i]?.id && item.expiresAt === openOffers[i]?.expiresAt)
        ) {
          return;
        }
        set({ openOffers });
      },
      setAvailable: (available) => {
        const captain = get().captain;
        if (!captain) return;
        set({ captain: { ...captain, available } });
        if (!/^07\d{9}$/.test(captain.phone)) return;
        void (async () => {
          const { captainDeviceKey } = await import("@/lib/device-key");
          const key = await captainDeviceKey(captain.phone);
          await setRadar({ data: { radarEnabled: available, smartAlertsEnabled: true, deviceKey: key } });
          if (available) {
            const { enableCaptainPush } = await import("@/lib/wake-push");
            void enableCaptainPush(captain, true);
          }
          const here = get().here;
          if (available && here) await heartbeat({ data: { lat: here.lat, lng: here.lng, accuracy: get().hereAccuracy, tradeId: captain.tradeId, deviceKey: key } });
        })().catch((reason) => {
          const message = faultText(reason) || "تعذر تشغيل الرادار.";
          void reportFault({ data: { message, path: "/captain" } });
        });
      },
      setOffer: (offer) => {
        const captain = get().captain;
        if (!captain) return;
        const next = Math.min(50, Math.max(0, Math.round(offer)));
        set({ captain: { ...captain, offer: next } });
      },
      setSearchKm: () => set({ searchKm: RADAR_KM }),
      setNationwide: () => set({ nationwide: false }),
      setJobStatus: (id, status) =>
        set({
          captainJobs: get().captainJobs.map((job) => (job.id === id ? { ...job, status } : job)),
        }),
      acceptJob: () => {
        set({ liveError: "القبول من الرادار فقط." });
        return false;
      },
      declineJob: (id) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job) return;
        const syncedAt = Date.now();
        const next = { ...job, status: "declined" as const, syncedAt };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
          requests: get().requests.map((req) => (req.id === job.requestId ? { ...req, status: "declined", syncedAt } : req)),
        });
        shareLive(next);
      },
      confirmQuote: (id, amount, hardship = false) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job) return;
        const base = Math.max(0, Math.round(amount));
        const quote = hardship ? Math.round(base * 1.25) : base;
        const syncedAt = Date.now();
        const next = { ...job, quote, hardship, stage: "offer" as const, syncedAt };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
          requests: get().requests.map((req) =>
            req.id === job.requestId ? { ...req, quote, hardship, stage: "offer", syncedAt } : req,
          ),
        });
        shareLive(next);
      },
      lockDeal: (requestId, amount) => {
        const syncedAt = Date.now();
        const req = get().requests.find((item) => item.id === requestId);
        if (req && (req.workAt || req.stage === "go" || req.stage === "work" || req.stage === "pay" || req.stage === "arrived")) return;
        const job = get().captainJobs.find((item) => item.requestId === requestId);
        const quote = Math.max(0, Math.round(Number(amount ?? req?.quote ?? job?.quote) || 0));
        const base = job ?? (req ? requestAsJob(req) : null);
        if (!base || quote < 1) return;
        const unit = TRADES.find((item) => item.id === base.tradeId)?.unit ?? "";
        const byTime = base.byTime === false ? false : /ساعة|يوم/.test(unit);
        const next = { ...base, quote, stage: "go" as const, status: "accepted" as const, workAt: undefined, byTime, syncedAt };
        set({
          requests: get().requests.map((item) =>
            item.id === requestId ? { ...item, quote, stage: "go", status: "accepted", workAt: undefined, byTime, syncedAt } : item,
          ),
          captainJobs: job
            ? get().captainJobs.map((item) => (item.requestId === requestId ? next : item))
            : get().captainJobs,
        });
        shareLive(next, { id: req?.makerPhone ?? null, name: req?.makerName ?? null }, req?.phone || next.phone);
      },
      confirmYes: (id) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job) return;
        const syncedAt = Date.now();
        const unit = TRADES.find((item) => item.id === job.tradeId)?.unit ?? "";
        const byTime = job.byTime ?? /ساعة|يوم/.test(unit);
        const next = { ...job, stage: "go" as const, workAt: undefined, byTime, syncedAt };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
          requests: get().requests.map((req) => (req.id === job.requestId ? { ...req, stage: "go", quote: job.quote, workAt: undefined, byTime, syncedAt } : req)),
        });
        shareLive(next);
      },
      signalArrival: (id) => {
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const req = get().requests.find((item) => item.id === id || item.id === job?.requestId);
        if (!job && !req) return;
        const syncedAt = Date.now();
        const tradeId = job?.tradeId || req?.tradeId || "";
        const meet = job?.meet ?? req?.meet;
        const shop = shopVisit(tradeId, meet);
        const cue = shop ? "ز:وصل الزبون إلى المحل" : "ك:لقد وصل الكابتن إلى موقعك";
        const nextJob = job ? { ...job, stage: "arrived" as const, status: "accepted" as const, cue, syncedAt } : undefined;
        const nextReq = req
          ? {
              ...req,
              stage: "arrived" as const,
              status: (req.status === "sent" ? "accepted" : req.status),
              cue,
              syncedAt,
            }
          : undefined;
        set({
          captainJobs: job
            ? get().captainJobs.map((item) => (item.id === job.id ? nextJob! : item))
            : get().captainJobs,
          requests: req
            ? get().requests.map((item) => (item.id === req.id ? nextReq! : item))
            : get().requests,
        });
        const shared = nextJob ?? (req ? requestAsJob(nextReq!) : null);
        if (shared) shareLive(shared);
      },
      sayCue: (id, cue) => {
        const clean = cue.trim().slice(0, 80);
        if (!clean) return;
        const syncedAt = Date.now();
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const req = get().requests.find((item) => item.id === id || item.id === job?.requestId);
        const requestId = req?.id ?? job?.requestId;
        if (!requestId) return;
        set({
          requests: get().requests.map((item) => (item.id === requestId ? { ...item, cue: clean, syncedAt } : item)),
          captainJobs: get().captainJobs.map((item) => (item.requestId === requestId || item.id === id ? { ...item, cue: clean, syncedAt } : item)),
        });
        const base = job ?? (req ? requestAsJob({ ...req, cue: clean }) : null);
        if (base) shareLive({ ...base, cue: clean, syncedAt });
      },
      submitFeeRef: (id, ref) => {
        const job = get().captainJobs.find((item) => item.id === id);
        const clean = ref.replace(/\s/g, "").slice(0, 40);
        if (!job || clean.length < 4) return;
        const syncedAt = Date.now();
        const next = { ...job, feeRef: clean, stage: "fee" as const, syncedAt };
        set({ captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)) });
        shareLive(next);
      },
      markArrived: (id) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job) return;
        const syncedAt = Date.now();
        const workAt = job.workAt ?? syncedAt;
        const unit = TRADES.find((item) => item.id === job.tradeId)?.unit ?? "";
        const byTime = job.byTime === false ? false : /ساعة|يوم/.test(unit) && get().captain?.byTime !== false;
        const next = { ...job, stage: "work" as const, entry: true, workAt, byTime, pausedAt: null, pausedMs: job.pausedMs ?? 0, syncedAt };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
          requests: get().requests.map((req) => (req.id === job.requestId ? { ...req, status: "working", stage: "work", entry: true, workAt, byTime, pausedAt: null, pausedMs: job.pausedMs ?? 0, syncedAt } : req)),
        });
        shareLive(next);
      },
      pauseWork: (id) => {
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        if (!job || job.stage !== "work" || !job.workAt) return;
        const now = Date.now();
        const pausing = !job.pausedAt;
        const pausedMs = pausing ? job.pausedMs ?? 0 : (job.pausedMs ?? 0) + Math.max(0, now - job.pausedAt!);
        const pausedAt = pausing ? now : null;
        const next = { ...job, pausedAt, pausedMs, syncedAt: now };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === job.id ? next : item)),
          requests: get().requests.map((req) => (req.id === job.requestId ? { ...req, pausedAt, pausedMs, syncedAt: now } : req)),
        });
        shareLive(next);
      },
      repostJob: (id) => {
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        if (!job || job.source !== "customer" || !job.requestId) return;
        shareLive(job);
      },
      allowEntry: (requestId) => {
        const req = get().requests.find((item) => item.id === requestId);
        if (!req) return;
        const syncedAt = Date.now();
        const cue = "ز:أكّد الزبون وصولك";
        const nextReq = { ...req, entry: true, status: "arrived" as const, stage: "arrived" as const, cue, syncedAt };
        const job = get().captainJobs.find((item) => item.requestId === requestId);
        set({
          requests: get().requests.map((item) => (item.id === requestId ? nextReq : item)),
          captainJobs: job ? get().captainJobs.map((item) => (item.requestId === requestId ? { ...item, entry: true, cue, syncedAt } : item)) : get().captainJobs,
        });
        shareLive({ ...(job ?? requestAsJob(nextReq)), entry: true, stage: "arrived", status: "accepted", cue, syncedAt });
      },
      noteFail: (requestId, reason) => {
        const req = get().requests.find((item) => item.id === requestId);
        const clean = reason.trim().slice(0, 180);
        if (!req || clean.length < 4) return;
        const failReason = `${req.failReason} · الزبون: ${clean}`.slice(0, 300);
        const syncedAt = Date.now();
        const nextReq = { ...req, failReason, syncedAt };
        const job = get().captainJobs.find((item) => item.requestId === requestId);
        set({
          requests: get().requests.map((item) => (item.id === requestId ? nextReq : item)),
          captainJobs: job ? get().captainJobs.map((item) => (item.requestId === requestId ? { ...item, failReason, syncedAt } : item)) : get().captainJobs,
        });
        shareLive({ ...(job ?? requestAsJob(nextReq)), failReason, syncedAt });
      },
      lockForFee: (id) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job) return;
        const syncedAt = Date.now();
        const next = { ...job, stage: "pay" as const, syncedAt };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
        });
        shareLive(next);
      },
      payWorkFee: (id) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job || job.status !== "accepted" || job.stage === "work") return;
        const quote = job.quote ?? 0;
        const begin = () => {
          const syncedAt = Date.now();
          const workAt = syncedAt;
          const unit = TRADES.find((item) => item.id === job.tradeId)?.unit ?? "";
          const byTime = job.byTime === false ? false : /ساعة|يوم/.test(unit) && get().captain?.byTime !== false;
          const next = { ...job, stage: "work" as const, entry: true, workAt, quote, byTime, pausedAt: null, pausedMs: job.pausedMs ?? 0, syncedAt };
          const captain = get().captain;
          const city = CITIES.find((item) => item.id === job.cityId);
          const payId = `DJIQ-${Date.now().toString(36).toUpperCase()}`;
          set({
            captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
            requests: get().requests.map((req) => (req.id === job.requestId ? { ...req, status: "working", stage: "work", entry: true, workAt, quote, byTime, pausedAt: null, pausedMs: job.pausedMs ?? 0, syncedAt } : req)),
            payments: [
              {
                id: payId,
                makerId: captain?.phone ?? job.id,
                makerName: captain?.name ?? "كابتن",
                makerPhone: captain?.phone ?? "",
                tradeName: job.tradeId,
                cityName: city?.name ?? "",
                area: job.area,
                customerName: job.customerName,
                customerPhone: job.phone,
                amount: quote,
                method: get().trialOpen === false ? "cash" : "trial",
                reference: get().trialOpen === false ? payId : "تجربة",
                note: get().trialOpen === false ? "الاتفاق نقداً. عمولة التطبيق تُحجز من محفظة الكابتن." : "فترة التجربة مجانية. لا استقطاع.",
                createdAt: Date.now(),
                fee: 0,
                feeRate: 0,
                captainNet: quote,
                feeAccount: "",
                feeDeducted: false,
                requestId: job.requestId,
              },
              ...get().payments,
            ],
          });
          shareLive(next);
        };
        const captain = get().captain;
        if (!captain?.phone || !job.requestId || quote <= 0) {
          if (quote <= 0) begin();
          else set({ liveError: "رصيد حرفة لا يكفي. اشحن رصيدك حتى تبدأ العمل." });
          return;
        }
        void import("@/lib/device-key")
          .then(({ captainDeviceKey }) => captainDeviceKey(captain.phone).catch(() => deviceKey("captain")))
          .then((key) => holdCredit({ data: { id: job.requestId, phone: captain.phone, tradeId: job.tradeId, quote, deviceKey: key } }))
          .then((row) => {
            begin();
            const current = get().captain;
            set({
              liveError: "",
              captain: current ? { ...current, wallet: row.balance, pending: row.pending } : current,
            });
          })
          .catch((error: unknown) => {
            set({ liveError: error instanceof Error ? error.message : "رصيد حرفة لا يكفي. اشحن رصيدك حتى تبدأ العمل." });
          });
      },
      completeJob: (id) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job || job.status !== "accepted" || !canFinishStage(job.stage)) {
          set({ liveError: "الطلب غير صالح للإغلاق" });
          return;
        }
        const captain = get().captain;
        const visits = captain?.guestVisits ?? 0;
        const syncedAt = Date.now();
        const unit = billUnit(TRADES.find((item) => item.id === job.tradeId)?.unit ?? "", job.byTime);
        const pausedMs = (job.pausedMs ?? 0) + (job.pausedAt ? Math.max(0, syncedAt - job.pausedAt) : 0);
        const earned =
          distanceFareTrade(job.tradeId)
            ? (job.quote ?? 0)
            : job.workAt
              ? meterDue(job.quote ?? 0, unit, job.workAt, syncedAt, pausedMs, 0, job.cityId).money
              : job.quote ?? 0;
        const freeVisit = Boolean(captain && customerVisits(job.tradeId) && visits < FREE_GUEST_VISITS);
        const commission = freeVisit ? 0 : cashCommission(earned);
        const ownerPhone = job.phone;
        const next = {
          ...job,
          status: "done" as const,
          rating: null,
          earned,
          pausedAt: null,
          pausedMs,
          customerName: "",
          phone: "",
          area: "",
          note: "",
          lat: null,
          lng: null,
          syncedAt,
        };
        set({
          captain: captain ? { ...captain, guestVisits: freeVisit ? visits + 1 : visits } : captain,
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
          requests: get().requests.map((req) =>
            req.id === job.requestId
              ? { ...req, status: "done", rating: null, earned, pausedAt: null, pausedMs, customerName: "", phone: "", area: "", note: "", lat: null, lng: null, syncedAt }
              : req,
          ),
          payments: get().payments.map((pay) =>
            pay.requestId === job.requestId
              ? {
                  ...pay,
                  customerName: "",
                  customerPhone: "",
                  fee: commission,
                  feeRate: 10,
                  captainNet: Math.max(0, earned - commission),
                  feeDeducted: commission > 0,
                  note: freeVisit ? "زيارة حجز ضمن أول ٥. لم تُستقطع عمولة." : commission > 0 ? "دُفع نقداً. استُقطعت عمولة ١٠٪ من رصيد الكابتن." : pay.note,
                }
              : pay,
          ),
          liveError: "",
        });
        if (get().trialOpen === false && captain && job.requestId && commission > 0) {
          void settleCash({ data: { id: job.requestId, phone: captain.phone, amount: earned, deviceKey: deviceKey("captain") } })
            .then((row) => {
              const current = get().captain;
              if (!current) return;
              set({ captain: { ...current, wallet: row.balance, pending: row.pending } });
            })
            .catch(() => undefined);
        }
        shareLive(next, undefined, ownerPhone);
      },
      askClose: (id) => {
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const captain = get().captain;
        if (!job || !captain || job.status !== "accepted" || job.stage !== "work" || !job.requestId) return;
        if (job.life === "CAPTAIN_COMPLETED") return;
        void finishWork({ data: { id: job.requestId, phone: captain.phone, deviceKey: deviceKey("captain") } })
          .then((row) => {
            const syncedAt = Date.now();
            set({
              liveError: "",
              captainJobs: get().captainJobs.map((item) =>
                item.id === job.id
                  ? { ...item, closing: true, life: row.life, cue: row.cue, finishedAt: row.finishedAt, finishedBy: row.finishedBy, syncedAt }
                  : item,
              ),
              requests: get().requests.map((req) =>
                req.id === job.requestId
                  ? { ...req, closing: true, life: row.life, cue: row.cue, finishedAt: row.finishedAt, finishedBy: row.finishedBy, syncedAt }
                  : req,
              ),
            });
          })
          .catch((error: unknown) => {
            set({ liveError: error instanceof Error ? error.message : "تعذر إنهاء العمل. تأكد من الإنترنت وأعد المحاولة." });
          });
      },
      agreeEnd: (id) => {
        const req = get().requests.find((item) => item.id === id);
        if (!req) return;
        const customerPhone = (req.phone || get().phone).replace(/\s/g, "");
        void confirmWork({ data: { id: req.id, phone: customerPhone, deviceKey: deviceKey("customer"), yes: true } })
          .then((row) => {
            const local = get().captainJobs.find((item) => item.requestId === req.id && item.status === "accepted");
            if (row.status === "done" && local) get().completeJob(local.id);
            const syncedAt = Date.now();
            set({
              liveError: "",
              requests: get().requests.map((item) =>
                item.id === req.id
                  ? {
                      ...item,
                      closing: true,
                      customerEnd: true,
                      life: row.life,
                      cue: row.cue,
                      earned: row.earned ?? item.earned ?? null,
                      pausedAt: null,
                      pausedMs: row.pausedMs ?? item.pausedMs ?? 0,
                      confirmedAt: row.confirmedAt ?? null,
                      confirmedBy: row.confirmedBy ?? "",
                      status: "done",
                      syncedAt,
                    }
                  : item,
              ),
            });
          })
          .catch((error: unknown) => {
            set({ liveError: error instanceof Error ? error.message : "تعذر تأكيد الإنجاز. تأكد من الإنترنت وأعد المحاولة." });
          });
      },
      keepWorking: (id) => {
        const req = get().requests.find((item) => item.id === id);
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const requestId = req?.id ?? job?.requestId;
        if (!requestId) return;
        const phone = (req?.phone || get().phone || job?.phone || "").replace(/\s/g, "");
        void confirmWork({ data: { id: requestId, phone, deviceKey: deviceKey("customer"), yes: false } })
          .then((row) => {
            const syncedAt = Date.now();
            set({
              liveError: "",
              requests: get().requests.map((item) => (item.id === requestId ? { ...item, closing: false, customerEnd: false, life: row.life, cue: row.cue, disputeState: "open", disputeBy: "customer", disputeReason: "العمل ما اكتمل", syncedAt } : item)),
              captainJobs: get().captainJobs.map((item) => (item.requestId === requestId ? { ...item, closing: false, customerEnd: false, life: row.life, cue: row.cue, disputeState: "open", disputeBy: "customer", disputeReason: "العمل ما اكتمل", syncedAt } : item)),
            });
          })
          .catch((error: unknown) => {
            set({ liveError: error instanceof Error ? error.message : "تعذر إرسال الرفض. تأكد من الإنترنت وأعد المحاولة." });
          });
      },
      openDispute: (id, reason, by) => {
        const clean = reason.trim().slice(0, 80);
        const allowed = ["السعر غير المتفق", "تأخر أو لم يحضر", "العمل ما اكتمل", "سلوك غير لائق"];
        if (!allowed.includes(clean) || (by !== "customer" && by !== "captain")) return;
        const req = get().requests.find((item) => item.id === id);
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const requestId = req?.id ?? job?.requestId;
        const base = job ?? (req ? requestAsJob(req) : null);
        if (!base || !requestId || base.disputeState) return;
        if (base.status !== "done" && base.status !== "cancelled") return;
        const syncedAt = Date.now();
        const next = { ...base, disputeBy: by, disputeReason: clean, disputeState: "open" as const, syncedAt };
        set({
          requests: get().requests.map((item) => (item.id === requestId ? { ...item, disputeBy: by, disputeReason: clean, disputeState: "open" as const, syncedAt } : item)),
          captainJobs: job ? get().captainJobs.map((item) => (item.id === job.id ? next : item)) : get().captainJobs,
        });
        shareLive(next, { id: req?.makerPhone ?? null, name: req?.makerName ?? null }, req?.phone || job?.phone || get().phone);
      },
      answerDispute: (id, agree, by) => {
        const req = get().requests.find((item) => item.id === id);
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const requestId = req?.id ?? job?.requestId;
        const base = job ?? (req ? requestAsJob(req) : null);
        if (!base || !requestId || base.disputeState !== "open" || base.disputeBy === by) return;
        const syncedAt = Date.now();
        const disputeState = agree ? ("agreed" as const) : ("admin" as const);
        const next = { ...base, disputeState, syncedAt };
        set({
          requests: get().requests.map((item) => (item.id === requestId ? { ...item, disputeState, syncedAt } : item)),
          captainJobs: job ? get().captainJobs.map((item) => (item.id === job.id ? next : item)) : get().captainJobs,
        });
        shareLive(next, { id: req?.makerPhone ?? null, name: req?.makerName ?? null }, req?.phone || job?.phone || get().phone);
      },
      rateCaptain: (requestId, stars) => {
        const score = Math.min(5, Math.max(1, Math.round(stars)));
        const prize = ratingPrize(score);
        const syncedAt = Date.now();
        const req = get().requests.find((item) => item.id === requestId);
        const job = get().captainJobs.find((item) => item.requestId === requestId);
        if (req?.customerRating || job?.rating || (req?.status !== "done" && job?.status !== "done")) return;
        const base = job ?? (req ? requestAsJob(req) : null);
        if (!base) return;
        const next = { ...base, rating: score, prize, status: "done" as const, syncedAt };
        set({
          customerWallet: (get().customerWallet ?? 0) + prize,
          requests: get().requests.map((item) =>
            item.id === requestId ? { ...item, customerRating: score, rating: score, status: "done", syncedAt } : item,
          ),
          captainJobs: job ? get().captainJobs.map((item) => (item.requestId === requestId ? next : item)) : get().captainJobs,
        });
        shareLive(next, { id: req?.makerPhone ?? null, name: req?.makerName ?? null }, req?.phone || job?.phone || get().phone);
      },
      rateCustomer: (id, stars) => {
        const score = Math.min(5, Math.max(1, Math.round(stars)));
        const prize = ratingPrize(score);
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const captain = get().captain;
        if (!job || job.guestRating || !captain || job.status !== "done") return;
        const syncedAt = Date.now();
        const next = { ...job, guestRating: score, prize, syncedAt };
        set({
          captain: { ...captain, wallet: (captain.wallet ?? 0) + prize },
          captainJobs: get().captainJobs.map((item) => (item.id === job.id ? next : item)),
        });
        shareLive(next);
      },
      breakDeal: (id) => {
        const job = get().captainJobs.find((item) => item.id === id || item.requestId === id);
        const req = get().requests.find((item) => item.id === id || item.id === job?.requestId);
        const requestId = req?.id ?? job?.requestId;
        if (!requestId && !job) return;
        const why = get().role === "captain" ? "الكابتن: لم يتم الاتفاق" : "الزبون: لم يتم الاتفاق";
        const syncedAt = Date.now();
        const base = job ?? (req ? requestAsJob(req) : null);
        if (!base) return;
        const next = {
          ...base,
          status: "cancelled" as const,
          failReason: why,
          rating: null,
          customerName: "",
          phone: "",
          area: "",
          note: "",
          lat: null,
          lng: null,
          captainLat: null,
          captainLng: null,
          syncedAt,
        };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === job?.id || item.requestId === requestId ? next : item)),
          requests: get().requests.map((item) =>
            item.id === requestId
              ? {
                  ...item,
                  status: "cancelled",
                  failReason: why,
                  rating: null,
                  customerName: "",
                  phone: "",
                  area: "",
                  note: "",
                  lat: null,
                  lng: null,
                  captainLat: null,
                  captainLng: null,
                  syncedAt,
                }
              : item,
          ),
          payments: requestId ? get().payments.filter((pay) => pay.requestId !== requestId) : get().payments,
        });
        shareLive(next, { id: req?.makerPhone ?? null, name: req?.makerName ?? null }, req?.phone || job?.phone || "");
      },
      cancelRequest: async (id) => {
        const req = get().requests.find((item) => item.id === id);
        if (!req || req.status === "done" || req.status === "cancelled" || req.status === "declined") return;
        const syncedAt = Date.now();
        await pushLiveJob({
          data: {
            id: req.id,
            tradeId: req.tradeId,
            cityId: req.cityId,
            phone: req.phone,
            ownerPhone: req.phone,
            customerName: req.customerName,
            area: req.area,
            when: req.when,
            note: req.note,
            makerId: req.makerPhone ?? null,
            makerName: req.makerName ?? null,
            urgent: Boolean(req.urgent),
            lat: req.lat,
            lng: req.lng,
            status: "cancelled",
            stage: req.stage ?? "confirm",
            quote: req.quote ?? null,
            failReason: "الزبون: تم إلغاء الطلب",
            rating: null,
            touch: "customer",
            createdAt: req.createdAt,
            updatedAt: syncedAt,
            deviceKey: deviceKey("customer"),
          },
        });
        const cleared = {
          status: "cancelled" as const,
          failReason: "الزبون: تم إلغاء الطلب",
          rating: null,
          phone: "",
          area: "",
          lat: null,
          lng: null,
          captainLat: null,
          captainLng: null,
          syncedAt,
        };
        set({
          requests: get().requests.map((item) => (item.id === req.id ? { ...item, ...cleared } : item)),
          captainJobs: get().captainJobs.map((item) =>
            item.requestId === req.id || item.id === req.id ? { ...item, ...cleared, customerName: "", note: "" } : item,
          ),
        });
      },
      pingTrip: () => {
        const here = get().here;
        if (!here || get().role !== "captain") return;
        const now = Date.now();
        for (const job of get().captainJobs) {
          if (job.source !== "customer" || job.status !== "accepted") continue;
          if (job.stage !== "ask" && job.stage !== "go" && job.stage !== "arrived" && job.stage !== "work") continue;
          const moved =
            job.captainLat == null ||
            job.captainLng == null ||
            kmBetween(here, { lat: job.captainLat, lng: job.captainLng }) > 0.008;
          if (!moved && now - (job.syncedAt ?? 0) < 12000) continue;
          const next = { ...job, captainLat: here.lat, captainLng: here.lng, syncedAt: now };
          set({ captainJobs: get().captainJobs.map((item) => (item.id === job.id ? next : item)) });
          if (job.requestId) pulsePoint(job.requestId, "captain", { captainLat: here.lat, captainLng: here.lng }, job.phone, get().captain?.phone ?? "");
        }
      },
      pingCustomer: () => {
        const here = get().here;
        if (!here || get().role !== "customer") return;
        const now = Date.now();
        for (const req of get().requests) {
          if (req.pinned) continue;
          if (req.status === "done" || req.status === "cancelled" || req.status === "declined") continue;
          const moved = req.deviceLat == null || req.deviceLng == null || kmBetween(here, { lat: req.deviceLat, lng: req.deviceLng }) > 0.02;
          if (!moved && now - (req.syncedAt ?? 0) < 6000) continue;
          const nextReq = { ...req, deviceLat: here.lat, deviceLng: here.lng, syncedAt: now };
          set({ requests: get().requests.map((item) => (item.id === req.id ? nextReq : item)) });
          if (req.status === "sent") shareLive(requestAsJob(nextReq));
          else pulsePoint(req.id, "customer", { lat: here.lat, lng: here.lng }, req.phone, req.makerPhone ?? "");
        }
      },
      setHomePin: (pin, label) => set({ homePin: pin, homeLabel: label ?? "" }),
      setSubPin: (pin) => set({ subPin: pin }),
      setFix: (fix) => {
        const prev = get().here;
        const chosen = chooseFix(prev ? { lat: prev.lat, lng: prev.lng, accuracy: get().hereAccuracy ?? 999 } : null, fix);
        if (!chosen) return;
        if (prev && chosen.lat === prev.lat && chosen.lng === prev.lng && chosen.accuracy === get().hereAccuracy) return;
        set({ here: { lat: chosen.lat, lng: chosen.lng }, hereAccuracy: chosen.accuracy, locateError: "" });
        if (get().role === "captain") get().pingTrip();
        else if (get().role === "customer") get().pingCustomer();
      },
      cancelJob: (id, reason) => {
        const job = get().captainJobs.find((item) => item.id === id);
        if (!job) return;
        const why = (get().role === "captain" ? `الكابتن: ${reason.trim()}` : reason.trim()).slice(0, 300);
        const syncedAt = Date.now();
        const next = { ...job, status: "cancelled" as const, failReason: why, rating: null, syncedAt };
        set({
          captainJobs: get().captainJobs.map((item) => (item.id === id ? next : item)),
          requests: get().requests.map((req) =>
            req.id === job.requestId ? { ...req, status: "cancelled", failReason: why, rating: null, syncedAt } : req,
          ),
          payments: job.requestId ? get().payments.filter((pay) => pay.requestId !== job.requestId) : get().payments,
        });
        shareLive(next);
      },
      ingestLive: (rows) => {
        const captain = get().captain;
        let captainNext = captain;
        let jobs = get().captainJobs;
        let requests = get().requests;
        let changed = false;
        let customerWallet = get().customerWallet ?? 0;
        let customerScore = get().customerScore ?? 0;
        let customerVotes = get().customerVotes ?? 0;
        let customerExcellent = get().customerExcellent ?? false;
        let walletBlock = false;
        const role = get().role;
        const km = Math.min(RADAR_KM, get().searchKm || RADAR_KM);
        const nationwide = false;
        const origin = get().here ?? (captain ? cityPoint(captain.cityId) : null);
        const requestById = new Map(requests.map((item) => [item.id, item]));
        const jobByRequest = new Map(jobs.map((item) => [item.requestId, item]));
        for (const raw of rows) {
          const row = withoutOldTrip(raw);
          const status = requestStatusOf({ status: row.status as CaptainJob["status"], stage: row.stage as CaptainJob["stage"] });
          const request = requestById.get(row.id);
          if (request && shouldTakeLive(request, { status, stage: row.stage, updatedAt: row.updatedAt, quote: row.quote })) {
            const makerPhone = row.makerId && /^07\d{9}$/.test(row.makerId) ? row.makerId : request.makerPhone;
            const makerName = row.makerName || request.makerName;
            const stage = row.stage as JobRequest["stage"];
            const closed = status === "done" || status === "cancelled";
            const freshGuest = row.guestRating != null && !request.prizeTaken;
            if (freshGuest && row.guestRating != null) {
              const prize = ratingPrize(row.guestRating);
              const nextVotes = customerVotes + 1;
              customerScore = customerVotes === 0 ? row.guestRating : (customerScore * customerVotes + row.guestRating) / nextVotes;
              customerVotes = nextVotes;
              customerWallet += prize;
              if (!customerExcellent && customerVotes >= 3 && customerScore >= 4.5) {
                customerWallet += 10000;
                customerExcellent = true;
              }
            }
            if (
              freshGuest ||
              request.status !== status ||
              request.quote !== row.quote ||
              (request.bids?.length ?? 0) !== (row.bids?.length ?? 0) ||
              Boolean(request.hardship) !== Boolean(row.hardship) ||
              (request.offer ?? 0) !== (row.offer ?? 0) ||
              request.stage !== stage ||
              request.captainLat !== row.captainLat ||
              request.captainLng !== row.captainLng ||
              (row.rig || "") !== (request.rig || "") ||
              Boolean(row.entry) !== Boolean(request.entry) ||
              (row.workAt ?? 0) !== (request.workAt ?? 0) ||
              (row.pausedAt ?? 0) !== (request.pausedAt ?? 0) ||
              (row.pausedMs ?? 0) !== (request.pausedMs ?? 0) ||
              (row.earned ?? 0) !== (request.earned ?? 0) ||
              ((row.closing != null) && Boolean(row.closing) !== Boolean(request.closing)) ||
              ((row.customerEnd != null) && Boolean(row.customerEnd) !== Boolean(request.customerEnd)) ||
              (row.disputeState || "") !== (request.disputeState || "") ||
              (row.life || "") !== (request.life || "") ||
              (row.cue || "") !== (request.cue || "") ||
              (row.rating ?? null) !== (request.rating ?? null) ||
              meetOf(row.meet) !== request.meet ||
              Boolean(row.paidOnline) !== Boolean(request.paidOnline) ||
              (row.paidOnlineAmount ?? 0) !== (request.paidOnlineAmount ?? 0) ||
              makerPhone !== request.makerPhone ||
              makerName !== request.makerName
            ) {
              requests = requests.map((item) =>
                item.id === row.id
                  ? {
                      ...item,
                      paidOnline: Boolean(row.paidOnline || item.paidOnline) || undefined,
                      paidOnlineAmount: row.paidOnlineAmount ?? item.paidOnlineAmount,
                      paidOnlineNet: row.paidOnlineNet ?? item.paidOnlineNet,
                      paidOnlineFee: row.paidOnlineFee ?? item.paidOnlineFee,
                      paidOnlineAt: row.paidOnlineAt ?? item.paidOnlineAt,
                      status,
                      failReason: row.failReason,
                      rating: row.rating ?? item.rating,
                      customerRating: status === "done" ? (item.customerRating ?? row.rating) : item.customerRating,
                      guestRating: row.guestRating ?? item.guestRating,
                      prizeTaken: row.guestRating && !item.prizeTaken ? true : item.prizeTaken,
                      syncedAt: row.updatedAt,
                      makerPhone: makerPhone ?? null,
                      makerName,
                      quote: row.quote,
                      bids: row.bids ?? item.bids,
                      hardship: Boolean(row.hardship),
                      offer: row.offer ?? 0,
                      stage,
                      customerName: closed ? "" : item.customerName,
                      phone: closed ? "" : item.phone,
                      area: closed ? "" : item.area,
                      note: closed ? "" : item.note,
                      lat: closed ? null : item.lat,
                      lng: closed ? null : item.lng,
                      pinned: Boolean(row.pinned) || item.pinned,
                      receiverName: row.receiverName || item.receiverName || "",
                      receiverPhone: row.receiverPhone || item.receiverPhone || "",
                      captainLat: closed ? null : row.captainLat ?? item.captainLat ?? null,
                      captainLng: closed ? null : row.captainLng ?? item.captainLng ?? null,
                      rig: closed ? "" : row.rig || item.rig || "",
                      entry: Boolean(row.entry || item.entry),
                      workAt: row.workAt ?? item.workAt,
                      pausedAt: row.pausedAt ?? null,
                      pausedMs: row.pausedMs ?? item.pausedMs ?? 0,
                      earned: row.earned ?? item.earned ?? null,
                      byTime: row.byTime ?? item.byTime,
                      closing: row.closing == null ? item.closing : row.closing === true,
                      customerEnd: row.customerEnd == null ? item.customerEnd : row.customerEnd === true,
                      disputeBy: row.disputeBy ?? item.disputeBy,
                      disputeReason: row.disputeReason || item.disputeReason,
                      disputeState: row.disputeState || item.disputeState,
                      cue: row.cue || item.cue,
                      life: row.life || item.life,
                      finishedAt: row.finishedAt ?? item.finishedAt ?? null,
                      finishedBy: row.finishedBy || item.finishedBy || "",
                      confirmedAt: row.confirmedAt ?? item.confirmedAt ?? null,
                      confirmedBy: row.confirmedBy || item.confirmedBy || "",
                      meet: meetOf(row.meet) ?? item.meet,
                      serverAt: row.updatedAt,
                    }
                  : item,
              );
              const saved = requests.find((item) => item.id === row.id);
              if (saved) requestById.set(row.id, saved);
              changed = true;
            }
          }
          const existing = jobByRequest.get(row.id);
          const ownRequest = requestById.has(row.id);
          const place = row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : cityPoint(row.cityId);
          const device = row.deviceLat != null && row.deviceLng != null ? { lat: row.deviceLat, lng: row.deviceLng } : null;
          const near = captain && origin ? pointsNear(origin, [device, place], km, nationwide) : nationwide;
          const mine = Boolean(captain && row.tradeId && sameTrade(captain.tradeId, row.tradeId) && (nationwide || captain.cityId === row.cityId || near));
          const lowWallet = row.status === "new" && captain?.wallet != null && requestsClosed(captain.wallet, get().trialOpen !== false);
          if (lowWallet && mine && !existing) walletBlock = true;
          const assigned = (row.makerId ?? "").replace(/\s/g, "") === (captain?.phone ?? "");
          const hiddenMatch = row.status === "matched" && !assigned;
          if (hiddenMatch || (role === "captain" && !assigned && row.status === "new")) {
            if (existing) {
              jobs = jobs.filter((item) => item.requestId !== row.id);
              jobByRequest.delete(row.id);
              changed = true;
            }
            continue;
          }
          if (existing && shouldTakeLive(existing, { status: row.status, stage: row.stage, updatedAt: row.updatedAt, quote: row.quote })) {
            const closed = row.status === "done" || row.status === "cancelled";
            const next = {
              ...existing,
              status: normalizeLiveStatus(row.status),
              stage: row.stage as CaptainJob["stage"],
              quote: row.quote,
              bids: row.bids ?? existing.bids,
              hardship: Boolean(row.hardship),
              failReason: row.failReason,
              feeRef: row.feeRef || existing.feeRef,
              entry: Boolean(row.entry || existing.entry),
              workAt: row.workAt ?? existing.workAt,
              pausedAt: row.pausedAt ?? null,
              pausedMs: row.pausedMs ?? existing.pausedMs ?? 0,
              earned: row.earned ?? existing.earned ?? null,
              byTime: row.byTime ?? existing.byTime,
              closing: row.closing == null ? existing.closing : row.closing === true,
              customerEnd: row.customerEnd == null ? existing.customerEnd : row.customerEnd === true,
              disputeBy: row.disputeBy ?? existing.disputeBy,
              disputeReason: row.disputeReason || existing.disputeReason,
              disputeState: row.disputeState || existing.disputeState,
              cue: row.cue || existing.cue,
              life: row.life || existing.life,
              finishedAt: row.finishedAt ?? existing.finishedAt ?? null,
              finishedBy: row.finishedBy || existing.finishedBy || "",
              confirmedAt: row.confirmedAt ?? existing.confirmedAt ?? null,
              confirmedBy: row.confirmedBy || existing.confirmedBy || "",
              rating: row.rating ?? existing.rating,
              guestRating: row.guestRating ?? existing.guestRating ?? null,
              prize: row.prize ?? existing.prize ?? null,
              syncedAt: row.updatedAt,
              customerName: closed ? "" : existing.customerName,
              phone: closed ? "" : existing.phone,
              area: closed ? "" : existing.area,
              note: closed ? "" : existing.note,
              lat: closed ? null : row.lat ?? existing.lat,
              lng: closed ? null : row.lng ?? existing.lng,
              pinned: Boolean(row.pinned) || existing.pinned,
              receiverName: row.receiverName || existing.receiverName || "",
              receiverPhone: row.receiverPhone || existing.receiverPhone || "",
              deviceLat: closed ? null : row.deviceLat ?? existing.deviceLat ?? null,
              deviceLng: closed ? null : row.deviceLng ?? existing.deviceLng ?? null,
              captainLat: closed ? null : row.captainLat ?? existing.captainLat,
              captainLng: closed ? null : row.captainLng ?? existing.captainLng,
              meet: meetOf(row.meet) ?? existing.meet,
              serverAt: row.updatedAt,
            };
            const freshRating =
              row.status === "done" && row.rating != null && !existing.ranked && captainNext && row.makerId === captainNext.phone;
            if (freshRating && captainNext && row.rating != null) {
              const stars = row.rating;
              const count = captainNext.ratingCount ?? 0;
              const prev = captainNext.rating ?? 0;
              const score = count === 0 ? stars : (prev * count + stars) / (count + 1);
              const nextCount = count + 1;
              let wallet = (captainNext.wallet ?? 0) + ratingPrize(stars);
              let excellent = captainNext.excellent ?? false;
              if (!excellent && nextCount >= 3 && score >= 4.5) {
                wallet += 10000;
                excellent = true;
              }
              captainNext = { ...captainNext, rating: score, ratingCount: nextCount, wallet, excellent };
              next.ranked = true;
            }
            if (
              next.status !== existing.status ||
              next.stage !== existing.stage ||
              next.quote !== existing.quote ||
              (next.bids?.length ?? 0) !== (existing.bids?.length ?? 0) ||
              next.failReason !== existing.failReason ||
              next.lat !== existing.lat ||
              next.lng !== existing.lng ||
              next.captainLat !== existing.captainLat ||
              next.captainLng !== existing.captainLng ||
              next.meet !== existing.meet ||
              Boolean(next.entry) !== Boolean(existing.entry) ||
              (next.workAt ?? 0) !== (existing.workAt ?? 0) ||
              (next.pausedAt ?? 0) !== (existing.pausedAt ?? 0) ||
              (next.cue || "") !== (existing.cue || "") ||
              (next.life || "") !== (existing.life || "") ||
              (next.rating ?? null) !== (existing.rating ?? null) ||
              (next.guestRating ?? null) !== (existing.guestRating ?? null) ||
              next.pausedMs !== existing.pausedMs ||
              next.earned !== existing.earned ||
              (next.closing != null && Boolean(next.closing) !== Boolean(existing.closing)) ||
              (next.customerEnd != null && Boolean(next.customerEnd) !== Boolean(existing.customerEnd)) ||
              (next.disputeState || "") !== (existing.disputeState || "") ||
              freshRating
            ) {
              jobs = jobs.map((item) => (item.requestId === row.id ? next : item));
              jobByRequest.set(row.id, next);
              changed = true;
            }
          } else if (!existing && !ownRequest && role === "captain" && assigned && normalizeLiveStatus(row.status) !== "new" && row.status !== "cancelled" && row.status !== "declined") {
            const created = {
              id: `j${row.id}`,
              requestId: row.id,
              customerName: row.customerName,
              phone: row.phone,
              area: row.area,
              cityId: row.cityId,
              when: row.when as CaptainJob["when"],
              note: row.note,
              tradeId: row.tradeId,
              lat: row.lat,
              lng: row.lng,
              pinned: Boolean(row.pinned),
              receiverName: row.receiverName || "",
              receiverPhone: row.receiverPhone || "",
              deviceLat: row.deviceLat ?? null,
              deviceLng: row.deviceLng ?? null,
              rating: row.rating,
              guestRating: row.guestRating ?? null,
              prize: row.prize ?? null,
              failReason: row.failReason,
              quote: row.quote,
              bids: row.bids ?? [],
              hardship: Boolean(row.hardship),
              stage: row.stage as CaptainJob["stage"],
              status: normalizeLiveStatus(row.status),
              createdAt: row.createdAt,
              source: "customer" as const,
              urgent: row.urgent,
              meet: meetOf(row.meet),
              entry: Boolean(row.entry),
              workAt: row.workAt ?? undefined,
              pausedAt: row.pausedAt ?? null,
              pausedMs: row.pausedMs ?? 0,
              earned: row.earned ?? null,
              byTime: row.byTime,
              closing: row.closing,
              customerEnd: row.customerEnd,
              disputeBy: row.disputeBy,
              disputeReason: row.disputeReason,
              disputeState: row.disputeState,
              cue: row.cue,
              syncedAt: row.updatedAt,
              serverAt: row.updatedAt,
              life: row.life,
              finishedAt: row.finishedAt ?? null,
              finishedBy: row.finishedBy || "",
              confirmedAt: row.confirmedAt ?? null,
              confirmedBy: row.confirmedBy || "",
            };
            jobs = [created, ...jobs];
            jobByRequest.set(row.id, created);
            changed = true;
          }
        }
        const liveError = walletBlock ? LOW_WALLET_MESSAGE : get().liveError === LOW_WALLET_MESSAGE ? "" : get().liveError;
        if (changed || liveError !== get().liveError) {
          set({
            captainJobs: jobs,
            requests,
            captain: captainNext,
            customerWallet,
            customerScore,
            customerVotes,
            customerExcellent,
            liveError,
          });
          if (captainNext && captain && (captainNext.rating !== captain.rating || captainNext.ratingCount !== captain.ratingCount)) {
            void saveCaptainScore({
              data: {
                phone: captainNext.phone,
                tradeId: captainNext.tradeId,
                deviceKey: deviceKey("captain"),
              },
            }).catch(() => undefined);
          }
        }
        return !walletBlock;
      },
      resyncRequests: () => {
        if (get().role === "captain") return;
        for (const req of get().requests) {
          if (req.status !== "sent") continue;
          shareLive(requestAsJob(req));
        }
      },
      markWayHeard: (id) =>
        set({
          requests: get().requests.map((req) => (req.id === id ? { ...req, wayHeard: true } : req)),
        }),
      openGate: (tradeId) => set({ gateOpen: true, pendingTrade: tradeId ?? null }),
      closeGate: () => set({ gateOpen: false, pendingTrade: null }),
      register: (customerName, phone, address = "") => {
        const clean = phone.replace(/\s/g, "");
        if (!clean) {
          forgetKept("customer");
          forgetEdition("customer");
          set({
            customerName: "",
            phone: "",
            registeredAt: null,
            gateOpen: false,
            requests: [],
            payments: [],
            saved: [],
            preferred: [],
            hidden: [],
            subPin: null,
            homePin: null,
            homeLabel: "",
          });
          return;
        }
        set({
          customerName,
          phone: clean,
          registeredAt: get().registeredAt ?? Date.now(),
          gateOpen: false,
          role: get().role ?? "customer",
        });
        void saveMember({
          data: { phone: clean, name: customerName, role: "customer", tradeId: "", cityId: get().cityId, address, deviceKey: deviceKey() },
        }).catch(() => undefined);
      },
      setTheme: (theme) => set({ theme }),
      setLang: (lang) => set({ lang }),
      setFont: (font) => set({ font }),
      addTopUp: (draft) => {
        const item: WalletTopUp = {
          id: `TOP-${Date.now().toString(36).toUpperCase()}`,
          reference: draft.reference.replace(/\s/g, "").slice(0, 40),
          image: draft.image,
          createdAt: Date.now(),
          status: "pending",
        };
        set({ topUps: [item, ...(get().topUps ?? [])].slice(0, 20) });
        return item.id;
      },
      hideCard: (id) => set({ hidden: get().hidden.includes(id) ? get().hidden : [id, ...get().hidden] }),
      togglePreferred: (name) => {
        const current = get().preferred ?? [];
        if (current.includes(name)) {
          set({ preferred: current.filter((item) => item !== name) });
          return;
        }
        if (current.length >= 5) return;
        set({ preferred: [...current, name] });
      },
      setPreferred: (names) => set({ preferred: [...new Set(names)].slice(0, 5) }),
      setSounds: (sounds) => set({ sounds }),
      setVibrate: (vibrate) => set({ vibrate }),
      setSmartNotify: (smartNotify) => set({ smartNotify }),
      setRole: (role) => set({ role }),
      setFeeRate: (feeRate) => set({ feeRate: appFeeSplit(0, feeRate).feeRate }),
      setTrialOpen: (trialOpen) => set({ trialOpen }),
      buyCard: () => "",
      chargeLevel: () => {
        const captain = get().captain;
        if (!captain) return "low";
        const level = captain.level ?? 1;
        const cost = [10000, 20000, 35000, 50000][level - 1];
        if (!cost) return "max";
        if ((captain.wallet ?? 0) < cost) return "low";
        return "low";
      },
      setAway: (away) => {
        if (away) {
          const phone = (get().captain?.phone ?? "").replace(/\s/g, "");
          if (/^07\d{9}$/.test(phone)) {
            void (async () => {
              const { captainDeviceKey } = await import("@/lib/device-key");
              const key = await captainDeviceKey(phone);
              await setRadar({ data: { radarEnabled: false, smartAlertsEnabled: false, deviceKey: key } }).catch(() => undefined);
            })();
          }
        }
        set({ away });
      },
      clearDevice: () => {
        forgetKept("all");
        forgetEdition("customer");
        forgetEdition("captain");
        wipeClientSensitiveState();
        set({
          saved: [],
          requests: [],
          payments: [],
          topUps: [],
          preferred: [],
          hidden: [],
          subPin: null,
          homePin: null,
          homeLabel: "",
          phone: "",
          customerName: "",
          registeredAt: null,
          captain: null,
          captainJobs: [],
          openOffers: [],
          role: "customer",
          gateOpen: false,
          qiCard: "",
          liveError: "",
        });
      },
      eraseLocal: () => {
        forgetKept("all");
        forgetEdition("customer");
        forgetEdition("captain");
        wipeClientSensitiveState();
        set({
          customerName: "",
          phone: "",
          registeredAt: null,
          captain: null,
          requests: [],
          captainJobs: [],
          openOffers: [],
          payments: [],
          topUps: [],
          saved: [],
          role: "customer",
          gateOpen: false,
          qiCard: "",
          liveError: "",
        });
      },
      locate: async (force) => {
        const current = get().here;
        if (current && !force) return current;
        set({ locating: true, locateError: "" });
        try {
          const point = await askHere();
          const chosen = chooseFix(current ? { lat: current.lat, lng: current.lng, accuracy: get().hereAccuracy ?? 999 } : null, point) ?? point;
          set({ here: { lat: chosen.lat, lng: chosen.lng }, hereAccuracy: chosen.accuracy, locating: false, locateError: "" });
          return chosen;
        } catch {
          set({
            locating: false,
            locateError: "ما انقرأ موقعك. اسمح بالموقع للمتصفح، ثم اضغط المسافة مرة ثانية.",
          });
          return null;
        }
      },
    }),
    {
      name: storeKey(),
      skipHydration: true,
      storage: createJSONStorage(() => ({
        getItem: (name) => {
          try {
            const storedRaw = localStorage.getItem(name) ?? (name === "harfaa-customer-v1" ? localStorage.getItem("fursa-customer-v1") : null);
            if (name === "harfaa-customer-v1") {
              try {
                const old = unsealLocalEnvelope(localStorage.getItem("fursa-customer-v1"));
                if (old?.includes("qiCard")) {
                  const parsed = JSON.parse(old) as { state?: { qiCard?: string } };
                  if (parsed.state && "qiCard" in parsed.state) {
                    delete parsed.state.qiCard;
                    localStorage.setItem("fursa-customer-v1", sealLocalEnvelope(JSON.stringify(parsed)));
                  }
                }
              } catch {
                /* المفتاح القديم يُترك إذا تعذر قراءته */
              }
            }
            if (!storedRaw) return null;
            const raw = unsealLocalEnvelope(storedRaw);
            if (!raw) return null;
            const data = JSON.parse(raw) as {
              state?: {
                qiCard?: string;
                captain?: { photo?: string };
                topUps?: { image?: string; reference?: string }[];
                payments?: { feeAccount?: string; reference?: string; method?: string }[];
              };
            };
            let dirty = !isSealedEnvelope(storedRaw);
            if (data.state && "qiCard" in data.state) {
              delete data.state.qiCard;
              dirty = true;
            }
            if (Array.isArray(data.state?.payments)) {
              for (const pay of data.state.payments) {
                if (pay.feeAccount) {
                  pay.feeAccount = "";
                  dirty = true;
                }
                if (pay.reference && /\d{4,}/.test(pay.reference)) {
                  pay.reference = maskPayRef((pay.method as PayMethod) || "qi", pay.reference);
                  dirty = true;
                }
              }
            }
            if (Array.isArray(data.state?.topUps)) {
              for (const row of data.state.topUps) {
                if (row.image) {
                  row.image = "";
                  dirty = true;
                }
                if (row.reference && /\d/.test(row.reference)) {
                  row.reference = "عملية";
                  dirty = true;
                }
              }
            }
            if (raw.length > 400_000) {
              if (data.state?.captain?.photo && data.state.captain.photo.length > 400) {
                data.state.captain.photo = "";
                dirty = true;
              }
              if (Array.isArray(data.state?.topUps)) {
                for (const row of data.state.topUps) {
                  if (row.image) {
                    row.image = "";
                    dirty = true;
                  }
                }
              }
            }
            const slim = JSON.stringify(data);
            if (dirty) {
              localStorage.setItem(name, sealLocalEnvelope(slim));
            }
            return slim;
          } catch {
            try {
              localStorage.removeItem(name);
            } catch {
              /* التخزين مقفول */
            }
            return null;
          }
        },
        setItem: (name, value) => {
          try {
            rememberPersist(value);
            localStorage.setItem(name, sealLocalEnvelope(value));
          } catch {
            /* الذاكرة ممتلئة لا توقف التطبيق */
          }
        },
        removeItem: (name) => {
          try {
            localStorage.removeItem(name);
          } catch {
            /* التخزين مقفول */
          }
        },
      })),
      merge: (persisted, current) => {
        const savedState = (persisted ?? {}) as { requests?: JobRequest[]; captainJobs?: CaptainJob[]; searchKm?: number };
        const requests = Array.isArray(savedState.requests) ? savedState.requests.map((row) => withoutOldTrip(row)) : undefined;
        const captainJobs = Array.isArray(savedState.captainJobs)
          ? savedState.captainJobs.map((row) => withoutOldTrip(row)).filter((job) => job.source !== "seed" && !job.id.startsWith("seed-"))
          : undefined;
        const searchKm = RADAR_KM;
        const keptCaptain = readKeptCaptain();
        const keptCustomer = readKeptCustomer();
        const saved = (persisted ?? {}) as { phone?: string; customerName?: string; captain?: unknown; registeredAt?: number | null; cityId?: string; homeLabel?: string; homePin?: { lat: number; lng: number } | null };
        return {
          ...current,
          ...(persisted as object),
          qiCard: "",
          searchKm,
          nationwide: false,
          ...(requests ? { requests } : {}),
          ...(captainJobs ? { captainJobs } : {}),
          ...(!saved.captain && keptCaptain ? { captain: keptCaptain } : {}),
          ...(!saved.phone && keptCustomer
            ? {
                phone: keptCustomer.phone,
                customerName: saved.customerName || keptCustomer.name,
                registeredAt: saved.registeredAt ?? keptCustomer.registeredAt,
                cityId: saved.cityId || keptCustomer.cityId,
                homeLabel: saved.homeLabel || keptCustomer.homeLabel,
                homePin: saved.homePin ?? keptCustomer.homePin,
              }
            : {}),
        };
      },
      partialize: (s) => ({
        cityId: s.cityId,
        customerName: s.customerName,
        phone: s.phone,
        registeredAt: s.registeredAt ?? null,
        saved: s.saved,
        requests: s.requests,
        payments: s.payments.map((pay) => ({
          ...pay,
          reference: maskPayRef(pay.method, pay.reference),
          feeAccount: "",
        })),
        topUps: s.topUps.map((row) => ({ ...row, image: "", reference: "عملية" })),
        captain: s.captain ? { ...s.captain, photo: s.captain.photo && s.captain.photo.length > 400 ? "" : s.captain.photo } : null,
        captainJobs: s.captainJobs,
        theme: s.theme,
        lang: s.lang,
        font: s.font,
        hidden: s.hidden,
        preferred: s.preferred,
        sounds: s.sounds,
        vibrate: s.vibrate === true,
        smartNotify: s.smartNotify !== false,
        searchKm: RADAR_KM,
        nationwide: false,
        role: s.role,
        feeRate: s.feeRate,
        trialOpen: s.trialOpen,
        customerWallet: s.customerWallet,
        customerScore: s.customerScore,
        customerVotes: s.customerVotes,
        customerExcellent: s.customerExcellent,
        homePin: s.homePin,
        homeLabel: s.homeLabel,
        subPin: s.subPin,
      }),
    },
  ),
);

if (typeof window !== "undefined") {
  let sent = "";
  useApp.subscribe((state) => {
    const phone = state.phone.replace(/\s/g, "");
    const captainPhone = state.captain?.phone.replace(/\s/g, "") ?? "";
    const key = `${phone}|${captainPhone}|${state.customerName}|${state.captain?.tradeId ?? ""}`;
    if (key === sent) return;
    sent = key;
    if (/^07\d{9}$/.test(phone)) {
      void saveMember({
        data: { phone, name: state.customerName, role: "customer", tradeId: "", cityId: state.cityId, deviceKey: deviceKey("customer") },
      }).catch(() => undefined);
    }
    if (state.captain && /^07\d{9}$/.test(captainPhone) && captainPhone !== phone) {
      void saveMember({
        data: {
          phone: captainPhone,
          name: state.captain.name,
          role: "captain",
          tradeId: state.captain.tradeId,
          cityId: state.captain.cityId,
          address: state.captain.area,
          age: state.captain.age,
          fitness: state.captain.fitness,
          deviceKey: deviceKey("captain"),
        },
      }).catch(() => undefined);
    }
  });
  window.addEventListener("online", () => {
    void flushOfflineLiveQueue();
  });
  setTimeout(() => {
    void flushOfflineLiveQueue();
  }, 1500);
}
