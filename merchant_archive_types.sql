-- Expand the shared Archive's allowed types; preserve every existing row.
-- The old type CHECK is replaced with a broader CHECK, not a data deletion.
begin;
alter table public.directory_entries add constraint directory_entries_type_extended
 check(entry_type in ('npc','team','quest','merchant','inn','point_of_interest','other'));
alter table public.directory_entries drop constraint directory_entries_entry_type_check;
alter table public.directory_entries rename constraint directory_entries_type_extended to directory_entries_entry_type_check;

-- Inns and stores both remain collaboratively editable unless the DM restricts them.
alter policy "Players can create directory entries" on public.directory_entries
 with check (public.is_campaign_member() and created_by=auth.uid() and owner_id=auth.uid()
 and not dm_only and not locked and (entry_type not in ('merchant','inn') or party_editable));

create or replace function public.guard_directory_update()
returns trigger language plpgsql set search_path='' as $function$
begin
 if not public.is_dm() then
  if new.id is distinct from old.id
   or new.entry_type is distinct from old.entry_type
   or new.created_by is distinct from old.created_by
   or new.created_at is distinct from old.created_at
   or new.dm_only is distinct from old.dm_only
   or new.locked is distinct from old.locked then
     raise exception 'Protected directory fields cannot be changed.';
  end if;
  if (new.owner_id is distinct from old.owner_id or new.party_editable is distinct from old.party_editable)
    and old.owner_id is distinct from auth.uid() then
     raise exception 'Only the entry owner or DM can manage permissions.';
  end if;
  if old.entry_type in ('merchant','inn') and not new.party_editable then
     raise exception 'Only the DM can restrict business editing.' using errcode='42501';
  end if;
 end if;
 new.revision := old.revision + 1;
 new.updated_at := now();
 return new;
end;
$function$;

-- Extend only the merchant-parent type predicate, retaining all visibility and editing checks.
alter policy merchant_inventory_read on public.merchant_inventory
using (
 (select public.is_campaign_member()) and (not archived or (select public.is_dm()))
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type in ('merchant','inn') and (not e.dm_only or (select public.is_dm())))
);
alter policy merchant_inventory_create on public.merchant_inventory
with check (
 (select public.is_campaign_member()) and not archived and created_by=(select auth.uid()) and updated_by=(select auth.uid())
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type in ('merchant','inn')
 and ((select public.is_dm()) or (not e.dm_only and not e.locked and (e.party_editable or e.owner_id=(select auth.uid())))))
);
alter policy merchant_inventory_edit on public.merchant_inventory
using (
 (select public.is_campaign_member()) and (not archived or (select public.is_dm()))
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type in ('merchant','inn')
 and ((select public.is_dm()) or (not e.dm_only and not e.locked and (e.party_editable or e.owner_id=(select auth.uid())))))
)
with check (
 (select public.is_campaign_member()) and (not archived or (select public.is_dm()))
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type in ('merchant','inn')
 and ((select public.is_dm()) or (not e.dm_only and not e.locked and (e.party_editable or e.owner_id=(select auth.uid())))))
);
commit;
