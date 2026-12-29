-- Exercises actual authenticated RLS in a rollback-only transaction. No permanent test records.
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
declare s uuid; h uuid; l uuid; n uuid; i uuid; private_i uuid; archived_i uuid;
begin
 if not public.is_dm() then raise exception 'DM identity failed'; end if;
 insert into public.directory_entries(title,entry_type,party_editable,dm_only) values ('QA shared merchant','merchant',true,false) returning id into s;
 insert into public.directory_entries(title,entry_type,party_editable,dm_only) values ('QA private merchant','merchant',false,true) returning id into h;
 insert into public.directory_entries(title,entry_type,party_editable,locked) values ('QA locked merchant','merchant',true,true) returning id into l;
 insert into public.directory_entries(title,entry_type) values ('QA NPC','npc') returning id into n;
 insert into public.merchant_inventory(merchant_id,name,price) values(s,'QA Silk Rope','10 gp') returning id into i;
 insert into public.merchant_inventory(merchant_id,name) values(h,'QA private item') returning id into private_i;
 insert into public.merchant_inventory(merchant_id,name) values(s,'QA removed item') returning id into archived_i;
 update public.merchant_inventory set archived=true where id=archived_i and revision=0;
 perform set_config('wishspire.qa_shop',s::text,true);
 perform set_config('wishspire.qa_hidden',h::text,true);
 perform set_config('wishspire.qa_locked',l::text,true);
 perform set_config('wishspire.qa_npc',n::text,true);
 perform set_config('wishspire.qa_item',i::text,true);
 perform set_config('wishspire.qa_secret_item',private_i::text,true);
 perform set_config('wishspire.qa_archived',archived_i::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shop')::uuid; i uuid:=current_setting('wishspire.qa_item')::uuid; x uuid; n int;
begin
 if public.is_dm() or not public.is_campaign_member() then raise exception 'Player identity failed'; end if;
 if not exists(select 1 from public.merchant_inventory where id=i and price='10 gp') then raise exception 'Player cannot see shared item'; end if;
 if exists(select 1 from public.merchant_inventory where id in (current_setting('wishspire.qa_secret_item')::uuid,current_setting('wishspire.qa_archived')::uuid)) then raise exception 'Private or archived item leaked'; end if;
 if exists(select 1 from public.merchant_inventory_history) then raise exception 'Player can see audit history'; end if;
 insert into public.merchant_inventory(merchant_id,name) values(s,'QA Hemp Rope') returning id into x;
 if not exists(select 1 from public.merchant_inventory where id=x and created_by=auth.uid() and updated_by=auth.uid() and revision=0) then raise exception 'Missing creation audit'; end if;
 update public.merchant_inventory set price='9 gp' where id=i and revision=0;
 get diagnostics n=row_count; if n<>1 then raise exception 'Player permitted update failed'; end if;
 if not exists(select 1 from public.merchant_inventory where id=i and revision=1 and updated_by=auth.uid() and price='9 gp') then raise exception 'Revision or attribution bad'; end if;
 update public.merchant_inventory set price='stale' where id=i and revision=0;
 get diagnostics n=row_count; if n<>0 then raise exception 'Stale update allowed'; end if;
 foreach x in array array[current_setting('wishspire.qa_hidden')::uuid,current_setting('wishspire.qa_locked')::uuid,current_setting('wishspire.qa_npc')::uuid] loop
  begin
    insert into public.merchant_inventory(merchant_id,name) values(x,'QA forbidden');
    raise exception 'Player inserted into restricted/nonmerchant parent';
  exception when insufficient_privilege then null; end;
 end loop;
 begin
   update public.merchant_inventory set archived=true where id=i;
   raise exception 'Player archived item';
 exception when insufficient_privilege then null; end;
 begin
   update public.merchant_inventory set updated_by=current_setting('wishspire.qa_dm')::uuid where id=i;
   raise exception 'Player spoofed metadata';
 exception when insufficient_privilege then null; end;
 begin
   update public.merchant_inventory set merchant_id=current_setting('wishspire.qa_hidden')::uuid where id=i;
   raise exception 'Player moved item into hidden merchant';
 exception when insufficient_privilege then null; end;
 if has_table_privilege(current_user,'public.merchant_inventory','DELETE') or has_table_privilege(current_user,'public.merchant_inventory_history','INSERT') then raise exception 'Excess grants'; end if;
 if exists(select 1 from public.merchant_inventory_history) then raise exception 'Audit leaked after player edit'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_dm'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_dm'),'role','authenticated')::text,true);
do $$
declare i uuid:=current_setting('wishspire.qa_item')::uuid; a uuid:=current_setting('wishspire.qa_archived')::uuid; old_price text; n int;
begin
 select snapshot->>'price' into old_price from public.merchant_inventory_history where item_id=i and previous_revision=0 and changed_by=current_setting('wishspire.qa_player')::uuid;
 if old_price is distinct from '10 gp' then raise exception 'DM cannot read authentic previous snapshot'; end if;
 update public.merchant_inventory set price=old_price where id=i and revision=1;
 get diagnostics n=row_count; if n<>1 then raise exception 'DM version restore failed'; end if;
 update public.merchant_inventory set archived=false where id=a and revision=1;
 get diagnostics n=row_count; if n<>1 then raise exception 'DM unarchive failed'; end if;
 if not exists(select 1 from public.merchant_inventory_history where item_id=a and change_type='restore') then raise exception 'Restore not audited'; end if;
 if not exists(select 1 from public.merchant_inventory_history where item_id=a and change_type='archive') then raise exception 'Archive not audited'; end if;
 if not exists(select 1 from public.merchant_inventory where id=current_setting('wishspire.qa_secret_item')::uuid) then raise exception 'DM private inventory inaccessible'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','public.merchant_inventory','SELECT') or has_table_privilege('anon','public.merchant_inventory_history','SELECT') then raise exception 'Anonymous access granted'; end if;
end $$;
rollback;
select 'All merchant security, revision and restoration tests passed; QA rows rolled back' as result;
