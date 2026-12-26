-- Run after tower_atlas_renumber.sql. QA records and changes are rolled back.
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
declare f uuid; h uuid; c uuid; s uuid; a uuid; l uuid; v bigint; numbers integer[];
begin
 if not public.is_dm() then raise exception 'DM identity failed'; end if;
 select array_agg(n order by n) into numbers
 from (select i as n from generate_series(-10000,10000) i
 where not exists(select 1 from public.atlas_floors where floor_number=i) order by i limit 3) free;
 if coalesce(cardinality(numbers),0)<>3 then raise exception 'No spare QA floor numbers'; end if;
 f:=public.atlas_create_floor(numbers[1],'QA floor number correction');
 h:=public.atlas_create_floor(numbers[2],'QA hidden collision');
 perform public.atlas_save_floor(f,0,'QA floor number correction','Explored','QA overview');
 perform public.atlas_save_private(f,0,'QA private preparation');
 c:=public.atlas_create_category('QA local '||gen_random_uuid(),false,true,f);
 s:=public.atlas_add_section(f,c,'QA discovery');
 insert into public.directory_entries(title,entry_type,party_editable,dm_only)
 values('QA renumber linked record','npc',true,false) returning id into a;
 l:=public.atlas_add_link(f,a,null);
 v:=public.atlas_renumber_floor(f,1,numbers[3]);
 if v<>2 then raise exception 'Revision did not increment'; end if;
 begin
  perform public.atlas_renumber_floor(f,2,numbers[2]);
  raise exception 'Duplicate floor number accepted';
 exception when unique_violation then null; end;
 begin
  perform public.atlas_renumber_floor(f,1,numbers[1]);
  raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 if not exists(select 1 from public.atlas_floors where id=f and floor_number=numbers[3] and revision=2 and title='QA floor number correction' and exploration_status='Explored' and overview='QA overview' and not revealed)
 then raise exception 'Floor state lost or changed unexpectedly'; end if;
 if not exists(select 1 from public.atlas_history where record_id=f and previous_revision=1 and (snapshot->>'floor_number')::integer=numbers[1])
 then raise exception 'Former floor number not in history'; end if;
 if not exists(select 1 from public.atlas_private where floor_id=f and notes='QA private preparation')
 or not exists(select 1 from public.atlas_sections where id=s and floor_id=f and body='QA discovery')
 or not exists(select 1 from public.atlas_categories where id=c and local_floor_id=f)
 or not exists(select 1 from public.atlas_links where id=l and floor_id=f and archive_id=a)
 then raise exception 'Related records lost'; end if;
 perform public.atlas_reveal_floor(f,2,true);
 perform set_config('wishspire.atlas_renumber_floor',f::text,true);
 perform set_config('wishspire.atlas_renumber_hidden',h::text,true);
 perform set_config('wishspire.atlas_renumber_number',numbers[3]::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.atlas_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.atlas_player'),'role','authenticated')::text,true);
do $$
declare f uuid:=current_setting('wishspire.atlas_renumber_floor')::uuid;
 h uuid:=current_setting('wishspire.atlas_renumber_hidden')::uuid;
 n integer:=current_setting('wishspire.atlas_renumber_number')::integer;
begin
 if public.is_dm() or not public.is_campaign_member() then raise exception 'Player identity failed'; end if;
 if not exists(select 1 from public.atlas_floors where id=f and floor_number=n) or exists(select 1 from public.atlas_floors where id=h)
 then raise exception 'Visibility changed unexpectedly'; end if;
 begin
  perform public.atlas_renumber_floor(f,3,n-1);
  raise exception 'Player renumbered visible floor';
 exception when insufficient_privilege then null; end;
 begin
  perform public.atlas_renumber_floor(h,0,n);
  raise exception 'Player renumbered hidden floor';
 exception when insufficient_privilege then null; end;
 begin
  update public.atlas_floors set floor_number=n-1 where id=f;
  raise exception 'Player renumbered via direct table write';
 exception when insufficient_privilege then null; end;
 if exists(select 1 from public.atlas_private) or exists(select 1 from public.atlas_history)
 then raise exception 'DM information exposed'; end if;
end $$;
reset role;
rollback;
select 'Atlas floor-number tests passed; QA rows rolled back' as result;
