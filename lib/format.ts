export const MONTHS = ["Januar","Februar","Mart","April","Maj","Juni","Juli","August","Septembar","Oktobar","Novembar","Decembar"];

/** Bosanski format: 1.234,50 — ručno, jer neki uređaji nemaju bs-BA lokalizaciju */
function group(n: string) { return n.replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
export function fmt(v: number) {
  const neg = v < 0, [i, d] = Math.abs(v).toFixed(2).split(".");
  return (neg ? "−" : "") + group(i) + "," + d;
}
export function fmt0(v: number) { return (v < 0 ? "−" : "") + group(String(Math.round(Math.abs(v)))); }
export const km = (v: number) => fmt(v) + " KM";

const pad = (n: number) => String(n).padStart(2, "0");
/** Današnji datum po lokalnom vremenu, YYYY-MM-DD */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const monthKey = (y: number, m: number) => `${y}-${pad(m + 1)}`;

/** "1.234,50" / "1234.5" / "12,5" → broj */
export function parseAmount(s: string): number {
  let t = String(s).trim().replace(/\s/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  return parseFloat(t);
}
/** broj → "1234,50" za polje za unos */
export const toInput = (v: number) => (v ? (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(".", ",")) : "");

export const initial = (s?: string | null) => ((s || "?").trim()[0] || "?").toUpperCase();
