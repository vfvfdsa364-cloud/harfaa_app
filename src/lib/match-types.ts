import type { PriceBid } from "@/lib/deal";

export type MatchCaptainCard = {
  name: string;
  tradeId: string;
  tradeName: string;
  years: number;
  rating: number;
  reviews: number;
  jobs: number;
  km: number;
  lat: number | null;
  lng: number | null;
  phone?: string;
  photo?: string;
};

export type MatchOfferCard = {
  id: string;
  orderId: string;
  expiresAt: number;
  firstName: string;
  tradeName: string;
  note: string;
  area: string;
  km: number;
  phone: string;
  fullName: string;
  lat: number | null;
  lng: number | null;
  revealed: boolean;
  mode: "instant" | "open";
  quote: number | null;
  stage?: "confirm" | "offer" | "ask" | "fee" | "go" | "arrived" | "pay" | "work";
  agreedAt?: number;
  bids?: PriceBid[];
};

export type CustomerMatchView = {
  orderId: string;
  phase: "idle" | "searching" | "offered" | "miss" | "found" | "talk";
  expiresAt: number;
  captain: MatchCaptainCard | null;
  quote: number | null;
  mode: "instant" | "open";
  stage?: string;
  bids?: PriceBid[];
};

export type CaptainMatchView = {
  radarEnabled: boolean;
  smartAlertsEnabled: boolean;
  isVisible: boolean;
  blockedUntil: number;
  phase: "off" | "searching" | "offer" | "waiting" | "blocked";
  offer: MatchOfferCard | null;
  offers: MatchOfferCard[];
  openOffers?: MatchOfferCard[];
};
