-- Disposable migrated database only. Fixtures and mutations are rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003'),
  ('00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000005');
insert into public.organizations (id, name) values
  ('00000000-0000-4000-8000-000000000011', 'Checks A'),
  ('00000000-0000-4000-8000-000000000012', 'Checks B');
insert into public.organization_memberships (organization_id, user_id, role, active, payment_role, cashbook_role, checks_role) values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'member', true, null, null, 'accountant'),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000002', 'member', true, 'manager', null, null),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000003', 'member', true, null, null, null),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000004', 'admin', true, null, null, null),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000005', 'admin', true, null, null, null);

do $$ begin
  begin
    update public.organization_memberships set checks_role = 'accountant'
      where user_id = '00000000-0000-4000-8000-000000000002';
    raise exception 'Multiple cheque accountants accepted';
  exception when unique_violation then null;
  end;
end $$;

set local role anon;
do $$ begin
  if has_table_privilege(current_user, 'public.checks', 'SELECT')
    or has_table_privilege(current_user, 'public.checks_audit', 'SELECT')
  then raise exception 'Anonymous cheque privileges exposed'; end if;
end $$;
reset role;
set local role service_role;
do $$ begin
  if has_table_privilege(current_user, 'public.checks', 'SELECT')
    or has_table_privilege(current_user, 'public.checks_audit', 'SELECT')
  then raise exception 'Service role cheque privileges exposed'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare created public.checks; changed integer; value numeric; currency_value text;
begin
  insert into public.checks (
    organization_id, direction, counterparty, check_number, bank_name, amount,
    currency, check_date, handover_on, due_on, status, notes
  ) values (
    '00000000-0000-4000-8000-000000000011', 'issued', 'Supplier', 'CHK-100',
    'Bank A', '999999999999.99', 'TRY', '2026-11-20', '2026-11-22',
    '2026-12-20', 'preparing', null
  ) returning * into created;
  perform set_config('test.check_id', created.id::text, true);
  if created.revision <> 1 or created.created_by <> auth.uid()
    or created.updated_by <> auth.uid() or created.amount <> 999999999999.99
  then raise exception 'Wrong cheque metadata or amount'; end if;

  insert into public.checks (
    organization_id, direction, counterparty, check_number, amount, currency,
    check_date, due_on, status, completed_on
  ) values (
    created.organization_id, 'received', 'Customer', 'CHK-200', '150.25',
    'TRY', '2026-11-18', '2026-12-18', 'collected', '2026-12-19'
  );

  foreach value in array array[-1, 0, 0.001, 1.000, 1000000000000, 'NaN'::numeric, 'Infinity'::numeric] loop
    begin
      insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
      values (created.organization_id, 'issued', 'Invalid', 'bad', value, 'TRY', '2026-11-20', '2026-12-20', 'preparing');
      raise exception 'Invalid cheque amount accepted: %', value;
    exception when check_violation then null;
    end;
  end loop;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values (created.organization_id, 'issued', 'Wrong status', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'portfolio');
    raise exception 'Direction-incompatible status accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values (created.organization_id, 'issued', 'Missing completion', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'paid');
    raise exception 'Paid cheque without completion date accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status, completed_on)
    values (created.organization_id, 'received', 'Unexpected completion', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'portfolio', '2026-12-20');
    raise exception 'Completion date for open cheque accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values (created.organization_id, 'issued', E' \t\n', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'preparing');
    raise exception 'Blank counterparty accepted';
  exception when check_violation then null;
  end;
  foreach currency_value in array array['EUR', 'USD', 'GBP'] loop
    begin
      insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
      values (created.organization_id, 'issued', 'Supplier', 'bad', 1, currency_value, '2026-11-20', '2026-12-20', 'preparing');
      raise exception 'Non-TL cheque accepted: %', currency_value;
    exception when check_violation then null;
    end;
  end loop;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values (created.organization_id, 'issued', 'Supplier', 'bad', 1, 'TRY', 'infinity', '2026-12-20', 'preparing');
    raise exception 'Infinite date accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values ('00000000-0000-4000-8000-000000000012', 'issued', 'Foreign', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'preparing');
    raise exception 'Cross-organization insert succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.organization_memberships set checks_role = 'accountant';
    raise exception 'Client changed cheque permissions';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.checks set organization_id = '00000000-0000-4000-8000-000000000012';
    raise exception 'Client changed cheque organization';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.checks set revision = 50;
    raise exception 'Client spoofed cheque revision';
  exception when insufficient_privilege then null;
  end;

  update public.checks set status = 'issued', handover_on = '2026-11-25'
    where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 1 or (select revision from public.checks where id = created.id) <> 2 then
    raise exception 'Cheque revision did not advance';
  end if;
  update public.checks set notes = 'stale' where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Stale cheque update succeeded'; end if;
  delete from public.checks where id = created.id and revision = 2;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Accountant deleted a cheque'; end if;
  if exists (select from public.checks_audit) then raise exception 'Non-admin reads cheque audit'; end if;
end $$;

-- Active members and payment managers read but cannot mutate checks.
do $$
declare reader text; changed integer;
begin
  foreach reader in array array['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'] loop
    perform set_config('request.jwt.claim.sub', reader, true);
    if (select count(*) from public.checks) <> 2 then raise exception 'Active member cannot read checks'; end if;
    begin
      insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
      values ('00000000-0000-4000-8000-000000000011', 'issued', 'Reader', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'preparing');
      raise exception 'Read-only member inserted a cheque';
    exception when insufficient_privilege then null;
    end;
    update public.checks set notes = 'reader';
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Read-only member updated a cheque'; end if;
    delete from public.checks;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Non-admin deleted a cheque'; end if;
  end loop;
end $$;

-- An administrator can delete, but cannot create or edit unless separately assigned.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
do $$
declare changed integer;
begin
  if (select count(*) from public.checks) <> 2 then raise exception 'Admin cannot read checks'; end if;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values ('00000000-0000-4000-8000-000000000011', 'issued', 'Admin', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'preparing');
    raise exception 'Unassigned admin inserted a cheque';
  exception when insufficient_privilege then null;
  end;
  update public.checks set notes = 'admin';
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Unassigned admin edited a cheque'; end if;
  delete from public.checks where id = current_setting('test.check_id')::uuid and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Admin deleted a stale cheque revision'; end if;
  delete from public.checks where id = current_setting('test.check_id')::uuid and revision = 2;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Admin could not delete a cheque'; end if;
  begin
    delete from public.checks_audit;
    raise exception 'Admin erased cheque audit history';
  exception when insufficient_privilege then null;
  end;
end $$;

do $$ begin
  if exists (select from public.checks where id = current_setting('test.check_id')::uuid)
  then raise exception 'Admin delete left a cheque row'; end if;
  if (select array_agg(action order by id) from public.checks_audit
      where check_id = current_setting('test.check_id')::uuid) is distinct from array['insert', 'update', 'delete']
  then raise exception 'Cheque audit actions are incorrect: %',
    (select array_agg(action order by id) from public.checks_audit where check_id = current_setting('test.check_id')::uuid); end if;
  if (select old_data->>'status' from public.checks_audit
      where check_id = current_setting('test.check_id')::uuid and action = 'delete') is distinct from 'issued'
  then raise exception 'Cheque delete snapshot is incorrect: %',
    (select old_data->>'status' from public.checks_audit where check_id = current_setting('test.check_id')::uuid and action = 'delete'); end if;
  if exists (select from public.checks_audit
      where check_id = current_setting('test.check_id')::uuid
        and ((action in ('insert', 'update') and actor_id is distinct from '00000000-0000-4000-8000-000000000001')
          or (action = 'delete' and actor_id is distinct from '00000000-0000-4000-8000-000000000004')))
  then raise exception 'Cheque audit actor is incorrect'; end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
do $$ begin
  if exists (select from public.checks)
    or exists (select from public.checks_audit where organization_id = '00000000-0000-4000-8000-000000000011')
  then raise exception 'Cross-organization cheque access succeeded'; end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
do $$ begin
  if (select count(*) from public.checks_audit where check_id = current_setting('test.check_id')::uuid) <> 3
  then raise exception 'Admin cannot read cheque audit history'; end if;
end $$;

reset role;
update public.organization_memberships set active = false where user_id = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$ begin
  if exists (select from public.checks) then raise exception 'Inactive accountant reads checks'; end if;
  begin
    insert into public.checks (organization_id, direction, counterparty, check_number, amount, currency, check_date, due_on, status)
    values ('00000000-0000-4000-8000-000000000011', 'issued', 'Suspended', 'bad', 1, 'TRY', '2026-11-20', '2026-12-20', 'preparing');
    raise exception 'Inactive accountant inserted a cheque';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
