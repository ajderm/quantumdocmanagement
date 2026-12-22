/**
 * Carrying a value from one form to another without fighting the rep.
 *
 * Every document starts from data entered somewhere else: the quote, the
 * HubSpot company, a labelled contact. Two things have to be true at once:
 *
 *  - when the source changes, a document that was never touched follows it;
 *  - when the rep types something on the document, it stays, including a
 *    deliberate 0 or a deliberately emptied field.
 *
 * Guessing from the value alone cannot tell those apart (is "0" untouched or
 * intended?). So each form stores the source value it last used next to the
 * field. If the field still equals that value it is untouched and may follow
 * the source; if it differs, the rep changed it and it is left alone.
 */
export type SourceSnapshot = Record<string, string>;

const text = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
export const isBlank = (v: unknown): boolean => text(v).trim() === "";

/**
 * @param current    what the field holds now
 * @param lastSource the source value it was last filled from; undefined for
 *                   records saved before snapshots existed
 * @param source     what the source holds now
 * @param clear      a blank source empties an untouched field. Only for sources
 *                   that are certainly loaded, such as the open quote; a blank
 *                   from HubSpot may just mean "not known".
 */
export function followSource(current: unknown, lastSource: string | undefined, source: unknown, clear = false): string {
  const cur = text(current);
  const src = text(source);
  if (lastSource === undefined) return isBlank(cur) ? src : cur;
  if (cur !== lastSource) return cur;
  // Untouched.
  return isBlank(src) && !clear ? cur : src;
}

/**
 * Apply `sources` to `form` field by field and record what was used.
 * Returns the same object when nothing changed, so callers can skip a render.
 */
export function carryFields<T extends { sources?: SourceSnapshot }>(
  form: T,
  sources: Partial<Record<Extract<keyof T, string>, unknown>>,
  opts: { clear?: boolean } = {},
): T {
  let next = form;
  const snapshot: SourceSnapshot = { ...(form.sources || {}) };
  let snapshotChanged = false;
  for (const key of Object.keys(sources) as Extract<keyof T, string>[]) {
    const source = text(sources[key]);
    const value = followSource(form[key], snapshot[key], source, opts.clear);
    if (opts.clear && isBlank(source) && isBlank(value) && snapshot[key] !== undefined && text(form[key]) === snapshot[key]) {
      // Emptied along with its source, so it fills again when the source does.
      delete snapshot[key];
      snapshotChanged = true;
    }
    if (value !== text(form[key])) {
      if (next === form) next = { ...form };
      (next as Record<string, unknown>)[key] = value;
    }
    // Only a field that actually took the source's value gets a snapshot.
    // Recording it for a field the rep already owns would be harmless today
    // but would make the field "untouched" again if they later typed the
    // source's exact value.
    if (!isBlank(source) && value === source && snapshot[key] !== source) {
      snapshot[key] = source;
      snapshotChanged = true;
    }
  }
  if (snapshotChanged) next = { ...next, sources: snapshot };
  return next;
}

/**
 * The same idea for a table of rows, such as the equipment on a lease.
 *
 * Rows follow the quote's equipment: new lines appear, removed ones go, and
 * values the rep never touched stay current. Anything typed on a row (serial,
 * ID, fee) stays with it. A row the quote no longer has is dropped only if
 * nothing was typed on it.
 */
export function carryRows<R extends { fromQuote?: SourceSnapshot }>(
  rows: R[] | undefined,
  fresh: R[],
  opts: {
    id: (row: R) => string;
    /** Also accept rows saved under these ids (HubSpot line ids). */
    aliases?: (row: R) => (string | undefined)[];
    follow: Extract<keyof R, string>[];
    hasUserData: (row: R) => boolean;
    /** The source is known to be empty, as opposed to still loading. */
    emptied?: boolean;
  },
): R[] {
  const current = rows || [];
  // Nothing to follow yet, or the quote is still loading.
  if (fresh.length === 0 && !opts.emptied) return current;
  const used = new Set<R>();
  const label = (r: R) => text(r[opts.follow[opts.follow.length - 1]]).trim().toLowerCase();
  const next = fresh.map((f) => {
    const ids = [opts.id(f), ...(opts.aliases?.(f) || [])].filter(Boolean);
    const prev =
      current.find((r) => !used.has(r) && ids.includes(opts.id(r))) ||
      current.find((r) => !used.has(r) && !r.fromQuote && !!label(r) && label(r) === label(f));
    const snapshot: SourceSnapshot = {};
    opts.follow.forEach((k) => (snapshot[k] = text(f[k])));
    if (!prev) return { ...f, fromQuote: snapshot };
    used.add(prev);
    const row: R = { ...f, ...prev };
    (row as Record<string, unknown>)[idKey(f, opts.id(f))] = opts.id(f);
    opts.follow.forEach((k) => {
      const last = prev.fromQuote?.[k];
      const untouched = last === undefined ? isBlank(prev[k]) || text(prev[k]) === snapshot[k] : text(prev[k]) === last;
      if (untouched) row[k] = f[k];
      else if (last === undefined) delete snapshot[k];
      else snapshot[k] = last;
    });
    row.fromQuote = snapshot;
    return row;
  });
  const kept = current.filter((r) => !used.has(r) && opts.hasUserData(r));
  const result = [...next, ...kept];
  return JSON.stringify(result) === JSON.stringify(current) ? current : result;
}

/** Name of the property that holds a row's id. */
function idKey(row: object, id: string): string {
  return Object.keys(row).find((k) => (row as Record<string, unknown>)[k] === id) || "id";
}
