-- Disposable migrated database only. Fixtures and mutations are rolled back.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test'),
  ('00000000-0000-4000-8000-000000000003', 'admin@example.test'),
  ('00000000-0000-4000-8000-000000000004', 'other@example.test'),
  ('00000000-0000-4000-8000-000000000005', null);
insert into public.organizations (id, name) values
  ('00000000-0000-4000-8000-000000000011', 'Notes A'),
  ('00000000-0000-4000-8000-000000000012', 'Notes B');
insert into public.organization_memberships (organization_id, user_id, role, active) values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'member', true),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000002', 'member', true),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000003', 'admin', true),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000004', 'admin', true),
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000005', 'member', true);

set local role anon;
do $$ begin
  if has_table_privilege(current_user, 'public.notes', 'SELECT')
    or has_table_privilege(current_user, 'public.notes', 'DELETE')
    or has_any_column_privilege(current_user, 'public.notes', 'INSERT, UPDATE')
  then raise exception 'Anonymous note privileges exposed'; end if;
  begin
    perform count(*) from public.notes;
    raise exception 'Anonymous note read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.notes (organization_id, title, description)
    values ('00000000-0000-4000-8000-000000000011', 'Anon', 'Anon');
    raise exception 'Anonymous note insert succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare created public.notes; changed integer; field text; expression text;
begin
  insert into public.notes (organization_id, title, description)
  values ('00000000-0000-4000-8000-000000000011', E' \tTitle\n', E'\n Description \t')
  returning * into created;
  perform set_config('test.note_id', created.id::text, true);
  if created.title <> 'Title' or created.description <> 'Description'
    or created.created_by <> auth.uid() or created.author_email <> 'owner@example.test'
    or created.revision <> 1 or created.created_at <> now() or created.updated_at <> now()
  then raise exception 'Incorrect note content or server metadata'; end if;

  begin
    insert into public.notes (organization_id, title, description)
    values ('00000000-0000-4000-8000-000000000012', 'Foreign', 'Foreign');
    raise exception 'Cross-organization insert succeeded';
  exception when insufficient_privilege then null;
  end;

  for field, expression in
    select * from (values
      ('id', '''00000000-0000-4000-8000-000000000099''::uuid'),
      ('created_by', '''00000000-0000-4000-8000-000000000002''::uuid'),
      ('author_email', '''forged@example.test'''),
      ('created_at', '''2000-01-01''::timestamptz'),
      ('updated_at', '''2000-01-01''::timestamptz'),
      ('revision', '42')
    ) as forged(field, expression)
  loop
    begin
      execute format('insert into public.notes (organization_id, title, description, %I) values (%L, %L, %L, %s)',
        field, created.organization_id, 'Forged', 'Forged', expression);
      raise exception 'Client forged insert field %', field;
    exception when insufficient_privilege then null;
    end;
    begin
      execute format('update public.notes set %I = %s where id = %L', field, expression, created.id);
      raise exception 'Client forged update field %', field;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    update public.notes set organization_id = '00000000-0000-4000-8000-000000000012' where id = created.id;
    raise exception 'Client changed note organization';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.notes (organization_id, title, description) values (created.organization_id, E' \t\n', 'valid');
    raise exception 'Blank title accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.notes (organization_id, title, description) values (created.organization_id, 'valid', E' \n\t');
    raise exception 'Blank description accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.notes (organization_id, title, description) values (created.organization_id, repeat('x', 201), 'valid');
    raise exception 'Overlong title accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.notes (organization_id, title, description) values (created.organization_id, 'valid', repeat('x', 10001));
    raise exception 'Overlong description accepted';
  exception when check_violation then null;
  end;
  begin
    update public.notes set title = E'\n ' where id = created.id;
    raise exception 'Blank title update accepted';
  exception when check_violation then null;
  end;
  insert into public.notes (organization_id, title, description)
    values (created.organization_id, repeat('x', 200), repeat('y', 10000));

  update public.notes set title = E' Edited \n', description = E'\tNew text '
    where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 1 or not exists (
    select from public.notes where id = created.id and revision = 2 and title = 'Edited'
      and description = 'New text' and created_at = created.created_at
      and created_by = created.created_by and author_email = created.author_email
  ) then raise exception 'Owner update failed or changed metadata'; end if;
  update public.notes set title = 'stale' where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Stale update succeeded'; end if;
  delete from public.notes where id = created.id and revision = 1;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Stale delete succeeded'; end if;
end $$;

-- Other members and admins can create their own, but cannot change the owner's note.
do $$
declare actor text; created public.notes; changed integer;
begin
  foreach actor in array array['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'] loop
    perform set_config('request.jwt.claim.sub', actor, true);
    if (select count(*) from public.notes where id = current_setting('test.note_id')::uuid) <> 1
    then raise exception 'Active member cannot read owner note'; end if;
    update public.notes set title = 'forged' where id = current_setting('test.note_id')::uuid;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Non-owner updated note'; end if;
    delete from public.notes where id = current_setting('test.note_id')::uuid;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'Non-owner deleted note'; end if;
    insert into public.notes (organization_id, title, description)
      values ('00000000-0000-4000-8000-000000000011', 'Own', 'Own') returning * into created;
    if created.created_by <> auth.uid() then raise exception 'Wrong author'; end if;
    update public.notes set title = 'Own edit' where id = created.id and revision = 1;
    get diagnostics changed = row_count;
    if changed <> 1 then raise exception 'Member or admin cannot edit own note'; end if;
    delete from public.notes where id = created.id and revision = 2;
    get diagnostics changed = row_count;
    if changed <> 1 then raise exception 'Member or admin cannot delete own note'; end if;
  end loop;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
do $$
declare changed integer;
begin
  if exists (select from public.notes) then raise exception 'Cross-organization read succeeded'; end if;
  update public.notes set title = 'foreign' where id = current_setting('test.note_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Cross-organization update succeeded'; end if;
  delete from public.notes where id = current_setting('test.note_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Cross-organization delete succeeded'; end if;
  begin
    insert into public.notes (organization_id, title, description)
    values ('00000000-0000-4000-8000-000000000011', 'Foreign', 'Foreign');
    raise exception 'Cross-organization insert succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
do $$ begin
  begin
    insert into public.notes (organization_id, title, description)
    values ('00000000-0000-4000-8000-000000000011', 'No email', 'No email');
    raise exception 'Author without email created a note';
  exception when check_violation then null;
  end;
end $$;

reset role;
-- The trigger also preserves immutable fields for writes outside the browser grants.
do $$
declare field text; expression text;
begin
  for field, expression in
    select * from (values
      ('id', '''00000000-0000-4000-8000-000000000099''::uuid'),
      ('organization_id', '''00000000-0000-4000-8000-000000000012''::uuid'),
      ('created_by', '''00000000-0000-4000-8000-000000000002''::uuid'),
      ('author_email', '''forged@example.test'''),
      ('created_at', '''2000-01-01''::timestamptz')
    ) as forged(field, expression)
  loop
    begin
      execute format('update public.notes set %I = %s where id = %L',
        field, expression, current_setting('test.note_id')::uuid);
      raise exception 'Trigger allowed immutable field change: %', field;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
update auth.users set email = 'changed@example.test' where id = '00000000-0000-4000-8000-000000000001';
update public.organization_memberships set active = false where user_id = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare changed integer;
begin
  if exists (select from public.notes) then raise exception 'Inactive author read notes'; end if;
  begin
    insert into public.notes (organization_id, title, description)
    values ('00000000-0000-4000-8000-000000000011', 'Inactive', 'Inactive');
    raise exception 'Inactive author created a note';
  exception when insufficient_privilege then null;
  end;
  update public.notes set title = 'inactive' where id = current_setting('test.note_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Inactive author updated note'; end if;
  delete from public.notes where id = current_setting('test.note_id')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Inactive author deleted note'; end if;
end $$;

reset role;
update public.organization_memberships set active = true where user_id = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare changed integer;
begin
  if (select author_email from public.notes where id = current_setting('test.note_id')::uuid) <> 'owner@example.test'
  then raise exception 'Author email snapshot changed'; end if;
  update public.notes set description = 'After email change' where id = current_setting('test.note_id')::uuid and revision = 2;
  get diagnostics changed = row_count;
  if changed <> 1 or (select author_email from public.notes where id = current_setting('test.note_id')::uuid) <> 'owner@example.test'
  then raise exception 'Update did not preserve author email snapshot'; end if;
  delete from public.notes where id = current_setting('test.note_id')::uuid and revision = 3;
  get diagnostics changed = row_count;
  if changed <> 1 or exists (select from public.notes where id = current_setting('test.note_id')::uuid)
  then raise exception 'Owner could not permanently delete note'; end if;
end $$;
reset role;
rollback;
