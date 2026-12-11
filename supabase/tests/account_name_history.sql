-- Run against a disposable, migrated Supabase database as its owner.
begin;

insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000091', '{}'),
  ('00000000-0000-4000-8000-000000000092', '{"first_name":"Ece","last_name":"Can"}');

update auth.users set raw_user_meta_data = '{"first_name":"Ada","last_name":"Yılmaz"}'
where id = '00000000-0000-4000-8000-000000000091';
update auth.users set raw_user_meta_data = '{"first_name":"Deniz","last_name":"Kaya"}'
where id = '00000000-0000-4000-8000-000000000091';
update auth.users set raw_user_meta_data = raw_user_meta_data || '{"other":"value"}'
where id = '00000000-0000-4000-8000-000000000091';

do $$ begin
  if (select count(*) from private.account_name_history where user_id = '00000000-0000-4000-8000-000000000091') <> 2
    or (select count(*) from private.account_name_history where user_id = '00000000-0000-4000-8000-000000000092') <> 1
    or not exists (
      select from private.account_name_history
      where user_id = '00000000-0000-4000-8000-000000000091'
        and previous_first_name = 'Ada' and previous_last_name = 'Yılmaz'
        and first_name = 'Deniz' and last_name = 'Kaya' and changed_at is not null
    )
  then raise exception 'Name history is incomplete or contains unrelated changes'; end if;

  begin
    update auth.users set raw_user_meta_data = '{"first_name":"","last_name":"Kaya"}'
    where id = '00000000-0000-4000-8000-000000000091';
    raise exception 'Invalid name accepted';
  exception when check_violation then null;
  end;
  begin
    update auth.users set raw_user_meta_data = '{"first_name":"Deniz"}'
    where id = '00000000-0000-4000-8000-000000000091';
    raise exception 'Name deletion accepted';
  exception when check_violation then null;
  end;
  if (select count(*) from private.account_name_history where user_id = '00000000-0000-4000-8000-000000000091') <> 2
    or (select raw_user_meta_data ->> 'first_name' from auth.users where id = '00000000-0000-4000-8000-000000000091') <> 'Deniz'
  then raise exception 'Invalid updates changed data or history'; end if;
end $$;

select set_config('test.account_name_history_oid', 'private.account_name_history'::regclass::oid::text, true);
set local role anon;
do $$ begin
  if has_table_privilege(current_user, current_setting('test.account_name_history_oid')::oid, 'SELECT')
    or has_function_privilege(current_user, 'public.account_name_history_ready()', 'EXECUTE')
    or has_function_privilege(current_user, 'public.set_account_name(uuid,text,text)', 'EXECUTE')
  then raise exception 'Anonymous access exposed'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000091', true);
do $$ begin
  if not public.account_name_history_ready()
    or has_table_privilege(current_user, 'private.account_name_history', 'SELECT,INSERT,UPDATE,DELETE')
    or has_sequence_privilege(current_user, 'private.account_name_history_id_seq', 'USAGE')
    or has_function_privilege(current_user, 'private.record_account_name()', 'EXECUTE')
  then raise exception 'History protection or readiness check failed'; end if;
  begin
    perform public.set_account_name('00000000-0000-4000-8000-000000000092', 'Yanlış', 'Hesap');
    raise exception 'Cross-account name update accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_account_name('00000000-0000-4000-8000-000000000091', ' ', 'Kaya');
    raise exception 'Invalid RPC name accepted';
  exception when check_violation then null;
  end;
  perform public.set_account_name('00000000-0000-4000-8000-000000000091', 'Deniz', 'Yeni');
end $$;
reset role;

alter table auth.users disable trigger record_account_name;
set local role authenticated;
do $$ begin
  if public.account_name_history_ready() then raise exception 'Disabled trigger reported ready'; end if;
  begin
    perform public.set_account_name('00000000-0000-4000-8000-000000000091', 'Kayıt', 'Engellendi');
    raise exception 'Update allowed without history';
  exception when sqlstate '55000' then null;
  end;
end $$;
reset role;
alter table auth.users enable trigger record_account_name;

delete from auth.users where id = '00000000-0000-4000-8000-000000000091';
do $$ begin
  if (select count(*) from private.account_name_history where user_id = '00000000-0000-4000-8000-000000000091') <> 3
  then raise exception 'History did not survive account deletion'; end if;
end $$;
rollback;
