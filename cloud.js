/* Supabase autoriza e grava cada revisão do campeonato em uma transação. */
(function (root) {
  'use strict';

  const refreshInterval = 15000;

  function create(supabase, config) {
    const client = supabase.createClient(config.url, config.publishableKey, {
      auth: { flowType: 'pkce' }
    });
    let refreshCurrent;
    let writeGeneration = 0;

    function subscribe(user, handlers) {
      let running = false;
      let pending = false;
      let stopped = false;

      async function refresh() {
        if (stopped) return;
        if (running) {
          pending = true;
          return;
        }
        running = true;
        const generation = writeGeneration;
        try {
          const { data, error } = await client.rpc(user ? 'sea_mcm_snapshot' : 'sea_mcm_public_snapshot');
          if (stopped) return;
          if (error) throw error;
          if (generation !== writeGeneration) {
            pending = true;
            return;
          }
          const group = Object.fromEntries(
            ['competitions', 'teams', 'players', 'matches'].map(type =>
              [type, data[type].map(({ id, record }) => ({ id, data: () => record }))]
            )
          );
          const versions = new Map(data.competitions.map(({ record }) => [record.id, record.revision]));
          const orders = new Map(data.competitions.map(({ record }) => [record.id, record.order]));
          handlers.role(data.organizer === true);
          handlers.data(SeaData.join(group), versions, orders, true);
        } catch (error) {
          if (!stopped) handlers.error(error);
        } finally {
          running = false;
          if (pending) {
            pending = false;
            void refresh();
          }
        }
      }

      const initial = setTimeout(refresh, 0);
      const timer = setInterval(refresh, refreshInterval);
      const channel = user ? client.channel('sea-mcm-' + user.id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sea_mcm_competitions' }, refresh)
        .on('postgres_changes', {
          event: 'UPDATE', schema: 'public', table: 'sea_mcm_organizers', filter: 'user_id=eq.' + user.id
        }, refresh)
        .subscribe(status => {
          if (status === 'SUBSCRIBED') void refresh();
        }) : null;
      const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
      document.addEventListener('visibilitychange', onVisible);
      refreshCurrent = refresh;

      return () => {
        stopped = true;
        if (refreshCurrent === refresh) refreshCurrent = undefined;
        clearTimeout(initial);
        clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisible);
        if (channel) void client.removeChannel(channel);
      };
    }

    async function write(before, after, expected, order) {
      const change = SeaData.plan(before, after, order);
      if (change.changed.size > 450) {
        throw new Error('Mais de 450 registros mudariam de uma vez. Divida a operação em etapas.');
      }
      const types = Object.fromEntries(Object.entries(SeaData.collections).map(([type, name]) => [name, type]));
      const changes = Array.from(change.changed, ([path, record]) => {
        const [collection, id] = path.split('/');
        return { type: types[collection], id, record };
      });
      const { data, error } = await client.rpc('sea_mcm_write', {
        competition_key: change.rootPath.split('/')[1],
        expected_revision: expected,
        competition: change.root,
        changes
      });
      if (error) {
        if (error.code === 'PT409' || error.code === '42501') void refreshCurrent?.();
        throw error;
      }
      writeGeneration++;
      void refreshCurrent?.();
      return data;
    }

    async function statisticsPhotos(keys) {
      const {data, error} = await client.rpc('sea_mcm_statistics_photos',{player_keys:keys});
      if (error) throw error;
      return data;
    }
    async function rosterPhotos(keys) {
      const {data, error} = await client.rpc('sea_mcm_roster_photos',{player_keys:keys});
      if (error) throw error;
      return data;
    }
    async function matchTeamPhotos(keys) {
      const {data, error} = await client.rpc('sea_mcm_match_team_photos',{team_keys:keys});
      if (error) throw error;
      return data;
    }
    async function muralPhotos(sport, shift) {
      const {data, error} = await client.rpc('sea_mcm_mural_photos', {sport_id: sport, shift_name: shift});
      if (error) throw error;
      return data;
    }
    return { auth: client.auth, subscribe, write, statisticsPhotos, rosterPhotos, matchTeamPhotos, muralPhotos };
  }

  root.SeaCloud = { create };
})(globalThis);
