-- Transaction-only QA: no test rows survive.
begin;
select set_config('qa.dm',(select user_id::text from public.campaign_members where role='dm' limit 1),true);
select set_config('qa.owner',(select user_id::text from public.campaign_members where display_name='Test Immortal'),true);
select set_config('qa.other',(select user_id::text from public.campaign_members where display_name='Xira'),true);
select set_config('request.jwt.claim.sub',current_setting('qa.dm'),true);
set local role authenticated;
do $$
declare p uuid; a uuid; w uuid;
begin
 if not public.is_dm() then raise exception 'DM missing'; end if;
 insert into public.adventurer_profiles(name,owner_id) values('QA character',current_setting('qa.owner')::uuid) returning id into p;
 perform set_config('qa.profile',p::text,true);
 insert into public.achievements(title) values('QA award') returning id into a;
 insert into public.achievement_awards(achievement_id,recipient_id) values(a,current_setting('qa.owner')::uuid) returning id into w;
 perform set_config('qa.award',w::text,true);
 perform set_config('qa.achievement',a::text,true);
 if not exists(select 1 from public.adventurer_award_links where award_id=w and profile_id=p) then raise exception 'award not linked';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('qa.owner'),true);
set local role authenticated;
do $$
declare p uuid:=current_setting('qa.profile')::uuid; t uuid; n integer; private_id uuid;
begin
 if not public.is_campaign_member() or public.is_dm() then raise exception 'QA player missing';end if;
 update public.adventurer_profiles set biography='QA bio' where id=p and revision=0;
 get diagnostics n=row_count;if n<>1 then raise exception 'own profile update failed';end if;
 begin update public.adventurer_profiles set status='fallen' where id=p; raise exception 'player changed status'; exception when insufficient_privilege then null;end;
 begin update public.adventurer_profiles set owner_id=current_setting('qa.other')::uuid where id=p; raise exception 'player changed owner'; exception when insufficient_privilege then null;end;
 insert into public.adventurer_trackers(profile_id,title,kind,number_value) values(p,'QA hotdogs','counter',0) returning id into t;
 perform set_config('qa.tracker',t::text,true);
 update public.adventurer_trackers set number_value=5,session_number=3 where id=t and revision=0;
 get diagnostics n=row_count;if n<>1 then raise exception 'counter update failed';end if;
 update public.adventurer_trackers set number_value=99 where id=t and revision=0;
 get diagnostics n=row_count;if n<>0 then raise exception 'stale update allowed';end if;
 if (select count(*) from public.adventurer_tracker_history where tracker_id=t)<>2 then raise exception 'history missing';end if;
 insert into public.adventurer_trackers(profile_id,title,kind,body,is_private) values(p,'QA private','milestone','private QA',true) returning id into private_id;
 perform set_config('qa.private',private_id::text,true);
 insert into public.adventurer_trackers(profile_id,title,kind,items) values(p,'QA collection','collection',array['QA item']);
 insert into public.adventurer_trackers(profile_id,title,kind,number_value,archived) values(p,'QA archived','record',9,true);
 begin insert into public.adventurer_tracker_history(tracker_id,profile_id,revision,snapshot) values(t,p,999,'{}'); raise exception 'history write allowed';exception when insufficient_privilege then null;end;
 insert into public.adventurer_portraits(profile_id,mime_type,payload) values(p,'image/png',decode('89504e470d0a1a0a00000000','hex'));
 begin insert into public.adventurer_award_links(award_id,profile_id) values(current_setting('qa.award')::uuid,p);raise exception 'player award insert allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('qa.other'),true);
set local role authenticated;
do $$
declare p uuid:=current_setting('qa.profile')::uuid; n integer;
begin
 if (select count(*) from public.adventurer_trackers where profile_id=p)<>2 then raise exception 'shared/private/archive visibility wrong';end if;
 if exists(select 1 from public.adventurer_tracker_history where profile_id=p) then raise exception 'history leak';end if;
 if not exists(select 1 from public.adventurer_portraits where profile_id=p) then raise exception 'portrait not shared';end if;
 update public.adventurer_profiles set biography='bad' where id=p;get diagnostics n=row_count;if n<>0 then raise exception 'other profile edited';end if;
 update public.adventurer_trackers set number_value=9 where id=current_setting('qa.tracker')::uuid;get diagnostics n=row_count;if n<>0 then raise exception 'other tracker edited';end if;
 update public.adventurer_portraits set payload=decode('89504e470d0a1a0a00000001','hex') where profile_id=p;get diagnostics n=row_count;if n<>0 then raise exception 'other portrait edited';end if;
 begin insert into public.adventurer_trackers(profile_id,title,kind,number_value) values(p,'bad','counter',0);raise exception 'other tracker created';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
set local role authenticated;
do $$begin
 if exists(select 1 from public.adventurer_profiles) or exists(select 1 from public.adventurer_trackers) or exists(select 1 from public.adventurer_portraits) or exists(select 1 from public.adventurer_award_links) then raise exception 'nonmember leak';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('qa.dm'),true);
set local role authenticated;
do $$
declare p uuid:=current_setting('qa.profile')::uuid; q uuid; w uuid; a uuid; n integer;
begin
 if not exists(select 1 from public.adventurer_trackers where id=current_setting('qa.private')::uuid) then raise exception 'DM cannot read private';end if;
 update public.adventurer_profiles set status='fallen' where id=p;
 if (select final_floors from public.adventurer_profiles where id=p)<>(select count(*) from public.atlas_floors where revealed and exploration_status='Explored') then raise exception 'wrong frozen floor count';end if;
 insert into public.adventurer_profiles(owner_id,name) values(current_setting('qa.owner')::uuid,'QA successor') returning id into q;
 if exists(select 1 from public.adventurer_award_links where profile_id=q) then raise exception 'successor inherited awards';end if;
 insert into public.achievements(title) values('QA successor award') returning id into a;
 insert into public.achievement_awards(achievement_id,recipient_id) values(a,current_setting('qa.owner')::uuid) returning id into w;
 if not exists(select 1 from public.adventurer_award_links where award_id=w and profile_id=q) or exists(select 1 from public.adventurer_award_links where award_id=w and profile_id=p) then raise exception 'successor award link incorrect';end if;
 if not exists(select 1 from public.adventurer_award_links where award_id=current_setting('qa.award')::uuid and profile_id=p) then raise exception 'old award lost';end if;
end $$;
reset role;
rollback;
select 'Adventurer security, history, revision and succession tests passed; QA rows rolled back' as result;
