#!/usr/bin/env python3
"""Age-only and simple gradient-boosting baselines on the frozen v10 splits.

Protocol (matched to the final GRACE-RUL run):
- partitions reproduced by split_pooled_engines(frame, split_seed=42);
- fitting engines: fixed causal prefix grid (cycle 30, stride 30) for training;
- selection (36) and internal-test (71) engines: same prefix grid;
- official test: final observed endpoint of each of the 707 test engines;
- target: capped RUL min(raw,125); raw reported for reference.
Models: HistGradientBoostingRegressor.
  age_only: [cycle/500 clipped]
  sensor_age_simple: age + last-row settings/sensors (raw units as recorded)
No interval calibration is fitted for these point baselines.
"""
from __future__ import annotations
import json, sys
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path: sys.path.insert(0, str(ROOT))
from grace_rul.pooled import load_pooled_training, split_pooled_engines
from grace_rul.data import load_subset
from grace_rul.config import SUBSETS

OUT = ROOT / "artifacts/experiment_results"
OUT.mkdir(parents=True, exist_ok=True)

summary = json.load(open(ROOT/"artifacts/pooled_v10_paper_20261114_repaired/paper_model_summary.json"))
config = summary["config"]
frame, hashes = load_pooled_training(ROOT/"data", config)
groups = split_pooled_engines(frame, config["split_seed"])
print({k: len(v) for k, v in groups.items()})
assert len(groups["fit"])==567 and len(groups["validation"])==36 and len(groups["calibration"])==35 and len(groups["test"])==71

SENSORS = [f"sensor_{i}" for i in range(1,22)]
SETTINGS = ["setting_1","setting_2","setting_3"]

def grid_rows(df):
    """One row per (engine, grid cycle): features at that cycle + capped/raw target."""
    df = df.sort_values(["unit","cycle"])
    last_cycle = df.groupby("unit")["cycle"].transform("max")
    df = df.assign(raw_target=last_cycle-df["cycle"])
    grid = df[(df["cycle"]>=30) & ((df["cycle"]-30)%30==0)].copy()
    return grid

def feats(df, kind):
    age = np.clip(df["cycle"].to_numpy(float)/500.0, 0, 1)[:,None]
    if kind=="age_only":
        return age
    return np.hstack([age, df[SETTINGS].to_numpy(float), df[SENSORS].to_numpy(float)])

def rmse(a,b): return float(np.sqrt(np.mean((np.asarray(a)-np.asarray(b))**2)))
def mae(a,b): return float(np.mean(np.abs(np.asarray(a)-np.asarray(b))))
def nasa(pred, tgt):
    d=np.asarray(pred)-np.asarray(tgt)
    return float(np.sum(np.where(d<0, np.exp(-d/13)-1, np.exp(d/10)-1)))

fit_g = grid_rows(frame[frame.unit.isin(groups["fit"])])
sel_g = grid_rows(frame[frame.unit.isin(groups["validation"])])
int_g = grid_rows(frame[frame.unit.isin(groups["test"])])

official_frames, truths = [], {}
for i, sub in enumerate(SUBSETS, 5):
    _, test, truth = load_subset(ROOT/"data", sub)
    test["source_unit"]=test.unit; test["source_subset"]=sub
    test["unit"]=i*1_000_000+test.unit
    truths.update({i*1_000_000+int(u):float(v) for u,v in truth.items()})
    official_frames.append(test)
off = pd.concat(official_frames, ignore_index=True).sort_values(["unit","cycle"])
off_last = off.groupby("unit").tail(1).copy()
off_last["raw_target"] = off_last["unit"].map(truths)
assert len(off_last)==707

from sklearn.ensemble import HistGradientBoostingRegressor
results=[]
for kind in ["age_only","sensor_age_simple"]:
    m = HistGradientBoostingRegressor(max_iter=300, learning_rate=0.06, max_depth=None, random_state=42)
    m.fit(feats(fit_g,kind), np.clip(fit_g["raw_target"].to_numpy(float),0,125))
    for name, df in [("selection",sel_g),("internal_test",int_g),("official",off_last)]:
        pred = np.clip(m.predict(feats(df,kind)),0,None)
        capped = np.clip(df["raw_target"].to_numpy(float),0,125)
        raw = df["raw_target"].to_numpy(float)
        results.append({"model":kind,"partition":name,"N":len(df),
            "capped_RMSE":rmse(pred,capped),"capped_MAE":mae(pred,capped),
            "capped_NASA":nasa(pred,capped),
            "raw_RMSE":rmse(pred,raw),"raw_MAE":mae(pred,raw)})
        print(kind,name,f"N={len(df)} cappedRMSE={rmse(pred,capped):.2f} rawRMSE={rmse(pred,raw):.2f}")

pd.DataFrame(results).to_csv(OUT/"age_simple_baseline_metrics.csv",index=False)
(OUT/"age_simple_baseline_summary.json").write_text(json.dumps(
 {"protocol":"HGBR(300 iters, lr0.06, seed42); fit prefixes grid30/30 on 567 fit engines; capped target",
  "partitions":{k:len(v) for k,v in groups.items()}, "results":results}, indent=2))
print("wrote", OUT/"age_simple_baseline_metrics.csv")
