-- Wishspire v0.9.5: additive structured inventory, without replacing Archive notes.
begin;
create schema wishspire_merchant_internal;
revoke all on schema wishspire_merchant_internal from public,anon,authenticated;

create table public.merchant_inventory (
 id uuid primary key default gen_random_uuid(),
 merchant_id uuid not null references public.directory_entries(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 180),
 price text not null default '' check(length(price)<=120),
 category text not null default 'Other' check(category in ('Adventuring gear','Weapons','Armor','Consumables','Magical items','Food & drink','Services','Other')),
 availability text not null default 'Unknown' check(availability in ('Usually stocked','Limited availability','Special order','Unavailable','Unknown')),
 notes text not null default '' check(length(notes)<=6000),
 archived boolean not null default false,
 revision bigint not null default 0 check(revision>=0),
 created_by uuid not null default auth.uid(),
 updated_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index merchant_inventory_parent_idx on public.merchant_inventory(merchant_id);
create unique index merchant_inventory_active_name_idx on public.merchant_inventory(merchant_id,lower(btrim(name))) where not archived;

create table public.merchant_inventory_history (
 id uuid primary key default gen_random_uuid(),
 item_id uuid not null references public.merchant_inventory(id) on delete cascade,
 previous_revision bigint not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 changed_by uuid,
 change_type text not null check(change_type in ('update','archive','restore')),
 changed_at timestamptz not null default now(),
 unique(item_id,previous_revision)
);
alter table public.merchant_inventory enable row level security;
alter table public.merchant_inventory_history enable row level security;
-- Explicit privileges: no signed-out access, no hard deletes through the Hub,
-- no client writes to IDs, timestamps, authors, revisions or audit history.
revoke all on public.merchant_inventory,public.merchant_inventory_history from public,anon,authenticated;
grant select on public.merchant_inventory,public.merchant_inventory_history to authenticated;
grant insert (merchant_id,name,price,category,availability,notes) on public.merchant_inventory to authenticated;
grant update (name,price,category,availability,notes,archived) on public.merchant_inventory to authenticated;

create policy merchant_inventory_read on public.merchant_inventory for select to authenticated
using (
 (select public.is_campaign_member()) and (not archived or (select public.is_dm()))
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type='merchant' and (not e.dm_only or (select public.is_dm())))
);
create policy merchant_inventory_create on public.merchant_inventory for insert to authenticated
with check (
 (select public.is_campaign_member()) and not archived and created_by=(select auth.uid()) and updated_by=(select auth.uid())
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type='merchant'
 and ((select public.is_dm()) or (not e.dm_only and not e.locked and (e.party_editable or e.owner_id=(select auth.uid())))))
);
create policy merchant_inventory_edit on public.merchant_inventory for update to authenticated
using (
 (select public.is_campaign_member()) and (not archived or (select public.is_dm()))
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type='merchant'
 and ((select public.is_dm()) or (not e.dm_only and not e.locked and (e.party_editable or e.owner_id=(select auth.uid())))))
)
with check (
 (select public.is_campaign_member()) and (not archived or (select public.is_dm()))
 and exists(select 1 from public.directory_entries e where e.id=merchant_id and e.entry_type='merchant'
 and ((select public.is_dm()) or (not e.dm_only and not e.locked and (e.party_editable or e.owner_id=(select auth.uid())))))
);
create policy merchant_inventory_history_read on public.merchant_inventory_history for select to authenticated
using ((select public.is_dm()) and exists(select 1 from public.merchant_inventory i where i.id=item_id));

create function wishspire_merchant_internal.guard_inventory()
returns trigger language plpgsql set search_path='' as $$
begin
 if auth.uid() is null or not public.is_campaign_member() then
   raise exception 'Campaign membership required' using errcode='42501';
 end if;
 new.name := btrim(new.name);
 if tg_op='INSERT' then
   new.created_by := auth.uid(); new.updated_by := auth.uid();
   new.created_at := now(); new.updated_at := now(); new.revision := 0;
   new.archived := false;
 else
   if new.archived is distinct from old.archived and not public.is_dm() then
      raise exception 'Only the DM may remove or restore inventory' using errcode='42501';
   end if;
   if new.id is distinct from old.id or new.merchant_id is distinct from old.merchant_id
      or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
      raise exception 'Protected inventory fields' using errcode='42501';
   end if;
   new.updated_by := auth.uid(); new.updated_at := now(); new.revision := old.revision+1;
 end if;
 return new;
end $$;
-- Internal-only audit trigger. Necessary definer privileges are restricted
-- to recording old row versions; there is no exposed RPC or direct execute grant.
create function wishspire_merchant_internal.capture_inventory_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_campaign_member() then
    raise exception 'Campaign membership required' using errcode='42501';
 end if;
 insert into public.merchant_inventory_history(item_id,previous_revision,snapshot,changed_by,change_type)
 values(old.id,old.revision,to_jsonb(old),auth.uid(),
 case when new.archived and not old.archived then 'archive'
      when old.archived and not new.archived then 'restore' else 'update' end);
 return new;
end $$;
revoke all on function wishspire_merchant_internal.guard_inventory() from public,anon,authenticated;
revoke all on function wishspire_merchant_internal.capture_inventory_history() from public,anon,authenticated;
create trigger merchant_inventory_guard before insert or update on public.merchant_inventory
for each row execute function wishspire_merchant_internal.guard_inventory();
create trigger merchant_inventory_audit after update on public.merchant_inventory
for each row execute function wishspire_merchant_internal.capture_inventory_history();
commit;
