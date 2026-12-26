-- Wishspire v0.9.1: optional DM-selected main artwork; no media rows deleted or rewritten.
begin;
alter table public.campaign_media
 add column is_main boolean not null default false,
 add constraint campaign_media_active_main check(not is_main or not archived);
create unique index campaign_media_one_main_idx on public.campaign_media(parent_kind,parent_id) where is_main;
-- Existing UPDATE RLS limits this new column to the DM. Uploaders cannot set it.
grant update(is_main) on public.campaign_media to authenticated;

-- Archiving releases the main designation; restoring does not steal it back.
create or replace function wishspire_media_internal.media_revision() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.archived then new.is_main=false; end if;
 new.revision=old.revision+1;
 new.updated_at=now();
 return new;
end $$;

-- Scoped, atomic selection. The invoker retains the original parent and media RLS.
create function public.media_set_main(p_kind text,p_parent uuid,p_id uuid,p_expected bigint,p_main boolean) returns bigint
language plpgsql security invoker set search_path='' as $$
declare r record; out_revision bigint;
begin
 if auth.uid() is null or not public.is_dm() then
  raise exception 'Only the DM can choose the main picture.' using errcode='42501';
 end if;
 if p_kind is null or p_parent is null or p_id is null or p_expected is null or p_main is null
    or not public.media_parent_visible(p_kind,p_parent) then
  raise exception 'Artwork is no longer accessible.' using errcode='42501';
 end if;
 -- Serialize choices for this specific parent, including simultaneous clicks in two tabs.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wishspire_media_main|'||p_kind||'|'||p_parent::text,0));
 select id,revision,archived,is_main into r
 from public.campaign_media where id=p_id and parent_kind=p_kind and parent_id=p_parent for update;
 if not found or r.revision<>p_expected then
  raise exception 'Artwork changed or is no longer accessible. Refresh the gallery.' using errcode='40001';
 end if;
 if r.archived and p_main then raise exception 'Restore archived artwork before making it the main picture.'; end if;
 if r.is_main=p_main then return r.revision; end if;
 if p_main then
  update public.campaign_media set is_main=false
   where parent_kind=p_kind and parent_id=p_parent and id<>p_id and is_main;
 end if;
 update public.campaign_media set is_main=p_main where id=p_id and revision=p_expected
  returning revision into out_revision;
 if not found then raise exception 'Artwork changed. Refresh the gallery.' using errcode='40001'; end if;
 return out_revision;
end $$;
revoke all on function public.media_set_main(text,uuid,uuid,bigint,boolean) from public,anon,authenticated;
grant execute on function public.media_set_main(text,uuid,uuid,bigint,boolean) to authenticated;
commit;
