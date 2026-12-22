# Kućni budžet · Household Budget

A household expense tracker for PC and iPhone, built for two people sharing one budget. It shows the household's current balance, where the money goes each month, and keeps a PDF proof of payment for rent and utility bills. The app can read those PDFs and fill in the entry by itself.

![Screenshots: overview, new expense, monthly statistics, dark mode](docs/screenshots/preview.png)

<p align="center"><img src="docs/screenshots/6-pdf.png" width="300" alt="A PDF payment confirmation read automatically: amount, date, category and description filled in"></p>

> UI language: Bosnian. Currency: KM (BAM).

## Features

- **Live household balance**: starting balance + income − expenses, synced in real time between all devices of the household
- **Fast entry**: amount, category icon, done. An iOS-style bottom sheet with 13 expense and 3 income categories
- **Shared budget**: one person creates a household, the other joins with an 8-character invite code
- **Mandatory proof of payment**: rent and bill entries **cannot be saved without a PDF**. The database enforces this, not only the UI
- **Automatic PDF reading**: pick a payment confirmation or bill and the amount, payment date, category and description are filled in. It runs fully on the device, with no external API
- **Statistics**: spending by category, change against the previous month, 6-month trend
- **Accounts**: email + password registration, profile picture, password reset, in-app account deletion
- **Light and dark mode** (System / Light / Dark)
- **Native iOS build** (Capacitor) with Face ID app lock, local reminders (daily entry, rent day) and haptics
- **CSV export**

## Tech stack

| Layer | |
|---|---|
| Frontend | Next.js 16 (App Router, static export), React 19, TypeScript |
| Backend | Supabase: Postgres, Auth, Storage, Realtime |
| PDF | pdf.js for text extraction + a custom rule-based parser |
| iOS | Capacitor 9 (Face ID, local notifications, haptics) |
| Hosting | Vercel (web / PWA) |

No UI framework: the iOS look (grouped lists, bottom sheet, segmented controls, switches, tab bar) is hand-written CSS with light and dark themes.

## Technical highlights

**Security in the database, not in the client**
- Row Level Security on every table: a user can only read and write rows of their own household (`supabase/schema.sql`).
- `household_id` cannot be changed directly: column-level `GRANT`s block it, and joining or leaving only works through `SECURITY DEFINER` functions (`join_household`, `leave_household`).
- Invite codes are 8 characters from a 31-symbol alphabet (no look-alikes such as 0/O, 1/I). Wrong codes are logged, and after 10 failed attempts in an hour, joining is blocked for that user, which makes guessing codes impractical.
- A `CHECK` constraint makes a PDF mandatory for rent and bills, and a second one ensures the file lives in the household's own storage folder.
- Payment PDFs sit in a **private** storage bucket (PDF only, 10 MB limit). Storage policies are scoped to the household, and files are opened through signed URLs that expire after 2 minutes.
- In-app account deletion (`delete_my_account`) removes the user and, if they were the last member, the whole household with all entries and files.

These rules were tested against a local Postgres instance with a second household member and an outside user. The outsider could not read or write any row or file of the household.

**On-device PDF parsing** (`lib/receipt-parse.ts`)
- Extracts text with pdf.js, then finds the amount (labelled totals first, then currency-tagged numbers), supporting `1.234,56`, `1,234.56` and `1 234,56` formats.
- Finds the **payment** date, deliberately skipping due dates, issue dates and billing periods. Understands `18.12.2026`, `2026-12-18`, `18. decembra 2026.`, `3. prosinca 2026.` and `Dec 5, 2026`.
- Classifies the document as rent or a utility bill from the payee, purpose and known BiH issuers (Elektroprivreda, ViK, Toplane, BH Telecom, m:tel, Telemach…).
- Detects image-only (scanned) PDFs and asks for manual entry instead of guessing.

**Pagination**: Supabase returns at most 1000 rows per request, so entries are loaded page by page. Without this, the balance would silently go wrong after the 1000th entry (tested with 2,500 entries).

**One codebase, three targets**: the same static build runs on the web, installs as a PWA on Windows and iPhone, and is wrapped by Capacitor as a native iOS app. Native-only features degrade silently in the browser.

## Project structure

```
app/                  pages: main app, privacy policy, support
components/
  Onboarding.tsx      sign in, registration, profile, household setup
  Budget.tsx          overview, statistics, settings, entry sheet
  AppLock.tsx         Face ID lock screen
lib/
  receipt-parse.ts    PDF text extraction and parsing
  native.ts           Face ID, reminders, haptics (Capacitor)
  categories.tsx      categories and icons
  supabase.ts         client, types, error messages
supabase/schema.sql   tables, RLS, constraints, functions, storage policies
ios/                  Xcode project (Capacitor)
```

## Running locally

```bash
cp .env.example .env.local   # Supabase URL + publishable (anon) key
npm install
npm run dev                  # http://localhost:3000
```

## Deployment

1. **Supabase**: create a project and run `supabase/schema.sql` in the SQL Editor (safe to re-run).
2. **Vercel**: import the repository and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The app is a static export (`out/`).
3. **Supabase → Authentication → URL Configuration**: add the Vercel URL as Site URL and Redirect URL.
4. **iOS** (macOS + Xcode): `npm run ios` builds the web app, syncs it into `ios/` and opens Xcode.

## How it was built

Built with AI assistance (Claude). The idea, requirements, product decisions and testing on real devices are mine; I use the project to learn and to discuss the architecture and trade-offs.

## Author

**Ammar**: photographer and videographer from Sarajevo who builds web apps.
ammarografija@gmail.com
