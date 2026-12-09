/* Serialização dos registros e migração dos backups da versão local. */
(function (root) {
  'use strict';

  const collections = {
    competitions: 'sea_mcm_competitions',
    teams: 'sea_mcm_teams',
    players: 'sea_mcm_players',
    matches: 'sea_mcm_matches',
    admins: 'sea_mcm_organizers'
  };
  const list = value => Array.isArray(value) ? value : [];
  const key = (...parts) => encodeURIComponent(JSON.stringify(parts));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function prepareBackup(items, sports) {
    return list(items).filter(c => c && typeof c === 'object').map((c, index) => {
      const sport = sports.find(s => s.id === c.sport || s.name === c.modalidade ||
        (c.modalidade === 'FIFA' && s.id === 'fifa')) || sports[0];
      return {
        id: String(c.id || 'legacy-c-' + index),
        name: String(c.name || c.nome || 'Campeonato'),
        sport: sport.id,
        season: sport.season,
        format: ['mata-mata','grupos'].includes(c.format) ? c.format : 'liga',
        shift: c.shift || '',
        date: c.date || c.data || '',
        status: c.status || 'Planejado',
        championId: c.championId || null,
        byes: list(c.byes),
        teams: list(c.teams).map((t, i) => ({
          id: String(t.id || 'legacy-t-' + i),
          name: String(t.name || t.nome || 'Equipe'),
          className: String(t.className || ''),
          pool: t.pool || '',
          muralPhoto: teamPhotoSource(t.muralPhoto),
          captain: String(t.captain || ''),
          notes: String(t.notes || ''),
          players: list(t.players).filter(Boolean).map((p, j) => ({
            id: String(p.id || 'legacy-p-' + j),
            name: String(p.name || p.nome || (typeof p === 'string' ? p : 'Jogador')),
            publicName: typeof p.publicName === 'string' ? p.publicName.trim().slice(0,60) : '',
            number: Number.isInteger(p.number) ? p.number : null,
            photo: typeof p.photo === 'string' ? p.photo : ''
          }))
        })),
        matches: list(c.matches).map((m, i) => {
          const scoreA = Number.isInteger(m.scoreA) ? m.scoreA : m.sa != null ? Number(m.sa) : null;
          const scoreB = Number.isInteger(m.scoreB) ? m.scoreB : m.sb != null ? Number(m.sb) : null;
          const status = m.status || (scoreA !== null && scoreB !== null ? 'finished' : 'scheduled');
          return {
            id: String(m.id || 'legacy-m-' + i),
            stage: m.stage || '',
            round: Number(m.round) || 1,
            teamA: String(m.teamA || m.a || ''),
            teamB: String(m.teamB || m.b || ''),
            date: m.date || '',
            time: m.time || '',
            status,
            scoreA: status === 'scheduled' ? null : scoreA,
            scoreB: status === 'scheduled' ? null : scoreB,
            goals: list(m.goals),
            kicks: list(m.kicks),
            cards: list(m.cards).filter(card => card && ['yellow','red'].includes(card.type) && card.teamId && card.playerId),
            playerOfMatch: m.playerOfMatch && m.playerOfMatch.teamId && m.playerOfMatch.playerId
              ? {teamId:String(m.playerOfMatch.teamId),playerId:String(m.playerOfMatch.playerId),name:String(m.playerOfMatch.name||'')}
              : null
          };
        })
      };
    });
  }

  function photoSource(photo, maxLength = 24000) {
    return typeof photo === 'string' && photo.length <= maxLength &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo) ? photo : '';
  }

  const teamPhotoSource = photo => photoSource(photo, 180000);
  const prepareTeamPhoto = file => preparePhoto(file, 760, 180000);

  async function preparePhoto(file, maxSide = 160, maxLength = 24000) {
    if (!file || !/^image\/(?:jpeg|png|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
      throw new Error('Use uma imagem JPEG, PNG ou WebP de até 8 MB.');
    }
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.78, 0.6, 0.45, 0.3]) {
        const photo = canvas.toDataURL('image/jpeg', quality);
        if (photoSource(photo, maxLength)) return photo;
      }
      throw new Error('Escolha uma foto com menos detalhes.');
    } finally {
      image.close();
    }
  }

  function records(competition) {
    const entries = new Map();
    if (!competition) return entries;
    function add(type, parts, data, order) {
      const docId = key(competition.id, ...parts);
      const path = collections[type] + '/' + docId;
      if (entries.has(path)) throw new Error('O backup contém identificadores duplicados.');
      entries.set(path, { ...data, order, competitionKey: key(competition.id), archived: false });
    }
    competition.teams.forEach(({ players, ...team }, teamOrder) => {
      add('teams', [team.id], team, teamOrder);
      players.forEach((player, playerOrder) => add('players', [team.id, player.id],
        { ...player, teamId: team.id }, playerOrder));
    });
    competition.matches.forEach((match, index) => add('matches', [match.id],
      { ...match, goals: list(match.goals), kicks: list(match.kicks) }, index));
    return entries;
  }

  function plan(before, after, order) {
    const competition = after || before;
    const { teams, matches, ...metadata } = competition;
    const next = records(after);
    const changed = new Map();
    const previous = records(before);
    for (const [path, record] of previous) {
      if (!next.has(path)) changed.set(path, { ...record, archived: true });
    }
    for (const [path, record] of next) {
      if (!same(previous.get(path), record)) changed.set(path, record);
    }
    return { rootPath: collections.competitions + '/' + key(competition.id),
      root: { ...metadata, order, archived: !after }, changed };
  }

  function join(snapshots) {
    const unpack = type => [...snapshots[type]].filter(doc => !doc.data().archived)
      .map(doc => ({ ...doc.data(), key: doc.id }))
      .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
    const competitions = unpack('competitions');
    const teams = unpack('teams');
    const players = unpack('players');
    const matches = unpack('matches');
    return competitions.map(({ revision, key, order, archived, ...c }) => ({
      ...c,
      teams: teams.filter(t => t.competitionKey === key).map(
        ({ key: teamKey, competitionKey, archived, order, ...team }) => ({
          ...team, players: players.filter(p => p.competitionKey === key && p.teamId === team.id)
            .map(({ key, competitionKey, teamId, archived, order, ...player }) => player)
        })),
      matches: matches.filter(m => m.competitionKey === key)
        .map(({ key, competitionKey, archived, order, ...match }) => match)
    }));
  }

  const api = { collections, prepareBackup, preparePhoto, photoSource, prepareTeamPhoto, teamPhotoSource, plan, join, key, same };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SeaData = api;
})(globalThis);
