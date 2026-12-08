-- Run as database owner after the cheque migration. No accounts or memberships are created.
do $$
declare
  accountant_id uuid;
  target_org uuid;
begin
  select m.user_id, m.organization_id into strict accountant_id, target_org
  from auth.users u
  join public.organization_memberships m on m.user_id = u.id
  where lower(u.email) = 'muhasebe@efehazirgiyim.com'
    and u.email_confirmed_at is not null
    and m.active;

  if exists (
    select 1 from public.organization_memberships
    where organization_id = target_org
      and checks_role = 'accountant'
      and user_id <> accountant_id
  ) then
    raise exception 'Cheque activation stopped: another accountant is already assigned. Review the membership before continuing.';
  end if;

  update public.organization_memberships
    set checks_role = 'accountant'
    where organization_id = target_org and user_id = accountant_id and active;
exception
  when no_data_found then
    raise exception 'Cheque activation stopped: confirmed accounting account and one active organization membership are required.';
  when too_many_rows then
    raise exception 'Cheque activation stopped: accounting account or organization is ambiguous. Review memberships before assigning access.';
end $$;
