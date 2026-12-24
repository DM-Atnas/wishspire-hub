-- Wishspire v0.6.4. Additive migration; no existing rows, policies or triggers changed.
begin;
create or replace function public.journal_autosave_with_lease(
  p_entry uuid, p_token uuid, p_revision bigint, p_title text, p_content jsonb
)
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
  -- Keep the verified lease; the existing release RPC handles finishing editing.
  return to_jsonb(saved);
end;
$$;
revoke all on function public.journal_autosave_with_lease(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.journal_autosave_with_lease(uuid,uuid,bigint,text,jsonb) to authenticated;
commit;
