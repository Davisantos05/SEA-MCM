create schema sea_mcm_private;
revoke all on schema sea_mcm_private from public;
grant usage on schema sea_mcm_private to authenticated;

create table public.sea_mcm_organizers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active boolean not null default true
);

create table public.sea_mcm_competitions (
  id text primary key check (length(id) between 1 and 1600),
  revision integer not null check (revision > 0),
  archived boolean not null,
  record jsonb not null,
  constraint sea_mcm_competition_record check (
    (jsonb_typeof(record) = 'object'
      and length(record->>'id') between 1 and 128
      and length(record->>'name') between 1 and 90
      and jsonb_typeof(record->'order') = 'number'
      and (record->>'order')::numeric >= 0
      and record->>'format' in ('liga', 'mata-mata')
      and record->>'status' in ('Planejado', 'Em andamento', 'Concluído')
      and record->>'date' ~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      and jsonb_array_length(record->'byes') <= 500
      and ((record->>'season' = 'verao' and record->>'sport' in ('futsal', 'volei', 'basquete'))
        or (record->>'season' = 'inverno' and record->>'sport' in
          ('tenis-mesa', 'xadrez', 'fifa', 'rocket-league', 'dama', 'domino', 'ludo', 'uno')))) is true
  )
);

create table public.sea_mcm_teams (
  competition_id text not null references public.sea_mcm_competitions(id),
  id text not null check (length(id) between 1 and 1600),
  archived boolean not null,
  record jsonb not null,
  primary key (competition_id, id),
  constraint sea_mcm_team_record check (
    (jsonb_typeof(record) = 'object'
      and length(record->>'id') between 1 and 128
      and length(record->>'name') between 1 and 70
      and length(record->>'className') <= 50
      and length(record->>'captain') <= 70
      and length(record->>'notes') <= 500
      and jsonb_typeof(record->'order') = 'number'
      and (record->>'order')::numeric >= 0) is true
  )
);

create table public.sea_mcm_players (
  competition_id text not null references public.sea_mcm_competitions(id),
  id text not null check (length(id) between 1 and 3500),
  archived boolean not null,
  record jsonb not null,
  primary key (competition_id, id),
  constraint sea_mcm_player_record check (
    (jsonb_typeof(record) = 'object'
      and length(record->>'id') between 1 and 128
      and length(record->>'teamId') between 1 and 128
      and length(record->>'name') between 1 and 80
      and jsonb_typeof(record->'order') = 'number'
      and (record->>'order')::numeric >= 0
      and (record->'number' = 'null'::jsonb or
        (jsonb_typeof(record->'number') = 'number' and record->>'number' ~ '^[0-9]{1,3}$'))
      and length(record->>'photo') <= 24000
      and record->>'photo' ~ '^(data:image/jpeg;base64,[A-Za-z0-9+/]+=*)?$') is true
  )
);

create table public.sea_mcm_matches (
  competition_id text not null references public.sea_mcm_competitions(id),
  id text not null check (length(id) between 1 and 1600),
  archived boolean not null,
  record jsonb not null,
  primary key (competition_id, id),
  constraint sea_mcm_match_record check (
    (jsonb_typeof(record) = 'object'
      and length(record->>'id') between 1 and 128
      and length(record->>'teamA') between 1 and 128
      and length(record->>'teamB') between 1 and 128
      and record->>'teamA' <> record->>'teamB'
      and record->>'date' ~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      and record->>'time' ~ '^([0-9]{2}:[0-9]{2})?$'
      and jsonb_typeof(record->'order') = 'number'
      and (record->>'order')::numeric >= 0
      and jsonb_typeof(record->'round') = 'number'
      and (record->>'round')::integer between 1 and 2000
      and record->>'status' in ('scheduled', 'live', 'finished')
      and jsonb_array_length(record->'goals') <= 1998
      and jsonb_array_length(record->'kicks') <= 200
      and case when record->>'status' = 'scheduled' then
        record->'scoreA' = 'null'::jsonb and record->'scoreB' = 'null'::jsonb
        and jsonb_array_length(record->'goals') = 0
      else
        jsonb_typeof(record->'scoreA') = 'number' and record->>'scoreA' ~ '^[0-9]{1,3}$'
        and jsonb_typeof(record->'scoreB') = 'number' and record->>'scoreB' ~ '^[0-9]{1,3}$'
        and jsonb_array_length(record->'goals') <= (record->>'scoreA')::integer + (record->>'scoreB')::integer
      end
      and (jsonb_array_length(record->'kicks') = 0 or
        (record->>'status' = 'finished' and record->'scoreA' = record->'scoreB'))) is true
  )
);

create function sea_mcm_private.is_viewer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((auth.jwt()->'app_metadata'->>'provider') = 'google', false)
    and exists (
      select 1 from auth.users
      where id = auth.uid() and email_confirmed_at is not null
    );
$$;

create function sea_mcm_private.is_organizer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select sea_mcm_private.is_viewer() and exists (
    select 1 from public.sea_mcm_organizers
    where user_id = auth.uid() and active
  );
$$;

revoke all on function sea_mcm_private.is_viewer() from public, anon, authenticated;
revoke all on function sea_mcm_private.is_organizer() from public, anon, authenticated;
grant execute on function sea_mcm_private.is_viewer() to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'sea_mcm_organizers', 'sea_mcm_competitions', 'sea_mcm_teams', 'sea_mcm_players', 'sea_mcm_matches'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
  end loop;

  foreach table_name in array array['sea_mcm_teams', 'sea_mcm_players', 'sea_mcm_matches'] loop
    execute format('create policy sea_mcm_viewer on public.%I for select to authenticated
      using (not archived and exists (
        select 1 from public.sea_mcm_competitions parent where parent.id = %I.competition_id
      ))', table_name, table_name);
  end loop;
end;
$$;

create policy sea_mcm_viewer on public.sea_mcm_competitions for select to authenticated
using (not archived and (select sea_mcm_private.is_viewer()));

create policy sea_mcm_organizer_self on public.sea_mcm_organizers for select to authenticated
using (user_id = (select auth.uid()) and (select sea_mcm_private.is_viewer()));

create function public.sea_mcm_snapshot()
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'competitions', coalesce((select jsonb_agg(jsonb_build_object('id', id,
      'record', record || jsonb_build_object('revision', revision))) from public.sea_mcm_competitions), '[]'::jsonb),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'record', record)) from public.sea_mcm_teams), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'record', record)) from public.sea_mcm_players), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'record', record)) from public.sea_mcm_matches), '[]'::jsonb),
    'organizer', exists(select 1 from public.sea_mcm_organizers where active)
  );
$$;

create function sea_mcm_private.write_competition(
  competition_key text, expected_revision integer, competition jsonb, changes jsonb
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  new_revision integer;
  table_name text;
  entry jsonb;
  payload jsonb;
  competition_archived boolean;
begin
  if not sea_mcm_private.is_organizer() then
    raise insufficient_privilege using message = 'Ação exclusiva de organizador.';
  end if;

  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 450
    or octet_length(changes::text) > 12000000
    or jsonb_typeof(competition->'archived') is distinct from 'boolean'
  then
    raise check_violation using message = 'Registro inválido ou quantidade de alterações acima do limite.';
  end if;
  competition_archived := (competition->>'archived')::boolean;

  if expected_revision is null then
    if competition_archived then
      raise check_violation using message = 'Um campeonato novo precisa estar ativo.';
    end if;
    insert into public.sea_mcm_competitions (id, revision, archived, record)
    values (competition_key, 1, false, competition)
    on conflict (id) do nothing
    returning revision into new_revision;
  else
    update public.sea_mcm_competitions as current_record
    set revision = current_record.revision + 1, archived = competition_archived, record = competition
    where current_record.id = competition_key and current_record.revision = expected_revision
      and not current_record.archived and current_record.record->'id' = competition->'id'
      and current_record.record->'order' = competition->'order'
    returning revision into new_revision;
  end if;
  if new_revision is null then
    raise sqlstate 'PT409' using message = 'Outro dispositivo alterou este campeonato. Reabra o formulário e revise os dados.';
  end if;

  for entry in select value from jsonb_array_elements(changes) loop
    table_name := case entry->>'type'
      when 'teams' then 'sea_mcm_teams'
      when 'players' then 'sea_mcm_players'
      when 'matches' then 'sea_mcm_matches'
    end;
    payload := entry->'record';
    if table_name is null or payload->>'competitionKey' is distinct from competition_key
      or jsonb_typeof(payload->'archived') is distinct from 'boolean'
      or (competition_archived and not (payload->>'archived')::boolean)
    then
      raise check_violation using message = 'O registro não pertence ao campeonato ou está inválido.';
    end if;
    execute format(
      'insert into public.%I as current_record (competition_id, id, archived, record)
       values ($1, $2, ($3->>''archived'')::boolean, $3)
       on conflict (competition_id, id) do update
       set archived = excluded.archived, record = excluded.record
       where not current_record.archived and current_record.record->''id'' = excluded.record->''id''
         and current_record.record->''teamId'' is not distinct from excluded.record->''teamId''
       returning id', table_name)
      into table_name using competition_key, entry->>'id', payload;
    if table_name is null then
      raise check_violation using message = 'O registro está arquivado ou seu identificador foi alterado.';
    end if;
  end loop;
  return new_revision;
end;
$$;

create function public.sea_mcm_write(
  competition_key text, expected_revision integer, competition jsonb, changes jsonb
)
returns integer
language sql security invoker set search_path = ''
as $$
  select sea_mcm_private.write_competition(competition_key, expected_revision, competition, changes);
$$;

revoke all on function sea_mcm_private.write_competition(text, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.sea_mcm_write(text, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.sea_mcm_snapshot() from public, anon, authenticated;
grant execute on function sea_mcm_private.write_competition(text, integer, jsonb, jsonb) to authenticated;
grant execute on function public.sea_mcm_write(text, integer, jsonb, jsonb) to authenticated;
grant execute on function public.sea_mcm_snapshot() to authenticated;

-- Realtime sends an invalidation so the portal can reload a consistent snapshot.
-- Archived competitions are also detected on the next scheduled refresh.
alter publication supabase_realtime add table public.sea_mcm_competitions, public.sea_mcm_organizers;
