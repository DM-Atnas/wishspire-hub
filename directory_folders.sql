-- Additive migration: run in the Wishspire Supabase SQL editor before testing v0.7.
-- No existing entries or history are changed. Folder membership is not ownership.
begin;

create table public.directory_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index directory_folders_name_unique on public.directory_folders (lower(btrim(name)));
create table public.directory_folder_entries (
  folder_id uuid not null references public.directory_folders(id) on delete cascade,
  entry_id uuid not null references public.directory_entries(id) on delete cascade,
  primary key (folder_id, entry_id)
);
create index directory_folder_entries_entry_idx on public.directory_folder_entries(entry_id);

create table public.directory_dm_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index directory_dm_folders_name_unique on public.directory_dm_folders (lower(btrim(name)));
create table public.directory_dm_folder_entries (
  folder_id uuid not null references public.directory_dm_folders(id) on delete cascade,
  record_id uuid not null references public.directory_dm_records(id) on delete cascade,
  primary key (folder_id, record_id)
);
create index directory_dm_folder_entries_record_idx on public.directory_dm_folder_entries(record_id);

alter table public.directory_folders enable row level security;
alter table public.directory_folder_entries enable row level security;
alter table public.directory_dm_folders enable row level security;
alter table public.directory_dm_folder_entries enable row level security;

-- Explicit column grants prevent changing IDs, creator or timestamps.
revoke all on public.directory_folders, public.directory_folder_entries,
  public.directory_dm_folders, public.directory_dm_folder_entries from public, anon, authenticated;
grant select, delete on public.directory_folders, public.directory_dm_folders to authenticated;
grant insert(name), update(name) on public.directory_folders, public.directory_dm_folders to authenticated;
grant select, delete, insert(folder_id,entry_id) on public.directory_folder_entries to authenticated;
grant select, delete, insert(folder_id,record_id) on public.directory_dm_folder_entries to authenticated;

create policy "Members read shared folders" on public.directory_folders for select to authenticated
  using (public.is_campaign_member());
create policy "Members create shared folders" on public.directory_folders for insert to authenticated
  with check (public.is_campaign_member() and created_by = auth.uid());
create policy "Members rename shared folders" on public.directory_folders for update to authenticated
  using (public.is_campaign_member()) with check (public.is_campaign_member());
create policy "Creator or DM deletes shared folders" on public.directory_folders for delete to authenticated
  using (public.is_campaign_member() and (created_by = auth.uid() or public.is_dm()));

-- Only shared entries may be listed in shared folders. If an entry becomes
-- DM-only later, the membership is no longer visible (including to the DM).
create policy "Members see shared memberships" on public.directory_folder_entries for select to authenticated
  using (public.is_campaign_member() and exists (
    select 1 from public.directory_entries e where e.id = entry_id and not e.dm_only));
create policy "Members organize shared entries" on public.directory_folder_entries for insert to authenticated
  with check (public.is_campaign_member() and exists (
    select 1 from public.directory_entries e where e.id = entry_id and not e.dm_only));
create policy "Members remove shared memberships" on public.directory_folder_entries for delete to authenticated
  using (public.is_campaign_member() and exists (
    select 1 from public.directory_entries e where e.id = entry_id and not e.dm_only));

create policy "Only DM manages private folders" on public.directory_dm_folders for all to authenticated
  using (public.is_dm()) with check (public.is_dm() and created_by = auth.uid());
create policy "Only DM manages private memberships" on public.directory_dm_folder_entries for all to authenticated
  using (public.is_dm()) with check (public.is_dm());

commit;
