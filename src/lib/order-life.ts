export const LIFE = {
  NEW: "NEW",
  OPEN: "OPEN",
  OFFERED: "OFFERED",
  PRICE_AGREED: "PRICE_AGREED",
  CAPTAIN_EN_ROUTE: "CAPTAIN_EN_ROUTE",
  CAPTAIN_ARRIVED: "CAPTAIN_ARRIVED",
  IN_PROGRESS: "IN_PROGRESS",
  CAPTAIN_COMPLETED: "CAPTAIN_COMPLETED",
  CUSTOMER_CONFIRMED: "CUSTOMER_CONFIRMED",
  RATING_PENDING: "RATING_PENDING",
  COMPLETED: "COMPLETED",
  CLOSED: "CLOSED",
  REVIEW: "REVIEW",
} as const;

export type LifeName = (typeof LIFE)[keyof typeof LIFE];

const RANK: LifeName[] = [
  LIFE.NEW,
  LIFE.OPEN,
  LIFE.OFFERED,
  LIFE.PRICE_AGREED,
  LIFE.CAPTAIN_EN_ROUTE,
  LIFE.CAPTAIN_ARRIVED,
  LIFE.IN_PROGRESS,
  LIFE.CAPTAIN_COMPLETED,
  LIFE.REVIEW,
  LIFE.CUSTOMER_CONFIRMED,
  LIFE.RATING_PENDING,
  LIFE.COMPLETED,
  LIFE.CLOSED,
];

export type LifeJob = {
  status: string;
  stage: string;
  life?: string;
  makerId?: string | null;
  phone?: string;
  ownerPhone?: string;
  finishedAt?: number | null;
  finishedBy?: string;
  confirmedAt?: number | null;
  confirmedBy?: string;
  closing?: boolean;
  customerEnd?: boolean;
  rating?: number | null;
  guestRating?: number | null;
  disputeBy?: "customer" | "captain" | "";
  disputeReason?: string;
  disputeState?: "" | "open" | "agreed" | "admin";
  cue?: string;
  updatedAt?: number;
};

const NAMES = new Set<string>(RANK);

export function inferLife(job: LifeJob): LifeName {
  if (job.life && NAMES.has(job.life)) return job.life as LifeName;
  if (job.status === "done" || job.status === "cancelled" || job.status === "declined") return LIFE.CLOSED;
  if (job.stage === "work" || job.stage === "pay") return LIFE.IN_PROGRESS;
  if (job.stage === "arrived") return LIFE.CAPTAIN_ARRIVED;
  if (job.stage === "go") return LIFE.CAPTAIN_EN_ROUTE;
  if (job.stage === "ask" || job.stage === "fee") return LIFE.PRICE_AGREED;
  if (job.stage === "offer") return LIFE.OFFERED;
  if (job.status === "new" || job.status === "accepted") return LIFE.OPEN;
  return LIFE.NEW;
}

function rank(life?: string) {
  const index = RANK.indexOf((life || "") as LifeName);
  return index < 0 ? -1 : index;
}

export function captainFinish<T extends LifeJob>(job: T, captainPhone: string, now: number): T {
  const life = inferLife(job);
  if (job.status === "done" || job.status === "cancelled") throw new Error("الطلب مغلق");
  if (job.makerId && job.makerId !== captainPhone) throw new Error("هذا الطلب ليس لهذا الكابتن");
  if (life === LIFE.CAPTAIN_COMPLETED) {
    if (job.finishedBy && job.finishedBy !== captainPhone) throw new Error("أنهى كابتن آخر هذا الطلب");
    return job;
  }
  if (life !== LIFE.IN_PROGRESS && life !== LIFE.REVIEW) throw new Error("يُنهى العمل بعد بدئه");
  return {
    ...job,
    life: LIFE.CAPTAIN_COMPLETED,
    finishedAt: job.finishedAt && life === LIFE.REVIEW ? now : now,
    finishedBy: captainPhone,
    closing: true,
    customerEnd: false,
    status: "accepted",
    stage: "work",
    cue: "ك:أعلن الكابتن انتهاء العمل",
    disputeState: "",
    disputeBy: "",
    disputeReason: "",
    updatedAt: now,
  };
}

export function customerAnswer<T extends LifeJob>(job: T, customerPhone: string, yes: boolean, now: number): T {
  const life = inferLife(job);
  const owner = job.ownerPhone || job.phone || "";
  if (owner && customerPhone !== owner && customerPhone !== job.phone) throw new Error("التأكيد لصاحب الطلب");
  if (life !== LIFE.CAPTAIN_COMPLETED) throw new Error("أكّد الكابتن انتهاء العمل أولاً");
  if (!yes) {
    return {
      ...job,
      life: LIFE.REVIEW,
      closing: false,
      customerEnd: false,
      status: "accepted",
      stage: "work",
      cue: "ز:العمل لم يكتمل ويحتاج معالجة",
      disputeState: "open",
      disputeBy: "customer",
      disputeReason: "العمل ما اكتمل",
      updatedAt: now,
    };
  }
  return {
    ...job,
    life: LIFE.CLOSED,
    closing: true,
    customerEnd: true,
    confirmedAt: now,
    confirmedBy: customerPhone,
    status: "done",
    stage: "work",
    cue: "ز:تم تأكيد إنجاز العمل",
    updatedAt: now,
  };
}

export function rateOnce<T extends LifeJob>(job: T, side: "customer" | "captain", stars: number): T {
  if (job.status !== "done" && inferLife(job) !== LIFE.CLOSED) throw new Error("لا يُقيَّم طلب غير مكتمل");
  const score = Math.min(5, Math.max(1, Math.round(stars)));
  if (!Number.isFinite(score) || score < 1) throw new Error("التقييم من 1 إلى 5");
  if (side === "customer") {
    if (job.rating != null) throw new Error("التقييم محفوظ مرة واحدة");
    return { ...job, rating: score, life: LIFE.CLOSED };
  }
  if (job.guestRating != null) throw new Error("التقييم محفوظ مرة واحدة");
  return { ...job, guestRating: score, life: LIFE.CLOSED };
}

/** تحديث قديم لا يرجع طلباً أعلن الكابتن انتهاءه، ولا يمسح تقييماً محفوظاً. */
export function stampLife<T extends LifeJob>(prev: T, next: T): T {
  const locked = prev.rating != null ? prev.rating : next.rating;
  const guest = prev.guestRating != null ? prev.guestRating : next.guestRating;
  const prevLife = prev.life ? inferLife(prev) : "";
  const nextLife = next.life ? inferLife(next) : "";
  if (prevLife && rank(prevLife) > rank(nextLife)) {
    const hold = prevLife === LIFE.CAPTAIN_COMPLETED || prevLife === LIFE.REVIEW;
    return {
      ...next,
      life: prev.life,
      finishedAt: prev.finishedAt ?? next.finishedAt,
      finishedBy: prev.finishedBy || next.finishedBy,
      confirmedAt: prev.confirmedAt ?? next.confirmedAt,
      confirmedBy: prev.confirmedBy || next.confirmedBy,
      closing: hold ? prev.closing : next.closing,
      customerEnd: prev.customerEnd === true ? true : next.customerEnd,
      status: prev.status === "done" ? "done" : hold && next.status === "done" && next.customerEnd !== true ? "accepted" : next.status,
      stage: hold && next.status !== "done" ? "work" : next.stage,
      rating: locked,
      guestRating: guest,
    };
  }
  if (prevLife === LIFE.CAPTAIN_COMPLETED && next.status === "done" && next.customerEnd !== true) {
    return { ...next, life: prev.life, status: "accepted", stage: "work", closing: true, finishedAt: prev.finishedAt, finishedBy: prev.finishedBy, rating: locked, guestRating: guest };
  }
  return { ...next, rating: locked, guestRating: guest };
}
