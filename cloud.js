/* O painel escreve somente após a confirmação da revisão no Firestore. */
(function (root) {
  'use strict';

  function create(firebase, cfg, emulator) {
    const app = firebase.initializeApp(emulator ? { ...cfg, projectId: 'demo-sea-mcm' } : cfg);
    const auth = app.auth();
    const firestore = app.firestore();
    if (emulator) {
      auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
      firestore.useEmulator('127.0.0.1', 8080);
    }

    function subscribe(user, handlers) {
      const snapshots = {};
      const types = ['competitions', 'teams', 'players', 'matches'];
      const stops = types.map(type => firestore.collection(SeaData.collections[type])
        .where('archived', '==', false)
        .onSnapshot({ includeMetadataChanges: true }, snapshot => {
          snapshots[type] = snapshot;
        }, handlers.error));
      stops.push(firestore.onSnapshotsInSync(() => {
        if (!types.every(type => snapshots[type])) return;
        const docs = Object.fromEntries(types.map(type => [type, snapshots[type].docs]));
        const versions = new Map(docs.competitions.map(doc => [doc.data().id, doc.data().revision]));
        const orders = new Map(docs.competitions.map(doc => [doc.data().id, doc.data().order]));
        const ready = types.every(type => !snapshots[type].metadata.fromCache);
        handlers.data(SeaData.join(docs), versions, orders, ready);
      }));
      stops.push(firestore.collection(SeaData.collections.admins).doc(user.uid)
        .onSnapshot({ includeMetadataChanges: true }, snapshot => {
          handlers.role(!snapshot.metadata.fromCache && snapshot.data()?.active === true);
        }, handlers.error));
      return () => stops.forEach(stop => stop());
    }

    async function write(before, after, expected, order) {
      const change = SeaData.plan(before, after, order);
      if (change.changed.size > 450) {
        throw new Error('Mais de 450 registros mudariam de uma vez. Divida a operação em etapas.');
      }
      const rootRef = firestore.doc(change.rootPath);
      return firestore.runTransaction(async transaction => {
        const current = await transaction.get(rootRef);
        if ((current.exists ? current.data().revision : null) !== expected) {
          const err = new Error('Outro dispositivo alterou este campeonato. Reabra o formulário e revise os dados.');
          err.code = 'sea/conflict';
          throw err;
        }
        const revision = (expected ?? 0) + 1;
        transaction.set(rootRef, { ...change.root, revision });
        for (const [path, record] of change.changed) transaction.set(firestore.doc(path), record);
        return revision;
      });
    }
    return { auth, subscribe, write };
  }

  root.SeaCloud = { create };
})(globalThis);
