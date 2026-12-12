create table if not exists public.shared_app_state (
  id text primary key check (id = 'active'),
  data jsonb not null,
  revision bigint not null check (revision > 0),
  updated_at timestamptz not null default now()
);

alter table public.shared_app_state enable row level security;

drop policy if exists "Authenticated users can read shared state" on public.shared_app_state;
drop policy if exists "Anyone can read shared state" on public.shared_app_state;
create policy "Anyone can read shared state"
  on public.shared_app_state for select
  to anon, authenticated
  using (true);

revoke all on public.shared_app_state from anon, authenticated;
grant select on public.shared_app_state to anon, authenticated;

drop function if exists public.claim_display_id(text);
drop function if exists public.initialize_shared_app_state(jsonb);
drop function if exists public.save_shared_app_state(bigint, jsonb);

drop table if exists public.profiles;

create or replace function public.initialize_shared_app_state(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_state public.shared_app_state%rowtype;
begin
  if p_data is null
    or jsonb_typeof(p_data) <> 'object'
    or jsonb_typeof(p_data -> 'group') <> 'object'
    or jsonb_typeof(p_data -> 'members') <> 'array'
    or jsonb_typeof(p_data -> 'handovers') <> 'array'
    or jsonb_typeof(p_data -> 'parties') <> 'array' then
    raise exception 'invalid_app_data';
  end if;

  insert into public.shared_app_state (id, data, revision)
  values ('active', p_data, 1)
  on conflict (id) do nothing;

  select * into current_state
  from public.shared_app_state
  where id = 'active';

  return jsonb_build_object('data', current_state.data, 'revision', current_state.revision);
end;
$$;

create or replace function public.save_shared_app_state(
  p_expected_revision bigint,
  p_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_state public.shared_app_state%rowtype;
begin
  if p_data is null
    or jsonb_typeof(p_data) <> 'object'
    or jsonb_typeof(p_data -> 'group') <> 'object'
    or jsonb_typeof(p_data -> 'members') <> 'array'
    or jsonb_typeof(p_data -> 'handovers') <> 'array'
    or jsonb_typeof(p_data -> 'parties') <> 'array' then
    raise exception 'invalid_app_data';
  end if;

  update public.shared_app_state
  set data = p_data,
      revision = revision + 1,
      updated_at = now()
  where id = 'active'
    and revision = p_expected_revision
  returning * into saved_state;

  if not found then
    raise exception 'sync_conflict';
  end if;

  return jsonb_build_object('data', saved_state.data, 'revision', saved_state.revision);
end;
$$;

revoke all on function public.initialize_shared_app_state(jsonb) from public, anon, authenticated;
revoke all on function public.save_shared_app_state(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.initialize_shared_app_state(jsonb) to anon, authenticated;
grant execute on function public.save_shared_app_state(bigint, jsonb) to anon, authenticated;

do $$
begin
  alter publication supabase_realtime add table public.shared_app_state;
exception
  when duplicate_object then null;
end;
$$;
