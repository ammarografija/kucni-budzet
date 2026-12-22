"use client";

import { useEffect, useRef, useState } from "react";
import { supabase, bsError, type Profile } from "@/lib/supabase";
import { initial } from "@/lib/format";

/** Web adresa za linkove iz emaila (u iOS aplikaciji origin nije web adresa) */
const siteUrl = () => {
  const o = window.location.origin;
  return o.startsWith("http") ? o : process.env.NEXT_PUBLIC_SITE_URL || o;
};

export function AppIcon({ size = 88 }: { size?: number }) {
  return (
    <div className="appicon" style={{ width: size, height: size, borderRadius: size * 0.225 }}>
      <svg viewBox="0 0 56 56" width={size * 0.62} height={size * 0.62} fill="none" aria-hidden>
        <path d="M11 25 28 12l17 13v19H11V25Z" stroke="#fff" strokeWidth="3.4" strokeLinejoin="round" />
        <circle cx="28" cy="33" r="7" fill="#30d158" />
      </svg>
    </div>
  );
}

export function Avatar({ name, url, size = 40 }: { name?: string | null; url?: string | null; size?: number }) {
  return (
    <span className="av" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {url ? <img src={url} alt="" /> : initial(name)}
    </span>
  );
}

/* ================= Prijava / registracija ================= */

export function AuthScreen() {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");

  const switchTo = (m: typeof mode) => { setMode(m); setErr(""); setInfo(""); setPass(""); setPass2(""); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setInfo("");
    const em = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(em)) return setErr("Upiši ispravan email.");
    if (mode !== "forgot" && pass.length < 6) return setErr("Šifra mora imati najmanje 6 znakova.");
    if (mode === "register" && pass !== pass2) return setErr("Šifre se ne poklapaju.");
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: em, password: pass });
        if (error) throw error;
      } else if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: em, password: pass, options: { emailRedirectTo: siteUrl() },
        });
        if (error) throw error;
        if (!data.session) {
          setInfo("Poslali smo ti email. Klikni link u njemu da potvrdiš račun, pa se prijavi.");
          setMode("login"); setPass(""); setPass2("");
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(em, { redirectTo: siteUrl() });
        if (error) throw error;
        setInfo("Ako račun postoji, poslali smo link za novu šifru na taj email.");
      }
    } catch (e) {
      setErr(bsError(e));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "login" ? "Prijavi se" : mode === "register" ? "Kreiraj račun" : "Nova šifra";

  return (
    <main className="auth">
      <AppIcon />
      <h1>Kućni budžet</h1>
      <p className="sub">{mode === "forgot" ? "Upiši email i poslaćemo ti link za novu šifru." : "Svaki trošak, jedan balans."}</p>

      <form className="lbox" onSubmit={submit} noValidate>
        {mode !== "forgot" && (
          <div className="segc" role="group" aria-label="Prijava ili registracija" style={{ marginBottom: 6 }}>
            <button type="button" aria-pressed={mode === "login"} onClick={() => switchTo("login")}>Prijava</button>
            <button type="button" aria-pressed={mode === "register"} onClick={() => switchTo("register")}>Registracija</button>
          </div>
        )}
        <div className="fields">
          <input type="email" autoComplete="email" inputMode="email" placeholder="Email" aria-label="Email"
            value={email} onChange={(e) => setEmail(e.target.value)} autoCapitalize="none" />
          {mode !== "forgot" && (
            <input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"}
              placeholder="Šifra" aria-label="Šifra" value={pass} onChange={(e) => setPass(e.target.value)} />
          )}
          {mode === "register" && (
            <input type="password" autoComplete="new-password" placeholder="Ponovi šifru" aria-label="Ponovi šifru"
              value={pass2} onChange={(e) => setPass2(e.target.value)} />
          )}
        </div>
        {mode === "register" && <p className="small">Najmanje 6 znakova. Nakon toga upisuješ ime i (po želji) profilnu sliku.</p>}
        <p className="err" role="alert">{err}</p>
        {info && <p className="ok">{info}</p>}
        <button className="btn" type="submit" disabled={busy}>{busy ? "Sačekaj…" : title === "Nova šifra" ? "Pošalji link" : title}</button>
        {mode === "login" && <button type="button" className="btn plain" onClick={() => switchTo("forgot")}>Zaboravljena šifra?</button>}
        {mode === "forgot" && <button type="button" className="btn plain" onClick={() => switchTo("login")}>Nazad na prijavu</button>}
        <p className="small" style={{ textAlign: "center", marginTop: 8 }}>
          {mode === "register" ? "Registracijom prihvataš " : ""}<a href="/privatnost/" style={{ color: "var(--blue)" }}>Politiku privatnosti</a> · <a href="/podrska/" style={{ color: "var(--blue)" }}>Podrška</a>
        </p>
      </form>
    </main>
  );
}

/* ================= Postavljanje nove šifre (link iz emaila) ================= */

export function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pass.length < 6) return setErr("Šifra mora imati najmanje 6 znakova.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pass });
    setBusy(false);
    if (error) setErr(bsError(error)); else onDone();
  }
  return (
    <main className="auth">
      <AppIcon />
      <h1>Nova šifra</h1>
      <form className="lbox" onSubmit={submit}>
        <div className="fields">
          <input type="password" autoComplete="new-password" placeholder="Nova šifra" aria-label="Nova šifra" value={pass} onChange={(e) => setPass(e.target.value)} />
        </div>
        <p className="err" role="alert">{err}</p>
        <button className="btn" disabled={busy}>{busy ? "Sačekaj…" : "Spremi šifru"}</button>
      </form>
    </main>
  );
}

/* ================= Profil: ime + slika ================= */

/** Smanji sliku na 256×256 JPEG prije slanja */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const S = 256, side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = c.height = S;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Slika se ne može obraditi"))), "image/jpeg", 0.85));
}

export function ProfileForm({ userId, profile, onSaved, onCancel, step }: {
  userId: string; profile: Profile | null; onSaved: (p: Profile) => void; onCancel?: () => void; step?: boolean;
}) {
  const [name, setName] = useState(profile?.name || "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(profile?.avatar_url || null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inp = useRef<HTMLInputElement>(null);

  // Release the temporary preview URL when it is replaced or the form closes
  useEffect(() => () => { if (preview?.startsWith("blob:")) URL.revokeObjectURL(preview); }, [preview]);

  function pick(f?: File) {
    if (!f) return;
    if (!f.type.startsWith("image/")) return setErr("Izaberi sliku.");
    setFile(f); setRemoved(false); setPreview(URL.createObjectURL(f)); setErr("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setErr("Upiši ime.");
    setBusy(true); setErr("");
    try {
      let avatar_url = removed ? null : profile?.avatar_url || null;
      if (file) {
        const blob = await shrink(file);
        const path = `${userId}/avatar-${Date.now()}.jpg`;
        const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: true });
        if (error) throw error;
        avatar_url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      }
      const q = profile
        ? supabase.from("profiles").update({ name: n, avatar_url }).eq("id", userId).select().single()
        : supabase.from("profiles").insert({ id: userId, name: n, avatar_url }).select().single();
      const { data, error } = await q;
      if (error) throw error;
      onSaved(data as Profile);
    } catch (e) {
      setErr(bsError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      {step && <div className="steps" aria-label="Korak 2 od 3"><i className="on" /><i className="on" /><i /></div>}
      <h1>{profile ? "Uredi profil" : "Tvoj profil"}</h1>
      <p className="sub">{profile ? "Promijeni ime ili sliku." : "Kako da te zovemo u domaćinstvu?"}</p>
      <form className="lbox" onSubmit={save}>
        <div className="avpick">
          <button type="button" onClick={() => inp.current?.click()} aria-label="Izaberi profilnu sliku">
            <Avatar name={name || "?"} url={preview} size={96} />
          </button>
          <label>
            {preview ? "Promijeni sliku" : "Dodaj sliku (po izboru)"}
            <input ref={inp} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {preview && (
            <button type="button" className="small" style={{ color: "var(--red)" }}
              onClick={() => { setFile(null); setPreview(null); setRemoved(true); }}>Ukloni sliku</button>
          )}
        </div>
        <div className="fields">
          <input placeholder="Ime" aria-label="Ime" maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <p className="err" role="alert">{err}</p>
        <button className="btn" disabled={busy}>{busy ? "Spremam…" : profile ? "Spremi" : "Nastavi"}</button>
        {onCancel && <button type="button" className="btn plain" onClick={onCancel}>Otkaži</button>}
      </form>
    </main>
  );
}

/* ================= Domaćinstvo: novo ili pridruži se ================= */

export function HouseholdSetup({ name, onDone, onLogout }: { name: string; onDone: () => void; onLogout: () => void }) {
  const [tab, setTab] = useState<"new" | "join">("new");
  const [hname, setHname] = useState("Naša kuća");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const { data, error } = tab === "new"
      ? await supabase.rpc("create_household", { p_name: hname })
      : await supabase.rpc("join_household", { p_code: code });
    setBusy(false);
    if (error) setErr(bsError(error));
    else if (!data) setErr("Kod nije ispravan. Provjeri ga i pokušaj ponovo.");
    else onDone();
  }

  return (
    <main className="auth">
      <div className="steps" aria-label="Korak 3 od 3"><i className="on" /><i className="on" /><i className="on" /></div>
      <h1>Zdravo, {name}</h1>
      <p className="sub">Napravi novo domaćinstvo, ili se pridruži postojećem kodom koji ti je neko poslao.</p>
      <form className="lbox" onSubmit={submit}>
        <div className="segc" role="group" aria-label="Domaćinstvo">
          <button type="button" aria-pressed={tab === "new"} onClick={() => { setTab("new"); setErr(""); }}>Novo</button>
          <button type="button" aria-pressed={tab === "join"} onClick={() => { setTab("join"); setErr(""); }}>Imam kod</button>
        </div>
        <div className="fields">
          {tab === "new"
            ? <input placeholder="Naziv" aria-label="Naziv domaćinstva" maxLength={40} value={hname} onChange={(e) => setHname(e.target.value)} />
            : <input placeholder="Kod (npr. K7QM3XPA)" aria-label="Kod domaćinstva" maxLength={8} autoCapitalize="characters"
                autoComplete="off" spellCheck={false} className="code"
                value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />}
        </div>
        <p className="small">{tab === "new"
          ? "Poslije u Postavkama nađeš kod koji pošalješ supruzi da se pridruži."
          : "Kod nađe onaj ko je napravio domaćinstvo, u Postavkama."}</p>
        <p className="err" role="alert">{err}</p>
        <button className="btn" disabled={busy || (tab === "join" && code.length < 8)}>
          {busy ? "Sačekaj…" : tab === "new" ? "Napravi domaćinstvo" : "Pridruži se"}
        </button>
        <button type="button" className="btn plain" onClick={onLogout}>Odjavi se</button>
      </form>
    </main>
  );
}
