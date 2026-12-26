-- Wishspire Tower Atlas: additive migration. No floor numbers or undiscovered category names are seeded.
begin;
create table public.atlas_floors (
 id uuid primary key default gen_random_uuid(),
 floor_number integer not null unique,
 title text not null check(length(btrim(title)) between 1 and 160),
 exploration_status text not null default 'Discovered' check(exploration_status in ('Discovered','Partially explored','Explored')),
 overview text not null default '',
 revealed boolean not null default false,
 revision bigint not null default 0,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.atlas_private (
 floor_id uuid primary key references public.atlas_floors(id) on delete cascade,
 notes text not null default '',
 revision bigint not null default 0,
 updated_at timestamptz not null default now()
);
create table public.atlas_categories (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 100),
 official boolean not null default false,
 unlocked boolean not null default false,
 local_floor_id uuid references public.atlas_floors(id) on delete cascade,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 revision bigint not null default 0,
 updated_at timestamptz not null default now(),
 check(not official or local_floor_id is null)
);
-- Intentionally no globally unique name constraint: a player's duplicate-name error
-- must not disclose whether an unreleased official category exists.
create table public.atlas_sections (
 id uuid primary key default gen_random_uuid(),
 floor_id uuid not null references public.atlas_floors(id) on delete cascade,
 category_id uuid not null references public.atlas_categories(id) on delete restrict,
 body text not null default '',
 revision bigint not null default 0,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(floor_id,category_id)
);
create table public.atlas_links (
 id uuid primary key default gen_random_uuid(),
 floor_id uuid not null references public.atlas_floors(id) on delete cascade,
 archive_id uuid references public.directory_entries(id) on delete cascade,
 journal_id uuid references public.journal_entries(id) on delete cascade,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 check(num_nonnulls(archive_id,journal_id)=1),
 unique(floor_id,archive_id),unique(floor_id,journal_id)
);
-- History deliberately survives removed sections/floors. Only the DM can read it.
create table public.atlas_history (
 id uuid primary key default gen_random_uuid(),
 floor_id uuid,
 record_id uuid not null,
 record_kind text not null check(record_kind in ('floor','section','private','category')),
 previous_revision bigint not null,
 snapshot jsonb not null,
 change_type text not null check(change_type in ('update','delete')),
 changed_by uuid,
 changed_at timestamptz not null default now()
);
create index atlas_history_floor_idx on public.atlas_history(floor_id,changed_at desc);
create index atlas_sections_category_idx on public.atlas_sections(category_id);
create index atlas_links_floor_idx on public.atlas_links(floor_id);

alter table public.atlas_floors enable row level security;
alter table public.atlas_private enable row level security;
alter table public.atlas_categories enable row level security;
alter table public.atlas_sections enable row level security;
alter table public.atlas_links enable row level security;
alter table public.atlas_history enable row level security;
revoke all on public.atlas_floors,public.atlas_private,public.atlas_categories,public.atlas_sections,public.atlas_links,public.atlas_history from public,anon,authenticated;
grant select on public.atlas_floors,public.atlas_private,public.atlas_categories,public.atlas_sections,public.atlas_links,public.atlas_history to authenticated;

create policy "Visible floors" on public.atlas_floors for select to authenticated
 using(public.is_campaign_member() and (revealed or public.is_dm()));
create policy "DM only preparation" on public.atlas_private for select to authenticated
 using(public.is_dm());
create policy "Visible categories" on public.atlas_categories for select to authenticated
 using(public.is_campaign_member() and (public.is_dm() or (unlocked and
 (local_floor_id is null or exists(select 1 from public.atlas_floors f where f.id=local_floor_id and f.revealed)))));
create policy "Visible floor sections" on public.atlas_sections for select to authenticated
 using(public.is_campaign_member() and exists(select 1 from public.atlas_floors f where f.id=floor_id)
 and exists(select 1 from public.atlas_categories c where c.id=category_id));
create policy "Visible floor links" on public.atlas_links for select to authenticated
 using(public.is_campaign_member() and exists(select 1 from public.atlas_floors f where f.id=floor_id)
 and ((archive_id is not null and exists(select 1 from public.directory_entries d where d.id=archive_id and not d.dm_only))
 or (journal_id is not null and exists(select 1 from public.journal_entries j where j.id=journal_id and not j.dm_only))));
create policy "DM only history" on public.atlas_history for select to authenticated
 using(public.is_dm());

-- All state-changing functions are authoritative, with no direct table write
-- grants for authenticated clients. SECURITY DEFINER functions have fixed search paths.
create function public.atlas_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare v_kind text; v_floor uuid; v_record uuid; v_snapshot jsonb;
begin
 v_snapshot:=to_jsonb(old);
 v_kind:=case tg_table_name when 'atlas_floors' then 'floor' when 'atlas_sections' then 'section' when 'atlas_private' then 'private' else 'category' end;
 v_record:=coalesce((v_snapshot->>'id')::uuid,(v_snapshot->>'floor_id')::uuid);
 v_floor:=case v_kind when 'floor' then v_record when 'category' then (v_snapshot->>'local_floor_id')::uuid else (v_snapshot->>'floor_id')::uuid end;
 insert into public.atlas_history(floor_id,record_id,record_kind,previous_revision,snapshot,change_type,changed_by)
 values(v_floor,v_record,v_kind,old.revision,v_snapshot,lower(tg_op),auth.uid());
 if tg_op='DELETE' then return old; end if;
 new.revision:=old.revision+1; new.updated_at:=now(); return new;
end $$;
create trigger atlas_floor_history before update or delete on public.atlas_floors for each row execute function public.atlas_changed();
create trigger atlas_section_history before update or delete on public.atlas_sections for each row execute function public.atlas_changed();
create trigger atlas_private_history before update or delete on public.atlas_private for each row execute function public.atlas_changed();
create trigger atlas_category_history before update or delete on public.atlas_categories for each row execute function public.atlas_changed();

create function public.atlas_create_floor(p_number integer,p_title text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not coalesce(public.is_dm(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 insert into public.atlas_floors(floor_number,title) values(p_number,btrim(p_title)) returning id into v_id;
 insert into public.atlas_private(floor_id) values(v_id);
 return v_id;
end $$;

create function public.atlas_save_floor(p_id uuid,p_expected bigint,p_title text,p_status text,p_overview text) returns bigint
language plpgsql security definer set search_path='' as $$
declare v_revision bigint;
begin
 if not coalesce(public.is_campaign_member(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 update public.atlas_floors set title=btrim(p_title),exploration_status=p_status,overview=coalesce(p_overview,'')
 where id=p_id and revision=p_expected and (revealed or public.is_dm()) returning revision into v_revision;
 if not found then raise exception 'Record unavailable or revised. Refresh before saving.' using errcode='40001'; end if;
 return v_revision;
end $$;

create function public.atlas_reveal_floor(p_id uuid,p_expected bigint,p_revealed boolean) returns bigint
language plpgsql security definer set search_path='' as $$
declare v_revision bigint;
begin
 if not coalesce(public.is_dm(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 update public.atlas_floors set revealed=p_revealed where id=p_id and revision=p_expected returning revision into v_revision;
 if not found then raise exception 'Record unavailable or revised. Refresh before saving.' using errcode='40001'; end if;
 return v_revision;
end $$;

create function public.atlas_save_private(p_floor uuid,p_expected bigint,p_notes text) returns bigint
language plpgsql security definer set search_path='' as $$
declare v_revision bigint;
begin
 if not coalesce(public.is_dm(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 update public.atlas_private set notes=coalesce(p_notes,'') where floor_id=p_floor and revision=p_expected returning revision into v_revision;
 if not found then raise exception 'Record unavailable or revised. Refresh before saving.' using errcode='40001'; end if;
 return v_revision;
end $$;

create function public.atlas_create_category(p_name text,p_official boolean,p_unlocked boolean,p_local_floor uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_dm boolean:=coalesce(public.is_dm(),false);
begin
 if not coalesce(public.is_campaign_member(),false) or (not v_dm and (p_official or not p_unlocked)) then raise exception 'Not permitted' using errcode='42501'; end if;
 if p_local_floor is not null and not exists(select 1 from public.atlas_floors f where f.id=p_local_floor and (f.revealed or v_dm)) then raise exception 'Not permitted' using errcode='42501'; end if;
 if not v_dm and not exists(select 1 from public.atlas_floors f where f.revealed) then raise exception 'Not permitted' using errcode='42501'; end if;
 if exists(select 1 from public.atlas_categories c where lower(btrim(c.name))=lower(btrim(p_name))
 and c.local_floor_id is not distinct from p_local_floor and (c.unlocked or v_dm)) then raise exception 'Available category already has that name'; end if;
 insert into public.atlas_categories(name,official,unlocked,local_floor_id) values(btrim(p_name),p_official,p_unlocked,p_local_floor) returning id into v_id;
 return v_id;
end $$;

create function public.atlas_manage_category(p_id uuid,p_expected bigint,p_name text,p_unlocked boolean) returns bigint
language plpgsql security definer set search_path='' as $$
declare v_revision bigint;
begin
 if not coalesce(public.is_dm(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 update public.atlas_categories set name=btrim(p_name),unlocked=p_unlocked where id=p_id and revision=p_expected returning revision into v_revision;
 if not found then raise exception 'Record unavailable or revised. Refresh before saving.' using errcode='40001'; end if;
 return v_revision;
end $$;

create function public.atlas_add_section(p_floor uuid,p_category uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not coalesce(public.is_campaign_member(),false)
 or not exists(select 1 from public.atlas_floors f where f.id=p_floor and (f.revealed or public.is_dm()))
 or not exists(select 1 from public.atlas_categories c where c.id=p_category and c.unlocked and (c.local_floor_id is null or c.local_floor_id=p_floor))
 then raise exception 'Floor or category unavailable' using errcode='42501'; end if;
 insert into public.atlas_sections(floor_id,category_id,body) values(p_floor,p_category,coalesce(p_body,'')) returning id into v_id;
 return v_id;
end $$;

create function public.atlas_save_section(p_id uuid,p_expected bigint,p_body text) returns bigint
language plpgsql security definer set search_path='' as $$
declare v_revision bigint;
begin
 if not coalesce(public.is_campaign_member(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 update public.atlas_sections s set body=coalesce(p_body,'') where s.id=p_id and s.revision=p_expected
 and exists(select 1 from public.atlas_floors f where f.id=s.floor_id and (f.revealed or public.is_dm()))
 and exists(select 1 from public.atlas_categories c where c.id=s.category_id and (c.unlocked or public.is_dm())) returning revision into v_revision;
 if not found then raise exception 'Record unavailable or revised. Refresh before saving.' using errcode='40001'; end if;
 return v_revision;
end $$;

create function public.atlas_remove_section(p_id uuid,p_expected bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_campaign_member(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 delete from public.atlas_sections s where s.id=p_id and s.revision=p_expected
 and exists(select 1 from public.atlas_floors f where f.id=s.floor_id and (f.revealed or public.is_dm()))
 and exists(select 1 from public.atlas_categories c where c.id=s.category_id and (c.unlocked or public.is_dm()));
 if not found then raise exception 'Record unavailable or revised. Refresh before removing.' using errcode='40001'; end if;
end $$;

create function public.atlas_add_link(p_floor uuid,p_archive uuid,p_journal uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not coalesce(public.is_campaign_member(),false) or num_nonnulls(p_archive,p_journal)<>1
 or not exists(select 1 from public.atlas_floors f where f.id=p_floor and (f.revealed or public.is_dm()))
 or (p_archive is not null and not exists(select 1 from public.directory_entries d where d.id=p_archive and not d.dm_only))
 or (p_journal is not null and not exists(select 1 from public.journal_entries j where j.id=p_journal and not j.dm_only))
 then raise exception 'Floor or linked record unavailable' using errcode='42501'; end if;
 insert into public.atlas_links(floor_id,archive_id,journal_id) values(p_floor,p_archive,p_journal) returning id into v_id;
 return v_id;
end $$;
create function public.atlas_remove_link(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_campaign_member(),false) then raise exception 'Not permitted' using errcode='42501'; end if;
 delete from public.atlas_links l where l.id=p_id and exists(select 1 from public.atlas_floors f where f.id=l.floor_id and (f.revealed or public.is_dm()))
 and ((l.archive_id is not null and exists(select 1 from public.directory_entries d where d.id=l.archive_id and not d.dm_only))
 or (l.journal_id is not null and exists(select 1 from public.journal_entries j where j.id=l.journal_id and not j.dm_only)));
 if not found then raise exception 'Link unavailable' using errcode='42501'; end if;
end $$;

-- No client is granted the trigger or unrestricted table writes.
revoke all on function public.atlas_changed() from public,anon,authenticated;
revoke all on function public.atlas_create_floor(integer,text),public.atlas_save_floor(uuid,bigint,text,text,text),public.atlas_reveal_floor(uuid,bigint,boolean),public.atlas_save_private(uuid,bigint,text),public.atlas_create_category(text,boolean,boolean,uuid),public.atlas_manage_category(uuid,bigint,text,boolean),public.atlas_add_section(uuid,uuid,text),public.atlas_save_section(uuid,bigint,text),public.atlas_remove_section(uuid,bigint),public.atlas_add_link(uuid,uuid,uuid),public.atlas_remove_link(uuid) from public,anon,authenticated;
grant execute on function public.atlas_create_floor(integer,text),public.atlas_save_floor(uuid,bigint,text,text,text),public.atlas_reveal_floor(uuid,bigint,boolean),public.atlas_save_private(uuid,bigint,text),public.atlas_create_category(text,boolean,boolean,uuid),public.atlas_manage_category(uuid,bigint,text,boolean),public.atlas_add_section(uuid,uuid,text),public.atlas_save_section(uuid,bigint,text),public.atlas_remove_section(uuid,bigint),public.atlas_add_link(uuid,uuid,uuid),public.atlas_remove_link(uuid) to authenticated;
commit;
