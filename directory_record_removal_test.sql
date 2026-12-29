-- Rollback-only: verify an archived shop and dependent records are hidden,
-- and restoring public or private records retains the original visibility.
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
declare s uuid; h uuid; i uuid; c uuid; folder uuid; related uuid; l uuid;
begin
 insert into public.directory_entries(title,entry_type) values('QA removable shop','merchant') returning id into s;
 insert into public.directory_entries(title,entry_type,dm_only) values('QA private shop','merchant',true) returning id into h;
 insert into public.directory_entries(title,entry_type) values('QA linked record','npc') returning id into related;
 insert into public.directory_folders(name) values('QA folder '||gen_random_uuid()) returning id into folder;
 insert into public.directory_folder_entries(folder_id,entry_id) values(folder,s);
 insert into public.directory_links(source_id,target_id) values(related,s) returning id into l;
 insert into public.merchant_inventory(merchant_id,name) values(s,'QA retained item') returning id into i;
 insert into public.directory_contributions(entry_id,contribution_type,body) values(s,'comment','QA retained note') returning id into c;
 perform set_config('wishspire.qa_shop',s::text,true);
 perform set_config('wishspire.qa_private',h::text,true);
 perform set_config('wishspire.qa_item',i::text,true);
 perform set_config('wishspire.qa_comment',c::text,true);
 perform set_config('wishspire.qa_folder',folder::text,true);
 perform set_config('wishspire.qa_link',l::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shop')::uuid;
begin
 if not exists(select 1 from public.directory_entries where id=s) then raise exception 'Shared record invisible'; end if;
 begin
   update public.directory_entries set archived=true where id=s;
   raise exception 'Player could remove record';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.directory_entries(title,entry_type,archived,dm_only,archive_was_private)
    values('QA bad record','merchant',true,true,false);
   raise exception 'Player could create archived record';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_dm'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_dm'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shop')::uuid; h uuid:=current_setting('wishspire.qa_private')::uuid;
begin
 update public.directory_entries set archived=true where id=s and revision=0;
 update public.directory_entries set archived=true where id=h and revision=0;
 if not exists(select 1 from public.directory_entries where id=s and archived and dm_only and archive_was_private=false and revision=1) then raise exception 'DM remove failed'; end if;
 if not exists(select 1 from public.directory_history where entry_id=s and previous_revision=0) then raise exception 'Removal absent from history'; end if;
 if not exists(select 1 from public.merchant_inventory where id=current_setting('wishspire.qa_item')::uuid) then raise exception 'Removed shop lost its inventory'; end if;
 if not exists(select 1 from public.directory_contributions where id=current_setting('wishspire.qa_comment')::uuid) then raise exception 'Removed shop lost comments'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shop')::uuid; n integer;
begin
 if exists(select 1 from public.directory_entries where id=s) or
    exists(select 1 from public.merchant_inventory where id=current_setting('wishspire.qa_item')::uuid) or
    exists(select 1 from public.directory_contributions where id=current_setting('wishspire.qa_comment')::uuid) or
    exists(select 1 from public.directory_folder_entries where folder_id=current_setting('wishspire.qa_folder')::uuid and entry_id=s) or
    exists(select 1 from public.directory_links where id=current_setting('wishspire.qa_link')::uuid) then
    raise exception 'Removed entry or dependent record visible to player';
 end if;
 update public.directory_entries set archived=false where id=s;
 get diagnostics n=row_count; if n<>0 then raise exception 'Player restored record'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_dm'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_dm'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shop')::uuid; h uuid:=current_setting('wishspire.qa_private')::uuid;
begin
 update public.directory_entries set archived=false where id=s and revision=1;
 update public.directory_entries set archived=false where id=h and revision=1;
 if not exists(select 1 from public.directory_entries where id=s and not archived and not dm_only and archive_was_private is null and revision=2) then raise exception 'Shared restore failed'; end if;
 if not exists(select 1 from public.directory_entries where id=h and not archived and dm_only and archive_was_private is null and revision=2) then raise exception 'Private restore leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shop')::uuid;
begin
 if not exists(select 1 from public.directory_entries where id=s) or
    not exists(select 1 from public.merchant_inventory where id=current_setting('wishspire.qa_item')::uuid) or
    not exists(select 1 from public.directory_contributions where id=current_setting('wishspire.qa_comment')::uuid) or
    not exists(select 1 from public.directory_folder_entries where folder_id=current_setting('wishspire.qa_folder')::uuid and entry_id=s) or
    not exists(select 1 from public.directory_links where id=current_setting('wishspire.qa_link')::uuid) then
    raise exception 'Restored entry or dependent records missing';
 end if;
 if exists(select 1 from public.directory_entries where id=current_setting('wishspire.qa_private')::uuid) then raise exception 'Private restore leaked to player'; end if;
end $$;
reset role;
rollback;
select 'Archive removal and restoration security tests passed; QA records rolled back' as result;
