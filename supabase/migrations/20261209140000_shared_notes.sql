create table public.notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  title text not null check (char_length(title) between 1 and 200),
  description text not null check (char_length(description) between 1 and 10000),
  created_by uuid not null references auth.users (id),
  author_email text not null check (author_email ~ '[^[:space:]]'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision > 0)
);

create index notes_organization_created_idx on public.notes (organization_id, created_at desc, id);

create function private.stamp_note_record()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.title := regexp_replace(new.title, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new.description := regexp_replace(new.description, '^[[:space:]]+|[[:space:]]+$', '', 'g');

  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.created_by := auth.uid();
    select u.email into new.author_email from auth.users u where u.id = new.created_by;
    if new.created_by is null or new.author_email is null or new.author_email !~ '[^[:space:]]' then
      raise exception 'An authenticated author with an email is required' using errcode = '23514';
    end if;
    new.created_at := now();
    new.revision := 1;
  else
    if new.id is distinct from old.id
      or new.organization_id is distinct from old.organization_id
      or new.created_by is distinct from old.created_by
      or new.author_email is distinct from old.author_email
      or new.created_at is distinct from old.created_at then
      raise exception 'Note identity, scope and author cannot change' using errcode = '42501';
    end if;
    new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.stamp_note_record() from public, anon, authenticated;

create trigger stamp_note_record before insert or update on public.notes
  for each row execute function private.stamp_note_record();

alter table public.notes enable row level security;
revoke all on public.notes from public, anon, authenticated, service_role;
grant select, delete on public.notes to authenticated;
grant insert (organization_id, title, description) on public.notes to authenticated;
grant update (title, description) on public.notes to authenticated;

create policy read_notes on public.notes for select to authenticated
  using (private.has_active_membership(organization_id, false));
create policy insert_notes on public.notes for insert to authenticated
  with check (created_by = (select auth.uid()) and private.has_active_membership(organization_id, false));
create policy update_notes on public.notes for update to authenticated
  using (created_by = (select auth.uid()) and private.has_active_membership(organization_id, false))
  with check (created_by = (select auth.uid()) and private.has_active_membership(organization_id, false));
create policy delete_notes on public.notes for delete to authenticated
  using (created_by = (select auth.uid()) and private.has_active_membership(organization_id, false));
