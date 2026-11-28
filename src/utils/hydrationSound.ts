/**
 * Universal, loud mobile-ready hydration alert audio & notification engine.
 *
 * Uses a pre-synthesized high-clarity multi-harmonic PCM WAV played through
 * an unlocked HTMLAudioElement (media channel — works on iOS Safari, Android
 * Chrome, Samsung Internet, and installed PWAs), paired with a boosted Web
 * Audio fallback, tactile vibration on Android, and ServiceWorker-backed
 * system notifications so alerts appear reliably on any smartphone.
 */

let cachedWavBlobUrl: string | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockerInstalled = false;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Synthesizes a crisp, loud, pleasant double-chime hydration alert (16-bit PCM WAV).
 * Tuned to 880Hz–2640Hz with 2nd/3rd harmonics so tiny smartphone speakers project
 * it clearly even in a noisy gym or pocket, with soft saturation to prevent clipping.
 */
function buildLoudHydrationWavUrl(): string | null {
  if (cachedWavBlobUrl) return cachedWavBlobUrl;
  if (typeof window === "undefined" || typeof Blob === "undefined") return null;

  try {
    const sampleRate = 24000;
    const durationSec = 1.65;
    const numSamples = Math.floor(sampleRate * durationSec);
    const pcm = new Int16Array(numSamples);

    // Two energetic ascending water-bell phrases:
    // Phrase 1: A5 (880) -> C#6 (1108.73) -> E6 (1318.51) -> A6 (1760)
    // Phrase 2 (echo stronger): E6 (1318.51) -> A6 (1760)
    const notes: {
      start: number;
      dur: number;
      freqStart: number;
      freqEnd: number;
      amp: number;
    }[] = [
      { start: 0.0, dur: 0.24, freqStart: 880, freqEnd: 905, amp: 0.92 },
      { start: 0.16, dur: 0.24, freqStart: 1108.73, freqEnd: 1130, amp: 0.95 },
      { start: 0.32, dur: 0.26, freqStart: 1318.51, freqEnd: 1340, amp: 0.98 },
      { start: 0.48, dur: 0.38, freqStart: 1760, freqEnd: 1760, amp: 1.0 },
      // Short pause, then unmistakable repeat chime so user catches it immediately
      { start: 0.92, dur: 0.26, freqStart: 1318.51, freqEnd: 1335, amp: 0.96 },
      { start: 1.1, dur: 0.52, freqStart: 1760, freqEnd: 1760, amp: 1.0 },
    ];

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let sample = 0;

      for (const note of notes) {
        const dt = t - note.start;
        if (dt < 0 || dt > note.dur) continue;

        const progress = dt / note.dur;
        const freq =
          note.freqStart + (note.freqEnd - note.freqStart) * Math.min(1, dt / 0.09);

        // Fast percussive attack (8ms) + full loud sustain + smooth tail
        const attack = Math.min(1, dt / 0.008);
        const decay = Math.exp(-3.4 * progress);
        const env = attack * decay * note.amp;

        // Fundamental + 2nd & 3rd bell harmonics for maximum mobile speaker audibility
        const phase = 2 * Math.PI * freq * dt;
        const tone =
          0.62 * Math.sin(phase) +
          0.26 * Math.sin(2 * phase) +
          0.12 * Math.sin(3 * phase);

        sample += env * tone;
      }

      // Soft tanh limiter to maximize perceived loudness (~94% peak) with zero harsh distortion
      const limited = Math.tanh(sample * 1.35) * 0.95;
      pcm[i] = Math.max(-32767, Math.min(32767, Math.round(limited * 32767)));
    }

    const dataSize = pcm.length * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeAscii(view, 0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(view, 8, "WAVE");
    writeAscii(view, 12, "fmt ");
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // Bits per sample
    writeAscii(view, 36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < pcm.length; i++) {
      view.setInt16(offset, pcm[i], true);
      offset += 2;
    }

    const blob = new Blob([buffer], { type: "audio/wav" });
    cachedWavBlobUrl = URL.createObjectURL(blob);
    return cachedWavBlobUrl;
  } catch {
    return null;
  }
}

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  if (!sharedAudioEl) {
    const url = buildLoudHydrationWavUrl();
    if (!url) return null;
    const el = new Audio(url);
    el.preload = "auto";
    el.volume = 1.0;
    el.setAttribute("playsinline", "true");
    sharedAudioEl = el;
  }
  return sharedAudioEl;
}

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

/**
 * Unlocks both HTMLAudioElement and WebAudio on the user's first tap/click
 * so scheduled background timers can ring loudly on iOS & Android smartphones.
 */
export function unlockMobileHydrationAudio(): void {
  if (audioUnlocked) return;

  // 1. Unlock Web Audio Context
  const ctx = getSharedAudioContext();
  if (ctx) {
    try {
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore
    }
  }

  // 2. Prime HTMLAudioElement muted so future automatic alerts are permitted on mobile
  const el = getSharedAudioElement();
  if (el) {
    try {
      el.muted = true;
      el.currentTime = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            el.pause();
            el.currentTime = 0;
            el.muted = false;
            audioUnlocked = true;
          })
          .catch(() => {
            el.muted = false;
          });
      } else {
        el.pause();
        el.currentTime = 0;
        el.muted = false;
        audioUnlocked = true;
      }
    } catch {
      el.muted = false;
    }
  }
}

/**
 * Installs one-time passive listeners to unlock mobile audio on first interaction.
 */
export function installHydrationAudioUnlocker(): () => void {
  if (typeof window === "undefined" || unlockerInstalled) {
    return () => {};
  }
  unlockerInstalled = true;

  // Pre-build the WAV blob eagerly so playback has zero latency
  buildLoudHydrationWavUrl();

  const handleGesture = () => {
    unlockMobileHydrationAudio();
    if (audioUnlocked) {
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener("pointerdown", handleGesture, true);
    window.removeEventListener("touchstart", handleGesture, true);
    window.removeEventListener("click", handleGesture, true);
    window.removeEventListener("keydown", handleGesture, true);
    unlockerInstalled = false;
  };

  window.addEventListener("pointerdown", handleGesture, { capture: true, passive: true });
  window.addEventListener("touchstart", handleGesture, { capture: true, passive: true });
  window.addEventListener("click", handleGesture, { capture: true, passive: true });
  window.addEventListener("keydown", handleGesture, { capture: true, passive: true });

  return cleanup;
}

async function playBoostedWebAudioChime(): Promise<boolean> {
  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (ctx.state !== "running") return false;

    const now = ctx.currentTime + 0.01;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, now);
    compressor.knee.setValueAtTime(12, now);
    compressor.ratio.setValueAtTime(6, now);
    compressor.attack.setValueAtTime(0.003, now);
    compressor.release.setValueAtTime(0.15, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.92, now);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    const notes = [
      { start: 0.0, dur: 0.24, freq: 880 },
      { start: 0.16, dur: 0.24, freq: 1108.73 },
      { start: 0.32, dur: 0.26, freq: 1318.51 },
      { start: 0.48, dur: 0.38, freq: 1760 },
      { start: 0.92, dur: 0.26, freq: 1318.51 },
      { start: 1.1, dur: 0.48, freq: 1760 },
    ];

    for (const note of notes) {
      const oscMain = ctx.createOscillator();
      const oscHarm = ctx.createOscillator();
      const gain = ctx.createGain();

      oscMain.type = "triangle";
      oscMain.frequency.setValueAtTime(note.freq, now + note.start);

      oscHarm.type = "sine";
      oscHarm.frequency.setValueAtTime(note.freq * 2, now + note.start);

      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.68, now + note.start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.dur);

      oscMain.connect(gain);
      oscHarm.connect(gain);
      gain.connect(compressor);

      oscMain.start(now + note.start);
      oscHarm.start(now + note.start);
      oscMain.stop(now + note.start + note.dur + 0.02);
      oscHarm.stop(now + note.start + note.dur + 0.02);
    }

    return true;
  } catch {
    return false;
  }
}

export function triggerHydrationVibration(): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate([260, 110, 260, 110, 420]);
    }
  } catch {
    // Ignore on browsers without vibration API (e.g. iOS Safari)
  }
}

/**
 * Plays a loud, unmistakable hydration alert chime across all smartphones
 * (iPhone, Android, PWA) and desktop browsers, plus tactile vibration on mobile.
 * Returns true if audio played cleanly, or false if blocked by browser autoplay policy.
 */
export async function playLoudHydrationAlertSound(): Promise<boolean> {
  triggerHydrationVibration();

  // Primary path: HTMLAudioElement with synthesized high-clarity PCM WAV (works through media channel on iOS & Android)
  const el = getSharedAudioElement();
  if (el) {
    try {
      el.muted = false;
      el.volume = 1.0;
      el.pause();
      el.currentTime = 0;
      await el.play();
      audioUnlocked = true;
      return true;
    } catch {
      // Fallback to boosted Web Audio engine below
    }
  }

  return playBoostedWebAudioChime();
}

/**
 * Displays a native system notification that works reliably on Android Chrome,
 * iOS installed PWAs, and desktop browsers (prefers ServiceWorkerRegistration.showNotification
 * because Android Chrome blocks `new Notification()` directly).
 */
export async function showUniversalHydrationNotification(params: {
  title: string;
  body: string;
  icon?: string;
}): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  const notifOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: params.body,
    icon: params.icon || "/icon-192.png",
    badge: "/icon-192.png",
    tag: "personal-nutri-fit-hydration",
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [260, 110, 260, 110, 420],
  };

  // 1. Prefer ServiceWorker showNotification (required on Android Chrome & PWAs)
  if ("serviceWorker" in navigator) {
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration()) ||
        (await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
        ]));
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(params.title, notifOptions);
        return true;
      }
    } catch {
      // Fall through to window.Notification
    }
  }

  // 2. Fallback to desktop window.Notification
  try {
    new Notification(params.title, {
      body: params.body,
      icon: params.icon || "/icon-192.png",
      tag: "personal-nutri-fit-hydration",
      requireInteraction: true,
      silent: false,
    });
    return true;
  } catch {
    return false;
  }
}
