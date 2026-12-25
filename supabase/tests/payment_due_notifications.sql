-- Disposable migrated database only. Fixtures and all mutations are rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');

insert into public.organizations (id, name) values
  ('00000000-0000-4000-8000-000000000011', 'Notification A');

insert into public.organization_memberships
  (organization_id, user_id, role, active, payment_role, cashbook_role)
values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'member', true, 'manager', 'accountant'),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000002', 'member', true, null, null);

set local role authenticated;
perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);

insert into public.payments (
  organization_id, detail, payment_type, payment_method, amount,
  remaining_amount, currency, due_on, status
) values (
  '00000000-0000-4000-8000-000000000011', 'Yaklaşan ödeme', 'invoice',
  'bank', 1250.50, 1250.50, 'TRY', '2026-12-25', 'unpaid'
);

do $$ declare reminder_count integer;
begin
  select public.refresh_due_payment_notifications(date '2026-12-22') into reminder_count;
  if reminder_count <> 1 then raise exception 'Wrong 3-day reminder count: %', reminder_count; end if;
  if (select count(*) from public.payment_due_notifications) <> 1
  then raise exception 'Three-day reminder was not created'; end if;
end $$;

do $$ declare reminder_count integer;
begin
  update public.payments set due_on = '2026-12-23' where detail = 'Yaklaşan ödeme';
  select public.refresh_due_payment_notifications(date '2026-12-22') into reminder_count;
  if reminder_count <> 1 then raise exception 'Wrong 1-day reminder count: %', reminder_count; end if;
  if not exists (
    select 1 from public.payment_due_notifications where reminder_days = 1
  ) then raise exception 'One-day reminder was not created'; end if;
  if exists (
    select 1 from public.payment_due_notifications where reminder_days = 3
  ) then raise exception 'Stale reminder remains'; end if;
end $$;

do $$ begin
  begin
    insert into public.payment_due_notifications (
      organization_id, user_id, payment_id, reminder_days, due_on, detail, currency, remaining_amount
    )
    select organization_id, auth.uid(), id, 1, due_on, detail, currency, remaining_amount::text
    from public.payments limit 1;
    raise exception 'Direct notification insert succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

update public.payment_due_notifications set read_at = now();
do $$ begin
  if exists (select 1 from public.payment_due_notifications where read_at is null)
  then raise exception 'Read state was not updated'; end if;
end $$;

delete from public.payment_due_notifications
where id = (select id from public.payment_due_notifications limit 1);
do $$ begin
  if exists (select 1 from public.payment_due_notifications)
  then raise exception 'Notification was not deleted'; end if;
end $$;

reset role;
set local role authenticated;
perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);

do $$ begin
  if exists (select 1 from public.payment_due_notifications)
  then raise exception 'Non-accountant read notification'; end if;
end $$;

rollback;
