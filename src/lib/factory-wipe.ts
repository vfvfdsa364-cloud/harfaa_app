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
  if (customer > seenCustomer) {
    try { localStorage.setItem("harfaa-wipe-customer", String(customer)); } catch { /* ignore */ }
    const role = useApp.getState().role;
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
      role: role === "captain" ? "captain" : "customer",
    });
  }
  if (captain > seenCaptain) {
    try { localStorage.setItem("harfaa-wipe-captain", String(captain)); } catch { /* ignore */ }
    useApp.setState({ captain: null, captainJobs: [], role: "customer" });
  }
}
