// Version stays 4 so a later extension eval does not wrap dispatch again.

const VERSION = 4;
const MAX_LOG = 40;
const MAX_DEPTH = 8;
const MAX_ITEMS = 80;
const MAX_FIBERS = 8000;
const POLL_MS = 500;
const POLL_ATTEMPTS = 120;

interface ReduxStore {
  getState: () => unknown;
  dispatch: (action: unknown) => unknown;
}

interface Fiber {
  memoizedProps?: {
    store?: ReduxStore;
    value?: { store?: ReduxStore };
  } | null;
  child?: Fiber | null;
  sibling?: Fiber | null;
}

interface LogEntry {
  id: number;
  type: string;
  t: number;
  error: string | null;
  arg: string | null;
  action: unknown;
  state: unknown;
}

interface InspectorApi {
  version: number;
  installed: true;
  log: LogEntry[];
  nextId: number;
  max: number;
  record: (action: unknown, failure?: unknown) => number;
  status: () => { ok: true; installed: true; count: number; latestId: number };
  list: () => Array<{
    id: number;
    type: string;
    t: number;
    error: string | null;
    arg: string | null;
  }>;
  get: (id: number) => {
    id: number;
    type: string;
    t: number;
    error: string | null;
    action: unknown;
    state: unknown;
  } | null;
  clear: () => { ok: true; installed: true; count: number; latestId: number };
}

interface PendingInspector {
  version: number;
  installed: false;
  pending: true;
  status: () => { ok: false; installed: false; reason: string };
}

interface PageWindow extends Window {
  store?: ReduxStore;
  __atresReduxInspector?: InspectorApi | PendingInspector;
}

function page(): PageWindow {
  return window as PageWindow;
}

function isStore(value: unknown): value is ReduxStore {
  if (!value || typeof value !== 'object') return false;
  const store = value as { getState?: unknown; dispatch?: unknown };
  return typeof store.getState === 'function' && typeof store.dispatch === 'function';
}

function findStore(): ReduxStore | null {
  const el = document.getElementById('root') as
    | (HTMLElement & {
        _reactRootContainer?: { _internalRoot?: { current?: Fiber | null } };
      })
    | null;
  if (!el) return null;

  let fiber: Fiber | null = null;
  if (el._reactRootContainer && el._reactRootContainer._internalRoot) {
    fiber = el._reactRootContainer._internalRoot.current || null;
  }

  if (!fiber) {
    const keys = Object.keys(el);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (key.indexOf('__reactInternalInstance') === 0 || key.indexOf('__reactFiber') === 0) {
        fiber = (el as unknown as Record<string, Fiber>)[key];
        break;
      }
    }
  }

  if (!fiber) return null;

  const seen: Fiber[] = [];
  const stack: Fiber[] = [fiber];
  let guard = 0;

  while (stack.length && guard < MAX_FIBERS) {
    guard += 1;
    const node = stack.pop();
    if (!node || seen.indexOf(node) !== -1) continue;
    seen.push(node);

    const props = node.memoizedProps;
    const store = props && (props.store || (props.value && props.value.store));
    if (isStore(store)) return store;

    if (node.child) stack.push(node.child);
    if (node.sibling) stack.push(node.sibling);
  }

  return null;
}

function safeClone(value: unknown): unknown {
  const path = typeof WeakSet === 'function' ? new WeakSet<object>() : null;

  function walk(current: unknown, depth: number): unknown {
    if (current === null) return null;
    const kind = typeof current;
    if (kind === 'function') return '[Function]';
    if (kind === 'undefined') return null;
    if (kind === 'bigint') return String(current);
    if (kind !== 'object') return current;
    if (depth > MAX_DEPTH) return '[MaxDepth]';
    if (path && path.has(current as object)) return '[Circular]';
    if (path) path.add(current as object);

    try {
      if (Object.prototype.toString.call(current) === '[object Array]') {
        const list = current as unknown[];
        const output: unknown[] = [];
        const count = Math.min(list.length, MAX_ITEMS);
        for (let i = 0; i < count; i += 1) output.push(walk(list[i], depth + 1));
        if (list.length > count) output.push('[+' + (list.length - count) + ' more]');
        return output;
      }

      const source = current as Record<string, unknown>;
      const output: Record<string, unknown> = {};
      const keys = Object.keys(source);
      const limit = Math.min(keys.length, MAX_ITEMS);
      for (let j = 0; j < limit; j += 1) {
        output[keys[j]] = walk(source[keys[j]], depth + 1);
      }
      if (keys.length > limit) output.__truncatedKeys = keys.length - limit;
      return output;
    } finally {
      if (path) path.delete(current as object);
    }
  }

  try {
    return walk(value, 0);
  } catch (error) {
    const message = error && (error as Error).message ? (error as Error).message : error;
    return { __cloneError: String(message) };
  }
}

function actionType(action: unknown): string {
  if (action && typeof action === 'object') {
    const typed = action as { type?: unknown };
    if (typeof typed.type === 'string') return typed.type;
  }
  if (typeof action === 'function') return action.name || '[thunk]';
  return '(no type)';
}

function argPreview(action: unknown): string | null {
  if (!action || typeof action !== 'object') return null;
  const record = action as { meta?: { arg?: unknown }; payload?: unknown };
  const arg = record.meta && record.meta.arg !== undefined ? record.meta.arg : record.payload;
  if (arg === undefined) return null;
  try {
    const text = JSON.stringify(safeClone(arg));
    if (!text || text === 'null') return text;
    return text.length > 160 ? text.slice(0, 160) + '…' : text;
  } catch {
    return null;
  }
}

function describeAction(action: unknown): unknown {
  if (typeof action === 'function') {
    return {
      type: action.name || '[thunk]',
      thunk: true,
      params: 'Arguments are on the pending action meta.arg',
    };
  }
  const described = safeClone(action);
  if (described && typeof described === 'object') {
    (described as { __arg?: string | null }).__arg = argPreview(action);
  }
  return described;
}

function errorText(error: unknown): string | null {
  if (!error) return null;
  const message = error && (error as Error).message ? (error as Error).message : error;
  const text = String(message);
  return text.length > 240 ? text.slice(0, 240) : text;
}

function announce(): void {
  if (typeof console === 'undefined' || typeof console.log !== 'function') return;
  console.log(
    '[chii] Redux inspector ready. store.getState() | __atresReduxInspector.list() | __atresReduxInspector.get(id)'
  );
}

function install(
  store: ReduxStore,
  existing: PageWindow['__atresReduxInspector']
): ReturnType<InspectorApi['status']> {
  if (existing && existing.installed && existing.version === VERSION) {
    return existing.status();
  }

  const api: InspectorApi = {
    version: VERSION,
    installed: true,
    log: [],
    nextId: 1,
    max: MAX_LOG,
    record: function record(action: unknown, failure?: unknown) {
      const entry: LogEntry = {
        id: this.nextId,
        type: actionType(action),
        t: Date.now(),
        error: errorText(failure),
        arg: argPreview(action),
        action: describeAction(action),
        state: safeClone(store.getState()),
      };
      this.nextId += 1;
      this.log.push(entry);
      if (this.log.length > this.max) this.log.shift();
      return entry.id;
    },
    status: function status() {
      return {
        ok: true as const,
        installed: true as const,
        count: this.log.length,
        latestId: this.log.length ? this.log[this.log.length - 1].id : 0,
      };
    },
    list: function list() {
      const items = [];
      for (let i = 0; i < this.log.length; i += 1) {
        items.push({
          id: this.log[i].id,
          type: this.log[i].type,
          t: this.log[i].t,
          error: this.log[i].error,
          arg: this.log[i].arg,
        });
      }
      return items;
    },
    get: function get(id: number) {
      for (let i = 0; i < this.log.length; i += 1) {
        if (this.log[i].id === id) {
          return {
            id: this.log[i].id,
            type: this.log[i].type,
            t: this.log[i].t,
            error: this.log[i].error,
            action: this.log[i].action,
            state: this.log[i].state,
          };
        }
      }
      return null;
    },
    clear: function clear() {
      this.log = [];
      this.record({ type: '@@INIT' });
      return this.status();
    },
  };

  const originalDispatch = store.dispatch;
  function recordSafe(action: unknown, failure: unknown) {
    try {
      api.record(action, failure);
    } catch (error) {
      api.record(
        { type: '@@INSPECTOR_ERROR' },
        error && (error as Error).message ? (error as Error).message : error
      );
    }
  }

  store.dispatch = function inspectedDispatch(action: unknown) {
    let dispatched = action;
    if (typeof action === 'function') {
      if (action.name) recordSafe(action, null);
      const thunk = action as (
        dispatch: (inner: unknown) => unknown,
        getState: () => unknown,
        extra: unknown
      ) => unknown;
      dispatched = function recordingThunk(
        dispatch: (inner: unknown) => unknown,
        getState: () => unknown,
        extra: unknown
      ) {
        function recordingDispatch(innerAction: unknown) {
          recordSafe(innerAction, null);
          return dispatch(innerAction);
        }
        return thunk(recordingDispatch, getState, extra);
      };
    }

    let thrown: unknown = null;
    let result: unknown;
    try {
      result = originalDispatch.call(store, dispatched);
    } catch (error) {
      thrown = error;
    }
    if (typeof action !== 'function') {
      let failure = thrown;
      if (!failure && action && typeof action === 'object' && (action as { error?: unknown }).error) {
        const rejected = action as { payload?: unknown; error?: unknown };
        failure = rejected.payload || rejected.error;
      }
      recordSafe(action, failure);
    }
    if (result && typeof (result as { then?: unknown }).then === 'function') {
      (result as { then: (ok: undefined, onError: (error: unknown) => void) => void }).then(
        undefined,
        function (error: unknown) {
          recordSafe({ type: actionType(action), error: true, payload: errorText(error) }, error);
        }
      );
    }
    if (thrown) throw thrown;
    return result;
  };

  page().store = store;
  page().__atresReduxInspector = api;
  api.record({ type: '@@INIT' });
  announce();
  return api.status();
}

function start(): void {
  const host = page();
  const existing = host.__atresReduxInspector;

  if (existing && existing.version === VERSION && existing.installed) {
    existing.status();
    return;
  }

  const store = findStore();
  if (store) {
    install(store, existing);
    return;
  }

  if (!existing || !('pending' in existing && existing.pending)) {
    host.__atresReduxInspector = {
      version: VERSION,
      installed: false,
      pending: true,
      status: function status() {
        return { ok: false, installed: false, reason: 'waiting for store' };
      },
    };
    let attempts = 0;
    const timer = setInterval(function () {
      attempts += 1;
      const found = findStore();
      if (found) {
        clearInterval(timer);
        install(found, existing);
        return;
      }
      if (attempts >= POLL_ATTEMPTS) clearInterval(timer);
    }, POLL_MS);
  }
}

export function bootReduxInspector(): void {
  try {
    start();
  } catch (error) {
    // A store hook must not block the remote console.
    void error;
  }
}
