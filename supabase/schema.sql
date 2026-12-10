create table if not exists public.shared_app_state (
  id smallint primary key check (id = 1),
  state jsonb not null,
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.shared_app_state (id, state)
values (
  1,
  '{"teams":[],"players":[],"matches":[],"sets":[],"setLineups":[],"rallies":[],"contacts":[],"timeouts":[]}'::jsonb
)
on conflict (id) do nothing;

create table if not exists public.app_editor_emails (
  email text primary key check (email = lower(trim(email)))
);

alter table public.app_editor_emails enable row level security;
revoke all on public.app_editor_emails from anon, authenticated;

create or replace function public.is_shared_app_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_editor_emails
    where email = lower(auth.jwt() ->> 'email')
  );
$$;

revoke all on function public.is_shared_app_editor() from public;
grant execute on function public.is_shared_app_editor() to anon, authenticated;

alter table public.shared_app_state enable row level security;

drop policy if exists "Anyone can read shared match data" on public.shared_app_state;
create policy "Anyone can read shared match data"
  on public.shared_app_state for select
  to anon, authenticated
  using (true);

drop policy if exists "Signed-in editors can update shared match data" on public.shared_app_state;
create policy "Signed-in editors can update shared match data"
  on public.shared_app_state for update
  to authenticated
  using (public.is_shared_app_editor())
  with check (public.is_shared_app_editor());

grant select on public.shared_app_state to anon, authenticated;
grant update on public.shared_app_state to authenticated;

create or replace function public.save_shared_app_state(
  p_state jsonb,
  p_expected_revision bigint
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  next_revision bigint;
begin
  if not public.is_shared_app_editor() then
    raise exception 'An authorized editor account is required to update shared match data.';
  end if;

  update public.shared_app_state
  set state = p_state,
      revision = revision + 1,
      updated_at = now()
  where id = 1
    and revision = p_expected_revision
  returning revision into next_revision;

  if next_revision is null then
    raise exception 'SHARED_STATE_CONFLICT';
  end if;

  return next_revision;
end;
$$;

revoke all on function public.save_shared_app_state(jsonb, bigint) from public;
grant execute on function public.save_shared_app_state(jsonb, bigint) to authenticated;

alter publication supabase_realtime add table public.shared_app_state;
