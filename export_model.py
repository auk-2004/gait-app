"""
Export the trained classifier and the default healthy reference to JSON for the phone web app.

  python export_model.py --model pdgait_model.joblib --reference pdgait_reference.json --out ../models
Needs scikit-learn 1.6.1 (the version the model was trained with).
Writes models/model.json and models/reference_default.json.
"""
import os, json, hashlib, argparse, time
import numpy as np, joblib
from scipy.signal import butter

LABELS = {"step_amp": "Step size", "stride_freq": "Cadence (stride frequency)",
          "stride_cv": "Stride irregularity", "knee_rom": "Knee range of motion",
          "knee_rom_asym": "Knee motion left/right difference", "knee_mean": "Average knee bend",
          "elbow_mean": "Average elbow angle", "arm_swing": "Arm swing",
          "arm_swing_asym": "Arm swing left/right difference", "trunk_lean_mean": "Average trunk lean",
          "trunk_lean_std": "Trunk lean variability", "ankle_height_rom": "Foot lift"}


def export_tree(t):
    v = t.value[:, 0, :]
    p1 = v[:, 1] / np.clip(v.sum(1), 1e-12, None)              # class-1 fraction at every node
    return {"l": t.children_left.tolist(), "r": t.children_right.tolist(), "f": t.feature.tolist(),
            "t": [float(x) for x in t.threshold], "v": [float(x) for x in p1]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--reference", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--compare", default=None, help="optional results_pdgait_compare.csv for the About tab")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    b = joblib.load(a.model)
    imp, rf = b["model"].steps[0][1], b["model"].steps[-1][1]
    assert list(rf.classes_) == [0, 1]
    bb, aa = butter(2, min(b["smooth_hz"] / 15.0, 0.99))          # same filter as train_baseline.gait_features
    sha = hashlib.sha1(open(a.model, "rb").read()).hexdigest()[:8]
    out = {"format": 1, "version": f"{os.path.basename(a.model)} #{sha}",
           "exported": time.strftime("%Y-%m-%d"),
           "features": b["features"], "threshold": float(b["threshold"]), "direction": b["direction"],
           "mode": b["mode"], "smooth_hz": float(b["smooth_hz"]),
           "train_iqr": {k: float(v) for k, v in b.get("train_iqr", {}).items()},
           "butter_b": [float(x) for x in bb], "butter_a": [float(x) for x in aa],
           "imputer": [float(x) for x in imp.statistics_], "labels": LABELS,
           "trees": [export_tree(e.tree_) for e in rf.estimators_]}
    if a.compare and os.path.exists(a.compare):
        import pandas as pd
        R = pd.read_csv(a.compare)
        t = R.groupby("model")[["auc", "bal_acc"]].agg(["mean", "min"]).round(3)
        out["compare"] = [{"model": m, "mean_auc": float(r[("auc", "mean")]), "min_auc": float(r[("auc", "min")]),
                           "mean_bal_acc": float(r[("bal_acc", "mean")]), "min_bal_acc": float(r[("bal_acc", "min")])}
                          for m, r in t.sort_values(("auc", "mean"), ascending=False).iterrows()]
    with open(os.path.join(a.out, "model.json"), "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    ref = json.load(open(a.reference))
    ref["name"] = "default"
    with open(os.path.join(a.out, "reference_default.json"), "w") as fh:
        json.dump(ref, fh, indent=1)
    print("wrote", os.path.join(a.out, "model.json"), f"({len(out['trees'])} trees, version {out['version']})")


if __name__ == "__main__":
    main()
