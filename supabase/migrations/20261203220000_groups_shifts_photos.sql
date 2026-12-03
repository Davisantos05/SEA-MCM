alter table public.sea_mcm_competitions drop constraint sea_mcm_competition_record;
alter table public.sea_mcm_competitions add constraint sea_mcm_competition_record check (
    (jsonb_typeof(record) = 'object'
      and length(record->>'id') between 1 and 128
      and length(record->>'name') between 1 and 90
      and jsonb_typeof(record->'order') = 'number'
      and (record->>'order')::numeric >= 0
      and record->>'format' in ('liga', 'mata-mata', 'grupos')
      and record->>'status' in ('Planejado', 'Em andamento', 'Concluído')
      and record->>'date' ~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      and jsonb_array_length(record->'byes') <= 500
      and ((record->>'season' = 'verao' and record->>'sport' in ('futsal', 'volei', 'basquete', 'queimada'))
        or (record->>'season' = 'inverno' and record->>'sport' in
          ('tenis-mesa', 'xadrez', 'fifa', 'rocket-league', 'dama', 'domino', 'ludo', 'uno')))) is true
  );
CREATE OR REPLACE FUNCTION sea_mcm_private.public_results()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with c as (
 select id, revision, record from public.sea_mcm_competitions where not archived
), t as (
 select t.id,t.competition_id,t.record from public.sea_mcm_teams t join c on c.id=t.competition_id where not t.archived
), p as (
 select p.id,p.competition_id,p.record,
 case when jsonb_typeof(p.record->'number')='number' then 'Camisa '||(p.record->>'number')
 else 'Jogador '||(case when (p.record->>'order') ~ '^[0-9]{1,6}$' then (p.record->>'order')::int+1 else 1 end)::text end as alias
 from public.sea_mcm_players p join c on c.id=p.competition_id
 where not p.archived and exists(select 1 from t where t.competition_id=p.competition_id and t.record->>'id'=p.record->>'teamId')
), m as (
 select m.id,m.competition_id,m.record from public.sea_mcm_matches m join c on c.id=m.competition_id where not m.archived
)
select jsonb_build_object(
 'competitions',coalesce((select jsonb_agg(jsonb_build_object('id',id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(record) as e(k,v) where k in ('id','name','sport','season','format','shift','date','status','championId','byes','order','archived')) || jsonb_build_object('revision',revision))) from c),'[]'::jsonb),
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(record) as e(k,v) where k in ('id','name','className','pool','order','competitionKey','archived')) || jsonb_build_object('captain','','notes',''))) from t),'[]'::jsonb),
 'players',coalesce((select jsonb_agg(jsonb_build_object('id',id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(record) as e(k,v) where k in ('id','number','teamId','order','competitionKey','archived')) || jsonb_build_object('name',alias,'photo',''))) from p),'[]'::jsonb),
 'matches',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(m.record) as e(k,v) where k in ('id','round','stage','teamA','teamB','date','time','status','scoreA','scoreB','order','competitionKey','archived'))
   || jsonb_build_object('goals',coalesce((select jsonb_agg(jsonb_build_object('teamId',g->'teamId','playerId',g->'playerId','minute',g->'minute','name',coalesce((select p.alias from p where p.competition_id=m.competition_id and p.record->>'teamId'=g->>'teamId' and p.record->>'id'=g->>'playerId' limit 1),'Jogador')) order by ord) from jsonb_array_elements(case when jsonb_typeof(m.record->'goals')='array' then m.record->'goals' else '[]'::jsonb end) with ordinality as e(g,ord)),'[]'::jsonb),
   'kicks',coalesce((select jsonb_agg(jsonb_build_object('teamId',g->'teamId','playerId',g->'playerId','converted',g->'converted','name',coalesce((select p.alias from p where p.competition_id=m.competition_id and p.record->>'teamId'=g->>'teamId' and p.record->>'id'=g->>'playerId' limit 1),'Jogador')) order by ord) from jsonb_array_elements(case when jsonb_typeof(m.record->'kicks')='array' then m.record->'kicks' else '[]'::jsonb end) with ordinality as e(g,ord)),'[]'::jsonb)))) from m),'[]'::jsonb),
 'organizer',false)
$function$
;

-- Return only requested thumbnails of players appearing in a live or finished scoring table.
create or replace function sea_mcm_private.statistics_photos(player_keys text[])
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(p.id,p.record->'photo'),'{}'::jsonb)
 from public.sea_mcm_players p
 join public.sea_mcm_competitions c on c.id=p.competition_id and not c.archived
 join public.sea_mcm_teams t on t.competition_id=c.id and t.record->>'id'=p.record->>'teamId' and not t.archived
 where not p.archived and p.id=any(player_keys) and c.record->>'sport' in ('futsal','fifa','rocket-league')
 and coalesce(p.record->>'photo','') <> '' and exists (
 select 1 from public.sea_mcm_matches m cross join lateral jsonb_array_elements(m.record->'goals') g
 where m.competition_id=c.id and not m.archived and m.record->>'status' in ('live','finished')
 and g->>'teamId'=p.record->>'teamId' and g->>'playerId'=p.record->>'id');
$$;
create or replace function public.sea_mcm_statistics_photos(player_keys text[])
returns jsonb language sql stable set search_path='' as $$ select sea_mcm_private.statistics_photos(player_keys); $$;
revoke all on function sea_mcm_private.statistics_photos(text[]), public.sea_mcm_statistics_photos(text[]) from public;
grant execute on function sea_mcm_private.statistics_photos(text[]), public.sea_mcm_statistics_photos(text[]) to anon, authenticated;
