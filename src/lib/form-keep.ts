/** مسودة الاستمارة وملف المستخدم. لا يمس الطلبات ولا مسارها. */

import { sealLocalEnvelope, unsealLocalEnvelope } from "@/lib/local-vault";

const CAPTAIN_DRAFT = "harfaa-draft-captain";
const CUSTOMER_DRAFT = "harfaa-draft-customer";
const PAPERS_DRAFT = "harfaa-draft-papers";
const PROFILE_DRAFT = "harfaa-draft-profile";
const KEPT_CAPTAIN = "harfaa-kept-captain";
const KEPT_CUSTOMER = "harfaa-kept-customer";

export type CaptainFormDraft = {
  fullName: string;
  phone: string;
  tradeId: string;
  years: string;
  age: string;
  fitness: string;
  accepted: boolean;
};

export type CustomerFormDraft = {
  name: string;
  phone: string;
  email: string;
  accepted: boolean;
};

export type PapersDraft = {
  phone: string;
  service: string;
  kind: string;
  make: string;
  model: string;
  year: string;
  color: string;
  plate: string;
  load: string;
  licenseClass: string;
  chassis: string;
  holder: "owner" | "driver";
  docName: string;
};

export type ProfileDraft = {
  role: "captain" | "customer";
  phone: string;
  name: string;
  tradeId: string;
  city: string;
  address: string;
  years: string;
  age: string;
  bio: string;
};

export type KeptCaptain = {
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

export type KeptCustomer = {
  phone: string;
  name: string;
  cityId: string;
  registeredAt: number | null;
  homeLabel: string;
  homePin: { lat: number; lng: number } | null;
};

function read<T>(key: string): T | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const plain = unsealLocalEnvelope(raw);
    if (!plain) return null;
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, sealLocalEnvelope(JSON.stringify(value)));
  } catch {
    /* الذاكرة ممتلئة لا تمسح الملف المحفوظ */
  }
}

function drop(key: string) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    /* التخزين مقفول */
  }
}

export function readCaptainDraft() {
  return read<CaptainFormDraft>(CAPTAIN_DRAFT);
}

export function writeCaptainDraft(draft: CaptainFormDraft) {
  write(CAPTAIN_DRAFT, draft);
}

export function readCustomerDraft() {
  return read<CustomerFormDraft>(CUSTOMER_DRAFT);
}

export function writeCustomerDraft(draft: CustomerFormDraft) {
  write(CUSTOMER_DRAFT, draft);
}

export function readPapersDraft(phone: string) {
  const row = read<PapersDraft>(PAPERS_DRAFT);
  if (!row || row.phone.replace(/\s/g, "") !== phone.replace(/\s/g, "")) return null;
  return row;
}

export function writePapersDraft(draft: PapersDraft) {
  write(PAPERS_DRAFT, draft);
}

export function readProfileDraft(role: ProfileDraft["role"], phone: string) {
  const row = read<ProfileDraft>(PROFILE_DRAFT);
  if (!row || row.role !== role || row.phone.replace(/\s/g, "") !== phone.replace(/\s/g, "")) return null;
  return row;
}

export function writeProfileDraft(draft: ProfileDraft) {
  write(PROFILE_DRAFT, draft);
}

export function readKeptCaptain() {
  const row = read<KeptCaptain>(KEPT_CAPTAIN);
  if (!row || !/^07\d{9}$/.test(String(row.phone ?? "").replace(/\s/g, ""))) return null;
  return row;
}

export function readKeptCustomer() {
  const row = read<KeptCustomer>(KEPT_CUSTOMER);
  if (!row || !/^07\d{9}$/.test(String(row.phone ?? "").replace(/\s/g, ""))) return null;
  return row;
}

export function forgetKept(kind: "captain" | "customer" | "all") {
  if (kind !== "customer") {
    drop(CAPTAIN_DRAFT);
    drop(PAPERS_DRAFT);
    drop(KEPT_CAPTAIN);
  }
  if (kind !== "captain") {
    drop(CUSTOMER_DRAFT);
    drop(KEPT_CUSTOMER);
  }
  if (kind === "all") drop(PROFILE_DRAFT);
}

function slimPhoto(photo: unknown) {
  const value = String(photo ?? "");
  return value.length > 80_000 ? "" : value;
}

/** من حمولة الحفظ: يكتب الملف فقط إذا كان الرقم موجوداً، ولا يمسح ملفاً فارغاً. */
export function profileFromPersist(raw: string): { captain: KeptCaptain | null; customer: KeptCustomer | null } {
  const data = JSON.parse(raw) as {
    state?: {
      phone?: string;
      customerName?: string;
      cityId?: string;
      registeredAt?: number | null;
      homeLabel?: string;
      homePin?: { lat: number; lng: number } | null;
      captain?: KeptCaptain | null;
    };
  };
  const captain = data.state?.captain;
  const captainPhone = String(captain?.phone ?? "").replace(/\s/g, "");
  const phone = String(data.state?.phone ?? "").replace(/\s/g, "");
  return {
    captain: captain && /^07\d{9}$/.test(captainPhone)
      ? { ...captain, phone: captainPhone, photo: slimPhoto(captain.photo) }
      : null,
    customer: /^07\d{9}$/.test(phone)
      ? {
          phone,
          name: String(data.state?.customerName ?? ""),
          cityId: String(data.state?.cityId ?? "baghdad"),
          registeredAt: data.state?.registeredAt ?? null,
          homeLabel: String(data.state?.homeLabel ?? ""),
          homePin: data.state?.homePin ?? null,
        }
      : null,
  };
}

export function rememberPersist(raw: string) {
  try {
    const packed = profileFromPersist(raw);
    if (packed.captain) write(KEPT_CAPTAIN, packed.captain);
    if (packed.customer) write(KEPT_CUSTOMER, packed.customer);
  } catch {
    /* حمولة تالفة لا تمسح الملف السابق */
  }
}
