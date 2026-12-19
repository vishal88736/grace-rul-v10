#!/usr/bin/env python3
"""Matched pooled predictor baselines (adaptations, same protocol as GRACE-RUL).

Trains SingleBranchPredictor families (cnn_gru, transformer) from random
initialisation on the same frozen pooled splits, fitting-only scaler, capped
target and WindowDataset training distribution as the final model, for the
same 12 predictor epochs. Inputs are the observed (unrepaired) encoded
sensors + settings with availability mask; no recovery, no age channel.
Epoch selection: lowest clean selection-engine RMSE. A monotone plateau
stretch is then fitted on selection engines exactly as for GRACE-RUL and
applied to all reported predictions. Evaluates clean/stuck/mixed official
endpoints and clean internal prefixes. These are controlled adaptations
under a common protocol, not reproductions of any published architecture.
"""
from __future__ import annotations
import json, sys, time
from copy import deepcopy
from pathlib import Path
import numpy as np, pandas as pd, torch
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path: sys.path.insert(0, str(ROOT))

from grace_rul.artifacts import load_bundle
from grace_rul.data import WindowDataset, load_subset
from grace_rul.model import SingleBranchPredictor
from grace_rul.pooled import MODEL_KEY, load_pooled_training, _annotate
from grace_rul.config import SUBSETS
from grace_rul.repair import apply_plateau_calibration, fit_plateau_calibration
from grace_rul.training import device_for, loader, move_batch, seed_all

SOURCE = ROOT/"artifacts/pooled_repair_20261101T230338Z_9ea6_dpk/final_model_verified/grace_rul_ALL.pt"
OUT = ROOT/"artifacts/experiment_results/matched_baselines"; OUT.mkdir(parents=True, exist_ok=True)

def forward_pred(model, batch):
    x = batch["x"]; valid = batch["valid"].bool()
    settings = torch.nan_to_num(x[...,:3]) * valid.unsqueeze(-1)
    observed = torch.nan_to_num(x[...,3:], nan=0., posinf=0., neginf=0.) * valid.unsqueeze(-1)
    mask = torch.isfinite(x[...,3:]).float() * valid.unsqueeze(-1)
    zeros = torch.zeros_like(observed)
    return model(observed, settings, mask, zeros, observed, valid)["base"]

@torch.no_grad()
def predict_records(model, ds, config, dev):
    model.eval(); rows=[]
    for batch in loader(ds, config):
        batch = move_batch(batch, dev)
        pred = forward_pred(model, batch).cpu().numpy()
        # raw target: dataset target is capped; raw = target + ? WindowDataset records via samples not exposed; use batch target capped only for selection records plateau fitting needs raw_target: reconstruct from batch['raw_target'] if present else capped
        raw = batch["raw_target"].cpu().numpy() if "raw_target" in batch else batch["target"].cpu().numpy()
        for i,p in enumerate(pred):
            rows.append({"unit":int(batch["unit"][i]) if "unit" in batch else -1,
                         "cycle":int(batch["cycle"][i]) if "cycle" in batch else 0,
                         "prediction":float(p),"target":float(batch["target"][i]),"raw_target":float(raw[i])})
    return pd.DataFrame(rows)

def main():
    bundle, loaded = load_bundle(SOURCE, device="cpu")
    entry = bundle["models"][MODEL_KEY]
    base = deepcopy(entry["training_config"])
    scaler = loaded[MODEL_KEY]["scaler"]
    groups = entry["partitions"]
    frame, _ = load_pooled_training(ROOT/"data", base)
    fit = frame[frame.unit.isin(groups["fit"])].copy()
    val = frame[frame.unit.isin(groups["validation"])].copy()
    internal = frame[frame.unit.isin(groups["test"])].copy()
    engines = pd.DataFrame(entry["engine_manifest"])
    official_frames, truths, meta = [], {}, []
    for i, sub in enumerate(SUBSETS, 5):
        _, test, truth = load_subset(ROOT/"data", sub)
        test["source_unit"]=test.unit; test["source_subset"]=sub; test["unit"]=i*1_000_000+test.unit
        truths.update({i*1_000_000+int(u):float(v) for u,v in truth.items()})
        official_frames.append(test); meta.append(test[["unit","source_unit","source_subset"]].drop_duplicates())
    official = pd.concat(official_frames, ignore_index=True)
    official_engines = pd.concat(meta, ignore_index=True)
    dev = device_for({"device":"auto"})
    summaries=[]
    for family in ["cnn_gru","transformer"]:
        cfg = deepcopy(base); cfg.update({"predictor_family":family,"age_feature":False,"device":str(dev)})
        seed_all(42, cfg["cpu_threads"])
        model = SingleBranchPredictor(cfg).to(dev)
        opt = torch.optim.AdamW(model.parameters(), lr=2e-4, weight_decay=1e-4)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=12, eta_min=1e-5)
        train_ds = WindowDataset(fit, scaler, cfg, mode="train", seed=42, family=None)
        train_loader = loader(train_ds, cfg, shuffle=True, seed=42)
        clean_val = WindowDataset(val, scaler, cfg, mode="validation", seed=cfg["validation_seed"], family="clean", severity=0.)
        best=(float("inf"),None,0)
        for epoch in range(1,13):
            t0=time.time(); model.train(); train_ds.set_epoch(epoch)
            for batch in train_loader:
                batch=move_batch(batch,dev); opt.zero_grad(set_to_none=True)
                pred=forward_pred(model,batch)
                loss=F.mse_loss(pred/cfg["target_scale"], batch["target"]/cfg["target_scale"])
                loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(),5.0); opt.step()
            sched.step()
            rec=predict_records(model,clean_val,cfg,dev)
            rmse=float(np.sqrt(np.mean((rec.prediction-rec.target)**2)))
            print(f"{family} epoch {epoch}: selection clean capped RMSE={rmse:.3f} ({time.time()-t0:.0f}s)",flush=True)
            if rmse<best[0]: best=(rmse,{k:v.detach().cpu().clone() for k,v in model.state_dict().items()},epoch)
        model.load_state_dict(best[1]); model.eval()
        torch.save({"state_dict":best[1],"family":family,"best_epoch":best[2]}, OUT/f"{family}_predictor.pt")
        sel_rec=predict_records(model,clean_val,cfg,dev)
        plateau=fit_plateau_calibration(sel_rec.to_dict("records"), knee=[100.,105.,110.,115.,120.], max_capped_increase=0.01)
        print(f"{family} plateau alpha={plateau['alpha']:.3f} knee={plateau['knee']:.0f}",flush=True)
        def evalset(ds):
            rec=predict_records(model,ds,cfg,dev)
            rec["prediction"]=apply_plateau_calibration(rec["prediction"].to_numpy(), plateau)
            return rec
        rows=[]
        for part, frm, mode in [("internal",internal,"heldout"),("official",official,"test")]:
            for fam,sev in [("clean",0.),("stuck",.2),("mixed",.2)]:
                reps=[0] if fam=="clean" else [0,1,2]
                for r in reps:
                    ds=WindowDataset(frm,scaler,cfg,mode=mode,seed=cfg["validation_seed"]+100000+r,family=fam,severity=sev,truths=truths if part=="official" else None)
                    rec=evalset(ds)
                    capped=np.clip(rec.raw_target,0,125)
                    rows.append({"model":family,"partition":part,"family_fault":fam,"severity":sev,"replicate":r,"N":len(rec),
                      "capped_RMSE":float(np.sqrt(np.mean((rec.prediction-capped)**2))),
                      "capped_MAE":float(np.mean(np.abs(rec.prediction-capped))),
                      "raw_RMSE":float(np.sqrt(np.mean((rec.prediction-rec.raw_target)**2)))})
                    print(rows[-1],flush=True)
        pd.DataFrame(rows).to_csv(OUT/f"{family}_metrics.csv",index=False)
        summ={"model":family,"best_epoch":best[2],"selection_clean_capped_RMSE_pre_plateau":best[0],
              "plateau_alpha":float(plateau["alpha"]),"plateau_knee":float(plateau["knee"]),"rows":rows}
        summaries.append(summ)
    (OUT/"matched_baselines_summary.json").write_text(json.dumps(summaries,indent=2,default=float))
    print("DONE")

if __name__=="__main__": main()
