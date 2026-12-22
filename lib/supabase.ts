import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export const configured = Boolean(url && key);

export const supabase = createClient(url || "https://example.supabase.co", key || "public-anon-key", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export type Profile = { id: string; name: string; avatar_url: string | null; household_id: string | null };
export type Household = { id: string; name: string; invite_code: string; start_balance: number };
export type Tx = {
  id: string;
  household_id: string;
  type: "exp" | "inc";
  amount: number;
  category: string;
  note: string | null;
  date: string;
  who: string | null;
  receipt_path: string | null;
  created_by: string | null;
  created_at: string;
};

/** Pretvara Supabase greške u poruke na bosanskom */
export function bsError(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return "Pogrešan email ili šifra.";
  if (/Email not confirmed/i.test(m)) return "Email još nije potvrđen. Provjeri inbox.";
  if (/already registered|already been registered/i.test(m)) return "Ovaj email je već registrovan. Prijavi se.";
  if (/Password should be at least/i.test(m)) return "Šifra mora imati najmanje 6 znakova.";
  if (/valid email|invalid format/i.test(m)) return "Upiši ispravan email.";
  if (/rate limit|too many/i.test(m)) return "Previše pokušaja. Sačekaj malo pa probaj ponovo.";
  if (/Could not find the table|relation .* does not exist|PGRST205|schema cache/i.test(m)) return "Baza nije postavljena. U Supabaseu otvori SQL Editor i pokreni schema.sql.";
  if (/signups? (are|is) disabled|Signups not allowed/i.test(m)) return "Registracija je isključena u Supabaseu (Authentication → Sign In / Providers → Allow new users to sign up).";
  if (/JWT|Invalid API key|apikey/i.test(m)) return "Pogrešan Supabase ključ u postavkama aplikacije.";
  if (/receipt_required/i.test(m)) return "Za kiriju i račune moraš priložiti PDF uplate.";
  if (/mime type|invalid_mime/i.test(m)) return "Dozvoljen je samo PDF fajl.";
  if (/exceeded the maximum allowed size|Payload too large/i.test(m)) return "PDF je prevelik (najviše 10 MB).";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Nema interneta ili server nije dostupan.";
  return m;
}
