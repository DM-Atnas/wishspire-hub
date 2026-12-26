-- Transaction-only QA. No real campaign media or parent records are changed.
begin;
do $$
declare d uuid; p uuid;
begin
 select user_id into d from public.campaign_members where role='dm' limit 1;
 select user_id into p from public.campaign_members where role='player' order by (display_name='Test Immortal') desc,user_id limit 1;
 if d is null or p is null then raise exception 'DM and player required'; end if;
 perform set_config('wishspire.qa_dm',d::text,true);
 perform set_config('wishspire.qa_player',p::text,true);
 perform set_config('wishspire.qa_budget',(select used_bytes::text from public.campaign_media_budget where id),true);
 perform set_config('request.jwt.claim.sub',d::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',d,'role','authenticated')::text,true);
end $$;
set local role authenticated;
do $$
declare ar uuid; pr uuid; j uuid; jh uuid; f uuid; h uuid; ach uuid; rec uuid; a uuid; b uuid; n integer;
 png bytea:=decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH9sAAAAASUVORK5CYII=','base64');
begin
 if not public.is_dm() then raise exception 'DM identity failed'; end if;
 insert into public.directory_entries(title,entry_type,party_editable) values('QA artwork merchant','npc',true) returning id into ar;
 insert into public.directory_dm_records(true_name,record_type) values('QA behind the counter','npc') returning id into pr;
 insert into public.journal_entries(title,entry_type,party_editable) values('QA journal','field_note',true) returning id into j;
 insert into public.journal_entries(title,entry_type,dm_only) values('QA journal private','field_note',true) returning id into jh;
 select coalesce(min(floor_number),0)-1 into n from public.atlas_floors;
 f:=public.atlas_create_floor(n,'QA revealed floor'); h:=public.atlas_create_floor(n-1,'QA hidden floor'); perform public.atlas_reveal_floor(f,0,true);
 insert into public.achievements(title) values('QA unearned artwork') returning id into ach;
 insert into public.campaign_records(title) values('QA record artwork') returning id into rec;
 insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,caption,dm_only) values
 ('archive',ar,'image/png',png,'QA visible',false) returning id into a;
 insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,caption,dm_only) values
 ('archive',ar,'image/png',png,'QA secret',true) returning id into b;
 insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,caption,dm_only) values
 ('archive_private',pr,'image/png',png,'QA private archive',true),
 ('journal',j,'image/png',png,'QA journal',false),
 ('journal',jh,'image/png',png,'QA private journal parent',false),
 ('atlas',f,'image/png',png,'QA revealed',false),
 ('atlas',h,'image/png',png,'QA future floor',false),
 ('atlas_private',f,'image/png',png,'QA private prep',true),
 ('achievement',ach,'image/png',png,'QA achievement',false),
 ('record',rec,'image/png',png,'QA record',false);
 update public.campaign_media set archived=true where id=a and revision=0;
 if not exists(select 1 from public.campaign_media where id=a and archived and revision=1 and payload=png) then raise exception 'Archive failed'; end if;
 update public.campaign_media set archived=false where id=a and revision=1;
 if not exists(select 1 from public.campaign_media where id=a and not archived and revision=2 and payload=png) then raise exception 'Restore failed'; end if;
 update public.campaign_media set caption='stale change' where id=a and revision=0;
 get diagnostics n=row_count; if n<>0 then raise exception 'Stale revision was accepted'; end if;
 begin
  insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,dm_only) values('archive_private',pr,'image/png',png,false);
  raise exception 'Private parent allowed shared image';
 exception when check_violation then null; end;
 begin
  insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,dm_only) values('archive',ar,'image/png',convert_to('<svg>invalid</svg>','UTF8'),false);
  raise exception 'Invalid raster accepted';
 exception when check_violation then null; end;
 -- Main picture selection and concurrency controls.
 if public.media_set_main('archive',ar,a,2,true)<>3 then raise exception 'Initial main selection failed'; end if;
 if not exists(select 1 from public.campaign_media where id=a and is_main and revision=3) then raise exception 'Main picture not persisted'; end if;
 begin
  perform public.media_set_main('archive',ar,a,2,false);
  raise exception 'Stale main selection accepted';
 exception when serialization_failure then null; end;
 begin
  perform public.media_set_main('journal',j,a,3,true);
  raise exception 'Cross-parent selection accepted';
 exception when serialization_failure then null; end;
 if public.media_set_main('archive',ar,b,0,true)<>1 then raise exception 'Changing main failed'; end if;
 if not exists(select 1 from public.campaign_media where id=a and not is_main and revision=4) then raise exception 'Previous main not released'; end if;
 begin
  update public.campaign_media set is_main=true where id=a;
  raise exception 'Second simultaneous main accepted';
 exception when unique_violation then null; end;
 update public.campaign_media set archived=true where id=b and revision=1;
 if not exists(select 1 from public.campaign_media where id=b and archived and not is_main and revision=2 and payload=png) then raise exception 'Archive did not release main'; end if;
 begin
  perform public.media_set_main('archive',ar,b,2,true);
  raise exception 'Archived artwork selected';
 exception when raise_exception then
  if sqlerrm not like 'Restore archived artwork%' then raise; end if;
 end;
 update public.campaign_media set archived=false where id=b and revision=2;
 if not exists(select 1 from public.campaign_media where id=b and not archived and not is_main and revision=3) then raise exception 'Restoring stole main'; end if;
 if public.media_set_main('archive',ar,a,4,true)<>5 then raise exception 'Reselect failed'; end if;
 if public.media_set_main('archive',ar,a,5,false)<>6 then raise exception 'Clear main failed'; end if;
 if public.media_set_main('archive',ar,b,3,true)<>4 then raise exception 'Private main selection failed'; end if;
  if has_table_privilege('authenticated','public.campaign_media','DELETE') or has_column_privilege('authenticated','public.campaign_media','payload','UPDATE') then raise exception 'Destructive privilege granted'; end if;
 perform set_config('wishspire.qa_parents',array[ar,pr,j,jh,f,h,ach,rec]::text,true);
 perform set_config('wishspire.qa_visible',a::text,true);
 perform set_config('wishspire.qa_secret',b::text,true);
 perform set_config('wishspire.qa_bytes',octet_length(png)::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare ids uuid[]:=current_setting('wishspire.qa_parents')::uuid[];
 a uuid:=current_setting('wishspire.qa_visible')::uuid; b uuid:=current_setting('wishspire.qa_secret')::uuid; n integer;
 png bytea:=decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH9sAAAAASUVORK5CYII=','base64');
begin
 if public.is_dm() or not public.is_campaign_member() then raise exception 'Player identity failed'; end if;
 if not exists(select 1 from public.campaign_media where id=a and payload=png) then raise exception 'Shared artwork unavailable'; end if;
 if exists(select 1 from public.campaign_media where id=b) then raise exception 'Private artwork exposed'; end if;
 select count(*) into n from public.campaign_media where parent_id=any(ids);
 if n<>3 then raise exception 'Expected only Archive, Journal, revealed Atlas artwork; got %',n; end if;
 if exists(select 1 from public.campaign_media where parent_id=ids[1] and is_main) then raise exception 'Secret main designation leaked'; end if;
 begin
  perform public.media_set_main('archive',ids[1],a,6,true);
  raise exception 'Player selected main picture';
 exception when insufficient_privilege then null; end;
 update public.campaign_media set is_main=true where id=a;
 get diagnostics n=row_count; if n<>0 then raise exception 'Player directly selected main'; end if;
 begin
  insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,dm_only,is_main) values('archive',ids[1],'image/png',png,false,true);
  raise exception 'Player uploaded designated main picture';
 exception when insufficient_privilege then null; end;
  update public.campaign_media set dm_only=false where id=b; get diagnostics n=row_count; if n<>0 then raise exception 'Player revealed secret'; end if;
 update public.campaign_media set archived=true where id=a; get diagnostics n=row_count; if n<>0 then raise exception 'Player archived media'; end if;
 insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,caption,dm_only) values('archive',ids[1],'image/png',png,'QA player upload',false);
 begin
  insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,dm_only) values('archive',ids[1],'image/png',png,true);
  raise exception 'Player uploaded DM-only artwork';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,dm_only) values('atlas',ids[6],'image/png',png,false);
  raise exception 'Player uploaded to hidden floor';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.campaign_media(parent_kind,parent_id,mime_type,payload,dm_only) values('achievement',ids[7],'image/png',png,false);
  raise exception 'Player uploaded award artwork';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from public.campaign_media where id=current_setting('wishspire.qa_secret')::uuid and is_main and revision=4) then raise exception 'Player upload changed selected main'; end if;
 if (select used_bytes from public.campaign_media_budget where id)<>current_setting('wishspire.qa_budget')::bigint+11*current_setting('wishspire.qa_bytes')::bigint then raise exception 'Artwork budget accounting failed'; end if;
end $$;
rollback;
select 'All artwork main-picture, privacy, revision and quota tests passed; QA rows rolled back' as result;
