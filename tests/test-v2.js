const assert = require('node:assert/strict');
const { test } = require('node:test');
const logic = require('../logic');
const data = require('../data');

const [competition] = data.prepareBackup([{
  id: 'c1',
  nome: 'Interclasses',
  modalidade: 'Futsal',
  teams: [{ id: 'a', nome: 'Azul', players: ['Ana'] }, { id: 'b', nome: 'Bordô', players: ['Bia'] }],
  matches: [{ id: 'm1', a: 'a', b: 'b', sa: 1, sb: 1 }]
}], [{ id: 'futsal', name: 'Futsal', season: 'verao' }]);

test('preserva os placares e atribui IDs estáveis ao elenco antigo', () => {
  const player = competition.teams[0].players[0];
  assert.deepEqual(player, { id: 'legacy-p-0', name: 'Ana', number: null, photo: '' });
  assert.equal(competition.matches[0].status, 'finished');
  assert.equal(competition.matches[0].scoreA, 1);
  assert.equal(data.plan(null, competition, 1).changed.size, 5);
});

test('serializa apenas o placar editado e arquiva registros sem removê-los', () => {
  const edited = structuredClone(competition);
  edited.matches[0].scoreA = 2;
  assert.equal(data.plan(competition, edited, 1).changed.size, 1);
  const archived = data.plan(competition, null, 1);
  assert.equal(archived.root.archived, true);
  assert.equal(archived.changed.size, 5);
  assert.ok([...archived.changed.values()].every(record => record.archived === true));
});

test('reconstitui equipes, jogadores e partidas das consultas', () => {
  const plan = data.plan(null, competition, 1);
  const group = { competitions: [{ id: data.key('c1'), data: () => plan.root }], teams: [], players: [], matches: [] };
  const types = Object.fromEntries(Object.entries(data.collections).map(([type, name]) => [name, type]));
  for (const [path, record] of plan.changed) {
    const [collection, id] = path.split('/');
    group[types[collection]].push({ id, data: () => record });
  }
  assert.deepEqual(data.join(group), [competition]);
});

test('encerra a disputa quando a vantagem já não pode ser alcançada', () => {
  const match = { ...competition.matches[0], kicks: [] };
  for (let i = 0; i < 3; i++) {
    match.kicks.push({ teamId: 'a', converted: true }, { teamId: 'b', converted: false });
  }
  assert.deepEqual(logic.shootout(match), { scored: [3, 0], attempts: [3, 3], winner: 'a', nextTeam: null });
  assert.deepEqual(logic.winners([match]), ['a']);
});

test('na alternância após cinco cobranças, decide apenas após o par', () => {
  const match = { ...competition.matches[0], kicks: [] };
  for (let i = 0; i < 5; i++) {
    match.kicks.push({ teamId: 'a', converted: true }, { teamId: 'b', converted: true });
  }
  match.kicks.push({ teamId: 'a', converted: true });
  assert.equal(logic.winnerOf(match), null);
  assert.equal(logic.shootout(match).nextTeam, 'b');
  match.kicks.push({ teamId: 'b', converted: false });
  assert.equal(logic.winnerOf(match), 'a');
});

test('artilharia inclui os gols individuais e deixa as cobranças fora da contagem', () => {
  const demo = structuredClone(competition);
  demo.matches[0].goals = [{ teamId: 'a', playerId: 'legacy-p-0', name: 'Ana' }];
  demo.matches[0].kicks = [{ teamId: 'b', playerId: 'legacy-p-0', name: 'Bia', converted: true }];
  assert.deepEqual(logic.scorers(demo), [{ teamId: 'a', playerId: 'legacy-p-0', name: 'Ana', goals: 1 }]);
  assert.equal(data.photoSource('https://example.org/photo'), '');
  assert.equal(data.photoSource('data:image/svg+xml,<svg>'), '');
  assert.equal(data.photoSource('data:image/jpeg;base64,/9j/4g=='), 'data:image/jpeg;base64,/9j/4g==');
});
