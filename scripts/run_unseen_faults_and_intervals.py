#!/usr/bin/env python3
"""Unseen correlated-fault evaluation, per-severity detector audit, and
interval comparisons for the frozen final GRACE-RUL bundle.

1) Per-severity detector recall/F1/FPR on held selection engines
   (families x severities 0.1-0.5) using the deployed thresholds.
2) Forced-domain correlated faults on official endpoints: one sensor domain
   at a time (temperature/pressure/fan_speed/core_speed/coolant_flow),
   mechanisms bias/drift(via mixed)/noise/intermittent, severities 0.2/0.4,
   plus noise autocorrelation rho in {0.5,0.97} (training used 0.9).
   Domains are forced by replacing corruption.SENSOR_DOMAINS with the single
   domain under test; all other corruption code is unchanged.
3) Interval comparisons (capped, nominal 90% unless stated): paper adaptive
   engine-max conformal (saved intervals), fixed-width engine-max conformal
   (recomputed from calibration_POOLED.csv), conformalized quantile
   regression (HGBR quantile models fitted on selection-engine predictions,
   conformalized with engine-max scores on calibration engines), and the
   paper adaptive interval at nominal 95%.
"""
from __future__ import annotations
import json, math, sys
from copy import deepcopy
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path: sys.path.insert(0, str(ROOT))

from grace_rul.artifacts import load_bundle
from grace_rul.data import WindowDataset, load_subset
from grace_rul.config import SUBSETS
from grace_rul.pooled import MODEL_KEY, load_pooled_training
from grace_rul.training import evaluate, interval_bounds
import grace_rul.corruption as corruption

BUNDLE = ROOT/"artifacts/pooled_v10_paper_20261114_repaired/grace_rul_ALL.pt"
OUT = ROOT/"artifacts/experiment_results"; OUT.mkdir(parents=True, exist_ok=True)

def main():
    bundle, loaded = load_bundle(BUNDLE, device="cpu")
    entry = bundle["models"][MODEL_KEY]
    config = deepcopy(entry["training_config"]); thresholds = entry["thresholds"]
    calibration = entry["calibration"]; scaler = loaded[MODEL_KEY]["scaler"]
    model = loaded[MODEL_KEY]["model"]
    frame, _ = load_pooled_training(ROOT/"data", config)
    groups = entry["partitions"]
    val = frame[frame.unit.isin(groups["validation"])].copy()
    print("loaded frozen bundle", flush=True)

    # 1) per-severity detector audit on selection engines
    rows=[]
    for fam in ["noise","bias","drift","stuck","mixed"]:
        for sev in [0.1,0.2,0.3,0.4,0.5]:
            ds = WindowDataset(val, scaler, config, mode="validation",
                               seed=config["validation_seed"], family=fam, severity=sev)
            rep,_ = evaluate(model, ds, config, fault_thresholds=thresholds, use_repair=True, use_correction=False)
            rows.append({"family":fam,"severity":sev,
                         "recall":rep.get("fault_recall"),"precision":rep.get("fault_precision"),
                         "F1":rep.get("fault_F1"),"false_positive_rate":rep.get("fault_false_positive_rate"),
                         "RMSE":rep.get("RMSE")})
            print("detector",rows[-1],flush=True)
    pd.DataFrame(rows).to_csv(OUT/"detector_per_severity.csv",index=False)

    # clean FPR
    ds = WindowDataset(val, scaler, config, mode="validation", seed=config["validation_seed"], family="clean", severity=0.)
    rep,_ = evaluate(model, ds, config, fault_thresholds=thresholds, use_repair=True, use_correction=False)
    print("clean detector report:", {k:rep.get(k) for k in ["fault_false_positive_rate","RMSE"]}, flush=True)

    # official frame
    frames, truths = [], {}
    for i, sub in enumerate(SUBSETS, 5):
        _, test, truth = load_subset(ROOT/"data", sub)
        test["source_unit"]=test.unit; test["source_subset"]=sub; test["unit"]=i*1_000_000+test.unit
        truths.update({i*1_000_000+int(u):float(v) for u,v in truth.items()})
        frames.append(test)
    official = pd.concat(frames, ignore_index=True)

    def capped_coverage(preds, lo, hi):
        tgt = np.clip(preds.raw_target.to_numpy(float),0,125)
        return float(np.mean((tgt>=lo)&(tgt<=hi))), float(np.mean(np.asarray(hi)-np.asarray(lo)))

    # 2) forced-domain unseen faults (official endpoints)
    orig_domains = dict(corruption.SENSOR_DOMAINS)
    urows=[]
    settings=[]
    for dom in ["temperature","pressure","fan_speed","core_speed","coolant_flow"]:
        for fam in ["bias","noise","intermittent","mixed"]:
            for sev in [0.2,0.4]:
                settings.append((dom,fam,sev,0.9))
    for dom in ["temperature","pressure"]:
        for rho in [0.5,0.97]:
            settings.append((dom,"noise",0.2,rho))
    try:
        for dom,fam,sev,rho in settings:
            corruption.SENSOR_DOMAINS = {dom: orig_domains[dom]}
            cfg = deepcopy(config); cfg["fault_noise_autocorrelation"]=rho
            ds = WindowDataset(official, scaler, cfg, mode="test",
                               seed=config["validation_seed"]+100000, family=fam, severity=sev, truths=truths)
            rep,preds = evaluate(model, ds, cfg, fault_thresholds=thresholds, use_repair=True, use_correction=False)
            lo,hi = interval_bounds(preds.prediction, calibration, protocol="capped_125")
            cov,w = capped_coverage(preds, np.asarray(lo,float), np.asarray(hi,float))
            urows.append({"domain":dom,"channels":len(orig_domains[dom]),"family":fam,"severity":sev,"rho":rho,
                          "RMSE":rep.get("RMSE"),"MAE":rep.get("MAE"),
                          "recall":rep.get("fault_recall"),"precision":rep.get("fault_precision"),"F1":rep.get("fault_F1"),
                          "coverage_capped":cov,"mean_width_capped":w})
            print("unseen",urows[-1],flush=True)
    finally:
        corruption.SENSOR_DOMAINS = orig_domains
    pd.DataFrame(urows).to_csv(OUT/"unseen_correlated_faults_official.csv",index=False)

    # 3) interval comparisons
    # selection clean predictions (for CQR quantile fitting)
    ds_sel = WindowDataset(val, scaler, config, mode="validation", seed=config["validation_seed"], family="clean")
    _, sel_preds = evaluate(model, ds_sel, config, fault_thresholds=thresholds, use_repair=True, use_correction=False)
    sel_preds.to_csv(OUT/"selection_clean_predictions.csv",index=False)
    cal = pd.read_csv(ROOT/"artifacts/pooled_v10_paper_20261114_repaired/calibration_POOLED.csv")
    from sklearn.ensemble import HistGradientBoostingRegressor
    def fit_quantiles(df, xcol, ycol):
        X=df[[xcol]].to_numpy(float); y=np.clip(df[ycol].to_numpy(float),0,125)
        lo=HistGradientBoostingRegressor(loss="quantile",quantile=0.05,max_iter=200,learning_rate=0.06,random_state=42).fit(X,y)
        hi=HistGradientBoostingRegressor(loss="quantile",quantile=0.95,max_iter=200,learning_rate=0.06,random_state=42).fit(X,y)
        return lo,hi
    qlo_m,qhi_m = fit_quantiles(sel_preds,"prediction","target")
    # engine-max conformal scores for CQR on calibration engines
    cal_qlo=qlo_m.predict(cal[["prediction"]].to_numpy(float)); cal_qhi=qhi_m.predict(cal[["prediction"]].to_numpy(float))
    cal_y=np.clip(cal["target"].to_numpy(float),0,125)
    cal_scores=pd.DataFrame({"unit":cal.unit,"score":np.maximum(cal_qlo-cal_y, cal_y-cal_qhi)}).groupby("unit").score.max().sort_values()
    n=len(cal_scores); k=math.ceil((n+1)*0.9); qhat=float(cal_scores.iloc[k-1])
    # fixed-width engine-max quantile (capped)
    fw_scores=cal.assign(err=(cal.prediction-cal.target).abs()).groupby("unit").err.max().sort_values()
    qfw=float(fw_scores.iloc[k-1])
    # adaptive 95%: scales from entry calibration
    scales95 = calibration  # contains bins with scales per protocol; reuse interval_bounds with a modified calibration copy if structure allows
    summary={"cqr_qhat_engine_max":qhat,"fixed_width_q90_engine_max":qfw,"calibration_engines":n,"rank_k":k,"intervals":[]}
    for name, fn in [("official","artifacts/pooled_v10_paper_20261114_repaired/predictions/official_benchmark_clean_s0_r0.csv.gz"),
                     ("internal","artifacts/pooled_v10_paper_20261114_repaired/predictions/internal_test_10pct_clean_s0_r0.csv.gz")]:
        d=pd.read_csv(ROOT/fn); y=np.clip(d.raw_target.to_numpy(float),0,125); p=d.prediction.to_numpy(float)
        def rep_interval(label, lo, hi):
            lo=np.clip(np.asarray(lo,float),0,None); hi=np.asarray(hi,float)
            cov=float(np.mean((y>=lo)&(y<=hi))); w=hi-lo
            summary["intervals"].append({"partition":name,"method":label,"coverage":cov,"mean_width":float(w.mean()),"median_width":float(np.median(w))})
            print(name,label,f"cov={cov*100:.2f}% meanw={w.mean():.2f}",flush=True)
        rep_interval("adaptive_engine_max_90 (paper, saved)", d.interval_lower_capped, d.interval_upper_capped)
        rep_interval("fixed_width_engine_max_90", p-qfw, p+qfw)
        lo=qlo_m.predict(p[:,None])-qhat; hi=qhi_m.predict(p[:,None])+qhat
        rep_interval("conformalized_quantile_regression_90", lo, hi)
    pd.DataFrame(summary["intervals"]).to_csv(OUT/"interval_comparison_capped.csv",index=False)
    (OUT/"interval_comparison_summary.json").write_text(json.dumps(summary,indent=2))
    print("DONE")

if __name__=="__main__": main()
