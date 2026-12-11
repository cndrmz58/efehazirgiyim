create table private.account_name_history (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  previous_first_name text,
  previous_last_name text,
  first_name text not null,
  last_name text not null
);

alter table private.account_name_history enable row level security;
revoke all on private.account_name_history from public, anon, authenticated, service_role;
revoke all on sequence private.account_name_history_id_seq from public, anon, authenticated, service_role;

create function private.record_account_name()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  previous_first jsonb;
  previous_last jsonb;
  current_first jsonb := new.raw_user_meta_data -> 'first_name';
  current_last jsonb := new.raw_user_meta_data -> 'last_name';
begin
  if tg_op = 'UPDATE' then
    previous_first := old.raw_user_meta_data -> 'first_name';
    previous_last := old.raw_user_meta_data -> 'last_name';
  end if;

  if current_first is not distinct from previous_first and current_last is not distinct from previous_last then
    return new;
  end if;

  if jsonb_typeof(current_first) is distinct from 'string'
    or jsonb_typeof(current_last) is distinct from 'string'
    or length(btrim(new.raw_user_meta_data ->> 'first_name')) not between 1 and 80
    or length(btrim(new.raw_user_meta_data ->> 'last_name')) not between 1 and 80
    or new.raw_user_meta_data ->> 'first_name' <> btrim(new.raw_user_meta_data ->> 'first_name')
    or new.raw_user_meta_data ->> 'last_name' <> btrim(new.raw_user_meta_data ->> 'last_name')
  then
    raise exception 'Invalid account name' using errcode = '23514';
  end if;

  insert into private.account_name_history (user_id, previous_first_name, previous_last_name, first_name, last_name)
  values (new.id, previous_first #>> '{}', previous_last #>> '{}',
          new.raw_user_meta_data ->> 'first_name', new.raw_user_meta_data ->> 'last_name');
  return new;
end;
$$;

revoke all on function private.record_account_name() from public, anon, authenticated, service_role;

create trigger record_account_name
  before insert or update of raw_user_meta_data on auth.users
  for each row execute function private.record_account_name();

create function public.account_name_history_ready()
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from pg_catalog.pg_trigger t
    where t.tgrelid = 'auth.users'::regclass
      and t.tgname = 'record_account_name'
      and t.tgfoid = 'private.record_account_name()'::regprocedure
      and t.tgenabled in ('O', 'A')
      and not t.tgisinternal
  );
$$;

revoke all on function public.account_name_history_ready() from public, anon, authenticated;
grant execute on function public.account_name_history_ready() to authenticated;

create function public.set_account_name(expected_user_id uuid, first_name text, last_name text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or auth.uid() is distinct from expected_user_id then
    raise exception 'Account does not match session' using errcode = '42501';
  end if;
  if not public.account_name_history_ready() then
    raise exception 'Account name history is unavailable' using errcode = '55000';
  end if;
  if first_name is null or last_name is null
    or length(btrim(first_name)) not between 1 and 80
    or length(btrim(last_name)) not between 1 and 80
    or first_name <> btrim(first_name) or last_name <> btrim(last_name)
  then
    raise exception 'Invalid account name' using errcode = '23514';
  end if;

  update auth.users
  set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) ||
    jsonb_build_object('first_name', first_name, 'last_name', last_name)
  where id = expected_user_id;
  if not found then
    raise exception 'Account not found' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.set_account_name(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_account_name(uuid, text, text) to authenticated;
