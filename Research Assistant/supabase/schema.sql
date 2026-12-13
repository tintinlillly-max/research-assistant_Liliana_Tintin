-- Run this once in the Supabase SQL editor.
-- It creates the tables, turns on Row Level Security, and creates two private storage buckets.
-- Only a signed-in teacher can read or write. The anon key alone is not enough.

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  level text,
  parent_contact text,
  consent_url text,
  consent_status text not null default 'pending' check (consent_status in ('signed', 'pending')),
  created_at timestamptz not null default now()
);

create table if not exists public.recordings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.students (id) on delete cascade,
  task_name text,
  date date,
  audio_url text,
  transcript_json jsonb,
  tlu_score numeric,
  sound_tags_json jsonb,
  status text not null default 'pending' check (status in ('pending', 'coded')),
  playback_choice text,
  playback_notes text,
  playback_submitted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.recordings add column if not exists playback_choice text;
alter table public.recordings add column if not exists playback_notes text;
alter table public.recordings add column if not exists playback_submitted_at timestamptz;

create table if not exists public.articles (
  id uuid primary key default gen_random_uuid(),
  title text,
  authors text,
  year integer,
  abstract text,
  url text,
  my_notes text,
  summary text,
  file_path text,
  created_at timestamptz not null default now()
);

alter table public.articles add column if not exists file_path text;

create table if not exists public.study_settings (
  id integer primary key default 1 check (id = 1),
  closed boolean not null default false,
  closed_at timestamptz
);

insert into public.study_settings (id, closed)
values (1, false)
on conflict (id) do nothing;

alter table public.students enable row level security;
alter table public.recordings enable row level security;
alter table public.articles enable row level security;
alter table public.study_settings enable row level security;

drop policy if exists "teacher all students" on public.students;
drop policy if exists "teacher all recordings" on public.recordings;
drop policy if exists "teacher all articles" on public.articles;
drop policy if exists "teacher all study_settings" on public.study_settings;

create policy "teacher all students"
  on public.students
  for all
  to authenticated
  using (true)
  with check (true);

create policy "teacher all recordings"
  on public.recordings
  for all
  to authenticated
  using (true)
  with check (true);

create policy "teacher all articles"
  on public.articles
  for all
  to authenticated
  using (true)
  with check (true);

create policy "teacher all study_settings"
  on public.study_settings
  for all
  to authenticated
  using (true)
  with check (true);

insert into storage.buckets (id, name, public)
values ('consent-forms', 'consent-forms', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('recordings', 'recordings', false)
on conflict (id) do nothing;

drop policy if exists "teacher select consent" on storage.objects;
drop policy if exists "teacher insert consent" on storage.objects;
drop policy if exists "teacher update consent" on storage.objects;
drop policy if exists "teacher delete consent" on storage.objects;
drop policy if exists "teacher select recordings" on storage.objects;
drop policy if exists "teacher insert recordings" on storage.objects;
drop policy if exists "teacher update recordings" on storage.objects;
drop policy if exists "teacher delete recordings" on storage.objects;

create policy "teacher select consent"
  on storage.objects for select to authenticated
  using (bucket_id = 'consent-forms');

create policy "teacher insert consent"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'consent-forms');

create policy "teacher update consent"
  on storage.objects for update to authenticated
  using (bucket_id = 'consent-forms');

create policy "teacher delete consent"
  on storage.objects for delete to authenticated
  using (bucket_id = 'consent-forms');

create policy "teacher select recordings"
  on storage.objects for select to authenticated
  using (bucket_id = 'recordings');

create policy "teacher insert recordings"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings');

create policy "teacher update recordings"
  on storage.objects for update to authenticated
  using (bucket_id = 'recordings');

create policy "teacher delete recordings"
  on storage.objects for delete to authenticated
  using (bucket_id = 'recordings');

insert into storage.buckets (id, name, public)
values ('articles', 'articles', false)
on conflict (id) do nothing;

drop policy if exists "teacher select article files" on storage.objects;
drop policy if exists "teacher insert article files" on storage.objects;
drop policy if exists "teacher update article files" on storage.objects;
drop policy if exists "teacher delete article files" on storage.objects;

create policy "teacher select article files"
  on storage.objects for select to authenticated
  using (bucket_id = 'articles');

create policy "teacher insert article files"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'articles');

create policy "teacher update article files"
  on storage.objects for update to authenticated
  using (bucket_id = 'articles');

create policy "teacher delete article files"
  on storage.objects for delete to authenticated
  using (bucket_id = 'articles');
