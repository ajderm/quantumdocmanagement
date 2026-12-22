/**
 * One autosave for every form.
 *
 * Each document used to run its own timer, and all of the timers were cleared
 * together whenever any form's saved state changed, so a change could be
 * dropped because something unrelated finished saving. This queue keeps one
 * slot per document and guarantees:
 *
 *  - the latest version is what gets saved, and saves of one document never
 *    overlap or arrive out of order;
 *  - a failed save is kept and retried instead of forgotten;
 *  - unsaved work is copied to a local draft until the server confirms it;
 *  - a document someone else changed meanwhile is never written over: it waits
 *    until the rep has chosen which version to keep.
 */
export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

/** "conflict": the server holds changes this window has not seen. */
export type SaveResult = boolean | "conflict";

export interface DraftStore {
  write(key: string, payload: unknown): void;
  clear(key: string): void;
}

export interface AutosaveOptions {
  delay: number;
  /** Resolves true when the server accepted the payload. */
  save: (key: string, payload: unknown) => Promise<SaveResult>;
  onStatus?: (key: string, status: SaveStatus) => void;
  onSaved?: (key: string, payload: unknown) => void;
  drafts?: DraftStore;
  retryDelays?: number[];
}

interface Slot {
  payload: unknown;
  json: string;
  savedJson?: string;
  timer?: ReturnType<typeof setTimeout>;
  running?: Promise<boolean>;
  attempts: number;
  dirty: boolean;
  conflict?: boolean;
}

/** The database returns object keys in its own order. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );
}

export class AutosaveQueue {
  private slots = new Map<string, Slot>();
  private opts: AutosaveOptions;
  private disposed = false;

  constructor(opts: AutosaveOptions) {
    this.opts = opts;
  }

  /** Record what the server already holds, so reopening a form saves nothing. */
  baseline(key: string, payload: unknown): void {
    const slot = this.slot(key);
    slot.savedJson = JSON.stringify(payload);
    if (!slot.dirty) this.status(key, "saved");
  }

  /** Note a change. It is written after `delay` without further changes. */
  schedule(key: string, payload: unknown): void {
    const slot = this.slot(key);
    const json = JSON.stringify(payload);
    if (slot.dirty && json === slot.json) return;
    if (!slot.dirty && json === slot.savedJson) return;
    slot.payload = payload;
    slot.json = json;
    slot.dirty = true;
    slot.attempts = 0;
    this.opts.drafts?.write(key, payload);
    if (slot.conflict) return;
    if (!slot.running) this.status(key, "pending");
    this.arm(key, slot, this.opts.delay);
  }

  /** Save a document now. Resolves false if the server refused it. */
  async flush(key: string): Promise<boolean> {
    const slot = this.slots.get(key);
    if (!slot) return true;
    this.disarm(slot);
    if (slot.running) await slot.running;
    if (!slot.dirty) return true;
    if (slot.conflict) {
      this.status(key, "conflict");
      return false;
    }
    return this.run(key, slot);
  }

  async flushAll(): Promise<boolean> {
    const results = await Promise.all([...this.slots.keys()].map((k) => this.flush(k)));
    return results.every(Boolean);
  }

  /** Explicit Save button: writes even if nothing changed since the last save. */
  saveNow(key: string, payload: unknown): Promise<boolean> {
    const slot = this.slot(key);
    slot.payload = payload;
    slot.json = JSON.stringify(payload);
    slot.dirty = true;
    slot.attempts = 0;
    return this.flush(key);
  }

  /** What the server held when this window last loaded or saved the document. */
  savedCopy(key: string): string | undefined {
    const json = this.slots.get(key)?.savedJson;
    return json === undefined ? undefined : canonical(JSON.parse(json));
  }

  hasConflict(key: string): boolean {
    return !!this.slots.get(key)?.conflict;
  }

  /** The stored copy is not one this window has shown. */
  forget(key: string): void {
    this.slot(key).savedJson = undefined;
  }

  /** The rep chose this window's version. */
  keepMine(key: string): Promise<boolean> {
    this.slot(key).conflict = false;
    return this.flush(key);
  }

  /** The rep chose the other version. */
  discard(key: string): void {
    const slot = this.slot(key);
    this.disarm(slot);
    slot.conflict = false;
    slot.dirty = false;
    this.opts.drafts?.clear(key);
  }

  hasUnsaved(): boolean {
    return [...this.slots.values()].some((s) => s.dirty || !!s.running);
  }

  /** Does the server hold something this window has neither loaded nor saved? */
  isBehind(server: Record<string, unknown>): boolean {
    return Object.entries(server).some(([key, config]) => {
      const slot = this.slots.get(key);
      if (slot?.dirty || slot?.running) return false;
      return !slot?.savedJson || canonical(JSON.parse(slot.savedJson)) !== canonical(config);
    });
  }

  dispose(): void {
    this.slots.forEach((s) => this.disarm(s));
    this.disposed = true;
  }

  private slot(key: string): Slot {
    let slot = this.slots.get(key);
    if (!slot) {
      slot = { payload: undefined, json: "", attempts: 0, dirty: false };
      this.slots.set(key, slot);
    }
    return slot;
  }

  private status(key: string, status: SaveStatus) {
    if (!this.disposed) this.opts.onStatus?.(key, status);
  }

  private disarm(slot: Slot) {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = undefined;
  }

  private arm(key: string, slot: Slot, delay: number) {
    this.disarm(slot);
    if (this.disposed) return;
    slot.timer = setTimeout(() => {
      slot.timer = undefined;
      void this.flush(key);
    }, delay);
  }

  private run(key: string, slot: Slot): Promise<boolean> {
    const { payload, json } = slot;
    this.status(key, "saving");
    const attempt = (async () => {
      let ok: SaveResult = false;
      try {
        ok = await this.opts.save(key, payload);
      } catch (err) {
        console.error(`Autosave failed for ${key}:`, err);
      }
      slot.running = undefined;
      if (ok === "conflict") {
        this.disarm(slot);
        slot.conflict = true;
        this.status(key, "conflict");
        return false;
      }
      if (ok) {
        slot.savedJson = json;
        slot.attempts = 0;
        if (slot.json === json) {
          slot.dirty = false;
          this.opts.drafts?.clear(key);
          this.status(key, "saved");
        } else {
          // Edited while this save was in flight. Its timer is already armed.
          this.status(key, "pending");
        }
        this.opts.onSaved?.(key, payload);
        return true;
      }
      this.status(key, "error");
      const delays = this.opts.retryDelays ?? [5000, 15000, 30000, 60000];
      const wait = delays[Math.min(slot.attempts, delays.length - 1)];
      slot.attempts += 1;
      if (!slot.timer) this.arm(key, slot, wait);
      return false;
    })();
    slot.running = attempt;
    return attempt;
  }
}

/** Drafts in localStorage, scoped to one record so nothing leaks across deals. */
const DRAFT_PREFIX = "qdm_draft_v2";
const DRAFT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export interface Draft {
  key: string; configuration: unknown; updatedAt: string;
  /** Version of the stored document the draft was based on; null if there was none. */
  base?: string | null;
}

export function localDrafts(scope: string, storage: Storage, baseOf?: (key: string) => string | null | undefined): DraftStore & { read(): Draft[] } {
  const prefix = `${DRAFT_PREFIX}|${scope}|`;
  return {
    write(key, payload) {
      try {
        storage.setItem(prefix + key, JSON.stringify({ configuration: payload, updatedAt: new Date().toISOString(), base: baseOf?.(key) }));
      } catch { /* storage full or blocked: autosave still runs */ }
    },
    clear(key) {
      try { storage.removeItem(prefix + key); } catch { /* ignore */ }
    },
    read() {
      const found: Draft[] = [];
      try {
        const stale: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (!k) continue;
          // Backups from the previous version were never cleared after a save,
          // so they cannot be trusted to be newer than the server.
          if (/^(quote|service_agreement|fmv_lease|loi|lease_return|interterritorial|new_customer|relocation|removal|commission)_backup_/.test(k)) {
            stale.push(k);
            continue;
          }
          if (!k.startsWith(DRAFT_PREFIX)) continue;
          try {
            const d = JSON.parse(storage.getItem(k) || "");
            const age = Date.now() - new Date(d.updatedAt).getTime();
            if (!(age < DRAFT_MAX_AGE)) stale.push(k);
            else if (k.startsWith(prefix) && d.configuration) found.push({ key: k.slice(prefix.length), ...d });
          } catch { stale.push(k); }
        }
        stale.forEach((k) => storage.removeItem(k));
      } catch { /* storage blocked in this frame */ }
      return found;
    },
  };
}
