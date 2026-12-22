"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase, bsError, type Household, type Profile, type Tx } from "@/lib/supabase";
import { EXPENSE, INCOME, cat, CatIcon, needsReceipt } from "@/lib/categories";
import { MONTHS, fmt, fmt0, km, monthKey, parseAmount, toInput, today } from "@/lib/format";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
import { Avatar } from "./Onboarding";
import { Bell, FileText, House, LoaderCircle, Paperclip, ScanFace, ScanText, Trash2, TriangleAlert } from "lucide-react";
import { parseReceiptText, pdfText } from "@/lib/receipt-parse";
import { biometry, getReminders, haptic, isNative, lockEnabled, saveReminders, setLockEnabled, unlock, type Biometry, type Reminders } from "@/lib/native";

type Tab = "home" | "stats" | "settings";
type Toast = { msg: string; undo?: () => void } | null;
/** Supabase returns at most 1000 rows per request, so read the household's entries page by page. */
async function fetchAllTransactions(householdId: string): Promise<{ data: Tx[] | null; error: unknown }> {
  const PAGE = 1000;
  const all: Tx[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("transactions").select("*")
      .eq("household_id", householdId)
      .order("date", { ascending: false }).order("id")
      .range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    all.push(...(data as Tx[]));
    if (data.length < PAGE) return { data: all, error: null };
  }
}

type SavePayload = Omit<Tx, "id" | "created_at" | "created_by" | "receipt_path"> & { id?: string; file?: File | null };

/** Otvara PDF dokaz (privatni link važi 2 minute) */
async function openReceipt(path: string, onErr: (m: string) => void) {
  // On the web, open the tab during the click (Safari blocks it after an await). In the iOS app, navigate instead.
  const w = isNative() ? null : window.open("", "_blank");
  const { data, error } = await supabase.storage.from("receipts").createSignedUrl(path, 120);
  if (error || !data) { w?.close(); onErr("PDF se ne može otvoriti"); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

export default function Budget({ profile, household: initialHh, onEditProfile, onLogout, onLeft }: {
  profile: Profile; household: Household; onEditProfile: () => void; onLogout: () => void; onLeft: () => void;
}) {
  const [tab, setTab] = useState<Tab>("home");
  const [tx, setTx] = useState<Tx[]>([]);
  const [hh, setHh] = useState<Household>(initialHh);
  const [members, setMembers] = useState<Profile[]>([]);
  const [status, setStatus] = useState<"load" | "ok" | "bad">("load");
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [sheet, setSheet] = useState<{ open: boolean; edit: Tx | null }>({ open: false, edit: null });
  const [toast, setToast] = useState<Toast>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const showToast = useCallback((msg: string, undo?: () => void) => {
    setToast({ msg, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), undo ? 6000 : 2200);
  }, []);

  /* ---------- učitavanje + realtime ---------- */
  const load = useCallback(async () => {
    const [t, m, h] = await Promise.all([
      fetchAllTransactions(hh.id),
      supabase.from("profiles").select("id,name,avatar_url,household_id").eq("household_id", hh.id),
      supabase.from("households").select("*").eq("id", hh.id).single(),
    ]);
    if (t.error) { setStatus("bad"); return; }
    setTx((t.data as Tx[]).map((r) => ({ ...r, amount: Number(r.amount) })));
    if (m.data) setMembers(m.data as Profile[]);
    if (h.data) setHh({ ...(h.data as Household), start_balance: Number((h.data as Household).start_balance) });
    setStatus("ok");
  }, [hh.id]);

  useEffect(() => {
    load();
    const ch = supabase.channel("hh-" + hh.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions", filter: `household_id=eq.${hh.id}` }, load)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "households", filter: `id=eq.${hh.id}` }, load)
      .subscribe();
    const onFocus = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onFocus);
    return () => { supabase.removeChannel(ch); document.removeEventListener("visibilitychange", onFocus); };
  }, [hh.id, load]);

  /* ---------- izračuni ---------- */
  const balance = useMemo(() => tx.reduce((s, d) => s + (d.type === "inc" ? d.amount : -d.amount), hh.start_balance || 0), [tx, hh.start_balance]);
  const monthTx = useCallback((y: number, m: number) => { const k = monthKey(y, m); return tx.filter((d) => d.date.slice(0, 7) === k); }, [tx]);
  const cur = useMemo(() => monthTx(ym.y, ym.m), [monthTx, ym]);
  const sum = (a: Tx[], t: "exp" | "inc") => a.filter((d) => d.type === t).reduce((s, d) => s + d.amount, 0);
  const shift = (d: number) => setYm(({ y, m }) => { m += d; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } return { y, m }; });

  /* ---------- spremanje ---------- */
  async function saveTx(d: SavePayload): Promise<boolean> {
    const isEdit = !!d.id;
    const id = d.id || crypto.randomUUID();
    const old = isEdit ? tx.find((x) => x.id === id) : undefined;
    let receipt_path = old?.receipt_path ?? null;
    let uploaded: string | null = null;

    if (d.file) {
      const path = `${hh.id}/${id}-${Date.now()}.pdf`;
      const up = await supabase.storage.from("receipts").upload(path, d.file, { contentType: "application/pdf" });
      if (up.error) { showToast("PDF nije poslan: " + bsError(up.error)); return false; }
      receipt_path = uploaded = path;
    }
    if (needsReceipt(d.type, d.category) && !receipt_path) { showToast("Priloži PDF uplate"); return false; }

    const row = { type: d.type, amount: d.amount, category: d.category, note: d.note, date: d.date, who: d.who, receipt_path };
    const { error } = isEdit
      ? await supabase.from("transactions").update(row).eq("id", id)
      : await supabase.from("transactions").insert({ id, household_id: hh.id, ...row });
    if (error) {
      if (uploaded) supabase.storage.from("receipts").remove([uploaded]);
      showToast("Nije spremljeno: " + bsError(error));
      return false;
    }
    if (uploaded && old?.receipt_path) supabase.storage.from("receipts").remove([old.receipt_path]); // zamijenjen PDF

    const [y, m] = d.date.split("-").map(Number);
    setYm({ y, m: m - 1 });
    setSheet({ open: false, edit: null });
    haptic("success");
    showToast(isEdit ? "Izmjena spremljena" : (d.type === "exp" ? "Trošak dodan · " : "Prihod dodan · ") + km(d.amount));
    load();
    return true;
  }

  async function deleteTx(d: Tx) {
    setSheet({ open: false, edit: null });
    haptic("warning");
    setTx((list) => list.filter((x) => x.id !== d.id));
    const { error } = await supabase.from("transactions").delete().eq("id", d.id);
    if (error) { showToast("Brisanje nije uspjelo"); load(); return; }
    // PDF se briše tek kad istekne "Poništi"
    let undone = false;
    const t = d.receipt_path ? setTimeout(() => { if (!undone) supabase.storage.from("receipts").remove([d.receipt_path!]); }, 7000) : undefined;
    showToast("Obrisano · " + km(d.amount), async () => {
      undone = true; clearTimeout(t);
      const { id, household_id, type, amount, category, note, date, who, receipt_path } = d;
      await supabase.from("transactions").insert({ id, household_id, type, amount, category, note, date, who, receipt_path });
      load();
    });
  }

  const hour = now.getHours();
  const hello = (hour < 11 ? "Dobro jutro, " : hour < 18 ? "Zdravo, " : "Dobro veče, ") + profile.name;
  const monthLabel = MONTHS[ym.m] + " " + ym.y;
  const MonthNav = (
    <div className="mon">
      <button onClick={() => shift(-1)} aria-label="Prethodni mjesec">‹</button>
      <b>{monthLabel}</b>
      <button onClick={() => shift(1)} aria-label="Sljedeći mjesec">›</button>
    </div>
  );

  return (
    <>
      <div className="app">
        {tab === "home" && (
          <Home hello={hello} profile={profile} onAvatar={() => setTab("settings")} balance={balance} status={status} monthNav={MonthNav}
            income={sum(cur, "inc")} expense={sum(cur, "exp")} rows={cur} onOpen={(d) => setSheet({ open: true, edit: d })} />
        )}
        {tab === "stats" && <Stats monthNav={MonthNav} cur={cur} ym={ym} monthTx={monthTx} profile={profile} onAvatar={() => setTab("settings")} />}
        {tab === "settings" && (
          <Settings onBack={() => setTab("home")} profile={profile} household={hh} members={members} tx={tx}
            onEditProfile={onEditProfile} onLogout={onLogout} onLeft={onLeft} showToast={showToast}
            onStart={async (v) => {
              setHh((h) => ({ ...h, start_balance: v }));
              const { error } = await supabase.from("households").update({ start_balance: v }).eq("id", hh.id);
              showToast(error ? "Nije spremljeno" : "Početno stanje spremljeno");
            }} />
        )}
      </div>

      <TabBar tab={tab} setTab={(t) => { haptic(); setTab(t); window.scrollTo(0, 0); }} onAdd={() => { haptic(); setSheet({ open: true, edit: null }); }} />

      <EntrySheet open={sheet.open} edit={sheet.edit} me={profile.name} members={members}
        onClose={() => setSheet({ open: false, edit: null })} onSave={saveTx} onDelete={deleteTx}
        onOpenReceipt={(p) => openReceipt(p, showToast)} />

      {toast && (
        <div className="toast" role="status">
          <span>{toast.msg}</span>
          {toast.undo && <button onClick={() => { const u = toast.undo; setToast(null); u?.(); }}>Poništi</button>}
        </div>
      )}
    </>
  );
}

/* ================= Pregled ================= */

function Home({ hello, profile, onAvatar, balance, status, monthNav, income, expense, rows, onOpen }: {
  hello: string; profile: Profile; onAvatar: () => void; balance: number; status: "load" | "ok" | "bad"; monthNav: React.ReactNode;
  income: number; expense: number; rows: Tx[]; onOpen: (d: Tx) => void;
}) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows
      .filter((d) => !s || (d.note || "").toLowerCase().includes(s) || cat(d.category).name.toLowerCase().includes(s) || (d.who || "").toLowerCase().includes(s))
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  }, [rows, q]);
  const dayTotals = useMemo(() => {
    const o: Record<string, number> = {};
    list.forEach((d) => { if (d.type === "exp") o[d.date] = (o[d.date] || 0) + d.amount; });
    return o;
  }, [list]);
  const t = today();

  let lastDay = "";
  return (
    <section className="view">
      <div className="lt">
        <div><small>{hello}</small><h1>Pregled</h1></div>
        <button onClick={onAvatar} aria-label="Profil i postavke"><Avatar name={profile.name} url={profile.avatar_url} size={40} /></button>
      </div>
      <div className="card bal">
        <div className="l">
          <span>Balans u kući</span>
          <span className={"dotst " + (status === "ok" ? "ok" : status === "bad" ? "bad" : "")}>
            {status === "ok" ? "Sinhronizovano" : status === "bad" ? "Greška veze" : "Učitavanje"}
          </span>
        </div>
        <div className="v num" style={{ color: balance < 0 ? "var(--red)" : undefined }}>{fmt(balance)}<small>KM</small></div>
      </div>
      {monthNav}
      <div className="g2">
        <div className="card mini"><div className="l">Prihodi</div><div className="v g num">{km(income)}</div></div>
        <div className="card mini"><div className="l">Troškovi</div><div className="v num">{km(expense)}</div></div>
      </div>
      <div className="sec"><span>Unosi</span><span>{list.length ? list.length + (list.length === 1 ? " unos" : " unosa") : ""}</span></div>
      <label className="srch">
        <svg viewBox="0 0 16 16" fill="none" aria-hidden><circle cx="7" cy="7" r="5.2" stroke="currentColor" strokeWidth="1.8" /><path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        <input type="search" placeholder="Pretraži" aria-label="Pretraži unose" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="group">
        {!list.length && <div className="empty">{q ? "Ništa nije pronađeno." : <>Nema unosa za ovaj mjesec.<br />Dodaj prvi na dugme +</>}</div>}
        {list.map((d) => {
          const c = cat(d.category);
          const head = d.date !== lastDay;
          lastDay = d.date;
          const [, m, dd] = d.date.split("-");
          return (
            <div key={d.id}>
              {head && (
                <div className="dh">
                  <span>{d.date === t ? "Danas" : `${+dd}. ${MONTHS[+m - 1]}`}</span>
                  <span>{dayTotals[d.date] ? "−" + km(dayTotals[d.date]) : ""}</span>
                </div>
              )}
              <button className="row" onClick={() => onOpen(d)}>
                <CatIcon k={d.category} />
                <span className="t">
                  <b>{d.note || c.name}</b>
                  <span className="sub">
                    {c.name}{d.who ? " · " + d.who : ""}
                    {d.receipt_path
                      ? <span className="pdf"><Paperclip size={12} strokeWidth={2.4} /> PDF</span>
                      : needsReceipt(d.type, d.category) && <span className="pdf miss"><TriangleAlert size={12} strokeWidth={2.4} /> Nema dokaza</span>}
                  </span>
                </span>
                <span className={"a num" + (d.type === "inc" ? " in" : "")}>{d.type === "inc" ? "+" : "−"}{km(d.amount)}</span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ================= Statistika ================= */

function Stats({ monthNav, cur, ym, monthTx, profile, onAvatar }: {
  monthNav: React.ReactNode; cur: Tx[]; ym: { y: number; m: number }; monthTx: (y: number, m: number) => Tx[];
  profile: Profile; onAvatar: () => void;
}) {
  const pm = ym.m ? { y: ym.y, m: ym.m - 1 } : { y: ym.y - 1, m: 11 };
  const group = (a: Tx[]) => { const o: Record<string, number> = {}; a.filter((d) => d.type === "exp").forEach((d) => (o[d.category] = (o[d.category] || 0) + d.amount)); return o; };
  const by = group(cur), pby = group(monthTx(pm.y, pm.m));
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((s, r) => s + r[1], 0);
  const top = rows[0];
  const trend = Array.from({ length: 6 }, (_, i) => {
    let y = ym.y, m = ym.m - (5 - i);
    while (m < 0) { m += 12; y--; }
    return { m, v: monthTx(y, m).filter((d) => d.type === "exp").reduce((s, d) => s + d.amount, 0) };
  });
  const max = Math.max(1, ...trend.map((t) => t.v));

  return (
    <section className="view">
      <div className="lt">
        <h1>Statistika</h1>
        <button onClick={onAvatar} aria-label="Profil i postavke"><Avatar name={profile.name} url={profile.avatar_url} size={40} /></button>
      </div>
      {monthNav}
      <div className="card">
        {!rows.length ? <p className="find" style={{ margin: 0 }}>Nema troškova u ovom mjesecu.</p> : (
          <>
            <p className="find">Potrošeno <b>{km(total)}</b>. Najviše ide na <b>{cat(top[0]).name}</b> ({fmt0((top[1] / total) * 100)}%).</p>
            <div className="stack">{rows.map(([k, v]) => <i key={k} style={{ flex: v, background: cat(k).color }} />)}</div>
            {rows.map(([k, v]) => {
              const c = cat(k), p = pby[k] || 0, diff = v - p;
              return (
                <div className="cb" key={k}>
                  <CatIcon k={k} />
                  <div>
                    <div className="n">{c.name}<small>{fmt0((v / total) * 100)}%</small></div>
                    <div className="bar"><i style={{ width: (v / top[1]) * 100 + "%", background: c.color }} /></div>
                  </div>
                  <span className="v num">{km(v)}
                    {p > 0 && Math.abs(diff) >= 1 && (
                      <small className={diff > 0 ? "up" : "dn"}>{diff > 0 ? "+" : "−"}{fmt0(Math.abs(diff))} vs {MONTHS[pm.m].slice(0, 3).toLowerCase()}</small>
                    )}
                  </span>
                </div>
              );
            })}
          </>
        )}
      </div>
      <div className="sec"><span>Troškovi po mjesecima</span></div>
      <div className="card">
        <div className="trend">
          {trend.map((t, i) => (
            <div key={i} className={i === 5 ? "cur" : ""}>
              <b>{t.v ? fmt0(t.v) : ""}</b>
              <i style={{ height: (t.v / max) * 100 + "%" }} />
              {MONTHS[t.m].slice(0, 3)}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ================= Postavke ================= */

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="sw" onClick={() => { haptic(); onChange(!on); }}><i /></button>;
}

function Settings({ onBack, profile, household, members, tx, onEditProfile, onLogout, onLeft, onStart, showToast }: {
  onBack: () => void; profile: Profile; household: Household; members: Profile[]; tx: Tx[];
  onEditProfile: () => void; onLogout: () => void; onLeft: () => void; onStart: (v: number) => void; showToast: (m: string) => void;
}) {
  const [theme, setTheme] = useState<ThemePref>("system");
  const [start, setStart] = useState(toInput(household.start_balance));
  const [email, setEmail] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [native, setNative] = useState(false);
  const [bio, setBio] = useState<Biometry>({ available: false, label: "Face ID" });
  const [lock, setLock] = useState(false);
  const [rem, setRem] = useState<Reminders>(getReminders());
  const [del, setDel] = useState<"idle" | "confirm" | "busy">("idle");

  useEffect(() => {
    setTheme(getThemePref());
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email || ""));
    setNative(isNative()); setLock(lockEnabled()); setRem(getReminders());
    biometry().then(setBio);
  }, []);
  useEffect(() => { setStart(toInput(household.start_balance)); }, [household.start_balance]);

  const pickTheme = (t: ThemePref) => { haptic(); setTheme(t); setThemePref(t); };

  async function toggleLock(on: boolean) {
    if (on && !(await unlock())) return;               // potvrdi Face ID prije uključivanja
    setLock(on); setLockEnabled(on);
    showToast(on ? `${bio.label} zaključavanje uključeno` : "Zaključavanje isključeno");
  }

  async function updateRem(r: Reminders) {
    setRem(r);
    const ok = await saveReminders(r);
    if (!ok) { showToast("Dozvoli notifikacije u iPhone Postavkama"); const off = { ...r, daily: false, rent: false }; setRem(off); saveReminders(off); }
  }

  function commitStart() {
    const v = parseAmount(start || "0");
    if (isNaN(v)) { showToast("Neispravan iznos"); return; }
    const r = Math.round(v * 100) / 100;
    if (r !== household.start_balance) onStart(r);
  }

  async function copy(text: string, msg: string) {
    try { await navigator.clipboard.writeText(text); showToast(msg); } catch { showToast("Kopiranje nije uspjelo"); }
  }

  function csv() {
    const q = (s: unknown) => '"' + String(s ?? "").replace(/"/g, '""') + '"';
    const all = [...tx].sort((a, b) => a.date.localeCompare(b.date));
    const text = ["Datum,Vrsta,Kategorija,Opis,Ko,Iznos,Dokaz (PDF)",
      ...all.map((d) => [d.date, d.type === "inc" ? "Prihod" : "Trošak", cat(d.category).name, d.note, d.who, d.amount.toFixed(2), d.receipt_path ? "da" : "ne"].map(q).join(","))].join("\n");
    copy(text, `CSV kopiran · ${all.length} unosa`);
  }

  async function leave() {
    const { error } = await supabase.rpc("leave_household");
    if (error) showToast(bsError(error)); else onLeft();
  }

  async function deleteAccount() {
    setDel("busy");
    try {
      // 1) profilne slike
      const { data: files } = await supabase.storage.from("avatars").list(profile.id);
      if (files?.length) await supabase.storage.from("avatars").remove(files.map((f) => `${profile.id}/${f.name}`));
      // 2) PDF dokazi, ako si zadnji član domaćinstva (inače ostaju ostalima)
      if (lastMember) {
        const { data: pdfs } = await supabase.storage.from("receipts").list(household.id, { limit: 1000 });
        if (pdfs?.length) await supabase.storage.from("receipts").remove(pdfs.map((f) => `${household.id}/${f.name}`));
      }
      // 3) račun, profil (i domaćinstvo ako si zadnji član)
      const { error } = await supabase.rpc("delete_my_account");
      if (error) throw error;
      setLockEnabled(false); await saveReminders({ ...getReminders(), daily: false, rent: false });
      await supabase.auth.signOut();
    } catch (e) {
      setDel("confirm"); showToast("Brisanje nije uspjelo: " + bsError(e));
    }
  }

  const lastMember = members.length <= 1;
  const hours = [8, 12, 18, 19, 20, 21, 22];

  return (
    <section className="view set">
      <button className="back" onClick={onBack}><span aria-hidden>‹</span>Pregled</button>
      <div className="lt" style={{ paddingTop: 2 }}><h1>Postavke</h1></div>

      <div className="group">
        <button className="prof" onClick={onEditProfile}>
          <Avatar name={profile.name} url={profile.avatar_url} size={56} />
          <div><b>{profile.name}</b><span>{email}</span></div>
          <span className="chev" aria-hidden>›</span>
        </button>
      </div>

      <div className="sec"><span>Izgled</span></div>
      <div className="card" style={{ padding: 8 }}>
        <div className="segc" role="group" aria-label="Tema">
          {([["system", "Sistem"], ["light", "Svijetla"], ["dark", "Tamna"]] as const).map(([k, l]) => (
            <button key={k} aria-pressed={theme === k} onClick={() => pickTheme(k)}>{l}</button>
          ))}
        </div>
      </div>
      <p className="foot">„Sistem“ prati podešavanje telefona ili računara.</p>

      {native && (
        <>
          <div className="sec"><span>Sigurnost</span></div>
          <div className="group">
            <div className="row flat">
              <span className="ic" style={{ background: "#30b35a" }}><ScanFace size={19} color="#fff" strokeWidth={2.2} /></span>
              <span className="k">Zaključaj sa {bio.label}</span>
              <Toggle on={lock} onChange={toggleLock} label={`Zaključaj sa ${bio.label}`} />
            </div>
          </div>
          <p className="foot">{bio.available ? "Aplikacija traži potvrdu svaki put kad je otvoriš." : "Na ovom uređaju nije podešen Face ID, Touch ID ni šifra."}</p>

          <div className="sec"><span>Podsjetnici</span></div>
          <div className="group">
            <div className="row flat">
              <span className="ic" style={{ background: "#ff9f0a" }}><Bell size={19} color="#fff" strokeWidth={2.2} /></span>
              <span className="k">Dnevni podsjetnik</span>
              <Toggle on={rem.daily} onChange={(v) => updateRem({ ...rem, daily: v })} label="Dnevni podsjetnik" />
            </div>
            {rem.daily && (
              <label className="row flat"><span className="k">Vrijeme</span>
                <select value={rem.dailyHour} onChange={(e) => updateRem({ ...rem, dailyHour: +e.target.value })}>
                  {hours.map((h) => <option key={h} value={h}>{h}:00</option>)}
                </select>
              </label>
            )}
            <div className="row flat">
              <span className="ic" style={{ background: "#5e5ce6" }}><House size={19} color="#fff" strokeWidth={2.2} /></span>
              <span className="k">Podsjetnik za kiriju</span>
              <Toggle on={rem.rent} onChange={(v) => updateRem({ ...rem, rent: v })} label="Podsjetnik za kiriju" />
            </div>
            {rem.rent && (
              <label className="row flat"><span className="k">Dan u mjesecu</span>
                <select value={rem.rentDay} onChange={(e) => updateRem({ ...rem, rentDay: +e.target.value })}>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}.</option>)}
                </select>
              </label>
            )}
          </div>
        </>
      )}

      <div className="sec"><span>Novac</span></div>
      <div className="group">
        <label className="row flat">
          <span className="k">Početno stanje</span>
          <input inputMode="decimal" placeholder="0,00" value={start} onChange={(e) => setStart(e.target.value)} onBlur={commitStart}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          <span className="val">KM</span>
        </label>
      </div>
      <p className="foot">Novac koji ste imali prije prvog unosa. Balans = početno stanje + prihodi − troškovi.</p>

      <div className="sec"><span>Domaćinstvo · {household.name}</span></div>
      <div className="group">
        {members.map((m) => (
          <div className="row" key={m.id}>
            <Avatar name={m.name} url={m.avatar_url} size={34} />
            <span className="t"><b>{m.name}</b></span>
            <span className="val" style={{ fontSize: 15 }}>{m.id === profile.id ? "Ti" : ""}</span>
          </div>
        ))}
        <button className="row flat" onClick={() => copy(household.invite_code, "Kod kopiran")}>
          <span className="k">Kod za pridruživanje</span>
          <span className="code">{household.invite_code}</span>
        </button>
      </div>
      <p className="foot">Pošalji ovaj kod osobi s kojom dijeliš budžet. Ona se registruje i na zadnjem koraku izabere „Imam kod“.</p>

      <div className="sec"><span>Ostalo</span></div>
      <div className="group">
        <button className="row flat" onClick={csv}><span className="k bl">Kopiraj sve unose (CSV)</span></button>
        <a className="row flat" href="/privatnost/"><span className="k">Politika privatnosti</span><span className="chev" aria-hidden>›</span></a>
        <a className="row flat" href="/podrska/"><span className="k">Podrška</span><span className="chev" aria-hidden>›</span></a>
        {!confirmLeave
          ? <button className="row flat" onClick={() => setConfirmLeave(true)}><span className="k red">Napusti domaćinstvo</span></button>
          : <button className="row flat" onClick={leave}><span className="k red" style={{ fontWeight: 600 }}>Potvrdi: napusti „{household.name}“</span></button>}
        <button className="row flat" onClick={onLogout}><span className="k red">Odjavi se</span></button>
      </div>
      {confirmLeave && <p className="foot">Unosi ostaju u domaćinstvu. Možeš se vratiti istim kodom.</p>}

      <div className="sec"><span>Račun</span></div>
      <div className="group">
        {del === "idle" ? (
          <button className="row flat" onClick={() => { haptic("warning"); setDel("confirm"); }}>
            <span className="ic" style={{ background: "var(--red)" }}><Trash2 size={18} color="#fff" strokeWidth={2.2} /></span>
            <span className="k red">Obriši račun</span>
          </button>
        ) : (
          <div style={{ padding: 16 }}>
            <p style={{ margin: "0 0 6px", fontWeight: 600 }}>Trajno obrisati račun?</p>
            <p className="small" style={{ marginBottom: 14 }}>
              Brišu se tvoj račun ({email}), profil i profilna slika.{" "}
              {lastMember
                ? <>Ti si jedini član domaćinstva „{household.name}“, pa se brišu i <b>svi unosi</b> ({tx.length}) i svi PDF dokazi o uplati.</>
                : <>Unosi ostaju ostalim članovima domaćinstva.</>}{" "}
              Ovo se ne može poništiti.
            </p>
            <button className="btn" style={{ background: "var(--red)" }} disabled={del === "busy"} onClick={deleteAccount}>
              {del === "busy" ? "Brišem…" : "Da, obriši račun"}
            </button>
            <button className="btn plain" onClick={() => setDel("idle")} disabled={del === "busy"}>Otkaži</button>
          </div>
        )}
      </div>
      <p className="foot" style={{ textAlign: "center", marginTop: 24 }}>Kućni budžet · verzija 1.0</p>
    </section>
  );
}

/* ================= Tab bar ================= */

function TabBar({ tab, setTab, onAdd }: { tab: Tab; setTab: (t: Tab) => void; onAdd: () => void }) {
  const cur = (t: Tab) => (tab === t ? "page" : undefined);
  if (tab === "settings") return null;
  return (
    <nav className="tabbar">
      <div className="in">
        <button aria-current={cur("home")} onClick={() => setTab("home")}>
          <svg viewBox="0 0 26 26" fill="none" aria-hidden><path d="M4 11.5 13 4l9 7.5V21a1 1 0 0 1-1 1h-5v-6h-6v6H5a1 1 0 0 1-1-1v-9.5Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>Pregled
        </button>
        <button className="plus" onClick={onAdd} aria-label="Novi unos">
          <span><svg viewBox="0 0 22 22" aria-hidden><path d="M11 4v14M4 11h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg></span>
        </button>
        <button aria-current={cur("stats")} onClick={() => setTab("stats")}>
          <svg viewBox="0 0 26 26" fill="none" aria-hidden><path d="M5 21V12M11 21V6M17 21v-7M22 21H3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>Statistika
        </button>
      </div>
    </nav>
  );
}

/* ================= Unos (sheet) ================= */

function EntrySheet({ open, edit, me, members, onClose, onSave, onDelete, onOpenReceipt }: {
  open: boolean; edit: Tx | null; me: string; members: Profile[];
  onClose: () => void; onSave: (d: SavePayload) => Promise<boolean>; onDelete: (d: Tx) => void; onOpenReceipt: (path: string) => void;
}) {
  const [type, setType] = useState<"exp" | "inc">("exp");
  const [category, setCategory] = useState("kirija");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today());
  const [who, setWho] = useState(me);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState<{ s: "idle" | "reading" | "ok" | "warn"; msg: string }>({ s: "idle", msg: "" });
  const scanRef = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  const amtRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setErr(""); setFile(null); setBusy(false); setScan({ s: "idle", msg: "" });
    if (fileRef.current) fileRef.current.value = "";
    if (scanRef.current) scanRef.current.value = "";
    if (edit) {
      setType(edit.type); setCategory(edit.category); setAmount(toInput(edit.amount));
      setNote(edit.note || ""); setDate(edit.date); setWho(edit.who || "Zajedničko");
    } else {
      setAmount(""); setNote(""); setDate(today()); setWho(me);
      const t = setTimeout(() => amtRef.current?.focus(), 320);
      return () => clearTimeout(t);
    }
  }, [open, edit, me]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, onClose, busy]);

  const list = type === "exp" ? EXPENSE : INCOME;
  const setKind = (t: "exp" | "inc") => {
    setType(t);
    const l = t === "exp" ? EXPENSE : INCOME;
    if (!l.some((c) => c.key === category)) setCategory(l[0].key);
  };
  const whoOptions = Array.from(new Set([...members.map((m) => m.name), "Zajedničko", ...(edit?.who ? [edit.who] : [])]));
  const required = needsReceipt(type, category);
  const existing = edit?.receipt_path || null;

  function pickFile(f?: File, fromScan = false) {
    if (!f) return;
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) { setErr("Dozvoljen je samo PDF fajl."); return; }
    if (f.size > 10 * 1024 * 1024) { setErr("PDF je prevelik (najviše 10 MB)."); return; }
    setErr(""); setFile(f); haptic();
    readPdf(f, fromScan);
  }

  /** Pročitaj PDF i popuni polja. Sa dugmeta "Učitaj iz PDF-a" mijenja sve; iz priloga popunjava samo prazna polja. */
  async function readPdf(f: File, overwrite: boolean) {
    setScan({ s: "reading", msg: "Čitam PDF…" });
    try {
      const text = await pdfText(f);
      if (text.replace(/\s/g, "").length < 15) {
        setScan({ s: "warn", msg: "PDF je skeniran kao slika pa ga ne mogu pročitati. PDF je priložen, iznos upiši ručno." });
        return;
      }
      const r = parseReceiptText(text);
      const got: string[] = [], miss: string[] = [];
      if (overwrite) setType("exp");
      if (r.amount != null && (overwrite || !parseAmount(amount))) { setAmount(toInput(r.amount)); got.push("iznos"); } else if (r.amount == null) miss.push("iznos");
      if (r.category && overwrite) { setCategory(r.category); got.push("kategoriju"); }
      if (r.date && (overwrite || date === today())) { setDate(r.date); got.push("datum"); }
      if (r.note && (overwrite || !note.trim())) { setNote(r.note.slice(0, 120)); got.push("opis"); }
      if (!got.length) { setScan({ s: "warn", msg: "PDF je priložen, ali iz njega nisam prepoznao podatke. Upiši ih ručno." }); return; }
      haptic("success");
      setScan({ s: miss.length ? "warn" : "ok",
        msg: `Iz PDF-a sam popunio ${got.join(", ")}.${miss.length ? ` Nisam našao ${miss.join(", ")}, upiši ga ručno.` : ""} Provjeri prije spremanja.` });
    } catch {
      setScan({ s: "warn", msg: "PDF je priložen, ali ga ne mogu pročitati (možda je zaštićen šifrom). Upiši podatke ručno." });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const a = parseAmount(amount);
    if (!(a > 0)) { setErr("Upiši iznos veći od nule."); amtRef.current?.focus(); return; }
    if (required && !file && !existing) { setErr(category === "kirija" ? "Za kiriju moraš priložiti PDF uplate." : "Za račune moraš priložiti PDF uplate."); haptic("warning"); return; }
    setBusy(true); setErr("");
    const ok = await onSave({
      id: edit?.id, household_id: edit?.household_id || "", type, category,
      amount: Math.round(a * 100) / 100, note: note.trim().slice(0, 120) || null, date: date || today(), who, file,
    });
    setBusy(false);
    if (!ok) setErr("Nije spremljeno. Pokušaj ponovo.");
  }

  const kb = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

  return (
    <>
      <div className={"scrim" + (open ? " on" : "")} onClick={() => !busy && onClose()} />
      <section className={"sheet" + (open ? " on" : "")} role="dialog" aria-modal="true" aria-label="Unos" aria-hidden={!open}>
        <div className="grab" />
        {/* Zaglavlje je IZVAN dijela koji se skrola, pa dugmad uvijek reaguju */}
        <div className="sh">
          <button type="button" onClick={onClose} disabled={busy}>Otkaži</button>
          <b>{edit ? "Uredi unos" : type === "exp" ? "Novi trošak" : "Novi prihod"}</b>
          <button type="submit" form="entry-form" className="save" disabled={busy}>{busy ? "Spremam…" : "Spremi"}</button>
        </div>
        <div className="sheet-body">
        <form id="entry-form" onSubmit={submit} autoComplete="off">
          {!edit && (
            <label className="scanbtn">
              <span className="ic" style={{ background: "var(--blue)" }}>
                {scan.s === "reading" ? <LoaderCircle size={19} color="#fff" className="spin" /> : <ScanText size={19} color="#fff" strokeWidth={2.2} />}
              </span>
              <span className="t"><b>Učitaj iz PDF uplatnice</b><span className="sub">Iznos, datum i kategorija se popune sami</span></span>
              <input ref={scanRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => pickFile(e.target.files?.[0], true)} />
            </label>
          )}
          {scan.s !== "idle" && <p className={"scanmsg " + scan.s} role="status">{scan.msg}</p>}
          <div className="segc" role="group" aria-label="Vrsta">
            <button type="button" aria-pressed={type === "exp"} onClick={() => setKind("exp")}>Trošak</button>
            <button type="button" aria-pressed={type === "inc"} onClick={() => setKind("inc")}>Prihod</button>
          </div>
          <div className="big">
            <input ref={amtRef} inputMode="decimal" placeholder="0" aria-label="Iznos" value={amount} onChange={(e) => setAmount(e.target.value)}
              style={{ width: Math.max(1, amount.length) * 0.62 + 0.3 + "em" }} />
            <span>KM</span>
          </div>
          <div className="cg" role="group" aria-label="Kategorija">
            {list.map((c) => (
              <button type="button" key={c.key} aria-pressed={category === c.key} onClick={() => { haptic(); setCategory(c.key); }}
                style={{ ["--c" as string]: c.color }}>
                <CatIcon k={c.key} size={44} round />
                <span>{c.name}{needsReceipt(type, c.key) && <span className="req"> · PDF</span>}</span>
              </button>
            ))}
          </div>

          {(required || existing) && (
            <>
              <div className="sec" style={{ margin: "18px 16px 8px" }}>
                <span>Dokaz o uplati{required ? " · obavezno" : ""}</span>
              </div>
              <div className={"group receipt" + (required && !file && !existing ? " need" : "")}>
                {existing && !file && (
                  <button type="button" className="row flat" onClick={() => onOpenReceipt(existing)}>
                    <span className="ic" style={{ background: "#ff453a" }}><FileText size={18} color="#fff" strokeWidth={2.2} /></span>
                    <span className="t"><b>Priložena uplatnica</b><span className="sub">PDF · sačuvan u bazi</span></span>
                    <span className="bl" style={{ fontSize: 15 }}>Otvori</span>
                  </button>
                )}
                {file && (
                  <div className="row flat">
                    <span className="ic" style={{ background: "#ff453a" }}><FileText size={18} color="#fff" strokeWidth={2.2} /></span>
                    <span className="t"><b>{file.name}</b><span className="sub">{kb(file.size)} · šalje se pri spremanju</span></span>
                    <button type="button" className="red" style={{ fontSize: 15, minHeight: 44 }} onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }}>Ukloni</button>
                  </div>
                )}
                <label className="row flat" style={{ cursor: "pointer" }}>
                  <span className="ic" style={{ background: "var(--blue)" }}><Paperclip size={18} color="#fff" strokeWidth={2.2} /></span>
                  <span className="k bl">{file || existing ? "Zamijeni PDF" : "Priloži PDF uplate"}</span>
                  <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
                </label>
              </div>
              <p className="foot">Uplatnica ili potvrda iz e-bankinga (PDF, do 10 MB). Čuva se privatno, vide je samo članovi domaćinstva.</p>
            </>
          )}

          <div className="group form">
            <label className="row flat"><span>Opis</span><input maxLength={120} placeholder="Opcionalno" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <label className="row flat"><span>Datum</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="row flat"><span>Ko</span>
              <select value={who} onChange={(e) => setWho(e.target.value)} style={{ direction: "rtl" }}>
                {whoOptions.map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <p className="err" role="alert" style={{ margin: "10px 4px 0" }}>{err}</p>
          {edit && <button type="button" className="delb" onClick={() => onDelete(edit)} disabled={busy}>Obriši unos</button>}
        </form>
        </div>
      </section>
    </>
  );
}
