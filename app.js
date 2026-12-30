// Gait Check: phone web app. Everything (pose, features, model) runs in this browser; nothing is uploaded.
import * as G from "./gait.js";
import * as S from "./store.js";
import * as Ch from "./charts.js";
import { readNpy } from "./npy.js";
import * as D from "./db.js";

const APP_VERSION = "1.5";
// minDetect: share of frames (from the first detection on) with a person found, as in the Python pipeline.
// The whole body (head to both feet) must be in the picture for at least minWholeSeconds and minWholeShare of
// those frames: people may walk in and out of the picture, but a face-only or upper-body video is rejected.
const CFG = { minDetect: 0.7, minWholeSeconds: 1.5, minWholeShare: 0.3, minSeconds: 2.0, windowS: 3.5, minWalks: 18, minPeople: 6 };
const $ = (s) => document.querySelector(s);
const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let MODEL = null, DEFAULT_REF = null, pose = null;

const PHRASES = { step_amp: ["shorter steps", "longer steps"], stride_freq: ["a slower step rhythm", "a faster step rhythm"],
  stride_cv: ["more regular strides", "less regular strides"], knee_rom: ["less knee movement", "more knee movement"],
  knee_rom_asym: ["more even knee movement", "a larger left/right difference in knee movement"],
  knee_mean: ["more bent knees", "straighter knees"], elbow_mean: ["more bent elbows", "straighter elbows"],
  arm_swing: ["reduced arm swing", "larger arm swing"], arm_swing_asym: ["more even arm swing", "a larger left/right difference in arm swing"],
  trunk_lean_mean: ["a more upright trunk", "more forward lean of the trunk"], trunk_lean_std: ["a steadier trunk", "more variable trunk lean"],
  ankle_height_rom: ["lower foot lift", "higher foot lift"] };
const BAND_TEXT = {
  low: "Low: the gait pattern is closer to the healthy examples the model learned from.",
  borderline: "Borderline: the score is near the follow-up threshold, or the clips do not agree well enough to place it clearly on one side. More clips, recorded the same way, will help.",
  high: "High: the gait pattern is closer to the Parkinson's examples the model learned from." };

// ------------------------------------------------------------------ status, tabs
function status(msg) { const el = $("#status"); el.hidden = !msg; el.textContent = msg || ""; }
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  if (b.dataset.tab === "history") renderHistoryPicker();
  window.scrollTo(0, 0);
}));

// ------------------------------------------------------------------ clips
async function getPose() { if (!pose) pose = await import("./pose.js"); return pose; }

async function loadClip(file) {
  const clip = { name: file.name || "clip", seq: null, windows: [], quality: {}, problems: [], warnings: [] };
  try {
    if (/\.npy$/i.test(file.name)) {
      clip.seq = await readNpy(file);
      clip.quality = { detectRate: 1, wholeBodyRate: 1, wholeBodySeconds: clip.seq.length / G.FPS, durationS: clip.seq.length / G.FPS };
    } else {
      const P = await getPose();
      const r = await P.videoToPose(file, status);
      clip.quality = { detectRate: r.detectRate, wholeBodyRate: r.wholeBodyRate, wholeBodySeconds: r.wholeBodySeconds, durationS: r.durationS };
      const advice = "Keep the whole body, head to feet, in the picture while the person walks, film side on from 3 to 4 m away, in good light";
      if (r.stoppedEarly) {
        clip.problems.push(`stopped after ${r.durationS.toFixed(0)} s: the whole body (including both feet) was in the picture in only ${Math.round(100 * r.wholeBodyRate)}% of frames. ${advice}`);
        return clip;
      }
      if (!r.pts) {
        clip.problems.push(`a person was found in fewer than 11 frames, so there is no walk to analyse. ${advice}`);
        return clip;
      }
      if (r.detectRate < CFG.minDetect) {
        clip.problems.push(`a person was found in only ${Math.round(100 * r.detectRate)}% of frames after first appearing (need ${100 * CFG.minDetect}%). ${advice}`);
        return clip;
      }
      if (r.wholeBodySeconds < CFG.minWholeSeconds || r.wholeBodyRate < CFG.minWholeShare) {
        clip.problems.push(`the whole body (including both feet) was in the picture for only ${r.wholeBodySeconds.toFixed(1)} s (${Math.round(100 * r.wholeBodyRate)}% of frames; need at least ${CFG.minWholeSeconds} s and ${100 * CFG.minWholeShare}%). ${advice}`);
        return clip;
      }
      const c = G.canonicalize(r.pts);
      clip.seq = c.seq; clip.quality.legLength = c.legLength;
      if (!(c.legLength >= 0.5 && c.legLength <= 1.3)) clip.warnings.push(`estimated leg length ${c.legLength.toFixed(2)} m looks odd; the person may be partly hidden or filmed at a steep angle (clip kept)`);
    }
  } catch (e) {
    clip.problems.push(`could not be processed (${e.message || e})`); clip.seq = null; return clip;
  }
  if (clip.quality.durationS < CFG.minSeconds) {
    clip.problems.push(`only ${clip.quality.durationS.toFixed(1)} s of walking (need ${CFG.minSeconds} s). Start filming before the person sets off and walk at least 4 to 5 m`);
    clip.seq = null; return clip;
  }
  const f = G.gaitFeatures(clip.seq, MODEL.filt);
  clip.quality.nStrides = f.n_strides;
  if (f.n_strides < 2 || !Number.isFinite(f.stride_freq)) clip.warnings.push("fewer than two full strides were detected; walk a longer straight path (6 to 8 steps) across the camera view (clip kept)");
  clip.windows = G.splitWindows(clip.seq, CFG.windowS);
  return clip;
}

// a list of clips with a processing queue, used by the calibration and screening tabs.
// Every clip is saved to browser storage as soon as it is added, so the list survives leaving the app.
let wakeLock = null, working = 0;
async function keepAwake(on) {
  working += on ? 1 : -1;
  try {
    if (working > 0 && !wakeLock && "wakeLock" in navigator) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => (wakeLock = null)); }
    if (working <= 0 && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { /* not supported or not allowed */ }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && working > 0) { working -= 1; keepAwake(true); } });

function clipList(listName, listEl, onChange) {
  const items = []; let busy = Promise.resolve(), order = Date.now();
  function render() {
    listEl.innerHTML = items.map((it, i) => {
      const c = it.clip, cls = it.busy ? "busy" : !c ? "busy" : c.seq ? (c.warnings.length ? "warn" : "ok") : "bad";
      const msg = it.busy ? "processing... keep the app open" : !c ? "waiting..." : c.seq
        ? `${c.quality.durationS.toFixed(1)} s, person found in ${Math.round(100 * c.quality.detectRate)}% of frames, whole body in ${Math.round(100 * (c.quality.wholeBodyRate ?? 1))}%${c.warnings.length ? ". " + c.warnings.join(". ") : ""}`
        : c.problems.join(". ") + ". Skipped.";
      return `<li><span class="dot ${cls}"></span><span class="name">${esc(it.name)}<span class="msg">${esc(msg)}</span></span><button class="x" data-i="${i}" aria-label="remove">&times;</button></li>`;
    }).join("");
    listEl.querySelectorAll(".x").forEach((b) => b.onclick = () => { const [it] = items.splice(+b.dataset.i, 1); it.removed = true; D.deleteClip(it.id); render(); });
    onChange();
  }
  function save(it, file) {
    const c = it.clip;
    return D.putClip({ id: it.id, list: listName, order: it.order, name: it.name, file: c ? null : file,
      clip: c ? { name: c.name, quality: c.quality, problems: c.problems, warnings: c.warnings, seq: c.seq ? D.packSeq(c.seq) : null } : null });
  }
  function queue(it, file) {
    busy = busy.then(async () => {
      if (it.removed) return;
      it.busy = true; render(); await keepAwake(true);
      try { it.clip = await loadClip(file); } finally { it.busy = false; await keepAwake(false); }
      if (!it.removed) { await save(it, null); render(); }
    });
  }
  return {
    add(files) {
      for (const file of files) {
        const it = { id: `${listName}-${order}-${Math.random().toString(36).slice(2, 8)}`, order: order++, name: file.name || "recording", clip: null, busy: false };
        items.push(it);
        save(it, file);                                    // keep the video until it has been processed
        queue(it, file);
      }
      render();
      return busy;
    },
    async restore() {
      for (const r of await D.listClips(listName)) {
        const it = { id: r.id, order: r.order, name: r.name, clip: null, busy: false };
        if (r.clip) {
          const seq = r.clip.seq ? D.unpackSeq(r.clip.seq) : null;
          it.clip = { ...r.clip, seq, windows: seq ? G.splitWindows(seq, CFG.windowS) : [] };
          items.push(it);
        } else if (r.file) { items.push(it); queue(it, r.file); }
        else D.deleteClip(r.id);
      }
      render();
    },
    good: () => items.filter((it) => it.clip && it.clip.seq).map((it) => it.clip),
    pending: () => items.some((it) => !it.clip),
    count: () => items.length,
    clear() { items.forEach((it) => (it.removed = true)); items.length = 0; D.clearList(listName); render(); },
  };
}
function bindPickers(prefix, list) {
  for (const id of [`#${prefix}-cam`, `#${prefix}-file`]) {
    const el = $(id); if (!el) continue;
    el.addEventListener("change", () => { list.add([...el.files]); el.value = ""; });
  }
}

// ------------------------------------------------------------------ tab: how to record (clip check)
async function checkClip(file) {
  const out = $("#chk-out");
  out.innerHTML = `<p class="hint">Checking ${esc(file.name)}...</p>`;
  const clip = await loadClip(file);
  let html = "";
  if (!clip.seq) html += `<h3>Not usable</h3><ul>${clip.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`;
  else {
    const q = clip.quality;
    html += `<h3>${clip.warnings.length ? "Usable, with warnings" : "Usable"}</h3><ul>
      <li>person found in <b>${Math.round(100 * q.detectRate)}%</b> of frames (need ${100 * CFG.minDetect}% or more)</li>
      <li>whole body (head to both feet) in the picture for <b>${(q.wholeBodySeconds ?? q.durationS).toFixed(1)} s</b>, <b>${Math.round(100 * (q.wholeBodyRate ?? 1))}%</b> of frames (need ${CFG.minWholeSeconds} s and ${100 * CFG.minWholeShare}%)</li>
      <li><b>${q.durationS.toFixed(1)} s</b> of walking</li><li><b>${q.nStrides}</b> strides detected</li>
      ${q.legLength ? `<li>estimated leg length <b>${q.legLength.toFixed(2)} m</b></li>` : ""}
      ${clip.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`;
  }
  out.innerHTML = html;
  if (!/\.npy$/i.test(file.name)) {
    try {
      const P = await getPose(), cv = await P.previewFrames(file);
      const d = document.createElement("div"); d.className = "preview";
      d.innerHTML = '<h3>Frames with the detected skeleton</h3>'; d.appendChild(cv); out.appendChild(d);
    } catch (e) { out.insertAdjacentHTML("beforeend", `<p class="small">Preview not available (${esc(e.message || e)})</p>`); }
  }
  if (clip.seq) out.insertAdjacentHTML("beforeend", `<h3>Reconstructed skeleton (side view, blue = left)</h3>${Ch.skeletonStrip(clip.seq)}`);
}
for (const id of ["#chk-cam", "#chk-file"]) $(id).addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) checkClip(f).catch((x) => alert(x.message)); });

// ------------------------------------------------------------------ tab: calibrate
const calList = clipList("cal", $("#cal-list"), () => ($("#cal-build").disabled = calList && (calList.pending() || !calList.good().length)));
$("#cal-clear").onclick = () => { if (!calList.count() || confirm("Remove all clips from this list?")) calList.clear(); };
bindPickers("cal", calList);

function refQuality(ref, name) {
  const n = ref.n_people || 0, level = n >= 8 ? "good" : n >= 6 ? "adequate" : "small";
  let s = `Reference <b>${esc(name)}</b>: ${n} healthy people, ${ref.n_walks || "?"} walk windows, created ${esc(ref.created || "unknown")}. Quality: <b>${level}</b>.`;
  if (level !== "good") s += " In the calibration study the score became stable with about 6 to 12 healthy people from the same setup; adding more healthy walkers makes the reference steadier.";
  return s;
}

$("#cal-build").addEventListener("click", () => {
  const out = $("#cal-out"), name = S.safeName($("#cal-name").value), people = parseInt($("#cal-people").value || "0", 10);
  if (!name) { out.innerHTML = `<p class="note">Give the setup a name, for example <code>living_room</code>.</p>`; return; }
  if (name === "default") { out.innerHTML = `<p class="note">"default" is reserved; choose another name.</p>`; return; }
  if (people < CFG.minPeople) { out.innerHTML = `<p class="note">Use walks from at least <b>${CFG.minPeople} different healthy people</b>, recorded with the same setup you will use for screening.</p>`; return; }
  const clips = calList.good(), windows = clips.flatMap((c) => c.windows);
  if (windows.length < CFG.minWalks) { out.innerHTML = `<p class="note">Only ${windows.length} usable walk windows; need at least ${CFG.minWalks}. Add more clips (longer clips give more windows).</p>`; return; }
  const ref = G.makeReference(MODEL, windows, CFG.minWalks);
  Object.assign(ref, { n_people: people, n_clips: clips.length, created: stamp(), model: MODEL.version });
  const example = clips.map((c) => c.seq).sort((a, b) => b.length - a.length)[0];
  if (S.saveRef(name, ref, example)) {
    out.innerHTML = `<p class="note">Saved. ${refQuality(ref, name)}</p>`;
    calList.clear(); renderRefs(name); saveForm();
  }
});

function renderRefs(select) {
  const names = S.listRefs();
  $("#ref-list").innerHTML = `<li><span>default <span class="small">(Martínez recording setup only)</span></span></li>` +
    names.map((n) => `<li><span>${esc(n)} <span class="small">${esc(S.getRef(n).n_people)} people, ${esc(S.getRef(n).created)}</span></span><button class="btn small danger" data-n="${esc(n)}">Delete</button></li>`).join("");
  $("#ref-list").querySelectorAll("button").forEach((b) => b.onclick = () => { if (confirm(`Delete reference "${b.dataset.n}"?`)) { S.deleteRef(b.dataset.n); renderRefs(); } });
  const sel = $("#scr-ref"), cur = select || sel.value;
  sel.innerHTML = names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("") + `<option value="default">default (Martínez setup)</option>`;
  sel.value = names.includes(cur) || cur === "default" ? cur : names[names.length - 1] || "default";
}
const getRefByName = (n) => (n === "default" ? { ...DEFAULT_REF, example: null } : S.getRef(n));

// ------------------------------------------------------------------ tab: screen
const scrList = clipList("scr", $("#scr-list"), () => ($("#scr-run").disabled = scrList && (scrList.pending() || !scrList.good().length)));
$("#scr-clear").onclick = () => { if (!scrList.count() || confirm("Remove all clips of this person?")) { scrList.clear(); $("#result").innerHTML = ""; $("#scr-code").value = ""; saveForm(); } };
bindPickers("scr", scrList);

function plainSummary(a) {
  const t = a.perFeature.filter((p) => p.z !== null && p.in_pd_direction).sort((p, q) => (q.effect || 0) - (p.effect || 0)).slice(0, 3);
  if (!t.length) return "No feature differs from the healthy reference in the direction seen in Parkinson's.";
  const parts = t.map((p) => (PHRASES[p.feature] || [p.feature, p.feature])[p.z < 0 ? 0 : 1]);
  return `Compared with healthy walkers in this setup, this person shows ${parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " and " + parts.at(-1)}.`;
}
function speedText(a) {
  const thr = a.threshold, s = a.score, n = a.speedNeutral;
  const zs = Object.entries(a.speedZ).map(([c, v]) => `${MODEL.labels[c].toLowerCase()} ${v >= 0 ? "+" : ""}${v.toFixed(1)} IQR`).join(", ");
  const head = `Step size and cadence (together, walking speed) relative to the healthy reference: ${zs}. `;
  if (s > thr && n <= thr) return head + `With step size and cadence set to typical healthy values the score would be <b>${n.toFixed(2)}</b>, below the threshold, so <b>the result rests mainly on short or slow steps</b>. Slow walking has many causes besides Parkinson's (age, pain, footwear, nervousness at being filmed), so treat this result with extra caution.`;
  if (s > thr) return head + `With step size and cadence set to typical values the score would still be <b>${n.toFixed(2)}</b> (above the threshold), so other features also point toward the Parkinson's pattern.`;
  if (n > thr) return head + `Note: with typical step size and cadence the score would be <b>${n.toFixed(2)}</b>, above the threshold; fast or long steps are holding this score down.`;
  return head + `With typical step size and cadence the score would be ${n.toFixed(2)}; speed does not change the picture.`;
}

function renderResult(a, ref, refName, code) {
  const [lo, hi] = a.interval;
  const notes = [];
  if (a.nClips < 3) notes.push("With fewer than 3 clips the interval is too narrow to trust: it only reflects variation within the clip(s). Record 5 to 8 clips.");
  if (a.clipSd !== null && (a.clipSd > G.SPREAD_WARN || (a.shareAbove > 0 && a.shareAbove < 1))) notes.push(`<b>The clips disagree</b>: ${Math.round(100 * a.shareAbove)}% of them are above the threshold (spread ${a.clipSd.toFixed(2)}). Check that all clips were recorded the same way.`);
  const rows = a.perFeature.map((p) => `<tr><td>${esc(MODEL.labels[p.feature])}<span class="small"><br>${p.pd_pattern}; value ${Number.isFinite(p.value) ? p.value.toFixed(3) : "n/a"}</span></td><td class="num">${p.z === null ? "n/a" : p.z.toFixed(2)}</td><td>${p.in_pd_direction ? "yes" : "no"}</td><td class="num">${(p.effect >= 0 ? "+" : "") + p.effect.toFixed(3)}</td></tr>`).join("");
  $("#result").innerHTML = `
  <div class="card">
    <div class="band ${a.band}"><div class="big">${a.band[0].toUpperCase() + a.band.slice(1)} · score ${a.score.toFixed(2)}</div>
      <p>Follow-up threshold ${a.threshold.toFixed(2)}. 90% interval over the clips: <b>${lo.toFixed(2)} to ${hi.toFixed(2)}</b>, from ${a.nClips} clip(s) (${a.nWindows} analysis windows).</p></div>
    <p>${BAND_TEXT[a.band]}</p>
    <h3>In plain words</h3><p>${plainSummary(a)}</p>
    ${notes.map((n) => `<p class="note">${n}</p>`).join("")}
    <h3>Walking-speed check</h3><p>${speedText(a)}</p>
    <p class="small">${refQuality(ref, refName)}</p>
    <p class="small">Person: ${esc(code || "(not saved)")} · ${new Date().toLocaleString()} · model ${esc(MODEL.version)} · app ${APP_VERSION}</p>
    <button class="btn ghost noprint" id="btn-print">Save as PDF / print</button>
  </div>
  <div class="card"><h3>Score of each clip</h3>${Ch.clipScores(a)}</div>
  <div class="card"><h3>Features compared with healthy walkers</h3><p class="small">Red = moved toward the pattern seen in Parkinson's.</p>${Ch.featureBars(a, MODEL.labels)}
    <h3>How much each feature moved the score</h3>${Ch.effectBars(a, MODEL.labels)}</div>
  <div class="card"><h3>Gait cycle (first clip)</h3>${Ch.gaitCurves(a.firstSeq, ref.example, MODEL.filt)}</div>
  <div class="card"><h3>Feature details</h3><div class="scroll"><table><tr><th>Feature</th><th>IQRs from healthy</th><th>Toward PD</th><th>Effect</th></tr>${rows}</table></div>
    <p class="small">Research prototype built on small public datasets. Not a medical device and cannot diagnose Parkinson's disease. If you have concerns about your movement, see a clinician.</p></div>`;
  $("#btn-print").onclick = () => window.print();
  $("#result").scrollIntoView({ behavior: "smooth" });
}

$("#scr-run").addEventListener("click", async () => {
  const refName = $("#scr-ref").value, ref = getRefByName(refName);
  if (!ref) { alert("Choose a reference first."); return; }
  const clips = scrList.good();
  status("Scoring..."); await new Promise((r) => setTimeout(r, 30));
  try {
    const a = G.assess(MODEL, ref, clips);
    const code = S.safeName($("#scr-code").value);
    if (code) S.addVisit(code, { date: stamp(), score: +a.score.toFixed(3),
      low: +a.interval[0].toFixed(3), high: +a.interval[1].toFixed(3), band: a.band, threshold: a.threshold,
      speedNeutral: +a.speedNeutral.toFixed(3), nClips: a.nClips, reference: refName, model: MODEL.version });
    renderResult(a, ref, refName, code);
  } catch (e) { alert("Analysis failed: " + (e.message || e)); }
  status("");
});

// ------------------------------------------------------------------ tab: history
function renderHistoryPicker() {
  const sel = $("#his-code"), people = S.listPeople(), cur = sel.value;
  sel.innerHTML = people.length ? people.map((p) => `<option>${esc(p)}</option>`).join("") : "<option value=''>(no saved visits yet)</option>";
  if (people.includes(cur)) sel.value = cur;
  renderHistory();
}
function renderHistory() {
  const code = $("#his-code").value, rows = code ? S.getHistory(code) : [];
  if (!rows.length) { $("#his-out").innerHTML = `<p class="hint">Enter a person code when screening to save visits here.</p>`; return; }
  $("#his-out").innerHTML = `${Ch.historyChart(rows)}<p class="small">Only compare visits recorded with the same setup and reference.</p>
    <div class="scroll"><table><tr><th>Date</th><th>Band</th><th>Score</th><th>Interval</th><th>Typical speed</th><th>Clips</th><th>Reference</th></tr>
    ${rows.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.band)}</td><td class="num">${r.score.toFixed(2)}</td><td class="num">${r.low.toFixed(2)}–${r.high.toFixed(2)}</td><td class="num">${r.speedNeutral.toFixed(2)}</td><td class="num">${r.nClips}</td><td>${esc(r.reference)}</td></tr>`).join("")}</table></div>
    <button class="btn small danger" id="his-del">Delete this person's history</button>`;
  $("#his-del").onclick = () => { if (confirm(`Delete all visits of ${code}?`)) { S.deleteHistory(code); renderHistoryPicker(); } };
}
$("#his-code").addEventListener("change", renderHistory);

// ------------------------------------------------------------------ tab: about + data
function renderAbout() {
  const cmp = MODEL.compare ? `<h3>Why a random forest</h3><p class="hint">Every model was trained on two datasets and tested on the third, each held out in turn, with features and threshold chosen on the training datasets only.</p>
    <div class="scroll"><table><tr><th>Model</th><th>Mean AUC</th><th>Lowest AUC</th><th>Mean bal. acc.</th></tr>${MODEL.compare.map((r) => `<tr><td>${esc(r.model)}</td><td class="num">${r.mean_auc.toFixed(3)}</td><td class="num">${r.min_auc.toFixed(3)}</td><td class="num">${r.mean_bal_acc.toFixed(3)}</td></tr>`).join("")}</table></div>` : "";
  $("#about-model").innerHTML = `<h2>About the model</h2><ul>
    <li><b>Classifier:</b> random forest (${MODEL.trees.length} trees) on ${MODEL.features.length} gait features: ${MODEL.features.map((c) => esc(MODEL.labels[c])).join(", ")}.</li>
    <li><b>Normalisation:</b> every feature is expressed relative to healthy walkers recorded with the same camera setup, which is why each setup needs its own reference.</li>
    <li><b>Follow-up threshold:</b> ${MODEL.threshold.toFixed(2)}, chosen on the training datasets only.</li>
    <li><b>Version:</b> model ${esc(MODEL.version)} (exported ${esc(MODEL.exported)}), app ${APP_VERSION}.</li>
    <li><b>Runs on this phone:</b> pose detection (MediaPipe), features and model all run in the browser. Videos are not uploaded anywhere.</li></ul>
    ${cmp}
    <h3>Known limits</h3><ul><li>Step size and cadence are linked to walking speed; every result includes a speed check.</li>
    <li>Small training sets; held-out AUC 0.83 to 0.99 with a healthy reference from the same setup.</li>
    <li>The experimental severity estimate of the laptop version is not included here.</li>
    <li>Not yet validated on phone recordings.</li></ul>`;
}
$("#bk-export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([S.exportAll()], { type: "application/json" }));
  a.download = `gaitcheck-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
};
$("#bk-import").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try { S.importAll(await f.text()); renderRefs(); alert("Backup restored."); } catch (x) { alert("Could not restore: " + x.message); }
});
$("#bk-clear").onclick = () => { if (confirm("Delete all references, history and saved clips on this phone?")) { S.clearAll(); calList.clear(); scrList.clear(); D.clearAllClips(); renderRefs(); alert("Deleted."); } };

// ------------------------------------------------------------------ remember the form fields
const FORM = ["cal-name", "cal-people", "scr-code"];
function saveForm() {
  try { localStorage.setItem("pdgait.form.v1", JSON.stringify(Object.fromEntries([...FORM, "scr-ref"].map((id) => [id, $("#" + id).value])))); } catch (e) { /* ignore */ }
}
function loadForm() { try { const f = JSON.parse(localStorage.getItem("pdgait.form.v1") || "{}"); for (const id of FORM) if (f[id] != null) $("#" + id).value = f[id]; return f; } catch (e) { return {}; } }
for (const id of [...FORM, "scr-ref"]) { $("#" + id).addEventListener("change", saveForm); $("#" + id).addEventListener("input", saveForm); }

// ------------------------------------------------------------------ start
(async function start() {
  try {
    status("Loading the model...");
    const [m, r] = await Promise.all([fetch("model.json").then((x) => x.json()), fetch("reference_default.json").then((x) => x.json())]);
    MODEL = new G.Model(m); DEFAULT_REF = r;
    const form = loadForm();
    renderRefs(form["scr-ref"]); renderAbout(); status("");
    await calList.restore(); await scrList.restore();        // clips added before the app was closed or reloaded
  } catch (e) { status("Could not load the model files: " + e.message); }
  document.querySelector(".brand p").textContent = `Research prototype · runs on this phone · v${APP_VERSION}`;
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    // when a new version has been published, reload once so the new files are used straight away
    let reloaded = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js").then((reg) => reg.update()).catch(() => {});
  }
})();
