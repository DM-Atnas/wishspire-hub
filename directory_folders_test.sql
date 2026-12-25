-- Run AFTER directory_folders.sql. Uses temporary QA records and rolls everything back.
-- This exercises real RLS using one DM and one player from campaign_members.
begin;
do $$
declare d uuid; p uuid;
begin
  select user_id into d from public.campaign_members where role='dm' order by user_id limit 1;
  select user_id into p from public.campaign_members where role='player' order by (display_name='Test Immortal') desc,user_id limit 1;
  if d is null or p is null then raise exception 'A DM and a player are required for this test'; end if;
  perform set_config('wishspire.qa_dm',d::text,true);
  perform set_config('wishspire.qa_player',p::text,true);
  perform set_config('request.jwt.claim.sub',d::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',d,'role','authenticated')::text,true);
end $$;
set local role authenticated;
do $$
declare shared_id uuid; private_id uuid; public_record uuid; private_record uuid; hidden_record uuid;
begin
  if not public.is_dm() then raise exception 'DM identity failed'; end if;
  insert into public.directory_folders(name) values ('QA shared '||gen_random_uuid()) returning id into shared_id;
  insert into public.directory_dm_folders(name) values ('QA private '||gen_random_uuid()) returning id into private_id;
  insert into public.directory_entries(title,entry_type,party_editable,dm_only)
    values ('QA visible folder record','npc',true,false) returning id into public_record;
  insert into public.directory_entries(title,entry_type,party_editable,dm_only)
    values ('QA hidden folder record','npc',false,true) returning id into hidden_record;
  insert into public.directory_dm_records(true_name,record_type)
    values ('QA private folder record','npc') returning id into private_record;
  insert into public.directory_folder_entries(folder_id,entry_id) values(shared_id,public_record);
  insert into public.directory_dm_folder_entries(folder_id,record_id) values(private_id,private_record);
  begin
    insert into public.directory_folder_entries(folder_id,entry_id) values(shared_id,hidden_record);
    raise exception 'DM-only entry incorrectly accepted in shared folder';
  exception when insufficient_privilege then null; end;
  perform set_config('wishspire.qa_shared',shared_id::text,true);
  perform set_config('wishspire.qa_private',private_id::text,true);
  perform set_config('wishspire.qa_public_record',public_record::text,true);
  perform set_config('wishspire.qa_private_record',private_record::text,true);
  perform set_config('wishspire.qa_hidden_record',hidden_record::text,true);
end $$;
select set_config('request.jwt.claim.sub',current_setting('wishspire.qa_player'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('wishspire.qa_player'),'role','authenticated')::text,true);
do $$
declare s uuid:=current_setting('wishspire.qa_shared')::uuid;
  p uuid:=current_setting('wishspire.qa_private')::uuid;
  e uuid:=current_setting('wishspire.qa_public_record')::uuid;
  private_e uuid:=current_setting('wishspire.qa_private_record')::uuid;
  hidden_e uuid:=current_setting('wishspire.qa_hidden_record')::uuid;
  own_folder uuid; n integer;
begin
  if public.is_dm() or not public.is_campaign_member() then raise exception 'Player identity failed'; end if;
  if not exists(select 1 from public.directory_folders where id=s) then raise exception 'Shared folder not visible'; end if;
  if not exists(select 1 from public.directory_folder_entries where folder_id=s and entry_id=e) then raise exception 'Shared membership not visible'; end if;
  if exists(select 1 from public.directory_dm_folders) or exists(select 1 from public.directory_dm_folder_entries) then raise exception 'Private folder information exposed'; end if;
  begin
    insert into public.directory_dm_folders(name) values ('QA forbidden');
    raise exception 'Player created private folder';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.directory_dm_folder_entries(folder_id,record_id) values(p,private_e);
    raise exception 'Player created private membership';
  exception when insufficient_privilege then null; end;
  update public.directory_dm_folders set name='QA forbidden rename' where id=p;
  get diagnostics n=row_count; if n<>0 then raise exception 'Player renamed private folder'; end if;
  delete from public.directory_dm_folder_entries where folder_id=p;
  get diagnostics n=row_count; if n<>0 then raise exception 'Player deleted private membership'; end if;
  delete from public.directory_dm_folders where id=p;
  get diagnostics n=row_count; if n<>0 then raise exception 'Player deleted private folder'; end if;
  update public.directory_folders set name='QA renamed '||gen_random_uuid() where id=s;
  get diagnostics n=row_count; if n<>1 then raise exception 'Player could not rename shared folder'; end if;
  delete from public.directory_folders where id=s;
  get diagnostics n=row_count; if n<>0 then raise exception 'Player deleted someone else''s shared folder'; end if;
  insert into public.directory_folders(name) values ('QA player '||gen_random_uuid()) returning id into own_folder;
  insert into public.directory_folder_entries(folder_id,entry_id) values(own_folder,e);
  begin
    insert into public.directory_folder_entries(folder_id,entry_id) values(own_folder,hidden_e);
    raise exception 'Player linked hidden entry';
  exception when insufficient_privilege then null; end;
  delete from public.directory_folder_entries where folder_id=own_folder and entry_id=e;
  get diagnostics n=row_count; if n<>1 then raise exception 'Player could not remove membership'; end if;
  insert into public.directory_folder_entries(folder_id,entry_id) values(own_folder,e);
  delete from public.directory_folders where id=own_folder;
  get diagnostics n=row_count; if n<>1 then raise exception 'Player could not delete own folder'; end if;
  if not exists(select 1 from public.directory_entries where id=e) or not exists(select 1 from public.directory_folder_entries where folder_id=s and entry_id=e) then raise exception 'Deleting folder removed record or other membership'; end if;
end $$;
reset role;
rollback;
select 'All folder security tests passed; QA rows rolled back' as result;
