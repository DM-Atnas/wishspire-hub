-- Additive Wishspire media migration. No existing records are modified.
begin;
create schema wishspire_media_internal;
revoke all on schema wishspire_media_internal from public,anon,authenticated;

create table public.campaign_media (
 id uuid primary key default gen_random_uuid(),
 parent_kind text not null check(parent_kind in ('archive','archive_private','atlas','atlas_private','journal','achievement','record')),
 parent_id uuid not null,
 caption text not null default '' check(char_length(caption)<=160),
 mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 payload bytea not null check(octet_length(payload) between 12 and 524288),
 byte_size integer generated always as (octet_length(payload)) stored,
 dm_only boolean not null default true,
 archived boolean not null default false,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 revision bigint not null default 0,
 check(parent_kind not in ('archive_private','atlas_private') or dm_only),
 check(case mime_type
   when 'image/jpeg' then substring(payload from 1 for 3)=decode('ffd8ff','hex')
   when 'image/png' then substring(payload from 1 for 8)=decode('89504e470d0a1a0a','hex')
   when 'image/webp' then substring(payload from 1 for 4)=decode('52494646','hex') and substring(payload from 9 for 4)=decode('57454250','hex')
   else false end)
);
create index campaign_media_parent_idx on public.campaign_media(parent_kind,parent_id,created_at desc);
alter table public.campaign_media enable row level security;
revoke all on public.campaign_media from public,anon,authenticated;
grant select on public.campaign_media to authenticated;
grant insert(parent_kind,parent_id,caption,mime_type,payload,dm_only) on public.campaign_media to authenticated;
grant update(caption,dm_only,archived) on public.campaign_media to authenticated;

-- Invoker functions inherit the parent tables' actual RLS. Never bypass parent privacy.
create function public.media_parent_visible(k text,p uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select public.is_campaign_member() and case k
  when 'archive' then exists(select 1 from public.directory_entries where id=p)
  when 'archive_private' then public.is_dm() and exists(select 1 from public.directory_dm_records where id=p)
  when 'atlas' then exists(select 1 from public.atlas_floors where id=p)
  when 'atlas_private' then public.is_dm() and exists(select 1 from public.atlas_floors where id=p)
  when 'journal' then exists(select 1 from public.journal_entries where id=p)
  when 'achievement' then exists(select 1 from public.achievements where id=p)
  when 'record' then exists(select 1 from public.campaign_records where id=p)
  else false end
$$;
create function public.media_parent_editable(k text,p uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select public.media_parent_visible(k,p) and (public.is_dm() or case k
  when 'archive' then exists(select 1 from public.directory_entries where id=p and not dm_only and not locked and (owner_id=auth.uid() or party_editable))
  when 'journal' then exists(select 1 from public.journal_entries where id=p and not dm_only and not locked and (entry_type='session' or owner_id=auth.uid() or party_editable))
  when 'atlas' then exists(select 1 from public.atlas_floors where id=p and revealed)
  else false end)
$$;
revoke all on function public.media_parent_visible(text,uuid),public.media_parent_editable(text,uuid) from public,anon;
grant execute on function public.media_parent_visible(text,uuid),public.media_parent_editable(text,uuid) to authenticated;
create policy "Visible media" on public.campaign_media for select to authenticated using(
 public.media_parent_visible(parent_kind,parent_id) and (public.is_dm() or (not dm_only and not archived))
);
create policy "Permitted media upload" on public.campaign_media for insert to authenticated with check(
 created_by=auth.uid() and not archived and public.media_parent_editable(parent_kind,parent_id)
 and (public.is_dm() or not dm_only)
);
create policy "DM manages media metadata" on public.campaign_media for update to authenticated using(
 public.is_dm() and public.media_parent_visible(parent_kind,parent_id)
) with check(public.is_dm() and public.media_parent_visible(parent_kind,parent_id));

-- 128 MiB raw-image budget including archives, reserved atomically in the same transaction.
create table public.campaign_media_budget (
 id boolean primary key default true check(id),
 used_bytes bigint not null default 0 check(used_bytes between 0 and 134217728)
);
alter table public.campaign_media_budget enable row level security;
revoke all on public.campaign_media_budget from public,anon,authenticated;
insert into public.campaign_media_budget(id) values(true);
create function wishspire_media_internal.reserve_media_bytes() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.campaign_media_budget set used_bytes=used_bytes+new.byte_size
 where id and used_bytes+new.byte_size<=134217728;
 if not found then raise exception 'Campaign artwork storage is full. Contact the DM.'; end if;
 return new;
end $$;
revoke all on function wishspire_media_internal.reserve_media_bytes() from public,anon,authenticated;
create trigger reserve_media_bytes after insert on public.campaign_media for each row execute function wishspire_media_internal.reserve_media_bytes();
create function wishspire_media_internal.media_revision() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 new.revision=old.revision+1;
 new.updated_at=now();
 return new;
end $$;
revoke all on function wishspire_media_internal.media_revision() from public,anon,authenticated;
create trigger media_revision before update on public.campaign_media for each row execute function wishspire_media_internal.media_revision();
commit;
