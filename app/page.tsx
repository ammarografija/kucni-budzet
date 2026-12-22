"use client";

import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, configured, bsError, type Household, type Profile } from "@/lib/supabase";
import { applyTheme, getThemePref } from "@/lib/theme";
import { AppIcon, AuthScreen, HouseholdSetup, NewPasswordScreen, ProfileForm } from "@/components/Onboarding";
import Budget from "@/components/Budget";
import AppLock from "@/components/AppLock";

type Phase = "boot" | "auth" | "recovery" | "profile" | "household" | "app";

export default function Page() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  const [phase, setPhase] = useState<Phase>("boot");
  const [editingProfile, setEditingProfile] = useState(false);
  const [loadErr, setLoadErr] = useState("");

  // Tema prati sistem dok korisnik ne izabere drugačije
  useEffect(() => {
    applyTheme(getThemePref());
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme(getThemePref());
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const resolve = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) { setProfile(null); setHousehold(null); setPhase("auth"); return; }
    setLoadErr("");
    const { data: p, error } = await supabase.from("profiles").select("id,name,avatar_url,household_id").eq("id", s.user.id).maybeSingle();
    if (error) { setLoadErr("Ne mogu učitati profil. " + bsError(error)); return; }
    setProfile(p as Profile | null);
    if (!p) { setPhase("profile"); return; }
    if (!p.household_id) { setHousehold(null); setPhase("household"); return; }
    const { data: h } = await supabase.from("households").select("*").eq("id", p.household_id).single();
    if (!h) { setPhase("household"); return; }
    setHousehold({ ...(h as Household), start_balance: Number((h as Household).start_balance) });
    setPhase("app");
  }, []);

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => resolve(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") { setSession(s); setPhase("recovery"); return; }
      // Defer: calling Supabase inside this callback can deadlock the auth client.
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(() => resolve(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [resolve]);

  const logout = async () => { await supabase.auth.signOut(); };

  if (!configured) {
    return (
      <main className="auth">
        <AppIcon />
        <h1>Skoro gotovo</h1>
        <p className="sub">Dodaj NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_ANON_KEY u .env.local (vidi README), pa pokreni ponovo.</p>
      </main>
    );
  }

  if (loadErr) {
    return <main className="auth"><AppIcon /><p className="sub">{loadErr}</p><div className="lbox"><button className="btn" onClick={() => location.reload()}>Pokušaj ponovo</button></div></main>;
  }

  if (phase === "boot") return <main className="auth"><AppIcon /></main>;
  if (phase === "auth") return <AuthScreen />;
  if (phase === "recovery") return <NewPasswordScreen onDone={() => resolve(session)} />;
  if (phase === "profile" && session) {
    return <ProfileForm step userId={session.user.id} profile={null} onSaved={(p) => { setProfile(p); setPhase("household"); }} onCancel={logout} />;
  }
  if (phase === "household" && profile) {
    return <HouseholdSetup name={profile.name} onDone={() => resolve(session)} onLogout={logout} />;
  }
  if (phase === "app" && session && profile && household) {
    if (editingProfile) {
      return <ProfileForm userId={session.user.id} profile={profile} onSaved={(p) => { setProfile(p); setEditingProfile(false); }} onCancel={() => setEditingProfile(false)} />;
    }
    return (
      <>
        <Budget key={household.id} profile={profile} household={household}
          onEditProfile={() => setEditingProfile(true)} onLogout={logout} onLeft={() => resolve(session)} />
        <AppLock />
      </>
    );
  }
  return <main className="auth"><AppIcon /></main>;
}
