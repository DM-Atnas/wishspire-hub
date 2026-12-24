begin;

create table if not exists public.journal_edit_leases (
  entry_id uuid primary key references public.journal_entries(id) on delete cascade,
  editor_id uuid not null,
  lease_token uuid not null,
  expires_at timestamptz not null
);
alter table public.journal_edit_leases enable row level security;
revoke all on public.journal_edit_leases from public, anon, authenticated;

create or replace function public.journal_edit_lease(p_entry uuid, p_token uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  e public.journal_entries%rowtype;
  l public.journal_edit_leases%rowtype;
  allowed boolean;
begin
  if u is null or not coalesce(public.is_campaign_member(),false) or p_token is null then
    raise exception 'Campaign membership required';
  end if;
  if p_action = 'release' then
    perform 1 from public.journal_entries where id=p_entry for update;
    delete from public.journal_edit_leases where entry_id=p_entry and editor_id=u and lease_token=p_token;
    return jsonb_build_object('ok',true);
  end if;
  if p_action is null or p_action not in ('acquire','renew','verify','override') then
    raise exception 'Invalid editing action';
  end if;
  select * into e from public.journal_entries where id=p_entry for update;
  if not found then raise exception 'Entry unavailable'; end if;
  allowed := coalesce(public.is_dm(),false) or
    (not e.locked and not e.dm_only and (e.entry_type='session' or e.party_editable or e.owner_id=u));
  if not allowed then raise exception 'Entry unavailable or editing not permitted'; end if;
  select * into l from public.journal_edit_leases where entry_id=p_entry;
  if p_action = 'override' and not coalesce(public.is_dm(),false) then
    raise exception 'DM permission required';
  end if;
  if p_action in ('renew','verify') then
    if l.entry_id is null or l.editor_id<>u or l.lease_token<>p_token or l.expires_at<=clock_timestamp() then
      return jsonb_build_object('ok',false);
    end if;
  elsif p_action='acquire' and l.entry_id is not null and l.expires_at>clock_timestamp()
    and (l.editor_id<>u or l.lease_token<>p_token) then
    return jsonb_build_object('ok',false);
  end if;
  insert into public.journal_edit_leases(entry_id,editor_id,lease_token,expires_at)
    values(p_entry,u,p_token,clock_timestamp()+interval '2 minutes')
    on conflict(entry_id) do update set editor_id=excluded.editor_id,lease_token=excluded.lease_token,expires_at=excluded.expires_at;
  return jsonb_build_object('ok',true,'row',to_jsonb(e));
end;
$$;

create or replace function public.journal_edit_status()
returns table(entry_id uuid, editor_id uuid, expires_at timestamptz)
language sql security definer set search_path = '' as $$
  select l.entry_id,l.editor_id,l.expires_at
  from public.journal_edit_leases l join public.journal_entries e on e.id=l.entry_id
  where auth.uid() is not null and public.is_campaign_member()
  and (public.is_dm() or not e.dm_only) and l.expires_at>clock_timestamp();
$$;

create or replace function public.journal_edit_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l public.journal_edit_leases%rowtype;
begin
  select * into l from public.journal_edit_leases where entry_id=old.id;
  if l.entry_id is not null and l.expires_at>clock_timestamp()
    and (l.editor_id is distinct from auth.uid() or
      l.lease_token::text is distinct from current_setting('wishspire.journal_lease_token',true)) then
    raise exception 'This entry is being edited in another window. Try again when it is available.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists wishspire_journal_edit_guard on public.journal_entries;
create trigger wishspire_journal_edit_guard before update or delete on public.journal_entries
for each row execute function public.journal_edit_guard();

create or replace function public.journal_save_with_lease(p_entry uuid,p_token uuid,p_revision bigint,p_title text,p_content jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare saved public.journal_entries%rowtype;
begin
  if not coalesce((public.journal_edit_lease(p_entry,p_token,'verify')->>'ok')::boolean,false) then
    raise exception 'Editing reservation expired or was taken over. Your changes have not been saved.';
  end if;
  perform set_config('wishspire.journal_lease_token',p_token::text,true);
  update public.journal_entries set title=p_title,content=p_content
    where id=p_entry and revision=p_revision returning * into saved;
  if not found then raise exception 'Entry changed or access denied. Your changes have not been saved.'; end if;
  perform public.journal_edit_lease(p_entry,p_token,'release');
  return to_jsonb(saved);
end;
$$;

revoke all on function public.journal_edit_lease(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.journal_edit_status() from public,anon,authenticated;
revoke all on function public.journal_edit_guard() from public,anon,authenticated;
revoke all on function public.journal_save_with_lease(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.journal_edit_lease(uuid,uuid,text) to authenticated;
grant execute on function public.journal_edit_status() to authenticated;
grant execute on function public.journal_save_with_lease(uuid,uuid,bigint,text,jsonb) to authenticated;

commit;
