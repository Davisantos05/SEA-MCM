const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const {
  collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch
} = require('firebase/firestore');
const data = require('../data');

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!['127.0.0.1:8080', 'localhost:8080'].includes(host)) throw new Error('Execute no emulador local do Firestore.');

const google = { email_verified: true, firebase: { sign_in_provider: 'google.com' } };
const cid = 'rules-' + require('node:crypto').randomUUID();
const competition = {
  id: cid, name: 'Interclasses', date: '2026-11-30', sport: 'futsal', season: 'verao', format: 'mata-mata',
  status: 'Em andamento', championId: null, byes: [], teams: [], matches: []
};
const match = {
  id: 'm', teamA: 'a', teamB: 'b', status: 'finished', date: '', time: '', scoreA: 1, scoreB: 1, round: 1,
  goals: [], kicks: []
};
const initial = data.plan(null, competition, 1);
const matchPath = data.collections.matches + '/' + data.key(cid, match.id);
const matchRecord = { ...match, competitionKey: data.key(cid), order: 0, archived: false };
const rolePath = data.collections.admins + '/organizer';
const notAuthorized = data.collections.admins + '/spectator';

test('protege dados, privilégios, placares e alterações concorrentes no Firestore', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-sea-mcm',
    firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync('firestore.rules', 'utf8') }
  });
  try {
    await env.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), rolePath), { active: true });
    });
    const admin = env.authenticatedContext('organizer', google).firestore();
    const spectator = env.authenticatedContext('spectator', google).firestore();
    const unverified = env.authenticatedContext('unverified', { ...google, email_verified: false }).firestore();
    const anonymous = env.unauthenticatedContext().firestore();
    const visible = db => query(collection(db, data.collections.competitions), where('archived', '==', false));

    await assertFails(setDoc(doc(spectator, initial.rootPath), { ...initial.root, revision: 1 }));
    await assertFails(setDoc(doc(spectator, notAuthorized), { active: true }));
    await assertFails(getDoc(doc(spectator, rolePath)));
    await assertSucceeds(getDoc(doc(spectator, notAuthorized)));
    await assertFails(getDocs(visible(anonymous)));
    await assertFails(getDocs(visible(unverified)));

    const create = writeBatch(admin);
    create.set(doc(admin, initial.rootPath), { ...initial.root, revision: 1 });
    create.set(doc(admin, matchPath), matchRecord);
    await assertSucceeds(create.commit());
    assert.equal((await assertSucceeds(getDocs(visible(spectator)))).docs.some(d => d.data().id === cid), true);
    await assertFails(getDocs(collection(spectator, data.collections.competitions)));
    await assertFails(updateDoc(doc(spectator, matchPath), { scoreA: 9 }));
    await assertFails(updateDoc(doc(admin, matchPath), { scoreA: 2 }));

    const invalid = writeBatch(admin);
    invalid.update(doc(admin, initial.rootPath), { revision: 2 });
    invalid.update(doc(admin, matchPath), { scoreA: -1 });
    await assertFails(invalid.commit());

    const valid = writeBatch(admin);
    valid.update(doc(admin, initial.rootPath), { revision: 2 });
    valid.update(doc(admin, matchPath), {
      goals: [{ teamId: 'a', playerId: 'p', name: 'Ana', minute: 4 }],
      kicks: [{ teamId: 'a', playerId: 'p', name: 'Ana', converted: true }]
    });
    await assertSucceeds(valid.commit());
    await assertFails(updateDoc(doc(admin, initial.rootPath), { revision: 2 }));
    await assertFails(deleteDoc(doc(admin, matchPath)));

    const archive = writeBatch(admin);
    archive.update(doc(admin, initial.rootPath), { revision: 3, archived: true });
    archive.update(doc(admin, matchPath), { archived: true });
    await assertSucceeds(archive.commit());
    await assertFails(getDoc(doc(spectator, matchPath)));
    assert.equal((await assertSucceeds(getDoc(doc(admin, initial.rootPath)))).data().archived, true);
  } finally {
    await env.cleanup();
  }
});
