-- Wishspire v0.9.3: additive personal character chronicles.
-- Existing campaign rows and permissions are not replaced or deleted.
begin;

create schema if not exists wishspire_adventurer_internal;
revoke all on schema wishspire_adventurer_internal from public, anon, authenticated;

create table public.adventurer_profiles (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.campaign_members(user_id),
 name text not null check(char_length(btrim(name)) between 1 and 120),
 ancestry text not null default '' check(char_length(ancestry)<=120),
 role_text text not null default '' check(char_length(role_text)<=120),
 level integer check(level between 1 and 100),
 biography text not null default '' check(char_length(biography)<=12000),
 accomplishment text not null default '' check(char_length(accomplishment)<=4000),
 favorite_memory text not null default '' check(char_length(favorite_memory)<=4000),
 ambition text not null default '' check(char_length(ambition)<=4000),
 status text not null default 'active' check(status in ('active','retired','fallen')),
 final_floors integer check(final_floors>=0),
 final_highest integer,
 revision bigint not null default 0 check(revision>=0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index adventurer_one_active_character on public.adventurer_profiles(owner_id) where status='active';
create index adventurer_profiles_owner on public.adventurer_profiles(owner_id);

create table public.adventurer_trackers(
 id uuid primary key default gen_random_uuid(),
 profile_id uuid not null references public.adventurer_profiles(id),
 title text not null check(char_length(btrim(title)) between 1 and 120),
 kind text not null check(kind in ('counter','record','collection','milestone')),
 number_value bigint check(number_value between 0 and 1000000000000),
 body text not null default '' check(char_length(body)<=12000),
 items text[] not null default '{}' check(cardinality(items)<=200 and array_position(items,null) is null and char_length(array_to_string(items,E'\n'))<=40000),
 session_number integer check(session_number between 1 and 100000),
 is_private boolean not null default false,
 archived boolean not null default false,
 display_order integer not null default 1000 check(display_order between -1000000 and 1000000),
 revision bigint not null default 0 check(revision>=0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint adventurer_tracker_kind_value check(
  (kind='counter' and number_value is not null and cardinality(items)=0)
  or (kind='record' and cardinality(items)=0)
  or (kind='collection' and number_value is null)
  or (kind='milestone' and number_value is null and cardinality(items)=0)
 )
);
create index adventurer_trackers_profile on public.adventurer_trackers(profile_id,display_order,id);
create table public.adventurer_tracker_history(
 id uuid primary key default gen_random_uuid(),
 tracker_id uuid not null references public.adventurer_trackers(id),
 profile_id uuid not null references public.adventurer_profiles(id),
 changed_by uuid references public.campaign_members(user_id),
 revision bigint not null,
 snapshot jsonb not null,
 changed_at timestamptz not null default now(),
 unique(tracker_id,revision)
);
create index adventurer_history_profile on public.adventurer_tracker_history(profile_id,changed_at desc);

-- Single compressed portrait per character. No public bucket or external URLs.
create table public.adventurer_portraits(
 profile_id uuid primary key references public.adventurer_profiles(id),
 mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 payload bytea not null check(octet_length(payload) between 12 and 524288),
 revision bigint not null default 0 check(revision>=0),
 updated_at timestamptz not null default now(),
 constraint adventurer_portrait_raster check(case mime_type
  when 'image/jpeg' then substring(payload from 1 for 3)=decode('ffd8ff','hex')
  when 'image/png' then substring(payload from 1 for 8)=decode('89504e470d0a1a0a','hex')
  when 'image/webp' then substring(payload from 1 for 4)=decode('52494646','hex') and substring(payload from 9 for 4)=decode('57454250','hex')
  else false end)
);

-- Existing Hall awards remain intact. A link captures the character at the time
-- of the award, so a future character belonging to the same player cannot inherit it.
create table public.adventurer_award_links(
 award_id uuid not null references public.achievement_awards(id) on delete cascade,
 profile_id uuid not null references public.adventurer_profiles(id),
 primary key(award_id,profile_id)
);
create index adventurer_award_links_profile on public.adventurer_award_links(profile_id);

alter table public.adventurer_profiles enable row level security;
alter table public.adventurer_trackers enable row level security;
alter table public.adventurer_tracker_history enable row level security;
alter table public.adventurer_portraits enable row level security;
alter table public.adventurer_award_links enable row level security;
revoke all on public.adventurer_profiles,public.adventurer_trackers,public.adventurer_tracker_history,public.adventurer_portraits,public.adventurer_award_links from public,anon,authenticated;
grant select,insert,update on public.adventurer_profiles,public.adventurer_trackers,public.adventurer_portraits to authenticated;
grant select on public.adventurer_tracker_history,public.adventurer_award_links to authenticated;
grant insert on public.adventurer_award_links to authenticated;

create policy adventurer_profiles_read on public.adventurer_profiles for select to authenticated using ((select public.is_campaign_member()));
create policy adventurer_profiles_create on public.adventurer_profiles for insert to authenticated with check ((select public.is_dm()));
create policy adventurer_profiles_edit on public.adventurer_profiles for update to authenticated
 using ((select public.is_campaign_member()) and ((select public.is_dm()) or owner_id=(select auth.uid())))
 with check ((select public.is_campaign_member()) and ((select public.is_dm()) or owner_id=(select auth.uid())));

create policy adventurer_trackers_read on public.adventurer_trackers for select to authenticated using (
 (select public.is_campaign_member()) and ((not is_private and not archived) or (select public.is_dm()) or
 exists(select 1 from public.adventurer_profiles p where p.id=profile_id and p.owner_id=(select auth.uid()))));
create policy adventurer_trackers_create on public.adventurer_trackers for insert to authenticated with check (
 (select public.is_campaign_member()) and exists(select 1 from public.adventurer_profiles p where p.id=profile_id and ((select public.is_dm()) or p.owner_id=(select auth.uid()))));
create policy adventurer_trackers_edit on public.adventurer_trackers for update to authenticated using (
 (select public.is_campaign_member()) and exists(select 1 from public.adventurer_profiles p where p.id=profile_id and ((select public.is_dm()) or p.owner_id=(select auth.uid()))))
 with check ((select public.is_campaign_member()) and exists(select 1 from public.adventurer_profiles p where p.id=profile_id and ((select public.is_dm()) or p.owner_id=(select auth.uid()))));

-- History is always owner/DM only, even if the current tracker is shared: old
-- snapshots may contain values once marked private. Direct client writes forbidden.
create policy adventurer_history_read on public.adventurer_tracker_history for select to authenticated using (
 (select public.is_campaign_member()) and ((select public.is_dm()) or exists(select 1 from public.adventurer_profiles p where p.id=profile_id and p.owner_id=(select auth.uid()))));
create policy adventurer_portrait_read on public.adventurer_portraits for select to authenticated using ((select public.is_campaign_member()));
create policy adventurer_portrait_create on public.adventurer_portraits for insert to authenticated with check (
 (select public.is_campaign_member()) and exists(select 1 from public.adventurer_profiles p where p.id=profile_id and ((select public.is_dm()) or p.owner_id=(select auth.uid()))));
create policy adventurer_portrait_edit on public.adventurer_portraits for update to authenticated using (
 (select public.is_campaign_member()) and exists(select 1 from public.adventurer_profiles p where p.id=profile_id and ((select public.is_dm()) or p.owner_id=(select auth.uid()))))
 with check ((select public.is_campaign_member()) and exists(select 1 from public.adventurer_profiles p where p.id=profile_id and ((select public.is_dm()) or p.owner_id=(select auth.uid()))));
create policy adventurer_awards_read on public.adventurer_award_links for select to authenticated using ((select public.is_campaign_member()));
create policy adventurer_awards_create on public.adventurer_award_links for insert to authenticated with check ((select public.is_dm()));

-- Identity, ownership, revision and lifecycle are database-controlled. Owner
-- can edit the profile but cannot change its owner or retirement status.
create function wishspire_adventurer_internal.profile_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.campaign_members where user_id=new.owner_id and role='player') then raise exception 'A character requires a player account' using errcode='23514'; end if;
 if tg_op='INSERT' then
  new.revision:=0; new.created_at:=now(); new.updated_at:=now();
  new.final_floors:=null;new.final_highest:=null;
 else
  if new.id<>old.id then raise exception 'Character identity is immutable' using errcode='42501'; end if;
  if (new.owner_id is distinct from old.owner_id or new.status is distinct from old.status) and auth.uid() is not null and not public.is_dm() then
   raise exception 'Only the DM may change character ownership or lifecycle' using errcode='42501';
  end if;
  new.created_at:=old.created_at;new.revision:=old.revision+1;new.updated_at:=now();
  new.final_floors:=old.final_floors;new.final_highest:=old.final_highest;
 end if;
 if new.status='active' then new.final_floors:=null;new.final_highest:=null;
 elsif tg_op='INSERT' or old.status='active' then
  select count(*) filter(where exploration_status='Explored')::integer,max(floor_number)
    into new.final_floors,new.final_highest from public.atlas_floors where revealed;
 end if;
 return new;
end $$;
create trigger adventurer_profile_guard before insert or update on public.adventurer_profiles for each row execute function wishspire_adventurer_internal.profile_guard();

create function wishspire_adventurer_internal.tracker_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.revision:=0;new.created_at:=now();
 else
  if new.id<>old.id or new.profile_id<>old.profile_id or new.kind<>old.kind then raise exception 'Tracker identity and type are immutable' using errcode='42501';end if;
  new.created_at:=old.created_at;new.revision:=old.revision+1;
 end if;
 new.updated_at:=now();
 return new;
end $$;
create trigger adventurer_tracker_guard before insert or update on public.adventurer_trackers for each row execute function wishspire_adventurer_internal.tracker_guard();

-- Internal append-only audit trigger. It is not an exposed RPC. Its elevation
-- permits history rows to be created only as a consequence of a permitted write.
create function wishspire_adventurer_internal.log_tracker() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null and not (public.is_dm() or exists(select 1 from public.adventurer_profiles where id=new.profile_id and owner_id=auth.uid())) then
  raise exception 'Not authorized to change this tracker' using errcode='42501';
 end if;
 insert into public.adventurer_tracker_history(tracker_id,profile_id,changed_by,revision,snapshot)
 values(new.id,new.profile_id,auth.uid(),new.revision,to_jsonb(new));
 return new;
end $$;
create trigger adventurer_tracker_history after insert or update on public.adventurer_trackers for each row execute function wishspire_adventurer_internal.log_tracker();

create function wishspire_adventurer_internal.portrait_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.profile_id<>old.profile_id then raise exception 'Portrait character is immutable' using errcode='42501'; end if;
  new.revision:=old.revision+1;
 else new.revision:=0;end if;
 new.updated_at:=now();return new;
end $$;
create trigger adventurer_portrait_guard before insert or update on public.adventurer_portraits for each row execute function wishspire_adventurer_internal.portrait_guard();

create function wishspire_adventurer_internal.link_hall_award() returns trigger
language plpgsql set search_path='' as $$
begin
 insert into public.adventurer_award_links(award_id,profile_id)
 select new.id,p.id from public.adventurer_profiles p
 where p.status='active' and (new.is_party or p.owner_id=new.recipient_id)
 on conflict do nothing;
 return new;
end $$;
create trigger adventurer_link_hall_award after insert on public.achievement_awards for each row execute function wishspire_adventurer_internal.link_hall_award();

revoke all on all functions in schema wishspire_adventurer_internal from public,anon,authenticated;

-- Existing characters are identified by actual campaign membership names.
-- No level, stats, attendance, portraits, or unconfirmed events are invented.
insert into public.adventurer_profiles(owner_id,name,ancestry,role_text)
select m.user_id,v.name,v.ancestry,v.role_text
from (values
 ('Kaytara','Kaytara','Kalashtar','Aberrant Mind Sorcerer'),
 ('Riven','Riven Galesong','Half-Elf','Wild Magic Sorcerer'),
 ('Anora','Anora Sunfire','Half Sun Elf','Paladin'),
 ('Sebastian','Sebastian','Wood Elf','Monk'),
 ('Xira','Xira Nimblebrush','Kender','Trickery Cleric')
) v(display_name,name,ancestry,role_text)
join public.campaign_members m on m.display_name=v.display_name and m.role='player';
-- Backfill awards already recorded for these current characters.
insert into public.adventurer_award_links(award_id,profile_id)
select a.id,p.id from public.achievement_awards a cross join public.adventurer_profiles p
where a.is_party or a.recipient_id=p.owner_id on conflict do nothing;
commit;
