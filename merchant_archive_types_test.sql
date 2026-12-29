-- Rollback-only: real DM and player permissions for new record types.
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
declare h uuid; l uuid; i uuid; li uuid;
begin
 insert into public.directory_entries(title,entry_type,dm_only) values('QA hidden inn','inn',true) returning id into h;
 insert into public.directory_entries(title,entry_type,locked) values('QA locked inn','inn',true) returning id into l;
 insert into public.merchant_inventory(merchant_id,name,price) values(h,'QA hidden room','100 gp') returning id into i;
 insert into public.merchant_inventory(merchant_id,name,price) values(l,'QA locked room','5 gp') returning id into li;
 perform set_config('wishspire.qa_hidden_inn',h::text,true);
 perform set_config('wishspire.qa_hidden_room',i::text,true);
 perform set_config('wishspire.qa_locked_inn',l::text,true);
 perform set_config('wishspire.qa_locked_room',li::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare h uuid:=current_setting('wishspire.qa_hidden_inn')::uuid;
 l uuid:=current_setting('wishspire.qa_locked_inn')::uuid;
 inn uuid; poi uuid; other uuid; room uuid; x uuid; n int;
begin
 if public.is_dm() or not public.is_campaign_member() then raise exception 'Player identity failed'; end if;
 insert into public.directory_entries(title,entry_type,party_editable) values('QA inn','inn',true) returning id into inn;
 insert into public.directory_entries(title,entry_type) values('QA point','point_of_interest') returning id into poi;
 insert into public.directory_entries(title,entry_type) values('QA other','other') returning id into other;
 insert into public.merchant_inventory(merchant_id,name,price,category) values(inn,'QA room','2 gp','Services') returning id into room;
 update public.merchant_inventory set price='3 gp' where id=room and revision=0;
 get diagnostics n=row_count; if n<>1 then raise exception 'Inn inventory edit failed'; end if;
 begin
   insert into public.directory_entries(title,entry_type,party_editable) values('QA private edit restriction','inn',false);
   raise exception 'Player made inn noncollaborative';
 exception when insufficient_privilege then null; end;
 begin
   update public.directory_entries set party_editable=false where id=inn;
   raise exception 'Player restricted inn editing';
 exception when insufficient_privilege then null; end;
 foreach x in array array[h,l,poi,other] loop
  begin
    insert into public.merchant_inventory(merchant_id,name) values(x,'QA forbidden');
    raise exception 'Invalid parent accepted';
  exception when insufficient_privilege then null; end;
 end loop;
 if exists(select 1 from public.merchant_inventory where id=current_setting('wishspire.qa_hidden_room')::uuid) then raise exception 'Hidden inn inventory exposed'; end if;
 update public.merchant_inventory set price='forbidden' where id=current_setting('wishspire.qa_locked_room')::uuid;
 get diagnostics n=row_count; if n<>0 then raise exception 'Locked inn inventory editable'; end if;
 if exists(select 1 from public.merchant_inventory_history where item_id=room) then raise exception 'Player can see audit history'; end if;
 perform set_config('wishspire.qa_room',room::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_dm'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_dm'),'role','authenticated')::text,true);
do $$
declare room uuid:=current_setting('wishspire.qa_room')::uuid;
begin
 if not public.is_dm() then raise exception 'DM identity failed'; end if;
 if not exists(select 1 from public.merchant_inventory_history where item_id=room and snapshot->>'price'='2 gp') then raise exception 'Inn history missing'; end if;
 update public.merchant_inventory set archived=true where id=room and revision=1;
 if not exists(select 1 from public.merchant_inventory where id=room and archived) then raise exception 'DM removal failed'; end if;
end $$;
reset role;
rollback;
select 'All expanded Archive type and inn inventory tests passed; QA records rolled back' as result;
