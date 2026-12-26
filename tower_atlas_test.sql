-- Run after tower_atlas.sql. All temporary records are rolled back.
begin;
do $$
declare d uuid; p uuid;
begin
 select user_id into d from public.campaign_members where role='dm' order by user_id limit 1;
 select user_id into p from public.campaign_members where role='player' order by (display_name='Test Immortal') desc,user_id limit 1;
 if d is null or p is null then raise exception 'A DM and player are required'; end if;
 perform set_config('wishspire.atlas_dm',d::text,true);
 perform set_config('wishspire.atlas_player',p::text,true);
 perform set_config('request.jwt.claim.sub',d::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',d,'role','authenticated')::text,true);
end $$;
set local role authenticated;
do $$
declare f uuid; h uuid; c uuid; k uuid; x uuid; q uuid; a uuid; j uuid; n integer;
begin
 if not public.is_dm() then raise exception 'DM identity failed'; end if;
 select coalesce(min(floor_number),0)-1 into n from public.atlas_floors;
 f:=public.atlas_create_floor(n,'QA revealed floor'); h:=public.atlas_create_floor(n-1,'QA future floor');
 perform public.atlas_reveal_floor(f,0,true);
 perform public.atlas_save_private(f,0,'QA private preparation');
 c:=public.atlas_create_category('QA public '||gen_random_uuid(),true,true,null);
 k:=public.atlas_create_category('QA locked '||gen_random_uuid(),true,false,null);
 x:=public.atlas_add_section(f,c,'QA public discovery');
 q:=public.atlas_add_section(h,c,'QA future discovery');
 insert into public.directory_entries(title,entry_type,party_editable,dm_only)
 values('QA shared atlas target','npc',true,false) returning id into a;
 insert into public.directory_entries(title,entry_type,party_editable,dm_only)
 values('QA secret atlas target','npc',false,true) returning id into j;
 perform public.atlas_add_link(f,a,null);
 perform public.atlas_add_link(h,a,null);
 begin
  perform public.atlas_add_link(f,j,null);
  raise exception 'Secret target accepted as shared link';
 exception when insufficient_privilege then null; end;
 perform set_config('wishspire.atlas_f',f::text,true);
 perform set_config('wishspire.atlas_h',h::text,true);
 perform set_config('wishspire.atlas_c',c::text,true);
 perform set_config('wishspire.atlas_k',k::text,true);
 perform set_config('wishspire.atlas_x',x::text,true);
 perform set_config('wishspire.atlas_q',q::text,true);
 perform set_config('wishspire.atlas_a',a::text,true);
 perform set_config('wishspire.atlas_j',j::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.atlas_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.atlas_player'),'role','authenticated')::text,true);
do $$
declare f uuid:=current_setting('wishspire.atlas_f')::uuid; h uuid:=current_setting('wishspire.atlas_h')::uuid;
 c uuid:=current_setting('wishspire.atlas_c')::uuid; k uuid:=current_setting('wishspire.atlas_k')::uuid;
 x uuid:=current_setting('wishspire.atlas_x')::uuid; q uuid:=current_setting('wishspire.atlas_q')::uuid;
 j uuid:=current_setting('wishspire.atlas_j')::uuid; l uuid; reusable uuid; s uuid; v bigint;
begin
 if public.is_dm() or not public.is_campaign_member() then raise exception 'Player identity failed'; end if;
 if not exists(select 1 from public.atlas_floors where id=f) or exists(select 1 from public.atlas_floors where id=h) then raise exception 'Floor visibility failed'; end if;
 if not exists(select 1 from public.atlas_categories where id=c) or exists(select 1 from public.atlas_categories where id=k) then raise exception 'Category visibility failed'; end if;
 if not exists(select 1 from public.atlas_sections where id=x) or exists(select 1 from public.atlas_sections where id=q) then raise exception 'Section visibility failed'; end if;
 if not exists(select 1 from public.atlas_links where floor_id=f) or exists(select 1 from public.atlas_links where floor_id=h) then raise exception 'Link visibility failed'; end if;
 if exists(select 1 from public.atlas_private) or exists(select 1 from public.atlas_history) then raise exception 'DM data exposed'; end if;
 begin perform public.atlas_create_floor(0,'No'); raise exception 'Player created floor'; exception when insufficient_privilege then null; end;
 begin perform public.atlas_reveal_floor(h,0,true); raise exception 'Player revealed floor'; exception when insufficient_privilege then null; end;
 begin perform public.atlas_save_private(f,1,'No'); raise exception 'Player changed private notes'; exception when insufficient_privilege then null; end;
 begin perform public.atlas_manage_category(k,0,'No',true); raise exception 'Player unlocked category'; exception when insufficient_privilege then null; end;
 begin perform public.atlas_create_category('No',true,true,null); raise exception 'Player created official category'; exception when insufficient_privilege then null; end;
 begin perform public.atlas_add_section(f,k,'No'); raise exception 'Player used locked category'; exception when insufficient_privilege then null; end;
 begin perform public.atlas_save_floor(h,0,'No','Discovered','No'); raise exception 'Player edited hidden floor'; exception when serialization_failure then null; end;
 begin perform public.atlas_save_section(q,0,'No'); raise exception 'Player edited hidden section'; exception when serialization_failure then null; end;
 begin perform public.atlas_add_link(f,j,null); raise exception 'Player linked secret record'; exception when insufficient_privilege then null; end;
 begin update public.atlas_floors set revealed=true where id=h; raise exception 'Direct write allowed'; exception when insufficient_privilege then null; end;
 v:=public.atlas_save_floor(f,1,'QA updated floor','Partially explored','QA overview');
 if v<>2 then raise exception 'Floor revision failed'; end if;
 v:=public.atlas_save_section(x,0,'QA updated discovery');
 if v<>1 then raise exception 'Section revision failed'; end if;
 begin perform public.atlas_save_section(x,0,'Stale overwrite'); raise exception 'Stale edit succeeded'; exception when serialization_failure then null; end;
 if (select body from public.atlas_sections where id=x)<>'QA updated discovery' then raise exception 'Saved content lost'; end if;
 l:=public.atlas_create_category('QA local '||gen_random_uuid(),false,true,f);
 reusable:=public.atlas_create_category('QA reusable '||gen_random_uuid(),false,true,null);
 s:=public.atlas_add_section(f,l,'QA local section'); perform public.atlas_add_section(f,reusable,'QA reusable section');
 perform public.atlas_remove_section(s,0);
 if exists(select 1 from public.atlas_sections where id=s) then raise exception 'Section removal failed'; end if;
 perform set_config('wishspire.atlas_deleted',s::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.atlas_dm'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.atlas_dm'),'role','authenticated')::text,true);
do $$
declare f uuid:=current_setting('wishspire.atlas_f')::uuid; h uuid:=current_setting('wishspire.atlas_h')::uuid;
 k uuid:=current_setting('wishspire.atlas_k')::uuid; x uuid:=current_setting('wishspire.atlas_x')::uuid; name text;
begin
 if not exists(select 1 from public.atlas_private where floor_id=f and notes='QA private preparation') then raise exception 'DM notes lost'; end if;
 if not exists(select 1 from public.atlas_history where record_id=x and snapshot->>'body'='QA public discovery') then raise exception 'Section history missing'; end if;
 if not exists(select 1 from public.atlas_history where record_id=current_setting('wishspire.atlas_deleted')::uuid and change_type='delete') then raise exception 'Deleted section history missing'; end if;
 select c.name into name from public.atlas_categories c where c.id=k;
 perform public.atlas_manage_category(k,0,name,true);
 perform public.atlas_reveal_floor(h,0,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.atlas_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.atlas_player'),'role','authenticated')::text,true);
do $$
begin
 if not exists(select 1 from public.atlas_floors where id=current_setting('wishspire.atlas_h')::uuid) or
 not exists(select 1 from public.atlas_categories where id=current_setting('wishspire.atlas_k')::uuid) then raise exception 'Release failed'; end if;
 if exists(select 1 from public.atlas_private) or exists(select 1 from public.atlas_history) then raise exception 'DM information exposed after release'; end if;
end $$;
reset role;
rollback;
select 'All Atlas security and revision tests passed; QA rows rolled back' as result;
