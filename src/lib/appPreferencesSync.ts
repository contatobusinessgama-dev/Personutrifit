import { Unsubscribe } from "firebase/firestore";
import {
  CloudAppPreferences,
  subscribeCloudAppPreferences,
  upsertCloudAppPreferences,
} from "./firestoreSync";

type PrefsListener = (prefs: CloudAppPreferences, meta: { exists: boolean; uid: string }) => void;

let activeUid: string | null = null;
let activeUnsub: Unsubscribe | null = null;
let cachedPrefs: CloudAppPreferences | null = null;
let cachedExists = false;
const listeners = new Set<PrefsListener>();

// Per-key debounce timers so rapid typing/toggling batches cleanly without spamming Firestore
const debounceTimers = new Map<string, number>();

export function getActiveSyncUid(): string | null {
  return activeUid;
}

export function getCachedCloudPreferences(): {
  uid: string | null;
  exists: boolean;
  prefs: CloudAppPreferences | null;
} {
  return {
    uid: activeUid,
    exists: cachedExists,
    prefs: cachedPrefs,
  };
}

export function subscribeAppPreferences(listener: PrefsListener): () => void {
  listeners.add(listener);
  if (activeUid && cachedPrefs !== null) {
    listener(cachedPrefs, { exists: cachedExists, uid: activeUid });
  }
  return () => {
    listeners.delete(listener);
  };
}

export function startCloudPreferencesSync(
  uid: string,
  onCorePrefs?: (prefs: CloudAppPreferences, exists: boolean) => void
): () => void {
  stopCloudPreferencesSync();
  activeUid = uid;
  cachedPrefs = null;
  cachedExists = false;

  activeUnsub = subscribeCloudAppPreferences(
    uid,
    (prefs, exists) => {
      if (activeUid !== uid) return;
      cachedPrefs = prefs;
      cachedExists = exists;
      onCorePrefs?.(prefs, exists);
      listeners.forEach((fn) => {
        try {
          fn(prefs, { exists, uid });
        } catch {
          // Ignore individual subscriber errors
        }
      });
    },
    (err) => {
      console.warn("[Personal Nutri Fit Sync] Listener de preferências interrompido:", err);
    }
  );

  return () => {
    if (activeUid === uid) {
      stopCloudPreferencesSync();
    }
  };
}

export function stopCloudPreferencesSync(): void {
  if (activeUnsub) {
    try {
      activeUnsub();
    } catch {
      // Ignore unsubscribe error
    }
    activeUnsub = null;
  }
  for (const timerId of debounceTimers.values()) {
    window.clearTimeout(timerId);
  }
  debounceTimers.clear();
  activeUid = null;
  cachedPrefs = null;
  cachedExists = false;
}

export function syncCloudPreferencePatch(
  patch: Partial<CloudAppPreferences>,
  options?: { debounceKey?: string; debounceMs?: number }
): void {
  const uid = activeUid;
  if (!uid) return;

  cachedPrefs = {
    ...(cachedPrefs ?? {}),
    ...patch,
  };

  const key = options?.debounceKey ?? Object.keys(patch).sort().join(",");
  const delay = options?.debounceMs ?? 350;

  const existingTimer = debounceTimers.get(key);
  if (existingTimer) {
    window.clearTimeout(existingTimer);
  }

  const flush = () => {
    debounceTimers.delete(key);
    if (activeUid !== uid) return;
    void upsertCloudAppPreferences(uid, patch).catch((err) => {
      console.warn("[Personal Nutri Fit Sync] Falha ao sincronizar preferências:", err);
    });
  };

  if (delay <= 0) {
    flush();
  } else {
    const id = window.setTimeout(flush, delay);
    debounceTimers.set(key, id);
  }
}
