import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutosaveQueue, localDrafts } from '../../src/lib/autosaveQueue.ts';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function rig(over: any = {}) {
  const saved: any[] = []; const status: string[] = [];
  const q = new AutosaveQueue({ delay: 10, retryDelays: [15], save: async (k, p) => { saved.push([k, p]); return true; }, onStatus: (k, s) => status.push(`${k}:${s}`), ...over });
  return { q, saved, status };
}
test('one single change is saved', async () => { const { q, saved } = rig(); q.schedule('sa', { a: 1 }); await wait(30); assert.deepEqual(saved, [['sa', { a: 1 }]]); });
test('documents do not cancel each other', async () => { const { q, saved } = rig(); q.schedule('sa', 1); q.schedule('loi', 2); await wait(30); assert.equal(saved.length, 2); });
test('typing saves once, with the last value', async () => { const { q, saved } = rig(); for (const v of ['4', '40', '400']) q.schedule('sa', v); await wait(30); assert.deepEqual(saved, [['sa', '400']]); });
test('an edit made while a save is running is saved after it', async () => {
  const saved: any[] = []; const { q } = rig({ save: async (_k: string, p: unknown) => { await wait(20); saved.push(p); return true; } });
  q.schedule('sa', 1); await wait(15); q.schedule('sa', 2); await wait(80); assert.deepEqual(saved, [1, 2]); assert.equal(q.hasUnsaved(), false);
});
test('a failed save is retried with the latest value', async () => {
  let n = 0; const saved: any[] = []; const { q, status } = rig({ save: async (_k: string, p: unknown) => { if (n++ === 0) return false; saved.push(p); return true; } });
  q.schedule('sa', 1); await wait(20); assert.ok(status.includes('sa:error')); assert.equal(q.hasUnsaved(), true); q.schedule('sa', 2); await wait(60); assert.deepEqual(saved, [2]);
});
test('a thrown error counts as a failed save', async () => { let n = 0; const { q, status } = rig({ save: async () => { if (n++ === 0) throw new Error('offline'); return true; } }); q.schedule('sa', 1); await wait(60); assert.equal(status.at(-1), 'sa:saved'); });
test('reopening unchanged data saves nothing', async () => { const { q, saved } = rig(); q.baseline('sa', { a: 1 }); q.schedule('sa', { a: 1 }); await wait(30); assert.equal(saved.length, 0); });
test('undoing back to the saved value still saves what was last pending', async () => { const { q, saved } = rig(); q.baseline('sa', 1); q.schedule('sa', 2); q.schedule('sa', 1); await wait(30); assert.deepEqual(saved, [['sa', 1]]); });
test('saveNow writes at once and cancels the timer', async () => { const { q, saved } = rig(); q.schedule('sa', 1); assert.equal(await q.saveNow('sa', 2), true); await wait(30); assert.deepEqual(saved, [['sa', 2]]); });
test('drafts are per record, cleared when saved, and old-format backups dropped', () => {
  const m = new Map<string, string>(); const st: any = { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) };
  st.setItem('service_agreement_backup_1_2', '{}'); st.setItem('unrelated', 'keep');
  const a = localDrafts('1|2', st); a.write('sa', { x: 1 }); localDrafts('1|3', st).write('sa', { x: 9 });
  assert.deepEqual(a.read().map((d) => d.configuration), [{ x: 1 }]); assert.equal(m.has('service_agreement_backup_1_2'), false); assert.equal(m.has('unrelated'), true);
  a.clear('sa'); assert.equal(a.read().length, 0);
});
