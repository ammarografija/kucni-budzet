/**
 * Prepoznavanje podataka iz teksta PDF uplatnice / potvrde iz e-bankinga / računa.
 * Radi bez interneta i bez vanjskih servisa — samo pravila za tipične BiH dokumente.
 */

export type ParsedReceipt = {
  amount: number | null;
  date: string | null;          // YYYY-MM-DD
  category: "kirija" | "racuni" | null;
  payee: string | null;         // primalac
  purpose: string | null;       // svrha uplate
  note: string | null;          // prijedlog za polje "Opis"
};

/* ---------- Iznos ---------- */

/** "1.234,56" / "1,234.56" / "1234,56" / "84.30" / "1 234,56" → broj */
export function toNumber(raw: string): number | null {
  let s = raw.replace(/\s|\u00a0/g, "");
  if (!/\d/.test(s)) return null;
  const lc = s.lastIndexOf(","), ld = s.lastIndexOf(".");
  if (lc > -1 && ld > -1) {
    // oba znaka: zadnji je decimalni
    s = lc > ld ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lc > -1) {
    // samo zarez: decimalni ako iza njega 1–2 cifre, inače hiljade
    s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (ld > -1) {
    // samo tačka: decimalna ako iza nje 1–2 cifre, inače hiljade (1.234)
    if (!/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, "");
    else s = s.replace(/\.(?=.*\.)/g, "");
  }
  const n = parseFloat(s);
  return isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}

const NUM = String.raw`(\d{1,3}(?:[.,\s\u00a0]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
const CUR = String.raw`(?:KM|BAM|EUR|€)`;

// Oznake iznosa, od najpouzdanije prema manje pouzdanoj
const AMOUNT_LABELS = [
  String.raw`ukupno\s+za\s+(?:uplatu|platiti|plaćanje|placanje)`,
  String.raw`iznos\s+za\s+(?:uplatu|plaćanje|placanje)`,
  String.raw`za\s+(?:uplatu|platiti)`,
  String.raw`ukupan\s+iznos`,
  String.raw`ukupno`,
  String.raw`iznos\s+(?:transakcije|naloga|uplate|plaćanja|placanja|prenosa|transfera)`,
  String.raw`iznos`,
  String.raw`amount|total`,
];

function findAmount(t: string): number | null {
  for (const lab of AMOUNT_LABELS) {
    // oznaka, pa do ~40 znakova (dvotačka, valuta, razmaci), pa broj
    const re = new RegExp(String.raw`(?:${lab})\s*(?:\(?${CUR}\)?)?\s*[:=]?[^\d]{0,30}?${NUM}\s*${CUR}?`, "gi");
    for (const m of t.matchAll(re)) {
      const n = toNumber(m[1]);
      if (n != null && !looksLikeYear(m[1], t, m.index ?? 0)) return n;
    }
  }
  // broj uz valutu: "84,30 KM" ili "KM 84,30" — uzmi najveći (obično ukupni iznos)
  const withCur = [
    ...t.matchAll(new RegExp(String.raw`${NUM}\s*${CUR}\b`, "gi")),
    ...t.matchAll(new RegExp(String.raw`\b${CUR}\s*${NUM}`, "gi")),
  ].map((m) => toNumber(m[1])).filter((n): n is number => n != null);
  if (withCur.length) return Math.max(...withCur);
  return null;
}

function looksLikeYear(raw: string, _t: string, _i: number) {
  return /^(19|20)\d{2}$/.test(raw.trim());
}

/* ---------- Datum ---------- */

const pad = (n: number) => String(n).padStart(2, "0");
function mkDate(d: number, m: number, y: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

// Nazivi mjeseci: bosanski/srpski, hrvatski, engleski (prvih nekoliko slova)
const MONTHS: [RegExp, number][] = [
  [/^(jan|sij)/, 1], [/^(feb|velj)/, 2], [/^(mart|mar|ožu|ozu)/, 3], [/^(apr|tra)/, 4],
  [/^(maj|may|svi)/, 5], [/^(jun|lip)/, 6], [/^(jul|srp)/, 7], [/^(aug|avg|kol)/, 8],
  [/^(sep|ruj)/, 9], [/^(okt|oct|lis)/, 10], [/^(nov|stu)/, 11], [/^(dec|pro)/, 12],
];
const monthNo = (w: string) => MONTHS.find(([re]) => re.test(w.toLowerCase()))?.[1] ?? 0;
const MON_WORD = String.raw`(?:jan|feb|mar|apr|maj|may|jun|jul|aug|avg|sep|okt|oct|nov|dec|sij|velj|ožu|ozu|tra|svi|lip|srp|kol|ruj|lis|stu|pro)[a-zčćšđž]*`;

// 18.12.2026 · 18/12/2026 · 18-12-26 · 2026-12-18 · 18. decembar 2026 · 18. prosinca 2026. · Dec 18, 2026
const DATE_RE = String.raw`(?<d1>\d{1,2})\s?[./-]\s?(?<m1>\d{1,2})\s?[./-]\s?(?<y1>\d{4}|\d{2})(?!\d)` +
  String.raw`|(?<y2>\d{4})-(?<m2>\d{2})-(?<d2>\d{2})` +
  String.raw`|(?<d3>\d{1,2})\.?\s+(?<mw3>${MON_WORD})\.?,?\s+(?<y3>\d{4})` +
  String.raw`|(?<mw4>${MON_WORD})\.?\s+(?<d4>\d{1,2}),?\s+(?<y4>\d{4})`;

// Datum UPLATE ima prednost; datum izdavanja računa i rok plaćanja se preskaču
const DATE_LABELS = [
  String.raw`datum\s+(?:i\s+(?:mjesto|vrijeme)\s+)?(?:uplate|plaćanja|placanja|izvršenja|izvrsenja|transakcije|knjiženja|knjizenja|naloga|valute|prijema|obrade|realizacije)`,
  String.raw`(?:uplaćeno|uplaceno|plaćeno|placeno|izvršeno|izvrseno|realizovano)(?:\s+(?:dana|datuma))?`,
  String.raw`(?:transaction|payment|value|execution|booking)\s+date`,
  String.raw`datum(?!\s+(?:izdavanja|dospijeća|dospijeca|dospjeća|računa|racuna|isporuke|prometa|rođenja|rodjenja))`,
  String.raw`\bdate\b`,
];
// Ako ispred datuma (u istom redu) piše nešto od ovoga, to nije datum uplate
const NOT_PAYMENT = /(rok|dospij|dospje|izdavanj|izdat|period|obračun|obracun|važi|vazi|\bod\b|\bdo\b|rođen|rodjen|due|issue|valid)[^\n]{0,25}$/i;

function dateFrom(g: Record<string, string | undefined>): string | null {
  if (g.d1) return mkDate(+g.d1, +g.m1!, +g.y1!);
  if (g.y2) return mkDate(+g.d2!, +g.m2!, +g.y2);
  if (g.d3) return mkDate(+g.d3, monthNo(g.mw3!), +g.y3!);
  if (g.d4) return mkDate(+g.d4, monthNo(g.mw4!), +g.y4!);
  return null;
}

function findDate(t: string): string | null {
  const today = new Date(); today.setHours(23, 59, 59, 999);
  const ok = (d: string | null) => !!d && new Date(d) <= today;

  // 1) datum uz oznaku (može biti u istom ili sljedećem redu)
  for (const lab of DATE_LABELS) {
    const re = new RegExp(String.raw`(?:${lab})[^\d]{0,30}?(?:${DATE_RE})`, "gi");
    for (const m of t.matchAll(re)) { const d = dateFrom(m.groups || {}); if (ok(d)) return d; }
  }
  // 2) bilo koji datum koji nije rok plaćanja / datum izdavanja / period — uzmi najnoviji
  const found: string[] = [];
  for (const m of t.matchAll(new RegExp(DATE_RE, "gi"))) {
    const before = t.slice(Math.max(0, (m.index ?? 0) - 40), m.index);
    if (NOT_PAYMENT.test(before)) continue;
    const d = dateFrom(m.groups || {});
    if (ok(d)) found.push(d!);
  }
  return found.length ? found.sort()[found.length - 1] : null;
}

/* ---------- Primalac i svrha ---------- */

function clean(s: string | undefined): string | null {
  if (!s) return null;
  const v = s.replace(/\s+/g, " ").replace(/^[\s:.\-]+|[\s:.,\-]+$/g, "").trim();
  return v.length >= 2 ? v.slice(0, 80) : null;
}

const STOP = String.raw`(?=\n|$|\s{3,}|\b(?:adresa|račun|racun|iban|svrha|iznos|datum|šifra|sifra|poziv|broj|mjesto|primalac|primatelj|uplatilac|uplatitelj|platilac|platitelj|naknada|vrsta)\b)`;

function findAfter(t: string, labels: string): string | null {
  const re = new RegExp(String.raw`(?:${labels})\s*[:\-]?\s*([^\n]{2,80}?)${STOP}`, "i");
  return clean(t.match(re)?.[1]);
}

/* ---------- Kategorija ---------- */

const RENT = /\b(kirij\w*|najam\w*|najm\w*|stanarin\w*|zakup\w*|zakupnin\w*|rent)\b/i;
const BILLS = /(elektroprivred|\bep\s?bih\b|\bepbih\b|elektrodistribuc|struj[aeu]|električn|elektricn|toplane|grijanj|\bkjkp\b|vodovod|\bvik\b|\bvoda\b|komunaln|rad\s+sarajevo|\brad\b\s+d\.?o\.?o|sarajevogas|plin\b|\bgas\b|bh\s?telecom|m[:]?tel\b|telemach|eronet|\binternet|telefon|mobilni|\brtv\b|rtv\s+taks|pretplat\w*\s+rtv|smeće|smece|odvoz|čistoć|cistoc|održavanj\w*\s+zgrad|odrzavanj\w*\s+zgrad|upravitelj|zajedničk\w*\s+(?:troškov|prostor)|racun\s+za|račun\s+za)/i;

function findCategory(text: string, payee: string | null, purpose: string | null): ParsedReceipt["category"] {
  const focus = `${payee || ""} ${purpose || ""}`;
  if (RENT.test(focus)) return "kirija";
  if (BILLS.test(focus)) return "racuni";
  if (RENT.test(text)) return "kirija";
  if (BILLS.test(text)) return "racuni";
  return null;
}

/* ---------- Glavna funkcija ---------- */

/* ---------- Poznati izdavaoci računa → kratak opis ---------- */

const ISSUERS: [RegExp, string][] = [
  [/elektroprivreda\s+(?:bih|hz\s*hb|rs)|ep\s?bih|epbih/i, "Struja · Elektroprivreda"],
  [/elektrodistribuc|električn\w*\s+energij|elektricn\w*\s+energij|\bstruja\b/i, "Struja"],
  [/toplane|grijanj/i, "Grijanje · Toplane"],
  [/vodovod|\bvik\b|\bvoda\b/i, "Voda"],
  [/sarajevogas|\bplin\b|\bgas\b/i, "Plin"],
  [/bh\s?telecom/i, "Telefon/internet · BH Telecom"],
  [/m:?tel\b/i, "Telefon/internet · m:tel"],
  [/telemach/i, "Internet/TV · Telemach"],
  [/eronet/i, "Telefon/internet · HT Eronet"],
  [/\brtv\b/i, "RTV taksa"],
  [/odvoz|smeće|smece|\bkjkp\s+rad\b/i, "Odvoz smeća"],
  [/održavanj\w*\s+zgrad|odrzavanj\w*\s+zgrad|upravitelj/i, "Održavanje zgrade"],
];

export function parseReceiptText(raw: string): ParsedReceipt {
  const t = raw.replace(/\r/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n");
  const amount = findAmount(t);
  const date = findDate(t);
  const payee = findAfter(t, String.raw`naziv\s+primaoca|naziv\s+primatelja|primalac\s*\/\s*primatelj|primalac|primatelj|korisnik\s+plaćanja|korisnik\s+placanja|beneficiary|payee|recipient`);
  const purpose = findAfter(t, String.raw`svrha\s+(?:uplate|doznake|plaćanja|placanja|transakcije)|svrha|opis\s+(?:plaćanja|placanja|transakcije)|opis|purpose|description`);
  const category = findCategory(t, payee, purpose);
  let note: string | null;
  if (category === "kirija") note = purpose || (payee ? "Kirija · " + payee : "Kirija");
  else {
    const issuer = ISSUERS.find(([re]) => re.test(`${payee || ""} ${purpose || ""}`) || re.test(t))?.[1];
    note = purpose || issuer || payee || null;
    if (purpose && issuer && !purpose.toLowerCase().includes(issuer.split(" ")[0].toLowerCase())) note = `${issuer.split(" · ")[0]} · ${purpose}`;
  }
  note = clean(note || undefined);
  return { amount, date, category, payee, purpose, note: note ? note.slice(0, 120) : null };
}

/* ---------- Čitanje teksta iz PDF-a (pdf.js, u browseru) ---------- */

export async function pdfText(file: File, maxPages = 3): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), disableFontFace: true });
  const doc = await task.promise;
  let out = "";
  for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    for (const it of tc.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof it.str !== "string") continue;
      out += it.str + (it.hasEOL ? "\n" : " ");
    }
    out += "\n";
  }
  await task.destroy();
  return out;
}
