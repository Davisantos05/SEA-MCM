/* Funções puras, testáveis em Node e no navegador. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SeaLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function standings(teams, matches) {
    const rows = (teams || []).map(t => ({id:t.id, name:t.name, className:t.className||'', p:0,j:0,v:0,e:0,d:0,gf:0,gc:0,sg:0}));
    for (const m of matches || []) {
      if (m.status !== 'finished') continue;
      const a = rows.find(t => t.id === m.teamA), b = rows.find(t => t.id === m.teamB);
      const sa = m.scoreA, sb = m.scoreB;
      if (!a || !b || !Number.isInteger(sa) || !Number.isInteger(sb) || sa<0 || sb<0) continue;
      a.j++; b.j++; a.gf+=sa; b.gf+=sb; a.gc+=sb; b.gc+=sa;
      if (sa > sb) { a.v++; a.p+=3; b.d++; }
      else if (sa < sb) { b.v++; b.p+=3; a.d++; }
      else { a.e++; b.e++; a.p++; b.p++; }
    }
    for (const r of rows) r.sg=r.gf-r.gc;
    rows.sort((a,b)=>b.p-a.p || b.v-a.v || b.sg-a.sg || b.gf-a.gf || a.name.localeCompare(b.name,'pt-BR'));
    return rows;
  }
  function roundRobin(ids) {
    if (!Array.isArray(ids) || ids.length < 2 || new Set(ids).size !== ids.length) return [];
    const arr = [...ids];
    if (arr.length % 2) arr.push(null);
    const result = [];
    for (let r=0;r<arr.length-1;r++) {
      for (let j=0;j<arr.length/2;j++) {
        const a=arr[j], b=arr[arr.length-1-j];
        if(a!==null&&b!==null) result.push({round:r+1,teamA:r%2===0?a:b,teamB:r%2===0?b:a});
      }
      arr.splice(1,0,arr.pop());
    }
    return result;
  }
  function eliminationPairs(ids, round=1) {
    const matches=[],byes=[];
    for(let i=0;i<ids.length;i+=2){
      if(ids[i+1]) matches.push({round,teamA:ids[i],teamB:ids[i+1]});
      else byes.push({round,teamId:ids[i]});
    }
    return {matches,byes};
  }
  const goalSports = ['futsal', 'fifa', 'rocket-league'];
  const penaltySports = ['futsal', 'fifa'];

  function shootout(match) {
    const scored = [0, 0], attempts = [0, 0];
    const teams = [match.teamA, match.teamB];
    for (const kick of match.kicks || []) {
      const side = attempts[0] === attempts[1] ? 0 : 1;
      if (kick.teamId !== teams[side]) return { scored, attempts, nextTeam: null, winner: null };
      attempts[side]++;
      if (kick.converted) scored[side]++;
    }
    let winner = null;
    for (const side of [0, 1]) {
      const other = 1 - side;
      const early = Math.min(...attempts) < 5 && scored[side] > scored[other] + 5 - attempts[other];
      const completePair = attempts[0] === attempts[1] && attempts[side] >= 5 && scored[side] > scored[other];
      if (early || completePair) winner = teams[side];
    }
    return { scored, attempts, winner, nextTeam: winner ? null : teams[attempts[0] === attempts[1] ? 0 : 1] };
  }

  function winnerOf(match) {
    if (match.status !== 'finished' || !Number.isInteger(match.scoreA) || !Number.isInteger(match.scoreB)) return null;
    if (match.scoreA > match.scoreB) return match.teamA;
    if (match.scoreB > match.scoreA) return match.teamB;
    return shootout(match).winner;
  }

  function winners(matches) {
    const ids = matches.map(winnerOf);
    return ids.some(winner => !winner) ? null : ids;
  }

  function scorers(competition) {
    const rows = new Map();
    for (const match of competition.matches) {
      if (match.status === 'scheduled') continue;
      for (const goal of match.goals || []) {
        const key = JSON.stringify([goal.teamId, goal.playerId]);
        if (!rows.has(key)) rows.set(key, { teamId: goal.teamId, playerId: goal.playerId, name: goal.name, goals: 0 });
        rows.get(key).goals++;
      }
    }
    return [...rows.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name, 'pt-BR'));
  }

  return { standings, roundRobin, eliminationPairs, goalSports, penaltySports, shootout, winnerOf, winners, scorers };
});
