alter table public.sea_mcm_matches
  add constraint sea_mcm_match_events check (
    ((not (record ? 'cards')) or
      (jsonb_typeof(record->'cards') = 'array' and jsonb_array_length(record->'cards') <= 300))
    and ((not (record ? 'playerOfMatch')) or record->'playerOfMatch' = 'null'::jsonb
      or jsonb_typeof(record->'playerOfMatch') = 'object')
  );

create or replace function sea_mcm_private.public_results()
returns jsonb
language sql stable security definer set search_path = '' as $$
with c as (
 select id, revision, record from public.sea_mcm_competitions where not archived
), t as (
 select t.id,t.competition_id,t.record from public.sea_mcm_teams t
 join c on c.id=t.competition_id where not t.archived
), p as (
 select p.id,p.competition_id,p.record,
 coalesce(nullif(left(btrim(p.record->>'publicName'),60),''),
   'Jogador '||(case when (p.record->>'order') ~ '^[0-9]{1,6}$'
     then (p.record->>'order')::int+1 else 1 end)::text) as alias
 from public.sea_mcm_players p join c on c.id=p.competition_id
 where not p.archived and exists(select 1 from t where t.competition_id=p.competition_id
   and t.record->>'id'=p.record->>'teamId')
), m as (
 select m.id,m.competition_id,m.record from public.sea_mcm_matches m
 join c on c.id=m.competition_id where not m.archived
)
select jsonb_build_object(
 'competitions',coalesce((select jsonb_agg(jsonb_build_object('id',id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(record) as e(k,v)
    where k in ('id','name','sport','season','format','shift','date','status','championId','byes','order','archived'))
   || jsonb_build_object('revision',revision))) from c),'[]'::jsonb),
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(record) as e(k,v)
    where k in ('id','name','className','pool','order','competitionKey','archived'))
   || jsonb_build_object('captain','','notes',''))) from t),'[]'::jsonb),
 'players',coalesce((select jsonb_agg(jsonb_build_object('id',id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(record) as e(k,v)
    where k in ('id','number','teamId','order','competitionKey','archived'))
   || jsonb_build_object('name',alias,'photo',''))) from p),'[]'::jsonb),
 'matches',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'record',
   (select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) from jsonb_each(m.record) as e(k,v)
    where k in ('id','round','stage','teamA','teamB','date','time','status','scoreA','scoreB','order','competitionKey','archived'))
   || jsonb_build_object(
     'goals',coalesce((select jsonb_agg(jsonb_build_object('teamId',g->'teamId','playerId',g->'playerId',
       'minute',g->'minute','name',coalesce((select p.alias from p where p.competition_id=m.competition_id
       and p.record->>'teamId'=g->>'teamId' and p.record->>'id'=g->>'playerId' limit 1),'Jogador')) order by ord)
       from jsonb_array_elements(case when jsonb_typeof(m.record->'goals')='array'
       then m.record->'goals' else '[]'::jsonb end) with ordinality as e(g,ord)),'[]'::jsonb),
     'kicks',coalesce((select jsonb_agg(jsonb_build_object('teamId',g->'teamId','playerId',g->'playerId',
       'converted',g->'converted','name',coalesce((select p.alias from p where p.competition_id=m.competition_id
       and p.record->>'teamId'=g->>'teamId' and p.record->>'id'=g->>'playerId' limit 1),'Jogador')) order by ord)
       from jsonb_array_elements(case when jsonb_typeof(m.record->'kicks')='array'
       then m.record->'kicks' else '[]'::jsonb end) with ordinality as e(g,ord)),'[]'::jsonb),
     'cards',coalesce((select jsonb_agg(jsonb_build_object('teamId',g->'teamId','playerId',g->'playerId',
       'type',g->'type','name',coalesce((select p.alias from p where p.competition_id=m.competition_id
       and p.record->>'teamId'=g->>'teamId' and p.record->>'id'=g->>'playerId' limit 1),'Jogador')) order by ord)
       from jsonb_array_elements(case when jsonb_typeof(m.record->'cards')='array'
       then m.record->'cards' else '[]'::jsonb end) with ordinality as e(g,ord)),'[]'::jsonb),
     'playerOfMatch',case when jsonb_typeof(m.record->'playerOfMatch')='object' then
       jsonb_build_object('teamId',m.record->'playerOfMatch'->'teamId',
         'playerId',m.record->'playerOfMatch'->'playerId',
         'name',coalesce((select p.alias from p where p.competition_id=m.competition_id
           and p.record->>'teamId'=(m.record->'playerOfMatch')->>'teamId'
           and p.record->>'id'=(m.record->'playerOfMatch')->>'playerId' limit 1),'Jogador'))
       else 'null'::jsonb end
   ))) from m),'[]'::jsonb),
 'organizer',false
);
$$;
