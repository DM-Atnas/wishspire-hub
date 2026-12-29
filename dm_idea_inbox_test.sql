-- Rollback-only QA. No campaign data is modified permanently.
begin;
do $$
declare d uuid; p uuid;
begin
 select user_id into d from public.campaign_members where role='dm' order by user_id limit 1;
 select user_id into p from public.campaign_members where role='player' order by (display_name='Test Immortal') desc,user_id limit 1;
 if d is null or p is null then raise exception 'DM and player required'; end if;
 perform set_config('wishspire.qa_dm',d::text,true);
 perform set_config('wishspire.qa_player',p::text,true);
 perform set_config('request.jwt.claim.sub',d::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',d,'role','authenticated')::text,true);
end $$;
set local role authenticated;
do $$
declare i uuid; j uuid; media uuid; promoted uuid; promoted_shop uuid;
begin
 insert into public.dm_ideas(title,category,status,summary,details,questions,location,tags)
 values('QA private brainstorm '||gen_random_uuid(),'npc','development','QA summary','QA notes','QA question','QA town',array['test']) returning id into i;
 insert into public.dm_ideas(title,category,source) values('QA private shop '||gen_random_uuid(),'merchant','chat') returning id into j;
 perform set_config('wishspire.qa_idea',i::text,true);
 perform set_config('wishspire.qa_shop_idea',j::text,true);
 update public.dm_ideas set details='QA revised notes' where id=i and revision=0;
 if not exists(select 1 from public.dm_ideas where id=i and revision=1 and details='QA revised notes') then raise exception 'Revision failed'; end if;
 if not exists(select 1 from public.dm_idea_history where idea_id=i and previous_revision=0 and snapshot->>'details'='QA notes') then raise exception 'History failed'; end if;
 update public.dm_ideas set summary='QA stale write' where id=i and revision=0;
 if found then raise exception 'Stale revision accepted'; end if;
 update public.dm_ideas set status='archived' where id=i and revision=1;
 if not exists(select 1 from public.dm_ideas where id=i and status='archived' and previous_status='development') then raise exception 'Archive failed'; end if;
 update public.dm_ideas set status='concept' where id=i and revision=2;
 if not exists(select 1 from public.dm_ideas where id=i and status='development' and previous_status is null) then raise exception 'Restore did not keep prior status'; end if;
 insert into public.campaign_media(parent_kind,parent_id,caption,mime_type,payload,dm_only)
 values('idea_private',i,'QA artwork','image/png',decode('89504e470d0a1a0a00000000','hex'),true) returning id into media;
 perform set_config('wishspire.qa_media',media::text,true);
 begin
  update public.campaign_media set dm_only=false where id=media;
  raise exception 'Private image unexpectedly made public';
 exception when check_violation then null; end;
 promoted:=public.promote_dm_idea(i,3);
 promoted_shop:=public.promote_dm_idea(j,0);
 perform set_config('wishspire.qa_promoted',promoted::text,true);
 perform set_config('wishspire.qa_promoted_shop',promoted_shop::text,true);
 if not exists(select 1 from public.directory_dm_records where id=promoted and canon='QA summary' and tentative_ideas='QA revised notes' and unresolved_questions='QA question') then raise exception 'Private NPC promotion failed'; end if;
 if not exists(select 1 from public.directory_entries where id=promoted_shop and entry_type='merchant' and dm_only and locked and not party_editable) then raise exception 'Private business promotion failed'; end if;
 if not exists(select 1 from public.dm_ideas where id=i and promoted_id=promoted and status='development' and revision=4) then raise exception 'Idea not preserved on promotion'; end if;
 begin
  perform public.promote_dm_idea(i,3);
  raise exception 'Stale promotion succeeded';
 exception when serialization_failure then null; end;
 begin
  perform public.promote_dm_idea(i,4);
  raise exception 'Repeated promotion succeeded';
 exception when raise_exception then
  if sqlerrm<>'This idea already has a promoted record.' then raise; end if;
 end;
 begin
  insert into public.dm_ideas(title,category,location) select title,category,location from public.dm_ideas where id=i;
  raise exception 'Duplicate allowed';
 exception when unique_violation then null; end;
 if has_table_privilege('authenticated','public.dm_ideas','DELETE') or has_table_privilege('authenticated','public.dm_idea_history','INSERT') or has_table_privilege('authenticated','public.dm_idea_history','UPDATE') or has_table_privilege('authenticated','public.dm_idea_history','DELETE') then raise exception 'Unexpected delete/history write grant'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare i uuid:=current_setting('wishspire.qa_idea')::uuid; j uuid:=current_setting('wishspire.qa_shop_idea')::uuid;
begin
 if public.is_dm() then raise exception 'Player became DM'; end if;
 if exists(select 1 from public.dm_ideas where id in(i,j)) or exists(select 1 from public.dm_idea_history where idea_id in(i,j)) then raise exception 'Idea leaked to player'; end if;
 if exists(select 1 from public.campaign_media where id=current_setting('wishspire.qa_media')::uuid) then raise exception 'Artwork leaked to player'; end if;
 if public.media_parent_visible('idea_private',i) or public.media_parent_editable('idea_private',i) then raise exception 'Media parent permission leaked'; end if;
 if exists(select 1 from public.directory_dm_records where id=current_setting('wishspire.qa_promoted')::uuid) or exists(select 1 from public.directory_entries where id=current_setting('wishspire.qa_promoted_shop')::uuid) then raise exception 'Promoted record leaked'; end if;
 begin insert into public.dm_ideas(title) values('QA player rejected'); raise exception 'Player insert succeeded'; exception when insufficient_privilege then null; end;
 update public.dm_ideas set title='QA forbidden change' where id=i;
 if found then raise exception 'Player update succeeded'; end if;
 begin perform public.promote_dm_idea(i,4); raise exception 'Player promotion succeeded'; exception when insufficient_privilege then null; end;
 begin
  insert into public.campaign_media(parent_kind,parent_id,caption,mime_type,payload,dm_only) values('idea_private',i,'QA forbidden artwork','image/png',decode('89504e470d0a1a0a00000000','hex'),true);
  raise exception 'Player artwork succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','public.dm_ideas','SELECT') or has_table_privilege('anon','public.dm_idea_history','SELECT') or has_function_privilege('anon','public.promote_dm_idea(uuid,bigint)','EXECUTE') then raise exception 'Anonymous access granted'; end if;
end $$;
rollback;
select 'All Idea Inbox privacy, revision, archive, promotion and artwork tests passed; QA rows rolled back' as result;
