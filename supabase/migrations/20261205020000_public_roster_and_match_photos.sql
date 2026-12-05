-- The public portal requests only photos needed for the visible roster/matches.
-- Records remain private in the main public_results response.
create function public.sea_mcm_roster_photos(player_keys text[])
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.id, p.record->'photo'), '{}'::jsonb)
  from public.sea_mcm_players p
  join public.sea_mcm_competitions c on c.id=p.competition_id and not c.archived
  join public.sea_mcm_teams t on t.competition_id=c.id
    and t.record->>'id'=p.record->>'teamId' and not t.archived
  where not p.archived
    and p.id=any(player_keys)
    and coalesce(p.record->>'photo','') <> ''
    and coalesce(array_length(player_keys,1),0) <= 200;
$$;

create function public.sea_mcm_match_team_photos(team_keys text[])
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id, t.record->'muralPhoto'), '{}'::jsonb)
  from public.sea_mcm_teams t
  join public.sea_mcm_competitions c on c.id=t.competition_id and not c.archived
  where not t.archived
    and t.id=any(team_keys)
    and coalesce(t.record->>'muralPhoto','') <> ''
    and coalesce(array_length(team_keys,1),0) <= 300;
$$;

revoke all on function public.sea_mcm_roster_photos(text[]),
  public.sea_mcm_match_team_photos(text[]) from public;
grant execute on function public.sea_mcm_roster_photos(text[]),
  public.sea_mcm_match_team_photos(text[]) to anon, authenticated;
