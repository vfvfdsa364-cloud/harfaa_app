import { useApp } from "@/lib/store";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const LEVEL = 0.5;

function context() {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) ctx = new AudioCtx();
  if (ctx.state === "suspended") void ctx.resume();
  if (!master || master.context !== ctx) {
    master = ctx.createGain();
    master.gain.value = LEVEL;
    master.connect(ctx.destination);
  }
  return ctx;
}

function audio() {
  if (!useApp.getState().sounds) return null;
  return context();
}

function alarmAudio() {
  return context();
}

function bell(current: AudioContext, out: GainNode, start: number, freq: number, peak: number, dur: number) {
  const tone = current.createOscillator();
  const air = current.createOscillator();
  const airGain = current.createGain();
  const gain = current.createGain();
  tone.type = "sine";
  air.type = "triangle";
  tone.frequency.setValueAtTime(freq, start);
  air.frequency.setValueAtTime(freq * 2, start);
  airGain.gain.value = 0.16;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.02, peak), start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  tone.connect(gain);
  air.connect(airGain);
  airGain.connect(gain);
  gain.connect(out);
  tone.start(start);
  air.start(start);
  tone.stop(start + dur + 0.02);
  air.stop(start + dur + 0.02);
}

function playNotes(current: AudioContext, notes: number[], gap: number, peak: number, dur: number) {
  if (!master) return;
  const t = current.currentTime;
  notes.forEach((freq, i) => bell(current, master!, t + i * gap, freq, peak, dur));
}

export function playBlip(ms = 200) {
  try {
    const current = alarmAudio();
    if (!current || current.state !== "running") return;
    const freq = ms < 150 ? 784 : ms < 400 ? 659.25 : 523.25;
    playNotes(current, [freq], 0, 0.22, 0.16);
  } catch {
    /* الصوت اختياري */
  }
}

export function playTap() {
  try {
    const current = audio();
    if (!current || !master) return;
    bell(current, master, current.currentTime, 880, 0.16, 0.09);
  } catch {
    /* الصوت اختياري */
  }
}

export function playWarn() {
  try {
    const current = audio();
    if (!current) return;
    playNotes(current, [392, 311.13], 0.18, 0.2, 0.2);
  } catch {
    /* الصوت اختياري */
  }
}

export function playSuccess() {
  try {
    const current = audio();
    if (!current) return;
    const run = () => {
      if (current.state !== "running") return;
      playNotes(current, [523.25, 659.25, 783.99], 0.14, 0.24, 0.32);
    };
    if (current.state === "running") run();
    else void current.resume().then(run);
  } catch {
    /* الصوت اختياري */
  }
}

/** رنة وصول الطلب: نغمتان ناعمتان تمتزجان، بلا صفارة. */
export function playIncoming() {
  try {
    if (!useApp.getState().sounds) return;
    const current = alarmAudio();
    if (!current) return;
    const run = () => {
      if (current.state !== "running" || !master) return;
      const t = current.currentTime;
      bell(current, master, t, 523.25, 0.16, 0.55);
      bell(current, master, t + 0.12, 659.25, 0.14, 0.7);
      bell(current, master, t + 0.42, 783.99, 0.18, 0.85);
      bell(current, master, t + 0.7, 659.25, 0.12, 0.6);
      if (useApp.getState().vibrate && typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate([70, 50, 70, 50, 140]);
      }
    };
    if (current.state === "running") run();
    else void current.resume().then(run);
  } catch {
    /* الصوت اختياري */
  }
}

let lastSpoken = "";
let lastSpokenAt = 0;

export function speakLine(text: string) {
  try {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const clean = text.trim();
    if (!clean) return;
    const now = Date.now();
    if (clean === lastSpoken && now - lastSpokenAt < 1500) return;
    lastSpoken = clean;
    lastSpokenAt = now;
    const line = new SpeechSynthesisUtterance(clean);
    line.lang = "ar";
    line.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(line);
  } catch {
    /* الصوت اختياري */
  }
}

export function playApproved() {
  try {
    const current = audio();
    if (!current) return;
    playNotes(current, [659.25, 830.61, 987.77], 0.11, 0.2, 0.22);
  } catch {
    /* الصوت اختياري */
  }
}

/** نغمة وصول الزبون في المسار المعكوس: نغمة ترحيبية متصاعدة مع اهتزاز تفاعلي لطيف. */
export function playCustomerArrival() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([55, 40, 110]);
    }
    const current = audio();
    if (!current) return;
    const run = () => {
      if (current.state !== "running" || !master) return;
      const t = current.currentTime;
      bell(current, master, t, 523.25, 0.22, 0.28);
      bell(current, master, t + 0.11, 659.25, 0.24, 0.3);
      bell(current, master, t + 0.22, 783.99, 0.26, 0.34);
      bell(current, master, t + 0.34, 1046.5, 0.28, 0.55);
    };
    if (current.state === "running") run();
    else void current.resume().then(run);
  } catch {
    /* الصوت اختياري */
  }
}

/** تنبيه الكابتن بوصول الزبون إلى المحل/الموقع في المسار المعكوس. */
export function playCaptainArrivePing() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate && useApp.getState().vibrate) {
      navigator.vibrate([120, 70, 180]);
    }
    const current = audio();
    if (!current) return;
    const run = () => {
      if (current.state !== "running" || !master) return;
      const t = current.currentTime;
      bell(current, master, t, 659.25, 0.24, 0.32);
      bell(current, master, t + 0.14, 880, 0.28, 0.45);
      bell(current, master, t + 0.34, 1046.5, 0.24, 0.6);
    };
    if (current.state === "running") run();
    else void current.resume().then(run);
  } catch {
    /* الصوت اختياري */
  }
}

let alarmOn = false;
let alarmTimer: number | null = null;

function ringBurst() {
  const current = alarmAudio();
  if (!current || current.state !== "running" || !master) return;
  playNotes(current, [523.25, 659.25, 783.99, 1046.5], 0.16, 0.34, 0.42);
}

export function startAlarm() {
  alarmOn = true;
  if (alarmTimer != null) return;
  const loop = () => {
    if (!alarmOn) {
      alarmTimer = null;
      return;
    }
    ringBurst();
    alarmTimer = window.setTimeout(loop, 1800);
  };
  loop();
}

export function stopAlarm() {
  alarmOn = false;
  if (alarmTimer != null) window.clearTimeout(alarmTimer);
  alarmTimer = null;
}

export async function primeAudio() {
  const current = alarmAudio();
  if (current?.state === "suspended") await current.resume();
}

export async function unlockAlarm() {
  await primeAudio();
  startAlarm();
}

let ownerOn = false;
let ownerTimer: number | null = null;

function ownerBurst() {
  const current = alarmAudio();
  if (!current || current.state !== "running") return;
  playNotes(current, [349.23, 440, 523.25], 0.2, 0.26, 0.28);
}

export function startOwnerSiren() {
  ownerOn = true;
  if (ownerTimer != null) return;
  const loop = () => {
    if (!ownerOn) {
      ownerTimer = null;
      return;
    }
    ownerBurst();
    ownerTimer = window.setTimeout(loop, 1600);
  };
  loop();
}

export function stopOwnerSiren() {
  ownerOn = false;
  if (ownerTimer != null) window.clearTimeout(ownerTimer);
  ownerTimer = null;
}
