-- =========================================================
-- Kućni budžet: database schema (Supabase / Postgres)
-- Idempotent: safe to run again after changes.
-- =========================================================

-- ---------- Tabele ----------

-- Invite code: 8 characters from an alphabet without look-alikes (0/O, 1/I/L) → 31^8 ≈ 8.5 × 10^11 combinations
create or replace function public.gen_invite_code()
returns text
language sql volatile
as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 8)
$$;

create table if not exists public.households (
  id             uuid primary key default gen_random_uuid(),
  name           text not null default 'Naša kuća',
  invite_code    text not null unique default public.gen_invite_code(),
  start_balance  numeric(12,2) not null default 0,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);

create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  avatar_url    text,
  household_id  uuid references public.households(id) on delete set null,
  created_at    timestamptz not null default now()
);

create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  type          text not null check (type in ('exp','inc')),
  amount        numeric(12,2) not null check (amount > 0),
  category      text not null,
  note          text check (char_length(note) <= 120),
  date          date not null default current_date,
  who           text,
  created_by    uuid references auth.users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);

alter table public.households alter column invite_code set default public.gen_invite_code();
update public.households set invite_code = public.gen_invite_code() where char_length(invite_code) < 8;

create index if not exists transactions_household_date on public.transactions (household_id, date desc);

-- ---------- Pomoćna funkcija ----------

create or replace function public.my_household()
returns uuid
language sql stable security definer set search_path = public
as $$ select household_id from public.profiles where id = auth.uid() $$;

-- ---------- RLS ----------

alter table public.households   enable row level security;
alter table public.profiles     enable row level security;
alter table public.transactions enable row level security;

-- Profili: vidiš sebe i članove svog domaćinstva; mijenjaš samo svoj
drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles insert" on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read"   on public.profiles for select using (id = auth.uid() or household_id = public.my_household());
create policy "profiles insert" on public.profiles for insert with check (id = auth.uid());
create policy "profiles update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- household_id se ne može mijenjati direktno — samo preko funkcija ispod
revoke insert, update on public.profiles from authenticated, anon;
grant insert (id, name, avatar_url) on public.profiles to authenticated;
grant update (name, avatar_url)     on public.profiles to authenticated;

-- Domaćinstva: vidiš i mijenjaš samo svoje
drop policy if exists "households read"   on public.households;
drop policy if exists "households update" on public.households;
create policy "households read"   on public.households for select using (id = public.my_household());
create policy "households update" on public.households for update using (id = public.my_household()) with check (id = public.my_household());
revoke insert, update, delete on public.households from authenticated, anon;
grant update (name, start_balance) on public.households to authenticated;

-- Transakcije: samo unutar svog domaćinstva
drop policy if exists "tx all" on public.transactions;
create policy "tx all" on public.transactions for all
  using (household_id = public.my_household())
  with check (household_id = public.my_household());

-- ---------- Funkcije za domaćinstvo ----------

create or replace function public.create_household(p_name text)
returns public.households
language plpgsql security definer set search_path = public
as $$
declare h public.households;
begin
  if auth.uid() is null then raise exception 'Nisi prijavljen'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Prvo napravi profil';
  end if;
  insert into public.households (name, created_by)
    values (coalesce(nullif(trim(p_name), ''), 'Naša kuća'), auth.uid())
    returning * into h;
  update public.profiles set household_id = h.id where id = auth.uid();
  return h;
end $$;

-- Failed join attempts, used for rate limiting (no policies: not readable or writable by clients)
create table if not exists public.join_attempts (
  user_id  uuid not null references auth.users(id) on delete cascade,
  at       timestamptz not null default now()
);
create index if not exists join_attempts_user_at on public.join_attempts (user_id, at);
alter table public.join_attempts enable row level security;
revoke all on public.join_attempts from anon, authenticated;

-- Returns the household, or NULL for a wrong code. It returns instead of raising,
-- so the failed attempt is still recorded (an exception would roll back the insert).
-- At most 10 wrong codes per user per hour.
create or replace function public.join_household(p_code text)
returns public.households
language plpgsql security definer set search_path = public
as $$
declare h public.households; code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if auth.uid() is null then raise exception 'Nisi prijavljen'; end if;
  if (select count(*) from public.join_attempts where user_id = auth.uid() and at > now() - interval '1 hour') >= 10 then
    raise exception 'Previše pogrešnih pokušaja. Pokušaj ponovo za sat vremena.';
  end if;
  select * into h from public.households where invite_code = code;
  if not found then
    insert into public.join_attempts (user_id) values (auth.uid());
    return null;
  end if;
  update public.profiles set household_id = h.id where id = auth.uid();
  return h;
end $$;

create or replace function public.leave_household()
returns void
language sql security definer set search_path = public
as $$ update public.profiles set household_id = null where id = auth.uid() $$;

-- Account deletion: removes the user and profile,
-- and the whole household with all entries if they were its last member.
create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); hid uuid;
begin
  if uid is null then raise exception 'Nisi prijavljen'; end if;
  select household_id into hid from public.profiles where id = uid;
  delete from auth.users where id = uid;           -- briše i profil (cascade)
  if hid is not null and not exists (select 1 from public.profiles where household_id = hid) then
    delete from public.households where id = hid;  -- briše i sve unose (cascade)
  end if;
end $$;

revoke execute on function public.create_household(text), public.join_household(text), public.leave_household(), public.delete_my_account() from public, anon;
grant  execute on function public.create_household(text), public.join_household(text), public.leave_household(), public.delete_my_account() to authenticated;

-- ---------- Realtime (sinhronizacija PC ↔ telefon) ----------

do $$ begin
  alter publication supabase_realtime add table public.transactions;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.households;
exception when duplicate_object then null; end $$;

-- ---------- Profilne slike ----------

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

drop policy if exists "avatar read"   on storage.objects;
drop policy if exists "avatar insert" on storage.objects;
drop policy if exists "avatar update" on storage.objects;
drop policy if exists "avatar delete" on storage.objects;
create policy "avatar read"   on storage.objects for select using (bucket_id = 'avatars');
create policy "avatar insert" on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar update" on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar delete" on storage.objects for delete to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Dokaz o uplati (PDF) za kiriju i račune ----------

alter table public.transactions add column if not exists receipt_path text;

-- Kirija i računi MORAJU imati priložen PDF (provjerava baza, ne samo aplikacija).
-- NOT VALID: stari unosi bez PDF-a ostaju, ali svaki novi ili izmijenjeni mora ga imati.
alter table public.transactions drop constraint if exists receipt_required;
alter table public.transactions add constraint receipt_required check (
  type <> 'exp' or category not in ('kirija', 'racuni') or receipt_path is not null
) not valid;

-- PDF mora biti u folderu svog domaćinstva
alter table public.transactions drop constraint if exists receipt_in_household;
alter table public.transactions add constraint receipt_in_household check (
  receipt_path is null or split_part(receipt_path, '/', 1) = household_id::text
);

-- Privatno spremište: samo PDF, najviše 10 MB, vide ga samo članovi domaćinstva
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['application/pdf'];

drop policy if exists "receipt read"   on storage.objects;
drop policy if exists "receipt insert" on storage.objects;
drop policy if exists "receipt update" on storage.objects;
drop policy if exists "receipt delete" on storage.objects;
create policy "receipt read"   on storage.objects for select to authenticated using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_household()::text);
create policy "receipt insert" on storage.objects for insert to authenticated with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_household()::text);
create policy "receipt update" on storage.objects for update to authenticated using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_household()::text);
create policy "receipt delete" on storage.objects for delete to authenticated using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_household()::text);
