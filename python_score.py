"""
Check the phone app against the Python pipeline on the same .npy sequences.

  python python_score.py --pd /content/drive/MyDrive/pd --out /content/drive/MyDrive/pd/out  martinez_xxx.npy martinez_yyy.npy ...

Scores the given sequences (one person's clips) with the default reference, like the app's "default" option.
Upload the same .npy files in the app (Screen tab, reference "default"): the score must be identical
(the 90% interval can differ slightly, because it is a random bootstrap).
"""
import sys, json, argparse
ap = argparse.ArgumentParser()
ap.add_argument("--pd", required=True, help="folder with train_baseline.py, pdgait_pose.py, pdgait_predict_v2.py, pdgait_extras.py")
ap.add_argument("--out", required=True, help="folder with pdgait_model.joblib and pdgait_reference.json")
ap.add_argument("files", nargs="+")
a = ap.parse_args()
sys.path.insert(0, a.pd)
import pdgait_predict_v2 as pw, pdgait_extras as ex
b = pw.load_bundle(f"{a.out}/pdgait_model.joblib")
ref = json.load(open(f"{a.out}/pdgait_reference.json"))
cfg = dict(min_detect=0.7, min_seconds=2.0, window_s=3.5)
clips = [c for c in (ex.load_clip(f, cfg) for f in a.files) if c["seq"] is not None]
r = ex.assess(clips, b, ref)
print(f"score {r['score']:.4f}  band {r['band']}  score with typical speed {r['speed_neutral_score']:.4f}  "
      f"({r['n_clips']} clips, {r['n_windows']} windows)")
for c, s in zip(r["clip_names"], r["clip_scores"]):
    print(f"  {c}: {s:.4f}")
