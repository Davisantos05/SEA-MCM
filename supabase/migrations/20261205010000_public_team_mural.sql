alter table public.sea_mcm_teams
  add constraint sea_mcm_mural_photo_valid check (
    not (record ? 'muralPhoto') or (
      jsonb_typeof(record->'muralPhoto') = 'string'
      and length(record->>'muralPhoto') <= 180000
      and record->>'muralPhoto' ~ '^(data:image/jpeg;base64,[A-Za-z0-9+/]+=*)?$'
    )
  );

-- Only photos explicitly uploaded for the public team mural are returned here.
create function public.sea_mcm_mural_photos(sport_id text, shift_name text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id, t.record->'muralPhoto'), '{}'::jsonb)
  from public.sea_mcm_teams t
  join public.sea_mcm_competitions c on c.id=t.competition_id
  where not t.archived and not c.archived
    and c.record->>'sport'=sport_id
    and (shift_name='' or c.record->>'shift'=shift_name)
    and coalesce(t.record->>'muralPhoto','') <> '';
$$;

revoke all on function public.sea_mcm_mural_photos(text,text) from public;
grant execute on function public.sea_mcm_mural_photos(text,text) to anon, authenticated;
