alter table public.organization_memberships
  add column checks_role text check (checks_role = 'accountant');

create unique index one_checks_accountant_per_organization
  on public.organization_memberships (organization_id) where checks_role = 'accountant';

create function private.has_checks_write_access(target_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_org and m.user_id = (select auth.uid())
      and m.active and m.checks_role = 'accountant'
  );
$$;

revoke all on function private.has_checks_write_access(uuid) from public, anon, authenticated;
grant execute on function private.has_checks_write_access(uuid) to authenticated;

create table public.checks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  direction text not null check (direction in ('issued', 'received')),
  counterparty text not null check (counterparty ~ '[^[:space:]]' and char_length(counterparty) <= 200),
  check_number text not null check (check_number ~ '[^[:space:]]' and char_length(check_number) <= 100),
  bank_name text check (bank_name is null or (bank_name ~ '[^[:space:]]' and char_length(bank_name) <= 100)),
  amount numeric not null check (amount > 0 and amount < 1000000000000 and scale(amount) <= 2),
  currency text not null check (currency in ('TRY', 'EUR', 'USD')),
  check_date date not null check (isfinite(check_date) and check_date between date '0001-01-01' and date '9999-12-31'),
  handover_on date check (handover_on is null or (isfinite(handover_on) and handover_on between date '0001-01-01' and date '9999-12-31')),
  due_on date not null check (isfinite(due_on) and due_on between date '0001-01-01' and date '9999-12-31'),
  completed_on date check (completed_on is null or (isfinite(completed_on) and completed_on between date '0001-01-01' and date '9999-12-31')),
  status text not null,
  notes text check (notes is null or char_length(notes) <= 2000),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  check (
    (direction = 'issued' and status in ('preparing', 'issued', 'paid', 'returned', 'cancelled'))
    or (direction = 'received' and status in ('portfolio', 'deposited', 'collected', 'endorsed', 'dishonored', 'returned'))
  ),
  check (
    (direction = 'issued' and status = 'paid' or direction = 'received' and status = 'collected')
      = (completed_on is not null)
  )
);

create index checks_organization_due_idx on public.checks (organization_id, due_on, id);

create function private.stamp_check_record()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.revision := 1;
    new.created_at := now();
    new.created_by := auth.uid();
  else
    if new.id is distinct from old.id or new.organization_id is distinct from old.organization_id then
      raise exception 'Check identity and scope cannot change' using errcode = '42501';
    end if;
    new.revision := old.revision + 1;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger stamp_check_record before insert or update on public.checks
  for each row execute function private.stamp_check_record();

create table public.checks_audit (
  id bigint generated always as identity primary key,
  check_id uuid not null,
  organization_id uuid not null references public.organizations (id),
  action text not null check (action in ('insert', 'update', 'delete')),
  actor_id uuid references auth.users (id),
  occurred_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);

create index checks_audit_organization_check_idx on public.checks_audit (organization_id, check_id);

create function private.audit_check_record()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.checks_audit (check_id, organization_id, action, actor_id, old_data, new_data)
  values (
    coalesce(new.id, old.id), coalesce(new.organization_id, old.organization_id),
    lower(tg_op), auth.uid(),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end;
$$;

revoke all on function private.stamp_check_record(), private.audit_check_record()
  from public, anon, authenticated;

create trigger audit_check_record after insert or update or delete on public.checks
  for each row execute function private.audit_check_record();

alter table public.checks enable row level security;
alter table public.checks_audit enable row level security;
revoke all on public.checks, public.checks_audit from public, anon, authenticated, service_role;
grant select, delete on public.checks to authenticated;
grant insert (organization_id, direction, counterparty, check_number, bank_name, amount, currency, check_date, handover_on, due_on, completed_on, status, notes)
  on public.checks to authenticated;
grant update (direction, counterparty, check_number, bank_name, amount, currency, check_date, handover_on, due_on, completed_on, status, notes)
  on public.checks to authenticated;
grant select on public.checks_audit to authenticated;

create policy read_checks on public.checks for select to authenticated
  using (private.has_active_membership(organization_id, false));
create policy insert_checks on public.checks for insert to authenticated
  with check (private.has_checks_write_access(organization_id));
create policy update_checks on public.checks for update to authenticated
  using (private.has_checks_write_access(organization_id))
  with check (private.has_checks_write_access(organization_id));
create policy delete_checks on public.checks for delete to authenticated
  using (private.has_active_membership(organization_id, true));
create policy read_checks_audit on public.checks_audit for select to authenticated
  using (private.has_active_membership(organization_id, true));
