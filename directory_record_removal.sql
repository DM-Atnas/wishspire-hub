-- Reversible shared Archive removal (no hard deletion).
begin;
alter table public.directory_entries add column archived boolean not null default false;
alter table public.directory_entries add column archive_was_private boolean;
alter table public.directory_entries add constraint directory_entries_archive_visibility_check
 check((not archived and archive_was_private is null) or (archived and dm_only and archive_was_private is not null));

-- Archived records use the existing DM-only visibility boundary. This also hides
-- their dependent inventory, contributions, floor links, folder memberships
-- and artwork from players without destroying any of those records.
alter policy "Members can view visible directory entries" on public.directory_entries
 using (public.is_campaign_member() and ((not dm_only and not archived) or public.is_dm()));
alter policy "Players can create directory entries" on public.directory_entries
 with check (public.is_campaign_member() and created_by=auth.uid() and owner_id=auth.uid()
 and not dm_only and not locked and not archived and archive_was_private is null
 and (entry_type not in ('merchant','inn') or party_editable));
alter policy "Players can edit permitted directory entries" on public.directory_entries
 using (public.is_campaign_member() and not dm_only and not archived and not locked and (owner_id=auth.uid() or party_editable))
 with check (public.is_campaign_member() and not dm_only and not archived and not locked and archive_was_private is null);

create or replace function public.guard_directory_update()
returns trigger language plpgsql set search_path='' as $function$
begin
 if not public.is_dm() then
  if new.id is distinct from old.id
   or new.entry_type is distinct from old.entry_type
   or new.created_by is distinct from old.created_by
   or new.created_at is distinct from old.created_at
   or new.dm_only is distinct from old.dm_only
   or new.locked is distinct from old.locked
   or new.archived is distinct from old.archived
   or new.archive_was_private is distinct from old.archive_was_private then
     raise exception 'Protected directory fields cannot be changed.' using errcode='42501';
  end if;
  if (new.owner_id is distinct from old.owner_id or new.party_editable is distinct from old.party_editable)
    and old.owner_id is distinct from auth.uid() then
     raise exception 'Only the entry owner or DM can manage permissions.';
  end if;
  if old.entry_type in ('merchant','inn') and not new.party_editable then
     raise exception 'Only the DM can restrict business editing.' using errcode='42501';
  end if;
 end if;
 -- Preserve the old visibility; restoring a hidden DM-only record never publishes it.
 if new.archived and not old.archived then
    new.archive_was_private := old.dm_only;
    new.dm_only := true;
 elsif old.archived and not new.archived then
    new.dm_only := old.archive_was_private;
    new.archive_was_private := null;
 elsif new.archived then
    new.dm_only := true;
    new.archive_was_private := old.archive_was_private;
 else
    new.archive_was_private := null;
 end if;
 new.revision := old.revision + 1;
 new.updated_at := now();
 return new;
end;
$function$;
commit;
