alter table public.organization_memberships
  add column firms_role text check (firms_role = 'accountant');

create unique index one_active_firms_accountant_per_organization
  on public.organization_memberships (organization_id)
  where active and firms_role = 'accountant';

create function private.has_firms_write_access(target_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_org and m.user_id = (select auth.uid())
      and m.active and (m.role = 'admin' or m.firms_role = 'accountant')
  );
$$;

revoke all on function private.has_firms_write_access(uuid) from public, anon, authenticated;
grant execute on function private.has_firms_write_access(uuid) to authenticated;

create table public.firms (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null check (char_length(name) between 1 and 200),
  contact_person text not null default '' check (char_length(contact_person) <= 200),
  phone text not null default '' check (char_length(phone) <= 50),
  email text not null default '' check (
    char_length(email) <= 254
    and (email = '' or email ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$')
  ),
  address text not null default '' check (char_length(address) <= 2000),
  tax_office text not null default '' check (char_length(tax_office) <= 200),
  tax_number text not null default '' check (char_length(tax_number) <= 50),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid not null references auth.users (id),
  updated_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision > 0)
);

create index firms_organization_name_idx on public.firms (organization_id, name, id);

create function private.stamp_firm_record()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.name := regexp_replace(new.name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.contact_person := regexp_replace(new.contact_person, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.phone := regexp_replace(new.phone, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.email := regexp_replace(new.email, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.address := regexp_replace(new.address, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.tax_office := regexp_replace(new.tax_office, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.tax_number := regexp_replace(new.tax_number, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.notes := regexp_replace(new.notes, '^[[:space:]]+|[[:space:]]+$', '', 'g');

  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.created_by := auth.uid();
    new.created_at := now();
    new.revision := 1;
  else
    if new.id is distinct from old.id
      or new.organization_id is distinct from old.organization_id
      or new.created_by is distinct from old.created_by
      or new.created_at is distinct from old.created_at then
      raise exception 'Firm identity, scope and creation metadata cannot change' using errcode = '42501';
    end if;
    new.revision := old.revision + 1;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.stamp_firm_record() from public, anon, authenticated;

create trigger stamp_firm_record before insert or update on public.firms
  for each row execute function private.stamp_firm_record();

alter table public.firms enable row level security;
revoke all on public.firms from public, anon, authenticated, service_role;
grant select, delete on public.firms to authenticated;
grant insert (organization_id, name, contact_person, phone, email, address, tax_office, tax_number, notes)
  on public.firms to authenticated;
grant update (name, contact_person, phone, email, address, tax_office, tax_number, notes)
  on public.firms to authenticated;

create policy read_firms on public.firms for select to authenticated
  using (private.has_active_membership(organization_id, false));
create policy insert_firms on public.firms for insert to authenticated
  with check (private.has_firms_write_access(organization_id));
create policy update_firms on public.firms for update to authenticated
  using (private.has_firms_write_access(organization_id))
  with check (private.has_firms_write_access(organization_id));
create policy delete_firms on public.firms for delete to authenticated
  using (private.has_active_membership(organization_id, true));
