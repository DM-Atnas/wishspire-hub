-- Wishspire 0.9.6: private brainstorms, archival, append-only revisions and private promotion.
-- No existing campaign content is deleted or copied into the Idea Inbox.
begin;

create table public.dm_ideas (
 id uuid primary key default gen_random_uuid(),
 title text not null check(char_length(btrim(title)) between 1 and 160),
 category text not null default 'other' check(category in ('npc','team','merchant','inn','point_of_interest','quest','encounter','trap','floor','lore','item','monster','other')),
 status text not null default 'concept' check(status in ('concept','development','ready','introduced','archived')),
 previous_status text check(previous_status in ('concept','development','ready','introduced')),
 location text not null default '' check(char_length(location)<=200),
 tags text[] not null default '{}' check(cardinality(tags)<=20 and char_length(array_to_string(tags,','))<=800),
 summary text not null default '' check(char_length(summary)<=4000),
 details text not null default '' check(char_length(details)<=30000),
 questions text not null default '' check(char_length(questions)<=8000),
 source text not null default 'manual' check(source in ('manual','chat','import')),
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 revision bigint not null default 0 check(revision>=0),
 promoted_kind text check(promoted_kind in ('private','records')),
 promoted_id uuid,
 constraint dm_ideas_promotion_pair check((promoted_kind is null)=(promoted_id is null)),
 constraint dm_ideas_archive_pair check((status='archived')=(previous_status is not null))
);
create unique index dm_ideas_unique_title on public.dm_ideas(lower(btrim(title)),category,lower(btrim(location)));
create index dm_ideas_updated_idx on public.dm_ideas(updated_at desc,id);
create index dm_ideas_status_category_idx on public.dm_ideas(status,category);

create table public.dm_idea_history (
 id uuid primary key default gen_random_uuid(),
 idea_id uuid not null references public.dm_ideas(id) on delete restrict,
 previous_revision bigint not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 changed_by uuid,
 changed_at timestamptz not null default now(),
 unique(idea_id,previous_revision)
);
alter table public.dm_ideas enable row level security;
alter table public.dm_idea_history enable row level security;
revoke all on public.dm_ideas,public.dm_idea_history from public,anon,authenticated;
grant select on public.dm_ideas,public.dm_idea_history to authenticated;
grant insert(title,category,status,location,tags,summary,details,questions,source) on public.dm_ideas to authenticated;
grant update(title,category,status,location,tags,summary,details,questions,promoted_kind,promoted_id) on public.dm_ideas to authenticated;
create policy "DM reads ideas" on public.dm_ideas for select to authenticated using ((select public.is_dm()));
create policy "DM creates ideas" on public.dm_ideas for insert to authenticated with check ((select public.is_dm()) and created_by=(select auth.uid()) and status<>'archived' and promoted_id is null);
create policy "DM updates ideas" on public.dm_ideas for update to authenticated using ((select public.is_dm())) with check ((select public.is_dm()));
create policy "DM reads idea history" on public.dm_idea_history for select to authenticated using ((select public.is_dm()));

-- No browser role can manufacture or delete history. The only write path is a
-- narrowly scoped trigger in a non-exposed schema on an RLS-protected parent.
create schema wishspire_ideas_internal;
revoke all on schema wishspire_ideas_internal from public,anon,authenticated;
create function wishspire_ideas_internal.idea_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.dm_idea_history(idea_id,previous_revision,snapshot,changed_by)
 values(old.id,old.revision,to_jsonb(old),auth.uid());
 new.id:=old.id;
 new.created_at:=old.created_at;
 new.created_by:=old.created_by;
 new.source:=old.source;
 if new.status='archived' and old.status<>'archived' then
   new.previous_status:=old.status;
 elsif old.status='archived' and new.status<>'archived' then
   new.status:=old.previous_status;
   new.previous_status:=null;
 elsif new.status='archived' then
   new.previous_status:=old.previous_status;
 else
   new.previous_status:=null;
 end if;
 new.revision:=old.revision+1;
 new.updated_at:=now();
 return new;
end $$;
revoke all on function wishspire_ideas_internal.idea_revision() from public,anon,authenticated;
create trigger idea_revision before update on public.dm_ideas for each row execute function wishspire_ideas_internal.idea_revision();

-- Promotion makes a separate private copy. The source stays intact and
-- introduced status is not inferred. The row lock prevents duplicate promotion.
create function public.promote_dm_idea(p_id uuid,p_expected bigint) returns uuid
language plpgsql security invoker set search_path='' as $$
declare r public.dm_ideas%rowtype; target_id uuid; target_kind text; target_type text;
begin
 if auth.uid() is null or not public.is_dm() then raise exception 'Only the DM can promote an idea.' using errcode='42501'; end if;
 select * into r from public.dm_ideas where id=p_id for update;
 if not found or r.revision is distinct from p_expected then raise exception 'Idea changed elsewhere. Refresh before promoting.' using errcode='40001'; end if;
 if r.status='archived' then raise exception 'Restore this idea before promoting it.'; end if;
 if r.promoted_id is not null then raise exception 'This idea already has a promoted record.'; end if;
 if r.category in ('npc','team') then
  target_kind:='private';
  insert into public.directory_dm_records(record_type,true_name,whereabouts,canon,tentative_ideas,unresolved_questions)
  values(r.category,r.title,r.location,r.summary,r.details,r.questions) returning id into target_id;
 else
  target_kind:='records';
  target_type:=case when r.category in ('merchant','inn','quest','point_of_interest') then r.category else 'other' end;
  insert into public.directory_entries(entry_type,title,content,dm_only,locked,party_editable)
  values(target_type,r.title,jsonb_build_object('summary',r.summary,'description',r.summary,'location',r.location,'notes',r.details,'unresolved_questions',r.questions,'idea_category',r.category),true,true,false)
  returning id into target_id;
 end if;
 update public.dm_ideas set promoted_kind=target_kind,promoted_id=target_id where id=r.id and revision=r.revision;
 if not found then raise exception 'Idea changed elsewhere.' using errcode='40001'; end if;
 return target_id;
end $$;
revoke all on function public.promote_dm_idea(uuid,bigint) from public,anon,authenticated;
grant execute on function public.promote_dm_idea(uuid,bigint) to authenticated;

-- Extend the existing protected gallery and shared artwork budget, preserving
-- all existing rows. Both checks are replaced atomically with expanded checks.
alter table public.campaign_media
 drop constraint campaign_media_parent_kind_check,
 drop constraint campaign_media_check,
 add constraint campaign_media_parent_kind_check check(parent_kind in ('archive','archive_private','atlas','atlas_private','journal','achievement','record','idea_private')),
 add constraint campaign_media_check check(parent_kind not in ('archive_private','atlas_private','idea_private') or dm_only);
create or replace function public.media_parent_visible(k text,p uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select public.is_campaign_member() and case k
  when 'archive' then exists(select 1 from public.directory_entries where id=p)
  when 'archive_private' then public.is_dm() and exists(select 1 from public.directory_dm_records where id=p)
  when 'atlas' then exists(select 1 from public.atlas_floors where id=p)
  when 'atlas_private' then public.is_dm() and exists(select 1 from public.atlas_floors where id=p)
  when 'journal' then exists(select 1 from public.journal_entries where id=p)
  when 'achievement' then exists(select 1 from public.achievements where id=p)
  when 'record' then exists(select 1 from public.campaign_records where id=p)
  when 'idea_private' then public.is_dm() and exists(select 1 from public.dm_ideas where id=p)
  else false end
$$;
commit;
