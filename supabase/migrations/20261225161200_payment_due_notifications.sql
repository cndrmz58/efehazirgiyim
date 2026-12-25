create table public.payment_due_notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  payment_id uuid not null references public.payments (id) on delete cascade,
  reminder_days smallint not null check (reminder_days in (1, 3)),
  due_on date not null check (isfinite(due_on) and due_on between date '0001-01-01' and date '9999-12-31'),
  detail text not null,
  currency text not null check (currency in ('TRY', 'EUR', 'USD')),
  remaining_amount text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, user_id, payment_id, reminder_days)
);

create index on public.payment_due_notifications (user_id, read_at, created_at);
create index on public.payment_due_notifications (organization_id, payment_id);

alter table public.payment_due_notifications enable row level security;

revoke all on public.payment_due_notifications from public, anon, authenticated, service_role;
grant select, update (read_at), delete on public.payment_due_notifications to authenticated;

create policy read_payment_due_notifications on public.payment_due_notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = payment_due_notifications.organization_id
        and m.user_id = (select auth.uid())
        and m.active
        and m.cashbook_role = 'accountant'
    )
  );

create policy update_payment_due_notifications on public.payment_due_notifications
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = payment_due_notifications.organization_id
        and m.user_id = (select auth.uid())
        and m.active
        and m.cashbook_role = 'accountant'
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = payment_due_notifications.organization_id
        and m.user_id = (select auth.uid())
        and m.active
        and m.cashbook_role = 'accountant'
    )
  );

create policy delete_payment_due_notifications on public.payment_due_notifications
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = payment_due_notifications.organization_id
        and m.user_id = (select auth.uid())
        and m.active
        and m.cashbook_role = 'accountant'
    )
  );

create function public.refresh_due_payment_notifications(today date)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  target_org uuid;
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if today is null or not isfinite(today) or today < date '0001-01-01' or today > date '9999-12-31' then
    raise exception 'Invalid notification date' using errcode = '22007';
  end if;

  for target_org in
    select m.organization_id
    from public.organization_memberships m
    where m.user_id = caller_id and m.active and m.cashbook_role = 'accountant'
  loop
    delete from public.payment_due_notifications n
    where n.organization_id = target_org
      and n.user_id = caller_id
      and not exists (
        select 1
        from public.payments p
        where p.id = n.payment_id
          and p.organization_id = target_org
          and p.status in ('unpaid', 'partially_paid')
          and p.due_on = today + n.reminder_days
      );

    insert into public.payment_due_notifications (
      organization_id, user_id, payment_id, reminder_days, due_on, detail, currency, remaining_amount
    )
    select target_org, caller_id, p.id, r.reminder_days, p.due_on,
      p.detail, p.currency, p.remaining_amount::text
    from public.payments p
    cross join (values (1), (3)) as r(reminder_days)
    where p.organization_id = target_org
      and p.status in ('unpaid', 'partially_paid')
      and p.due_on = today + r.reminder_days
    on conflict (organization_id, user_id, payment_id, reminder_days) do update
    set due_on = excluded.due_on,
      detail = excluded.detail,
      currency = excluded.currency,
      remaining_amount = excluded.remaining_amount;
  end loop;

  return (
    select count(*)::integer
    from public.payment_due_notifications n
    where n.user_id = caller_id
      and n.read_at is null
  );
end;
$$;

revoke all on function public.refresh_due_payment_notifications(date) from public, anon, authenticated, service_role;
grant execute on function public.refresh_due_payment_notifications(date) to authenticated;
