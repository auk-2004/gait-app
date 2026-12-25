// Everything the app saves stays on this phone (browser storage): references and visit history.
const KEY_REFS = "pdgait.refs.v1", KEY_HIST = "pdgait.history.v1";
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "{}"); } catch (e) { return {}; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert("Could not save: the phone's browser storage is full or blocked."); return false; } };

export const safeName = (s, d = "") => (String(s || "").trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || d);
const round4 = (seq) => seq.map((f) => f.map((j) => j.map((v) => Math.round(v * 1e4) / 1e4)));

export function listRefs() { return Object.keys(read(KEY_REFS)).sort(); }
export function getRef(name) { return read(KEY_REFS)[name] || null; }
export function saveRef(name, ref, exampleSeq) {
  const all = read(KEY_REFS);
  all[name] = { ...ref, example: exampleSeq ? round4(exampleSeq.slice(0, 300)) : null };
  return write(KEY_REFS, all);
}
export function deleteRef(name) { const all = read(KEY_REFS); delete all[name]; write(KEY_REFS, all); }

export function addVisit(code, row) {
  const all = read(KEY_HIST); (all[code] = all[code] || []).push(row); return write(KEY_HIST, all);
}
export function getHistory(code) { return read(KEY_HIST)[code] || []; }
export function listPeople() { return Object.keys(read(KEY_HIST)).sort(); }
export function deleteHistory(code) { const all = read(KEY_HIST); delete all[code]; write(KEY_HIST, all); }

export function exportAll() {
  return JSON.stringify({ app: "pdgait-phone", exported: new Date().toISOString(), refs: read(KEY_REFS), history: read(KEY_HIST) });
}
export function importAll(text) {
  const d = JSON.parse(text);
  if (d.app !== "pdgait-phone") throw new Error("this is not a backup from this app");
  write(KEY_REFS, { ...read(KEY_REFS), ...(d.refs || {}) });
  const h = read(KEY_HIST);
  for (const [k, v] of Object.entries(d.history || {})) {
    const seen = new Set((h[k] || []).map((r) => r.date));
    h[k] = [...(h[k] || []), ...v.filter((r) => !seen.has(r.date))];
  }
  write(KEY_HIST, h);
}
export function clearAll() { localStorage.removeItem(KEY_REFS); localStorage.removeItem(KEY_HIST); }
