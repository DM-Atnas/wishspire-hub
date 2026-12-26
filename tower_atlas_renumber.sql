-- Wishspire Tower Atlas: DM-only correction of existing floor numbers.
-- Additive migration; existing floors, notes, categories, and permissions remain intact.
begin;
create or replace function public.atlas_renumber_floor(p_id uuid,p_expected bigint,p_number integer)
returns bigint
language plpgsql security definer set search_path='' as $$
declare v_revision bigint;
begin
 if not coalesce(public.is_dm(),false) then
  raise exception 'Not permitted' using errcode='42501';
 end if;
 if p_number is null then
  raise exception 'Enter a valid whole-number floor.' using errcode='22023';
 end if;
 -- The existing revision trigger records the previous number and increments revision.
 -- Update in place: all relationships use the stable floor UUID.
 update public.atlas_floors set floor_number=p_number
 where id=p_id and revision=p_expected returning revision into v_revision;
 if not found then
  raise exception 'Record unavailable or revised. Refresh before saving.' using errcode='40001';
 end if;
 return v_revision;
exception when unique_violation then
 raise exception 'That floor number is already in use.' using errcode='23505';
end $$;
revoke all on function public.atlas_renumber_floor(uuid,bigint,integer) from public,anon,authenticated;
grant execute on function public.atlas_renumber_floor(uuid,bigint,integer) to authenticated;
commit;
