// Keeps the clips you add (and videos still waiting to be processed) in the phone's browser storage
// (IndexedDB), so they survive switching to another app or the browser reloading the page.
const DB = "gaitcheck", STORE = "clips";
let dbp = null;
function open() {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode), s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : undefined);
    t.onerror = () => reject(t.error);
  });
}
export const putClip = (rec) => tx("readwrite", (s) => s.put(rec)).catch(() => {});
export const deleteClip = (id) => tx("readwrite", (s) => s.delete(id)).catch(() => {});
export async function listClips(list) {
  try { const all = await tx("readonly", (s) => s.getAll()); return (all || []).filter((r) => r.list === list).sort((a, b) => a.order - b.order); }
  catch (e) { return []; }
}
export async function clearList(list) { for (const r of await listClips(list)) await deleteClip(r.id); }
export async function clearAllClips() { try { await tx("readwrite", (s) => s.clear()); } catch (e) { /* ignore */ } }

// pose sequences are stored compactly as Float32Array
export const packSeq = (seq) => { const a = new Float32Array(seq.length * 36); seq.forEach((f, t) => f.forEach((j, k) => { a[t * 36 + k * 3] = j[0]; a[t * 36 + k * 3 + 1] = j[1]; a[t * 36 + k * 3 + 2] = j[2]; })); return a; };
export const unpackSeq = (a) => { const s = []; for (let t = 0; t < a.length / 36; t++) { const f = []; for (let k = 0; k < 12; k++) { const b = t * 36 + k * 3; f.push([a[b], a[b + 1], a[b + 2]]); } s.push(f); } return s; };
