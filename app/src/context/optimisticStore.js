// Holds the todos and tags the UI shows and applies changes to them optimistically.
//
// The state is the last server snapshot with every pending mutation applied on
// top. A mutation shows at once; its requests then wait their turn on a serial
// queue, so the backend sees changes in the order the user made them. A failed
// request drops its mutation from the pending list, which is the rollback.
//
// The store does not reload while a mutation is in flight, and drops a snapshot
// that lands while one is, so a reload can never hide a change that is still
// being saved. When the queue drains the store reloads, and that snapshot
// replaces the pending mutations.
//
// Records created optimistically get negative temporary ids. Every id goes
// through `ref` (`ref.todo(id)`, `ref.subtask(id)`, `ref.tag(id)`), which follows
// links from temporary ids to the real ones, and from deleted records to the
// copies undo re-created. So acting on a todo before the backend has created it,
// or undoing past a delete, still reaches the right record.
//
// Undo entries are pushed when the mutation starts, so undo always targets the
// latest action even if its request has not finished. Undo runs on the same
// queue, after the request it reverts. If that request failed, the undo does
// nothing.

const KINDS = ['todo', 'subtask', 'tag'];

export function createOptimisticStore({ fetchSnapshot, onError }) {
  let snapshot = { todos: [], tags: [] };
  let pending = [];
  let state = snapshot;
  let inFlight = 0;
  let loadSeq = 0;
  let generation = 0;
  let queue = Promise.resolve();
  let nextTempId = -1;
  const links = new Map();
  const undoStack = [];
  const listeners = new Set();

  function follow(kind, id) {
    let cur = id;
    while (links.has(`${kind}:${cur}`)) cur = links.get(`${kind}:${cur}`);
    return cur;
  }

  // apply() sees unsaved records under their temporary ids.
  const viewRef = Object.fromEntries(KINDS.map((kind) => [kind, (id) => follow(kind, id)]));

  // commit() may only send ids the backend knows.
  const commitRef = Object.fromEntries(
    KINDS.map((kind) => [
      kind,
      (id) => {
        const real = follow(kind, id);
        if (real < 0) throw new Error(`The ${kind} was not saved.`);
        return real;
      },
    ])
  );
  commitRef.link = (kind, from, to) => {
    links.set(`${kind}:${from}`, to);
    recompute();
  };

  function notify() {
    for (const listener of listeners) listener();
  }

  function recompute() {
    state = pending.reduce((s, op) => op.apply(s, viewRef), snapshot);
    notify();
  }

  function drop(op) {
    if (!pending.includes(op)) return;
    pending = pending.filter((p) => p !== op);
    recompute();
  }

  function settle() {
    inFlight--;
    notify();
    if (inFlight === 0) load().catch(onError);
  }

  // Shows apply(state, ref) at once and queues commit(ref). Resolves with
  // commit's result, or rejects after rolling back. `undo` is a mutation too.
  // An undo entry is marked dead when the mutation it reverts fails.
  function mutate(spec) {
    const { apply, commit, undo } = spec;
    const opGen = generation;
    const op = { apply };
    const entry = undo ? { ...undo, dead: false } : null;
    if (entry) undoStack.push(entry);

    inFlight++;
    if (apply) {
      pending = [...pending, op];
      recompute();
    } else {
      notify();
    }
    const result = queue.then(() => {
      if (opGen !== generation || spec.dead) return undefined;
      return commit(commitRef);
    });
    queue = result.catch(() => {});

    return result.then(
      (value) => {
        if (opGen !== generation) return value;
        if (spec.dead) drop(op);
        settle();
        return value;
      },
      (err) => {
        if (opGen !== generation) throw err;
        drop(op);
        if (entry) {
          entry.dead = true;
          const i = undoStack.indexOf(entry);
          if (i >= 0) {
            undoStack.splice(i, 1);
            notify();
          }
        }
        settle();
        throw err;
      }
    );
  }

  // Resolves to false when there is nothing to undo.
  async function undo() {
    const entry = undoStack.pop();
    if (!entry) return false;
    notify();
    await mutate(entry);
    return true;
  }

  // Resolves to true if the snapshot was applied, false if it was skipped or
  // outdated. A mutation that settles during the fetch starts a newer load.
  async function load() {
    if (inFlight > 0) return false;
    const opGen = generation;
    const seq = ++loadSeq;
    const next = await fetchSnapshot();
    if (opGen !== generation || seq !== loadSeq || inFlight > 0) return false;
    snapshot = next;
    pending = [];
    recompute();
    return true;
  }

  // Discards all cached data, pending mutations, temp-id links, and undo
  // history, e.g. when switching workspaces.
  function reset() {
    generation++;
    loadSeq++;
    snapshot = { todos: [], tags: [] };
    pending = [];
    state = snapshot;
    inFlight = 0;
    queue = Promise.resolve();
    links.clear();
    undoStack.length = 0;
    notify();
  }

  return {
    getState: () => state,
    canUndo: () => undoStack.length > 0,
    pendingCount: () => inFlight,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tempId: () => nextTempId--,
    lookup: follow,
    ref: viewRef,
    mutate,
    undo,
    load,
    reset,
  };
}
