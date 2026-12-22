/**
 * Nativne funkcije (rade samo u iOS aplikaciji; u browseru se tiho preskaču).
 * Face ID zaključavanje, podsjetnici (lokalne notifikacije) i vibracija.
 */
import { Capacitor } from "@capacitor/core";

export const isNative = () => Capacitor.isNativePlatform();

/* ---------- Vibracija ---------- */
export async function haptic(kind: "tap" | "success" | "warning" = "tap") {
  if (!isNative()) return;
  try {
    const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
    if (kind === "tap") await Haptics.impact({ style: ImpactStyle.Light });
    else await Haptics.notification({ type: kind === "success" ? NotificationType.Success : NotificationType.Warning });
  } catch {}
}

/* ---------- Lokalne postavke uređaja ---------- */
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

/* ---------- Face ID / Touch ID ---------- */
export type Biometry = { available: boolean; label: string };

export async function biometry(): Promise<Biometry> {
  if (!isNative()) return { available: false, label: "Face ID" };
  try {
    const { NativeBiometric, BiometryType } = await import("@capgo/capacitor-native-biometric");
    const r = await NativeBiometric.isAvailable({ useFallback: true });
    const label = r.biometryType === BiometryType.TOUCH_ID ? "Touch ID" : r.biometryType === BiometryType.FACE_ID ? "Face ID" : "šifra uređaja";
    return { available: r.isAvailable, label };
  } catch { return { available: false, label: "Face ID" }; }
}

export const lockEnabled = () => get("kb-lock") === "1";
export const setLockEnabled = (on: boolean) => set("kb-lock", on ? "1" : null);

/** Traži Face ID. Vraća true ako je korisnik potvrđen. */
export async function unlock(): Promise<boolean> {
  if (!isNative()) return true;
  try {
    const { NativeBiometric } = await import("@capgo/capacitor-native-biometric");
    await NativeBiometric.verifyIdentity({
      reason: "Otključaj Kućni budžet",
      title: "Kućni budžet",
      subtitle: "Potvrdi da si to ti",
      useFallback: true,
      fallbackTitle: "Koristi šifru uređaja",
    });
    return true;
  } catch { return false; }
}

/** Poziva cb svaki put kad se aplikacija vrati u prvi plan */
export async function onResume(cb: () => void): Promise<() => void> {
  if (!isNative()) return () => {};
  const { App } = await import("@capacitor/app");
  const h = await App.addListener("appStateChange", ({ isActive }) => { if (isActive) cb(); });
  return () => { h.remove(); };
}

/* ---------- Podsjetnici ---------- */
export type Reminders = { daily: boolean; dailyHour: number; rent: boolean; rentDay: number };
const DEF: Reminders = { daily: false, dailyHour: 20, rent: false, rentDay: 1 };

export function getReminders(): Reminders {
  try { return { ...DEF, ...JSON.parse(get("kb-reminders") || "{}") }; } catch { return DEF; }
}

/** Spremi i (ponovo) zakaži podsjetnike. Vraća false ako korisnik nije dozvolio notifikacije. */
export async function saveReminders(r: Reminders): Promise<boolean> {
  set("kb-reminders", JSON.stringify(r));
  if (!isNative()) return true;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  await LocalNotifications.cancel({ notifications: [{ id: 1 }, { id: 2 }] }).catch(() => {});
  if (!r.daily && !r.rent) return true;
  let perm = await LocalNotifications.checkPermissions();
  if (perm.display !== "granted") perm = await LocalNotifications.requestPermissions();
  if (perm.display !== "granted") return false;
  const list: import("@capacitor/local-notifications").LocalNotificationSchema[] = [];
  if (r.daily) list.push({
    id: 1, title: "Kućni budžet", body: "Jesi li upisao današnje troškove?",
    schedule: { on: { hour: r.dailyHour, minute: 0 }, allowWhileIdle: true },
  });
  if (r.rent) list.push({
    id: 2, title: "Kirija", body: "Danas je dan za kiriju. Ne zaboravi je upisati.",
    schedule: { on: { day: r.rentDay, hour: 9, minute: 0 }, allowWhileIdle: true },
  });
  await LocalNotifications.schedule({ notifications: list });
  return true;
}
