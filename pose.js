// Video -> (T, 12, 3) pose sequence in the browser, matching pdgait_pose.video_to_pose:
// MediaPipe Pose Landmarker (heavy), VIDEO mode, frames sampled at 30 fps, longest side at most 1280 px,
// world landmarks as [x, -y, -z], missing frames filled with the previous pose, detection rate counted
// from the first detection on.
import { FilesetResolver, PoseLandmarker } from "./vision_bundle.mjs";
import { FPS } from "./gait.js";

export const MP_IDX = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const LOCAL_MODEL = new URL("./pose_landmarker_heavy.task", import.meta.url).href;
const REMOTE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task";
const WASM = new URL(".", import.meta.url).href.replace(/\/$/, "");     // wasm files sit next to this file
const MAX_SIDE = 1280, MAX_SECONDS = 60;

let landmarker = null, lastTs = 0;

async function create(fileset, modelAssetPath, delegate) {
  return PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numPoses: 1 });
}

export async function getLandmarker(status = () => {}) {
  if (landmarker) return landmarker;
  status("Loading the pose model (about 30 MB, first time only)...");
  const fileset = await FilesetResolver.forVisionTasks(WASM);
  let path = REMOTE_MODEL;
  try { const r = await fetch(LOCAL_MODEL, { method: "HEAD" }); if (r.ok) path = LOCAL_MODEL; } catch (e) { /* use remote */ }
  try { landmarker = await create(fileset, path, "GPU"); }
  catch (e) { landmarker = await create(fileset, path, "CPU"); }
  status("");
  return landmarker;
}

function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto";
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error("this browser cannot read the video format (try MP4/H.264, or record again)"));
    v.src = URL.createObjectURL(file);
  });
}
function seek(v, t) {
  return new Promise((resolve) => {
    const done = () => { v.removeEventListener("seeked", done); resolve(); };
    v.addEventListener("seeked", done);
    v.currentTime = t;
  });
}
async function duration(v) {
  if (Number.isFinite(v.duration) && v.duration > 0) return v.duration;
  await seek(v, 1e7);                                      // some recordings report Infinity until the end is read
  const d = v.currentTime; await seek(v, 0); return d;
}
function frameCanvas(v) {
  const s = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
  return c;
}

// Is the WHOLE body in view in this frame? MediaPipe still returns a full skeleton when only the head or
// upper body is visible (it guesses the legs), so a detection alone is not enough. A frame counts as
// "whole body" when all 12 joints used by the model lie inside the picture and the legs are clearly seen.
const LEG_IDX = [23, 24, 25, 26, 27, 28];                 // hips, knees, ankles
const EDGE = 0.02, MIN_LEG_VISIBILITY = 0.5;
export function wholeBody(L) {
  if (!L) return false;
  const inside = MP_IDX.every((k) => L[k].x >= -EDGE && L[k].x <= 1 + EDGE && L[k].y >= -EDGE && L[k].y <= 1 + EDGE);
  const vis = LEG_IDX.reduce((a, k) => a + (L[k].visibility ?? 1), 0) / LEG_IDX.length;
  return inside && vis >= MIN_LEG_VISIBILITY;
}

// Early stop: CHECK_S seconds after the person first appears, give up if the whole body was seen in less than
// EARLY_MIN of those frames (for example a face-only video), instead of processing the rest of the clip.
// Frames before the person appears are not counted, because people often walk into the picture.
const CHECK_S = 4, EARLY_MIN = 0.1;

// Returns {pts (T x 12 x 3 metres) or null, detectRate, wholeBodyRate, wholeBodySeconds, durationS, stoppedEarly}
// detectRate and wholeBodyRate are counted from the first detection on, like the Python pipeline.
export async function videoToPose(file, progress = () => {}) {
  const lm = await getLandmarker(progress);
  const v = await loadVideo(file);
  try {
    const dur = Math.min(await duration(v), MAX_SECONDS);
    const n = Math.max(1, Math.floor(dur * FPS));
    const c = frameCanvas(v), ctx = c.getContext("2d", { willReadFrequently: false });
    const frames = []; let det = 0, whole = 0;
    for (let i = 0; i < n; i++) {
      await seek(v, Math.min(i / FPS, Math.max(0, v.duration - 0.001)));
      ctx.drawImage(v, 0, 0, c.width, c.height);
      lastTs = Math.max(lastTs + 1, Math.round(performance.now()));          // timestamps must keep increasing
      const r = lm.detectForVideo(c, lastTs);
      if (r.worldLandmarks && r.worldLandmarks.length) {
        const w = r.worldLandmarks[0];
        frames.push(MP_IDX.map((k) => [w[k].x, -w[k].y, -w[k].z]));
        det++;
        if (wholeBody(r.landmarks && r.landmarks[0])) whole++;
      } else if (frames.length) {
        frames.push(frames[frames.length - 1]);
      }
      if (frames.length === CHECK_S * FPS && n > i + 1 && whole / frames.length < EARLY_MIN) {
        progress("");
        return { pts: null, detectRate: det / frames.length, wholeBodyRate: whole / frames.length, wholeBodySeconds: whole / FPS,
                 durationS: frames.length / FPS, stoppedEarly: true };
      }
      if (i % 5 === 0) progress(`Finding the body: ${Math.round((100 * i) / n)}%`);
    }
    progress("");
    const m = Math.max(frames.length, 1);
    return { pts: frames.length > 10 ? frames : null, detectRate: det / m, wholeBodyRate: whole / m, wholeBodySeconds: whole / FPS,
             durationS: frames.length / FPS, stoppedEarly: false };
  } finally {
    URL.revokeObjectURL(v.src);
  }
}

const BONES = [[0, 1], [0, 2], [2, 4], [1, 3], [3, 5], [0, 6], [1, 7], [6, 7], [6, 8], [8, 10], [7, 9], [9, 11]];

// Four frames with the detected 2D skeleton drawn on top; returns a canvas
export async function previewFrames(file, nFrames = 4, width = 240) {
  const lm = await getLandmarker();
  const v = await loadVideo(file);
  try {
    const dur = await duration(v);
    const h = Math.round((v.videoHeight / v.videoWidth) * width);
    const out = document.createElement("canvas");
    out.width = width * nFrames + 4 * (nFrames - 1); out.height = h;
    const ctx = out.getContext("2d");
    const c = frameCanvas(v), cc = c.getContext("2d");
    for (let k = 0; k < nFrames; k++) {
      await seek(v, (dur * (k + 1)) / (nFrames + 1));
      cc.drawImage(v, 0, 0, c.width, c.height);
      lastTs = Math.max(lastTs + 1, Math.round(performance.now()));
      const r = lm.detectForVideo(c, lastTs);
      const x0 = k * (width + 4);
      ctx.drawImage(c, x0, 0, width, h);
      let label = "no body found";
      if (r.landmarks && r.landmarks.length) {
        const L = r.landmarks[0], P = MP_IDX.map((i) => [x0 + L[i].x * width, L[i].y * h]);
        ctx.strokeStyle = "#22c55e"; ctx.lineWidth = 2.5;
        for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(...P[a]); ctx.lineTo(...P[b]); ctx.stroke(); }
        ctx.fillStyle = "#ef4444";
        for (const p of P) { ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, 2 * Math.PI); ctx.fill(); }
        label = wholeBody(L) ? "whole body found" : "body partly outside or hidden";
      }
      ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(x0, 0, width, 20);
      ctx.fillStyle = "#fde047"; ctx.font = "12px system-ui"; ctx.fillText(label, x0 + 6, 14);
    }
    return out;
  } finally {
    URL.revokeObjectURL(v.src);
  }
}
