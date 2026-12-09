/* Minimal in-memory stand-in for the Firestore Admin API subset the app uses (equality queries, batches, buffered transactions).
   It lets the business rules in src/lib/db/ops.ts run in unit tests without a Firebase project, emulator or network. */
type Data = Record<string, unknown>;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v ?? null));

export class FakeFirestore {
  private store = new Map<string, Map<string, Data>>();
  private transactionTail: Promise<void> = Promise.resolve();
  private nextTransactionError: Error | null = null;
  failNextTransaction(error = new Error("Injected transaction failure")) { this.nextTransactionError = error; }
  private col(name: string) { if (!this.store.has(name)) this.store.set(name, new Map()); return this.store.get(name)!; }
  dump(name: string): (Data & { id: string })[] { return [...this.col(name)].map(([id, d]) => ({ id, ...clone(d) })); }

  collection(name: string) { return new FakeQuery(this, name, []); }
  doc(path: string) { const [c, id] = path.split("/"); return new FakeDoc(this, c, id); }
  batch() { const ops: (() => void)[] = []; const b = {
    set: (r: FakeDoc, d: Data) => { ops.push(() => r._set(d)); return b; }, update: (r: FakeDoc, d: Data) => { ops.push(() => r._update(d)); return b; },
    delete: (r: FakeDoc) => { ops.push(() => r._delete()); return b; }, commit: async () => { ops.forEach((o) => o()); },
  }; return b; }
  async runTransaction<T>(fn: (tx: FakeTx) => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.transactionTail;
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const writes: (() => void)[] = [];
    const tx: FakeTx = {
      get: async (x: FakeDoc | FakeQuery) => x.get(),
      set: (r, d) => { writes.push(() => r._set(d)); return tx; }, update: (r, d) => { writes.push(() => r._update(d)); return tx; }, delete: (r) => { writes.push(() => r._delete()); return tx; },
    };
    try {
      if (this.nextTransactionError) {
        const error = this.nextTransactionError;
        this.nextTransactionError = null;
        throw error;
      }
      const out = await fn(tx);
      writes.forEach((w) => w()); // all-or-nothing: only applied if the callback did not throw
      return out;
    } finally {
      release();
    }
  }
  _get(c: string, id: string) { return this.col(c).get(id); }
  _put(c: string, id: string, d: Data) { this.col(c).set(id, clone(d)); }
  _del(c: string, id: string) { this.col(c).delete(id); }
  _all(c: string) { return [...this.col(c)]; }
}
type FakeTx = { get(x: FakeDoc | FakeQuery): Promise<unknown>; set(r: FakeDoc, d: Data): FakeTx; update(r: FakeDoc, d: Data): FakeTx; delete(r: FakeDoc): FakeTx };

class FakeSnap { constructor(public id: string, private d: Data | undefined) {} get exists() { return this.d !== undefined; } data() { return this.d ? clone(this.d) : undefined; } }

export class FakeDoc {
  constructor(private db: FakeFirestore, public col: string, public id: string) {}
  get path() { return `${this.col}/${this.id}`; }
  async get() { return new FakeSnap(this.id, this.db._get(this.col, this.id)); }
  async set(d: Data, opts?: { merge?: boolean }) { this._set(opts?.merge ? { ...(this.db._get(this.col, this.id) ?? {}), ...d } : d); }
  async update(d: Data) { this._update(d); }
  async delete() { this._delete(); }
  async create(d: Data) { if (this.db._get(this.col, this.id)) throw Object.assign(new Error("ALREADY_EXISTS"), { code: 6 }); this._set(d); }
  _set(d: Data) { this.db._put(this.col, this.id, d); }
  _update(d: Data) { const cur = this.db._get(this.col, this.id); if (!cur) throw Object.assign(new Error("NOT_FOUND"), { code: 5 }); if (Object.keys(d).length === 0) throw new Error("empty update"); this.db._put(this.col, this.id, { ...cur, ...d }); }
  _delete() { this.db._del(this.col, this.id); }
}

export class FakeQuery {
  constructor(private db: FakeFirestore, private col: string, private conds: [string, unknown][]) {}
  doc(id?: string) { return new FakeDoc(this.db, this.col, id ?? Math.random().toString(36).slice(2)); }
  where(f: string, op: string, v: unknown) { if (op !== "==") throw new Error("fake supports == only"); return new FakeQuery(this.db, this.col, [...this.conds, [f, v]]); }
  async get() {
    const docs = this.db._all(this.col).filter(([, d]) => this.conds.every(([f, v]) => d[f] === v)).map(([id, d]) => new FakeSnap(id, d));
    return { docs, size: docs.length, empty: docs.length === 0 };
  }
}
