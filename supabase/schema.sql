create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_id text not null unique,
  created_at timestamptz not null default now(),
  constraint profiles_display_id_length check (char_length(display_id) between 1 and 32),
  constraint profiles_display_id_no_whitespace check (display_id !~ '[[:space:][:cntrl:]]')
);

create table if not exists public.shared_app_state (
  id text primary key check (id = 'active'),
  data jsonb not null,
  revision bigint not null check (revision > 0),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.shared_app_state enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Authenticated users can read shared state" on public.shared_app_state;
create policy "Authenticated users can read shared state"
  on public.shared_app_state for select
  to authenticated
  using (exists (
    select 1 from public.profiles
    where user_id = (select auth.uid())
  ));

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
revoke all on public.shared_app_state from anon, authenticated;
grant select on public.shared_app_state to authenticated;

create or replace function public.claim_display_id(p_display_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_id text;
  claimed_id text;
begin
  if auth.uid() is null or auth.role() <> 'authenticated' then
    raise exception 'authentication_required';
  end if;

  if p_display_id is null
    or char_length(p_display_id) not between 1 and 32
    or p_display_id ~ '[[:space:][:cntrl:]]' then
    raise exception 'invalid_display_id';
  end if;

  select display_id into current_id
  from public.profiles
  where user_id = auth.uid();

  if current_id is not null then
    return current_id;
  end if;

  insert into public.profiles (user_id, display_id)
  values (auth.uid(), p_display_id)
  on conflict do nothing
  returning display_id into claimed_id;

  if claimed_id is not null then
    return claimed_id;
  end if;

  select display_id into current_id
  from public.profiles
  where user_id = auth.uid();

  if current_id is not null then
    return current_id;
  end if;

  raise exception 'display_id_taken';
end;
$$;

create or replace function public.initialize_shared_app_state(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_state public.shared_app_state%rowtype;
begin
  if auth.uid() is null or auth.role() <> 'authenticated' then
    raise exception 'authentication_required';
  end if;
  if not exists (select 1 from public.profiles where user_id = auth.uid()) then
    raise exception 'display_id_required';
  end if;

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
  if auth.uid() is null or auth.role() <> 'authenticated' then
    raise exception 'authentication_required';
  end if;
  if not exists (select 1 from public.profiles where user_id = auth.uid()) then
    raise exception 'display_id_required';
  end if;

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

revoke all on function public.claim_display_id(text) from public, anon;
revoke all on function public.initialize_shared_app_state(jsonb) from public, anon;
revoke all on function public.save_shared_app_state(bigint, jsonb) from public, anon;
grant execute on function public.claim_display_id(text) to authenticated;
grant execute on function public.initialize_shared_app_state(jsonb) to authenticated;
grant execute on function public.save_shared_app_state(bigint, jsonb) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.shared_app_state;
exception
  when duplicate_object then null;
end;
$$;
