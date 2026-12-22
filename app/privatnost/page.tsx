import type { Metadata } from "next";
import { APP_NAME, OWNER_NAME, SUPPORT_EMAIL, COUNTRY, POLICY_DATE } from "@/lib/app-info";

export const metadata: Metadata = { title: "Politika privatnosti · " + APP_NAME };

export default function Privacy() {
  return (
    <main className="doc">
      <a href="/">‹ Nazad</a>
      <h1>Politika privatnosti</h1>
      <p className="meta">{APP_NAME} · važi od {POLICY_DATE}</p>

      <p>{APP_NAME} je aplikacija za vođenje kućnog budžeta. Ova politika objašnjava koje podatke aplikacija prikuplja, zašto i kako ih možeš obrisati.</p>

      <h2>Koje podatke prikupljamo</h2>
      <ul>
        <li><b>Podaci računa:</b> email adresa i šifra. Šifru čuva naš pružatelj usluge prijave (Supabase) u šifrovanom obliku; mi je nikad ne vidimo.</li>
        <li><b>Profil:</b> ime koje upišeš i, po izboru, profilna slika.</li>
        <li><b>Unosi:</b> iznosi, kategorije, opisi, datumi i ko je platio, te početno stanje domaćinstva.</li>
        <li><b>Dokazi o uplati:</b> PDF uplatnice koje priložiš uz kiriju i račune. Čuvaju se u privatnom spremištu; vide ih samo članovi tvog domaćinstva, i to preko linka koji važi 2 minute.</li>
      </ul>
      <p>Ne prikupljamo lokaciju, kontakte, podatke o bankovnim računima ni karticama, i ne koristimo reklame ni alate za praćenje.</p>

      <h2>Zašto ih koristimo</h2>
      <p>Isključivo da bi aplikacija radila: da se prijaviš, da tvoji unosi budu sačuvani i sinhronizovani između tvojih uređaja, i da ih vide članovi domaćinstva kojima si dao kod. Podatke ne prodajemo i ne dijelimo s trećim stranama u marketinške svrhe.</p>

      <h2>Ko vidi tvoje podatke</h2>
      <p>Tvoje unose vide samo članovi tvog domaćinstva (osobe koje su se pridružile tvojim kodom). Pristup je zaštićen pravilima u bazi podataka, ne samo u aplikaciji.</p>

      <h2>Gdje se čuvaju</h2>
      <p>Podaci se čuvaju kod usluge Supabase (supabase.com) na serverima u Evropskoj uniji, a prenose se šifrovano (HTTPS).</p>

      <h2>Podaci na uređaju</h2>
      <p>Postavke poput teme, Face ID zaključavanja i podsjetnika čuvaju se samo na tvom uređaju. Face ID provjeru radi iOS; aplikacija nikad ne dobija tvoje biometrijske podatke.</p>

      <h2>Brisanje podataka</h2>
      <p>Račun možeš obrisati bilo kada u aplikaciji: <b>Postavke → Obriši račun</b>. Time se trajno brišu tvoj račun, profil i profilna slika. Ako si jedini član domaćinstva, brišu se i svi unosi i PDF dokazi o uplati. Možeš nam i pisati na <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> pa ćemo obrisati podatke u roku od 30 dana.</p>

      <h2>Djeca</h2>
      <p>Aplikacija nije namijenjena djeci mlađoj od 13 godina.</p>

      <h2>Kontakt</h2>
      <p>{OWNER_NAME}, {COUNTRY} · <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
      <p className="meta">Ako promijenimo ovu politiku, novi datum će biti naveden na vrhu.</p>
    </main>
  );
}
