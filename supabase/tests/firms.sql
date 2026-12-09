-- Disposable migrated database only. Fixtures and mutations are rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003'),
  ('00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000005'),
  ('00000000-0000-4000-8000-000000000006');
insert into public.organizations (id, name) values
  ('00000000-0000-4000-8000-000000000011', 'Firms A'),
  ('00000000-0000-4000-8000-000000000012', 'Firms B');
insert into public.organization_memberships
  (organization_id, user_id, role, active, firms_role, payment_role, checks_role, cashbook_role) values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'member', true, 'accountant', null, null, null),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000002', 'member', true, null, null, null, null),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000003', 'admin', true, null, null, null, null),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000004', 'admin', true, null, null, null, null),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000005', 'member', true, null, 'manager', 'accountant', 'accountant'),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000006', 'member', false, 'accountant', null, null, null);

do $$ begin
  begin
    update public.organization_memberships set firms_role = 'manager'
      where user_id = '00000000-0000-4000-8000-000000000002';
    raise exception 'Invalid firms role accepted';
  exception when check_violation then null;
  end;
  begin
    update public.organization_memberships set firms_role = 'accountant'
      where user_id = '00000000-0000-4000-8000-000000000002';
    raise exception 'Multiple active firms accountants accepted';
  exception when unique_violation then null;
  end;
  begin
    update public.organization_memberships set active = true
      where user_id = '00000000-0000-4000-8000-000000000006';
    raise exception 'Reactivation bypassed single active accountant constraint';
  exception when unique_violation then null;
  end;
end $$;

set local role anon;
do $$ begin
  if has_table_privilege(current_user, 'public.firms', 'SELECT')
    or has_table_privilege(current_user, 'public.firms', 'DELETE')
    or has_any_column_privilege(current_user, 'public.firms', 'INSERT, UPDATE')
  then raise exception 'Anonymous firms privileges exposed'; end if;
  begin
    perform count(*) from public.firms;
    raise exception 'Anonymous firms read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.firms (organization_id, name)
      values ('00000000-0000-4000-8000-000000000011', 'Anonymous');
    raise exception 'Anonymous firms insert succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local role service_role;
do $$ begin
  if has_table_privilege(current_user, 'public.firms', 'SELECT')
    or has_table_privilege(current_user, 'public.firms', 'DELETE')
    or has_any_column_privilege(current_user, 'public.firms', 'INSERT, UPDATE')
  then raise exception 'Service role firms privileges exposed'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare created public.firms; changed integer; field text; expression text; max_length integer; invalid_email text;
begin
  insert into public.firms (organization_id, name)
    values ('00000000-0000-4000-8000-000000000011', E' \tFirma\n')
    returning * into created;
  perform set_config('test.firm_id', created.id::text, true);
  if created.name <> 'Firma' or created.contact_person <> '' or created.phone <> ''
    or created.email <> '' or created.address <> '' or created.tax_office <> ''
    or created.tax_number <> '' or created.notes <> ''
    or created.created_by <> auth.uid() or created.updated_by <> auth.uid()
    or created.created_at <> now() or created.updated_at <> now() or created.revision <> 1
  then raise exception 'Wrong firm defaults, trimming or server metadata'; end if;

  if private.has_checks_write_access(created.organization_id)
    or private.has_cashbook_access(created.organization_id, true)
    or private.has_payment_access(created.organization_id, true)
  then raise exception 'Directory role implicitly grants financial write access'; end if;
  begin
    insert into public.firms (organization_id, name)
      values ('00000000-0000-4000-8000-000000000012', 'Foreign');
    raise exception 'Directory accountant created firm in another organization';
  exception when insufficient_privilege then null;
  end;

  update public.firms set name = E' Edited \n', contact_person = E'\tContact ',
    phone = ' 00123 ', email = ' person@example.test ', address = E'\nAddress ',
    tax_office = ' Office ', tax_number = ' 000123 ', notes = E' Notes\t'
    where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 1 or not exists (
    select from public.firms where id = created.id and name = 'Edited'
      and contact_person = 'Contact' and phone = '00123' and email = 'person@example.test'
      and address = 'Address' and tax_office = 'Office' and tax_number = '000123' and notes = 'Notes'
      and revision = 2 and created_by = created.created_by and created_at = created.created_at
      and updated_by = auth.uid() and updated_at = now()
  ) then raise exception 'Firm update did not trim content, preserve text or stamp metadata'; end if;

  for field, max_length in select * from (values
    ('name', 200), ('contact_person', 200), ('phone', 50), ('email', 254),
    ('address', 2000), ('tax_office', 200), ('tax_number', 50), ('notes', 2000)
  ) as limits(field, max_length) loop
    begin
      execute format('update public.firms set %I = null where id = %L', field, created.id);
      raise exception 'Null accepted for %', field;
    exception when not_null_violation then null;
    end;
    begin
      execute format('update public.firms set %I = %L where id = %L',
        field, case when field = 'email' then repeat('x', max_length - 6) || '@a.test'
          else repeat('x', max_length + 1) end, created.id);
      raise exception 'Overlong value accepted for %', field;
    exception when check_violation then null;
    end;
    execute format('update public.firms set %I = %L where id = %L',
      field, case when field = 'email' then repeat('x', max_length - 7) || '@a.test'
        else repeat('x', max_length) end, created.id);
    if field <> 'name' then
      execute format('update public.firms set %I = %L where id = %L', field, E' \t\n', created.id);
      execute format('select %I from public.firms where id = %L', field, created.id) into expression;
      if expression <> '' then raise exception 'Whitespace not normalized for %', field; end if;
    end if;
  end loop;
  begin
    insert into public.firms (organization_id, name) values (created.organization_id, E' \n\t');
    raise exception 'Blank firm name accepted';
  exception when check_violation then null;
  end;
  begin
    update public.firms set name = '' where id = created.id;
    raise exception 'Blank firm name update accepted';
  exception when check_violation then null;
  end;
  foreach invalid_email in array array['missing-at', 'a@b', 'a@@b.test', 'a b@c.test', '@b.test', 'a@.test', 'a@b..test'] loop
    begin
      update public.firms set email = invalid_email where id = created.id;
      raise exception 'Invalid email accepted: %', invalid_email;
    exception when check_violation then null;
    end;
  end loop;

  for field, expression in select * from (values
    ('id', '''00000000-0000-4000-8000-000000000099''::uuid'),
    ('created_by', '''00000000-0000-4000-8000-000000000002''::uuid'),
    ('updated_by', '''00000000-0000-4000-8000-000000000002''::uuid'),
    ('created_at', '''2000-01-01''::timestamptz'),
    ('updated_at', '''2000-01-01''::timestamptz'),
    ('revision', '42')
  ) as forged(field, expression) loop
    begin
      execute format('insert into public.firms (organization_id, name, %I) values (%L, %L, %s)',
        field, created.organization_id, 'Forged', expression);
      raise exception 'Client forged insert field %', field;
    exception when insufficient_privilege then null;
    end;
    begin
      execute format('update public.firms set %I = %s where id = %L', field, expression, created.id);
      raise exception 'Client forged update field %', field;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    update public.firms set organization_id = '00000000-0000-4000-8000-000000000012' where id = created.id;
    raise exception 'Client changed firm organization';
  exception when insufficient_privilege then null;
  end;
  update public.firms set name = 'Stale' where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Stale firm update succeeded'; end if;
  delete from public.firms where id = created.id;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Directory accountant deleted firm'; end if;
end $$;

-- Members and unrelated financial roles can read but cannot write.
do $$
declare actor text; changed integer;
begin
  foreach actor in array array['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000005'] loop
    perform set_config('request.jwt.claim.sub', actor, true);
    if (select count(*) from public.firms) <> 1 then raise exception 'Active member cannot read firms'; end if;
    begin
      insert into public.firms (organization_id, name)
        values ('00000000-0000-4000-8000-000000000011', 'Denied');
      raise exception 'Member or unrelated financial role created firm';
    exception when insufficient_privilege then null;
    end;
    update public.firms set name = 'Denied' where id = current_setting('test.firm_id')::uuid;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Member or unrelated financial role updated firm'; end if;
    delete from public.firms where id = current_setting('test.firm_id')::uuid;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Member or unrelated financial role deleted firm'; end if;
  end loop;
end $$;

-- Cross-organization admins, inactive accountants and missing identities fail closed.
do $$
declare actor text; changed integer;
begin
  foreach actor in array array['00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000006', ''] loop
    perform set_config('request.jwt.claim.sub', actor, true);
    if exists (select from public.firms) then raise exception 'Foreign/inactive/missing identity read firms'; end if;
    begin
      insert into public.firms (organization_id, name)
        values ('00000000-0000-4000-8000-000000000011', 'Denied');
      raise exception 'Foreign/inactive/missing identity created firm';
    exception when insufficient_privilege or not_null_violation then null;
    end;
    update public.firms set name = 'Denied' where id = current_setting('test.firm_id')::uuid;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Foreign/inactive/missing identity updated firm'; end if;
    delete from public.firms where id = current_setting('test.firm_id')::uuid;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Foreign/inactive/missing identity deleted firm'; end if;
  end loop;
end $$;

-- Neither members, accountants nor admins can assign their own directory role.
do $$
declare actor text;
begin
  foreach actor in array array['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'] loop
    perform set_config('request.jwt.claim.sub', actor, true);
    begin
      update public.organization_memberships set firms_role = 'accountant' where user_id = auth.uid();
      raise exception 'Client escalated directory membership role';
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.organization_memberships (organization_id, user_id, role, active, firms_role)
        values ('00000000-0000-4000-8000-000000000012', auth.uid(), 'admin', true, 'accountant');
      raise exception 'Client created privileged directory membership';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

reset role;
-- Immutability is also enforced for trusted writes outside browser column grants.
do $$
declare field text; expression text;
begin
  for field, expression in select * from (values
    ('id', '''00000000-0000-4000-8000-000000000099''::uuid'),
    ('organization_id', '''00000000-0000-4000-8000-000000000012''::uuid'),
    ('created_by', '''00000000-0000-4000-8000-000000000002''::uuid'),
    ('created_at', '''2000-01-01''::timestamptz')
  ) as forged(field, expression) loop
    begin
      execute format('update public.firms set %I = %s where id = %L',
        field, expression, current_setting('test.firm_id')::uuid);
      raise exception 'Trigger allowed immutable field change: %', field;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
update public.organization_memberships set active = false where user_id = '00000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
do $$
declare changed integer;
begin
  if exists (select from public.firms) then raise exception 'Inactive admin read firms'; end if;
  begin
    insert into public.firms (organization_id, name)
      values ('00000000-0000-4000-8000-000000000011', 'Inactive');
    raise exception 'Inactive admin created firm';
  exception when insufficient_privilege then null;
  end;
  update public.firms set name = 'Inactive' where id = current_setting('test.firm_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Inactive admin updated firm'; end if;
  delete from public.firms where id = current_setting('test.firm_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Inactive admin deleted firm'; end if;
end $$;
reset role;
update public.organization_memberships set active = true where user_id = '00000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
do $$
declare created public.firms; seen_revision integer; changed integer;
begin
  insert into public.firms (organization_id, name)
    values ('00000000-0000-4000-8000-000000000011', 'Admin firm') returning * into created;
  if created.created_by <> auth.uid() then raise exception 'Admin creation metadata wrong'; end if;
  select revision into seen_revision from public.firms where id = current_setting('test.firm_id')::uuid;
  update public.firms set name = 'Admin edit'
    where id = current_setting('test.firm_id')::uuid and revision = seen_revision;
  get diagnostics changed = row_count;
  if changed <> 1 or not exists (
    select from public.firms where id = current_setting('test.firm_id')::uuid
      and created_by = '00000000-0000-4000-8000-000000000001' and updated_by = auth.uid()
      and revision = seen_revision + 1
  ) then raise exception 'Admin update failed or changed creator'; end if;
  delete from public.firms where id = current_setting('test.firm_id')::uuid and revision = seen_revision;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Stale admin deletion succeeded'; end if;
  delete from public.firms where id = current_setting('test.firm_id')::uuid and revision = seen_revision + 1;
  get diagnostics changed = row_count;
  if changed <> 1 or exists (select from public.firms where id = current_setting('test.firm_id')::uuid)
  then raise exception 'Admin could not permanently delete firm'; end if;
  delete from public.firms where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Admin could not delete own firm'; end if;
end $$;
reset role;
rollback;
