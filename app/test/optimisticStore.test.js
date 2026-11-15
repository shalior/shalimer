const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createOptimisticStore } = require('../src/context/optimisticStore.js');

// A request the test settles by hand.
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function setup(initial = []) {
  let server = { todos: initial, tags: [] };
  const fetches = [];
  const store = createOptimisticStore({
    fetchSnapshot: () => {
      const d = deferred();
      fetches.push(d);
      return d.promise;
    },
    onError: () => {},
  });
  // Answers the oldest unanswered fetch with the current server state.
  const answerFetch = async () => {
    fetches.shift().resolve(server);
    await tick();
  };
  return {
    store,
    fetches,
    answerFetch,
    setServer: (todos) => {
      server = { todos, tags: [] };
    },
    titles: () => store.getState().todos.map((t) => t.title),
  };
}

const rename = (id, title) => (s, ref) => ({
  ...s,
  todos: s.todos.map((t) => (t.id === ref.todo(id) ? { ...t, title } : t)),
});

describe('optimisticStore', () => {
  it('shows a change at once and rolls it back when the request fails', async () => {
    const { store, answerFetch, titles } = setup();
    const p = store.load();
    await answerFetch();
    await p;

    const req = deferred();
    const done = store.mutate({
      apply: (s) => ({ ...s, todos: [...s.todos, { id: -1, title: 'new' }] }),
      commit: () => req.promise,
      undo: { apply: (s) => s, commit: async () => {} },
    });
    assert.deepEqual(titles(), ['new']);

    req.reject(new Error('offline'));
    await assert.rejects(done, /offline/);
    assert.deepEqual(titles(), []);
    assert.equal(await store.undo(), false, 'the failed change left an undo entry');
  });

  it('ignores a snapshot that lands while a change is being saved', async () => {
    const { store, fetches, answerFetch, setServer, titles } = setup([{ id: 1, title: 'old' }]);
    const p = store.load();
    await answerFetch();
    await p;

    const staleLoad = store.load();
    const req = deferred();
    const done = store.mutate({ apply: rename(1, 'new'), commit: () => req.promise });
    assert.equal(await store.load(), false, 'reloaded while a change was being saved');
    await answerFetch(); // the backend has not saved the rename yet
    assert.equal(await staleLoad, false);
    assert.deepEqual(titles(), ['new']);

    setServer([{ id: 1, title: 'new' }]);
    req.resolve();
    await done;
    assert.equal(fetches.length, 1, 'expected a reload once the queue drained');
    await answerFetch();
    assert.deepEqual(titles(), ['new']);
  });

  it('ignores a snapshot fetched before a change that has since been saved', async () => {
    const { store, answerFetch, setServer, titles } = setup([{ id: 1, title: 'old' }]);
    const p = store.load();
    await answerFetch();
    await p;

    const staleLoad = store.load();
    await store.mutate({ apply: rename(1, 'new'), commit: async () => {} });
    await answerFetch(); // fetched before the rename was saved
    assert.equal(await staleLoad, false);
    assert.deepEqual(titles(), ['new']);

    setServer([{ id: 1, title: 'new' }]);
    await answerFetch();
    assert.deepEqual(titles(), ['new']);
  });

  it('runs requests one at a time in the order the changes were made', async () => {
    const { store } = setup();
    const log = [];
    const first = deferred();
    const a = store.mutate({ commit: async () => { log.push('a start'); await first.promise; log.push('a end'); } });
    const b = store.mutate({ commit: async () => { log.push('b'); } });
    await tick();
    assert.deepEqual(log, ['a start']);
    first.resolve();
    await Promise.all([a, b]);
    assert.deepEqual(log, ['a start', 'a end', 'b']);
  });

  it('resolves a temporary id for requests queued before the record existed', async () => {
    const { store } = setup();
    const sent = [];
    const id = store.tempId();
    const create = store.mutate({
      commit: async (ref) => {
        ref.link('todo', id, 42);
      },
    });
    const patch = store.mutate({ commit: async (ref) => sent.push(ref.todo(id)) });
    await Promise.all([create, patch]);
    assert.deepEqual(sent, [42]);
    assert.equal(store.lookup('todo', id), 42);
  });

  it('fails requests for a record whose creation failed', async () => {
    const { store } = setup();
    const id = store.tempId();
    const create = store.mutate({ commit: async () => { throw new Error('rejected'); } });
    const patch = store.mutate({ commit: async (ref) => ref.todo(id) });
    await assert.rejects(create, /rejected/);
    await assert.rejects(patch, /not saved/);
  });

  it('undoes the latest change even before its request has finished', async () => {
    const { store } = setup();
    const log = [];
    const req = deferred();
    const done = store.mutate({
      commit: async () => { await req.promise; log.push('do'); },
      undo: { commit: async () => log.push('undo') },
    });
    const undone = store.undo();
    req.resolve();
    await done;
    assert.equal(await undone, true);
    assert.deepEqual(log, ['do', 'undo']);
  });

  it('skips the undo of a change whose request failed', async () => {
    const { store } = setup();
    const log = [];
    const done = store.mutate({
      commit: async () => { throw new Error('rejected'); },
      undo: { commit: async () => log.push('undo') },
    });
    const undone = store.undo();
    await assert.rejects(done, /rejected/);
    await undone;
    assert.deepEqual(log, []);
  });

  it('reaches a record re-created by undo through its old id', async () => {
    const { store } = setup();
    const sent = [];
    await store.mutate({
      commit: async () => {},
      undo: { commit: async (ref) => sent.push(ref.todo(7)) },
    });
    await store.mutate({
      commit: async () => {},
      undo: { commit: async (ref) => ref.link('todo', 7, 8) },
    });
    await store.undo(); // re-creates todo 7 as 8
    await store.undo();
    assert.deepEqual(sent, [8]);
  });

  it('tracks canUndo and pendingCount across mutate, settle, failure, and undo', async () => {
    const { store } = setup();
    assert.equal(store.canUndo(), false);
    assert.equal(store.pendingCount(), 0);

    const first = deferred();
    const p1 = store.mutate({
      apply: (s) => ({ ...s, todos: [...s.todos, { id: -1, title: 'one' }] }),
      commit: () => first.promise,
      undo: { apply: (s) => s, commit: async () => {} },
    });

    assert.equal(store.canUndo(), true);
    assert.equal(store.pendingCount(), 1);

    const failReq = deferred();
    const p2 = store.mutate({
      apply: (s) => s,
      commit: () => failReq.promise,
      undo: { apply: (s) => s, commit: async () => {} },
    });

    assert.equal(store.pendingCount(), 2);

    first.resolve();
    await p1;
    assert.equal(store.pendingCount(), 1);
    assert.equal(store.canUndo(), true);

    failReq.reject(new Error('boom'));
    await assert.rejects(p2, /boom/);
    assert.equal(store.pendingCount(), 0);
    // Still has first undo entry even after second request rolled back
    assert.equal(store.canUndo(), true);

    assert.equal(await store.undo(), true);
    assert.equal(store.canUndo(), false);
    assert.equal(store.pendingCount(), 0);
  });

  it('reset() clears cached state, undo history, and ignores stale in-flight requests and snapshots', async () => {
    let mode = 'a';
    let slowFetchResolve;
    const store = createOptimisticStore({
      fetchSnapshot: () => {
        if (mode === 'slow') {
          return new Promise((resolve) => { slowFetchResolve = resolve; });
        }
        const title = mode === 'a' ? 'Workspace A task' : 'Workspace B task';
        const id = mode === 'a' ? 1 : 99;
        return Promise.resolve({ todos: [{ id, title, done: false, subtasks: [], tags: [] }], tags: [] });
      },
      onError: () => {},
    });

    await store.load();
    assert.equal(store.getState().todos[0].title, 'Workspace A task');

    // Start a slow snapshot load and an in-flight mutation in Workspace A
    mode = 'slow';
    const staleLoadPromise = store.load();
    const slowMutate = deferred();
    const mutatePromise = store.mutate({
      apply: (s) => ({ ...s, todos: [{ id: -1, title: 'Unsaved A', done: false, subtasks: [], tags: [] }, ...s.todos] }),
      commit: () => slowMutate.promise,
      undo: { apply: (s) => s, commit: async () => {} },
    });
    assert.equal(store.canUndo(), true);
    assert.equal(store.pendingCount(), 1);

    // Switch workspace -> reset store
    store.reset();
    assert.equal(store.getState().todos.length, 0);
    assert.equal(store.canUndo(), false);
    assert.equal(store.pendingCount(), 0);

    // Load Workspace B data, then settle stale Workspace A load and mutation
    mode = 'b';
    await store.load();
    slowFetchResolve({ todos: [{ id: 77, title: 'Stale A', done: false, subtasks: [], tags: [] }], tags: [] });
    assert.equal(await staleLoadPromise, false);
    assert.deepEqual(store.getState().todos.map((t) => t.title), ['Workspace B task']);

    slowMutate.resolve({ ok: true });
    await mutatePromise;
    assert.equal(store.pendingCount(), 0);
    assert.equal(store.canUndo(), false);
  });
});
