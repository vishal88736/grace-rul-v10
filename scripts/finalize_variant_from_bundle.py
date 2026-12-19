#!/usr/bin/env python3
"""Run final evaluation for a variant bundle exported before the
load_bundle recovery-audit validation stopped the original run.
Loads weights directly (no recovery-audit revalidation), then executes the
same internal/official clean/stuck/mixed evaluation and writes test_metrics,
predictions, v10_report.json and variant_summary.json into the output dir.
"""
from __future__ import annotations
import argparse, json, sys
from copy import deepcopy
from pathlib import Path
import pandas as pd, torch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path: sys.path.insert(0, str(ROOT))

from grace_rul.config import SUBSETS
from grace_rul.data import OperatingRegimeScaler, WindowDataset, load_subset
from grace_rul.model import GraceRUL
from grace_rul.pooled import MODEL_KEY, _annotate, _point_rows, load_pooled_training, sha, write_json
from grace_rul.repair import engine_bootstrap, interval_band_report, long_rul_report, per_engine_tail
from grace_rul.training import device_for, evaluate, interval_bounds
from scripts.run_variant_finetunes import _json_safe

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("output_dir", type=Path)
    ap.add_argument("--variant-name", required=True)
    args = ap.parse_args()
    output = args.output_dir.resolve()
    bundle = torch.load(output/"grace_rul_ALL.pt", map_location="cpu", weights_only=True)
    entry = bundle["models"][MODEL_KEY]
    config = deepcopy(entry["training_config"])
    dev = device_for({"device": "auto"}); config["device"] = str(dev)
    scaler = OperatingRegimeScaler(entry["scaler"])
    model = GraceRUL(config).to(dev)
    model.load_state_dict(entry["state_dict"])
    if entry.get("recovery_support"):
        model.set_recovery_envelope(entry["recovery_support"])
    model.eval()
    thresholds = entry["thresholds"]; calibration = entry["calibration"]
    groups = entry["partitions"]
    frame, _ = load_pooled_training(ROOT/"data", config)
    engines = pd.DataFrame(entry["engine_manifest"])
    (output/"predictions").mkdir(exist_ok=True)

    internal_rows, internal_diag = [], []
    internal_frame = frame[frame.unit.isin(groups["test"])].copy()
    for family, severity, replicate in [("clean",0.,0),("stuck",.2,0),("stuck",.2,1),("stuck",.2,2),("mixed",.2,0),("mixed",.2,1),("mixed",.2,2)]:
        ds = WindowDataset(internal_frame, scaler, config, mode="heldout",
                           seed=config["validation_seed"]+100000+replicate, family=family, severity=severity)
        report, predictions = evaluate(model, ds, config, fault_thresholds=thresholds, capture_recovery_tails=True)
        predictions = _annotate(predictions, engines)
        for protocol, name in [(f"capped_{config['train_rul_cap']:g}","capped"),("official_uncapped","raw")]:
            lo, hi = interval_bounds(predictions.prediction, calibration, protocol=protocol)
            predictions[f"interval_lower_{name}"], predictions[f"interval_upper_{name}"] = lo, hi
        predictions = predictions.assign(partition="internal_test_10pct", family=family, severity=severity, replicate=replicate, seed=config["seed"])
        predictions.to_csv(output/"predictions"/f"internal_{family}_s{severity:g}_r{replicate}.csv.gz", index=False, compression="gzip")
        internal_rows += _point_rows(predictions, calibration, config, partition="internal_test_10pct", family=family, severity=severity, replicate=replicate, seed=config["seed"])
        internal_diag.append({"partition":"internal_test_10pct","family":family,"severity":severity,"replicate":replicate,**report})
        print(f"internal {family} r{replicate}: RMSE={report['RMSE']:.3f}", flush=True)

    official_frames, official_meta, truths = [], [], {}
    for index, subset in enumerate(SUBSETS, 5):
        _, test, truth = load_subset(ROOT/"data", subset)
        test["source_unit"], test["source_subset"] = test.unit, subset
        test["unit"] = index*1_000_000+test.unit
        truths.update({index*1_000_000+int(u):float(v) for u,v in truth.items()})
        official_frames.append(test); official_meta.append(test[["unit","source_unit","source_subset"]].drop_duplicates())
    official_frame = pd.concat(official_frames, ignore_index=True); official_engines = pd.concat(official_meta, ignore_index=True)
    official_rows, official_diag = [], []
    for family, severity, replicate in [("clean",0.,0),("stuck",.2,0),("stuck",.2,1),("stuck",.2,2),("mixed",.2,0),("mixed",.2,1),("mixed",.2,2)]:
        ds = WindowDataset(official_frame, scaler, config, mode="test",
                           seed=config["validation_seed"]+100000+replicate, family=family, severity=severity, truths=truths)
        report, predictions = evaluate(model, ds, config, fault_thresholds=thresholds, capture_recovery_tails=True)
        predictions = _annotate(predictions, official_engines)
        for protocol, name in [(f"capped_{config['train_rul_cap']:g}","capped"),("official_uncapped","raw")]:
            lo, hi = interval_bounds(predictions.prediction, calibration, protocol=protocol)
            predictions[f"interval_lower_{name}"], predictions[f"interval_upper_{name}"] = lo, hi
        predictions = predictions.assign(partition="official_benchmark", family=family, severity=severity, replicate=replicate, seed=config["seed"])
        predictions.to_csv(output/"predictions"/f"official_{family}_s{severity:g}_r{replicate}.csv.gz", index=False, compression="gzip")
        official_rows += _point_rows(predictions, calibration, config, partition="official_benchmark", family=family, severity=severity, replicate=replicate, seed=config["seed"])
        official_diag.append({"partition":"official_benchmark","family":family,"severity":severity,"replicate":replicate,**report})
        print(f"official {family} r{replicate}: RMSE={report['RMSE']:.3f}", flush=True)

    all_rows = pd.DataFrame(internal_rows+official_rows)
    all_rows.to_csv(output/"test_metrics.csv", index=False)
    all_rows[~all_rows.family.eq("clean")].to_csv(output/"robustness_summary.csv", index=False)
    pd.DataFrame(internal_diag+official_diag).to_csv(output/"recovery_diagnostics.csv", index=False)
    clean_official = all_rows[(all_rows.partition=="official_benchmark")&(all_rows.family=="clean")&(all_rows.subset==MODEL_KEY)&(all_rows.protocol=="capped_125")].iloc[0]
    clean_pred = pd.read_csv(output/"predictions"/"official_clean_s0_r0.csv.gz")
    detector = json.loads((output/"detector_audit_POOLED.json").read_text())
    recovery = json.loads((output/"recovery_validation_POOLED.json").read_text())["selected"]
    frozen_hash = sha(output/"grace_rul_ALL.pt")
    report = {"source_bundle_sha256": entry.get("source_bundle_sha256"), "v10_bundle_sha256": frozen_hash,
              "validation": entry.get("v10_selection"), "official_clean": clean_official.to_dict(),
              "official_long_rul": long_rul_report(clean_pred), "official_tail": per_engine_tail(clean_pred),
              "official_bootstrap": engine_bootstrap(clean_pred), "interval_bands": interval_band_report(clean_pred),
              "detector": detector, "recovery_accepted": bool(recovery.get("accepted"))}
    write_json(output/"v10_report.json", _json_safe(report))
    final = entry.get("v10_selection", {}); plateau = config.get("plateau_calibration", {})
    variant_summary = {"variant": args.variant_name, "use_age": bool(config.get("age_feature", True)),
                       "train_repair": bool(config.get("train_repair", True)), "seed": int(config["seed"]),
                       "best_epoch": int(final.get("best_epoch", 0)),
                       "validation_clean_RMSE": float(final.get("clean",{}).get("RMSE", float("nan"))),
                       "validation_mixed_RMSE": float(final.get("mixed",{}).get("RMSE", float("nan"))),
                       "validation_stuck_RMSE": float(final.get("stuck",{}).get("RMSE", float("nan"))),
                       "official_clean_capped_RMSE": float(report["official_clean"]["RMSE"]),
                       "official_clean_capped_MAE": float(report["official_clean"]["MAE"]),
                       "official_clean_raw_RMSE": float(report["official_long_rul"]["raw_RMSE"]),
                       "plateau_alpha": float(plateau.get("alpha",0.)), "plateau_knee": float(plateau.get("knee",0.)),
                       "bundle_sha256": frozen_hash, "source_bundle_sha256": entry.get("source_bundle_sha256"),
                       "recovery_accepted": bool(recovery.get("accepted")),
                       "finalized_from_exported_bundle": True, "test_metrics_file": "test_metrics.csv"}
    for fam in ["stuck","mixed"]:
        sub = all_rows[(all_rows.partition=="official_benchmark")&(all_rows.subset=="POOLED")&(all_rows.family==fam)&(all_rows.protocol=="capped_125")]
        variant_summary[f"official_{fam}_capped_RMSE_mean3"] = float(sub["RMSE"].mean())
        sub_i = all_rows[(all_rows.partition=="internal_test_10pct")&(all_rows.subset=="POOLED")&(all_rows.family==fam)&(all_rows.protocol=="capped_125")]
        variant_summary[f"internal_{fam}_capped_RMSE_mean3"] = float(sub_i["RMSE"].mean())
    sub_i = all_rows[(all_rows.partition=="internal_test_10pct")&(all_rows.subset=="POOLED")&(all_rows.family=="clean")&(all_rows.protocol=="capped_125")]
    variant_summary["internal_clean_capped_RMSE"] = float(sub_i.iloc[0]["RMSE"])
    write_json(output/"variant_summary.json", _json_safe(variant_summary))
    print(json.dumps(variant_summary, indent=2), flush=True)

if __name__=="__main__": main()
