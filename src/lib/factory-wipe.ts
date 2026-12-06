import { forgetKept } from "@/lib/form-keep";
import { useApp } from "@/lib/store";

export function applyFactoryWipe(customerWipe: number, captainWipe: number) {
  const customer = Number(customerWipe) || 0;
  const captain = Number(captainWipe) || 0;
  let seenCustomer = 0;
  let seenCaptain = 0;
  try {
    seenCustomer = Number(localStorage.getItem("harfaa-wipe-customer") || 0);
    seenCaptain = Number(localStorage.getItem("harfaa-wipe-captain") || 0);
  } catch {
    return;
  }
  const customerNew = customer > seenCustomer;
  const captainNew = captain > seenCaptain;
  if (!customerNew && !captainNew) return;
  if (customerNew) {
    try { localStorage.setItem("harfaa-wipe-customer", String(customer)); } catch { /* ignore */ }
  }
  if (captainNew) {
    try { localStorage.setItem("harfaa-wipe-captain", String(captain)); } catch { /* ignore */ }
  }
  useApp.setState({
    phone: "",
    customerName: "",
    registeredAt: null,
    requests: [],
    payments: [],
    topUps: [],
    saved: [],
    preferred: [],
    hidden: [],
    subPin: null,
    homePin: null,
    homeLabel: "",
    gateOpen: false,
    captain: null,
    captainJobs: [],
    customerWallet: 0,
    customerScore: 0,
    customerVotes: 0,
    customerExcellent: false,
    role: "customer",
  });
  forgetKept("all");
  try { localStorage.removeItem("harfaa-captain-number"); } catch { /* ignore */ }
}
