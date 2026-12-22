import type { Metadata } from "next";
import { APP_NAME, SUPPORT_EMAIL } from "@/lib/app-info";

export const metadata: Metadata = { title: "Podrška · " + APP_NAME };

const faq: [string, string][] = [
  ["Kako da supruga/ukućanin vidi iste unose?", "U Postavkama kopiraj „Kod za pridruživanje“ i pošalji ga. Ta osoba se registruje, upiše ime i na zadnjem koraku izabere „Imam kod“."],
  ["Kako se računa balans?", "Balans = početno stanje + svi prihodi − svi troškovi. Početno stanje podesiš u Postavkama."],
  ["Zaboravio/la sam šifru.", "Na ekranu za prijavu tapni „Zaboravljena šifra?“ i upiši email. Dobićeš link za novu šifru."],
  ["Kako uključiti Face ID?", "Postavke → Sigurnost → Zaključaj sa Face ID."],
  ["Ne stižu mi podsjetnici.", "Provjeri iPhone Postavke → Obavještenja → Kućni budžet i dozvoli obavještenja."],
  ["Kako obrisati račun?", "Postavke → Obriši račun. Brisanje je trajno."],
  ["Kako izvesti podatke?", "Postavke → Kopiraj sve unose (CSV), pa zalijepi u Excel ili Google Sheets."],
];

export default function Support() {
  return (
    <main className="doc">
      <a href="/">‹ Nazad</a>
      <h1>Podrška</h1>
      <p>Imaš pitanje ili problem? Piši na <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, odgovaramo u roku od 2 radna dana.</p>
      <h2 style={{ marginTop: 32 }}>Česta pitanja</h2>
      {faq.map(([q, a]) => (
        <div key={q}><h2 style={{ fontSize: 17 }}>{q}</h2><p style={{ marginTop: 0 }}>{a}</p></div>
      ))}
    </main>
  );
}
