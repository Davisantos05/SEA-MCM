-- Execute como postgres. As contas e os campeonatos deste teste são revertidos.
do $test$
declare
  organizer_id uuid := gen_random_uuid();
  spectator_id uuid := gen_random_uuid();
  pending_id uuid := gen_random_uuid();
  competition_key text := 'sea-test-' || gen_random_uuid();
  organizer_claims text;
  competition jsonb := '{"id":"test","name":"Teste","order":1,"archived":false,"sport":"futsal","season":"verao","format":"liga","status":"Planejado","date":"","championId":null,"byes":[]}';
  changes jsonb;
  player jsonb;
  match jsonb;
begin
  if has_function_privilege('anon', 'public.sea_mcm_snapshot()', 'execute')
    or has_table_privilege('anon', 'public.sea_mcm_players', 'select') then
    raise exception 'Acesso anônimo indevido.';
  end if;

  insert into auth.users (id, email, email_confirmed_at) values
    (organizer_id, organizer_id || '@example.test', now()),
    (spectator_id, spectator_id || '@example.test', now()),
    (pending_id, pending_id || '@example.test', null);
  insert into public.sea_mcm_organizers (user_id) values (organizer_id), (pending_id);

  changes := replace(
    '[
      {"type":"teams","id":"team","record":{"id":"team","competitionKey":"TEST_KEY","name":"Azul","order":0,"archived":false,"className":"","captain":"","notes":""}},
      {"type":"players","id":"player","record":{"id":"player","competitionKey":"TEST_KEY","teamId":"team","name":"Ana","number":9,"photo":"data:image/jpeg;base64,/9j/4g==","order":0,"archived":false}},
      {"type":"matches","id":"match","record":{"id":"match","competitionKey":"TEST_KEY","teamA":"team","teamB":"other","date":"","time":"","order":0,"archived":false,"round":1,"status":"finished","scoreA":1,"scoreB":1,"goals":[{"teamId":"team","playerId":"player","name":"Ana"}],"kicks":[{"teamId":"team","playerId":"player","name":"Ana","converted":true}]}}
    ]', 'TEST_KEY', competition_key
  )::jsonb;

  organizer_claims := jsonb_build_object('sub', organizer_id, 'app_metadata', jsonb_build_object('provider','google'))::text;
  perform set_config('request.jwt.claims', organizer_claims, true);
  execute 'set local role authenticated';
  if public.sea_mcm_write(competition_key, null, competition, changes) <> 1 then
    raise exception 'Falha na criação.';
  end if;
  select record into player from public.sea_mcm_players where competition_id = competition_key;
  select record into match from public.sea_mcm_matches where competition_id = competition_key;
  if public.sea_mcm_snapshot()->>'organizer' is distinct from 'true'
    or player->>'photo' is distinct from 'data:image/jpeg;base64,/9j/4g=='
    or match->'goals'->0->>'name' is distinct from 'Ana'
    or match->'kicks'->0->>'converted' is distinct from 'true'
    or not exists (select 1 from public.sea_mcm_teams where competition_id = competition_key)
  then raise exception 'Os dados gravados ou o papel estão incorretos.'; end if;

  begin
    perform public.sea_mcm_write(competition_key, 0, competition, '[]');
    raise exception 'Uma revisão obsoleta foi aceita.';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.sea_mcm_write(competition_key, 1, competition, jsonb_set(changes, '{0,record,competitionKey}', '"outro"'));
    raise exception 'Uma alteração inconsistente foi aceita.';
  exception when check_violation then null;
  end;
  if not exists (select 1 from public.sea_mcm_competitions where id = competition_key and revision = 1) then
    raise exception 'A gravação parcial alterou a revisão.';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', spectator_id, 'app_metadata', jsonb_build_object('provider','google'))::text, true);
  if (public.sea_mcm_snapshot()->>'organizer')::boolean
    or not exists (select 1 from public.sea_mcm_competitions where id = competition_key) then
    raise exception 'As permissões de espectador estão incorretas.';
  end if;
  begin
    perform public.sea_mcm_write(competition_key, 1, competition, '[]');
    raise exception 'Espectador conseguiu gravar.';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.sea_mcm_organizers (user_id) values (spectator_id);
    raise exception 'Espectador conseguiu conceder privilégios.';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', pending_id, 'app_metadata', jsonb_build_object('provider','google'))::text, true);
  if exists (select 1 from public.sea_mcm_competitions where id = competition_key) then
    raise exception 'Conta sem confirmação conseguiu ler.';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', organizer_id, 'app_metadata', jsonb_build_object('provider','email'))::text, true);
  if exists (select 1 from public.sea_mcm_competitions where id = competition_key) then
    raise exception 'Uma conta de outro provedor conseguiu ler.';
  end if;

  perform set_config('request.jwt.claims', organizer_claims, true);
  if public.sea_mcm_write(competition_key, 1, competition || '{"archived":true}', '[]') <> 2 then
    raise exception 'Falha ao arquivar.';
  end if;
  if exists (select 1 from public.sea_mcm_players where competition_id = competition_key) then
    raise exception 'Registro de campeonato arquivado continua visível.';
  end if;

  execute 'reset role';
  update public.sea_mcm_organizers set active = false where user_id = organizer_id;
  execute 'set local role authenticated';
  if public.sea_mcm_snapshot()->>'organizer' is distinct from 'false' then
    raise exception 'A revogação do papel de organizador não foi aplicada.';
  end if;
  execute 'reset role';
  raise sqlstate 'ZX001';
exception when sqlstate 'ZX001' then null;
end;
$test$;
select 'Permissões, revisões e arquivamento verificados' as resultado;
