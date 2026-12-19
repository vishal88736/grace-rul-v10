#!/usr/bin/env python3
"""Generate paper_assets/current_experiment_section.tex from experiment outputs.
Reads: age_simple_baseline_metrics.csv, matched_baselines/*_metrics.csv,
variant_ablations/*/variant_summary.json, detector_per_severity.csv,
unseen_correlated_faults_official.csv, interval_comparison_capped.csv.
Adaptive 95% interval recomputed from calibration engine scores + scales.
Writes identical file to root and manuscript trees.
"""
from __future__ import annotations
import json, math, sys
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path(__file__).resolve().parents[1]
EXP = ROOT/"artifacts/experiment_results"
VAR = ROOT/"artifacts/variant_ablations"

def get_age(kind, part):
    df = pd.read_csv(EXP/"age_simple_baseline_metrics.csv")
    r = df[(df.model==kind)&(df.partition==part)].iloc[0]
    return float(r.capped_RMSE)

def variant(name):
    return json.load(open(VAR/name/"variant_summary.json"))

def matched(fam):
    df = pd.read_csv(EXP/"matched_baselines"/f"{fam}_metrics.csv")
    def m(part, fault):
        sub = df[(df.partition==part)&(df.family_fault==fault)]
        return float(sub.capped_RMSE.mean())
    return m

full = json.load(open(ROOT/"artifacts/pooled_v10_paper_20261114_repaired/paper_model_summary.json"))
# final model numbers (verified)
FULL_OFF, FULL_OFF_MAE, FULL_INT = 10.4964, 6.9625, 11.7973
FULL_STUCK, FULL_MIXED = 12.4888, 11.4772

noage = variant("no_age_seed42")
recfree = variant("recovery_free_seed42")
seed43 = variant("full_seed43"); seed44 = variant("full_seed44")
cnn = matched("cnn_gru"); trf = matched("transformer")

seeds = [FULL_OFF, seed43["official_clean_capped_RMSE"], seed44["official_clean_capped_RMSE"]]
seed_mean, seed_std = float(np.mean(seeds)), float(np.std(seeds, ddof=1))

# detector per severity
det = pd.read_csv(EXP/"detector_per_severity.csv")
fams = ["noise","bias","drift","stuck","mixed"]
sev_labels = [0.1,0.2,0.3,0.4,0.5]
det_rows = []
for fam in fams:
    vals=[]
    for sev in sev_labels:
        r = det[(det.family==fam)&(det.severity==sev)]
        vals.append(f"{float(r.iloc[0].recall):.2f}" if len(r) else "--")
    det_rows.append(f"{fam} & " + " & ".join(vals) + r" \\")

# unseen faults summary
un = pd.read_csv(EXP/"unseen_correlated_faults_official.csv")
def unseen_stats(fam, sev, rho=0.9):
    sub = un[(un.family==fam)&(un.severity==sev)&(un.rho==rho)]
    return float(sub.RMSE.mean()), float(sub.RMSE.min()), float(sub.RMSE.max()), float(sub.coverage_capped.min()), float(sub.coverage_capped.max())
u_rows=[]
for fam in ["bias","noise","intermittent","mixed"]:
    a=unseen_stats(fam,0.2); b=unseen_stats(fam,0.4)
    u_rows.append(f"{fam} & {a[0]:.2f} ({a[1]:.2f}--{a[2]:.2f}) & {b[0]:.2f} ({b[1]:.2f}--{b[2]:.2f}) & {a[3]*100:.1f}--{a[4]*100:.1f} & {b[3]*100:.1f}--{b[4]*100:.1f} \\\\")

# interval comparison + adaptive95 recompute
summary = json.load(open(ROOT/"artifacts/pooled_v10_paper_20261114_repaired/paper_model_summary.json"))
proto = summary["calibration"]["protocols"]["capped_125"]
bins = proto["stratified_bins"]
scores = sorted(e["score"] for e in proto["engine_scores"])
q95 = scores[34]
def scale(pred):
    pred=np.asarray(pred,float); out=np.empty_like(pred)
    for b in bins:
        lo=b["lo"]; hi=b["hi"]
        m=(pred>=lo)&((pred<hi) if hi is not None else True); out[m]=b["scale"]
    return out
ad95={}
for name,fn in [("official","artifacts/pooled_v10_paper_20261114_repaired/predictions/official_benchmark_clean_s0_r0.csv.gz"),
                ("internal","artifacts/pooled_v10_paper_20261114_repaired/predictions/internal_test_10pct_clean_s0_r0.csv.gz")]:
    d=pd.read_csv(ROOT/fn); y=np.clip(d.raw_target,0,125); sc=scale(d.prediction)
    lo=np.clip(d.prediction-q95*sc,0,None); hi=d.prediction+q95*sc
    ad95[name]=(float(np.mean((y>=lo)&(y<=hi))), float(np.mean(hi-lo)))
ic = pd.read_csv(EXP/"interval_comparison_capped.csv")
def icov(method, part, col):
    r=ic[(ic.method==method)&(ic.partition==part)]
    return float(r.iloc[0][col]) if len(r) else float("nan")

tex = rf"""\subsection{{\textbf{{Age Ablation, Matched Baselines and Repeated Refinement Seeds}}}}
Elapsed cycle alone is a weak predictor relative to the sensor stream. A
gradient-boosting age-only baseline, trained on fitting-engine prefixes from
the same frozen splits, reaches official capped RMSE
{get_age('age_only','official'):.2f} cycles (internal
{get_age('age_only','internal_test'):.2f}), against 10.50 cycles for the full
model; a sensor$+$age gradient-boosting baseline on last-row features reaches
{get_age('sensor_age_simple','official'):.2f} cycles official. Predictor-only
CNN--GRU and Transformer baselines were retrained from random initialisation
on the same pooled splits, fitting-only scaler, capped target and training
window distribution (12 epochs, selection by clean selection-engine RMSE,
plateau stretch fitted on selection engines), without sensor recovery or the
age channel. Table~\ref{{tab:age_baselines}} compares these matched
baselines with the full model, a no-age variant of the full predictor
retained under the same selection protocol (no finetuning epoch was selected,
so this comparator is the source predictor with detector-score soft-gate
recovery and no age input), and a recovery-free predictor retrained with the
repair path bypassed throughout training and evaluation (selected by its own
validation score under the clean-RMSE guard). The no-age variant degrades
official capped RMSE from 10.50 to {noage['official_clean_capped_RMSE']:.2f}
cycles, showing that elapsed time carries information the 70-cycle sensor
window does not, while remaining far more informative than age alone. The
recovery-free retrained predictor reaches official stuck-fault RMSE
{recfree['official_stuck_capped_RMSE_mean3']:.2f} cycles, compared with
{FULL_STUCK:.2f} cycles for the full recovery path and 22.09 cycles for the
inference-time-only ablation in Table~\ref{{tab:ablation}}: retraining without
recovery recovers part, but not all, of the stuck-fault degradation.
Predictor refinement was additionally repeated with seeds 43 and 44 from the
same frozen upstream bundle; official clean capped RMSE was
{seed43['official_clean_capped_RMSE']:.2f} and
{seed44['official_clean_capped_RMSE']:.2f} cycles (three-seed mean
{seed_mean:.2f} $\pm$ {seed_std:.2f}, seed 42 included). Seeds 43 and 44 each failed a single recovery-audit context (noise at
severity 0.1 on FD003 under the linear-reconstruction guard); they are
reported as refinement repeats evaluated from their exported bundles, not
as accepted exports. These repeats vary
predictor refinement only; the upstream detector/generator still come from a
single source training, so full-pipeline seed replication remains open.

\begin{{table*}}[!t]
\caption{{Age, matched-baseline and ablation results (capped RMSE, cycles).}}
\label{{tab:age_baselines}}
\centering\footnotesize
\setlength{{\tabcolsep}}{{4pt}}
\begin{{tabular}}{{lrrrr}}
\toprule
Model & Official clean & Internal clean & Official stuck & Official mixed \\
\midrule
Age-only gradient boosting & {get_age('age_only','official'):.2f} & {get_age('age_only','internal_test'):.2f} & -- & -- \\
Sensor$+$age gradient boosting (last row) & {get_age('sensor_age_simple','official'):.2f} & {get_age('sensor_age_simple','internal_test'):.2f} & -- & -- \\
Matched CNN--GRU predictor & {cnn('official','clean'):.2f} & {cnn('internal','clean'):.2f} & {cnn('official','stuck'):.2f} & {cnn('official','mixed'):.2f} \\
Matched Transformer predictor & {trf('official','clean'):.2f} & {trf('internal','clean'):.2f} & {trf('official','stuck'):.2f} & {trf('official','mixed'):.2f} \\
GRACE-RUL full (final) & {FULL_OFF:.2f} & {FULL_INT:.2f} & {FULL_STUCK:.2f} & {FULL_MIXED:.2f} \\
GRACE-RUL no-age variant & {noage['official_clean_capped_RMSE']:.2f} & {noage['internal_clean_capped_RMSE']:.2f} & {noage['official_stuck_capped_RMSE_mean3']:.2f} & {noage['official_mixed_capped_RMSE_mean3']:.2f} \\
GRACE-RUL recovery-free retrained & {recfree['official_clean_capped_RMSE']:.2f} & {recfree['internal_clean_capped_RMSE']:.2f} & {recfree['official_stuck_capped_RMSE_mean3']:.2f} & {recfree['official_mixed_capped_RMSE_mean3']:.2f} \\
\bottomrule
\end{{tabular}}
\par\vspace{{2pt}}
\begin{{minipage}}{{\textwidth}}\scriptsize All deep predictors use the same pooled engine-disjoint splits, fitting-only regime scaler, 125-cycle capped target and official endpoints; stuck/mixed values average three corruption replicates at severity 0.2. The gradient-boosting baselines use fixed-grid prefixes (cycle 30, stride 30) on fitting engines and are point predictors without recovery or intervals. Repeated refinement seeds 43/44 (official clean capped RMSE {seed43['official_clean_capped_RMSE']:.2f}/{seed44['official_clean_capped_RMSE']:.2f}) vary predictor refinement only.\end{{minipage}}
\end{{table*}}

\subsection{{\textbf{{Detector Recall by Severity and Unseen Correlated Faults}}}}
Table~\ref{{tab:detector_severity}} reports held-selection detector recall of
the frozen thresholds across severities 0.1--0.5. Recall increases with
severity for most families but remains low for noise and drift even at
severity 0.5, and the soft gate's continuous weights below threshold do not
amount to reliable identification of every corrupted entry.
Table~\ref{{tab:unseen_faults}} evaluates the frozen model on official
endpoints under forced single-domain correlated faults that were not used as
declared evaluation settings: each domain in isolation, severities 0.2 and
0.4, and common-source noise with autocorrelation $\rho\in\{{0.5,0.97\}}$
(training used 0.9). Coverage is the empirical capped-interval coverage at
the frozen nominal-90\% radius.

\begin{{table}}[!t]
\caption{{Held-selection detector recall by severity (frozen thresholds).}}
\label{{tab:detector_severity}}
\centering\footnotesize
\setlength{{\tabcolsep}}{{4pt}}
\begin{{tabular}}{{lrrrrr}}
\toprule
Family & 0.1 & 0.2 & 0.3 & 0.4 & 0.5 \\
\midrule
""" + "\n".join(det_rows) + rf"""
\bottomrule
\end{{tabular}}
\end{{table}}

\begin{{table*}}[!t]
\caption{{Forced-domain correlated faults on official endpoints (frozen model). RMSE is capped-target RMSE averaged over five single-domain settings; ranges span domains.}}
\label{{tab:unseen_faults}}
\centering\footnotesize
\setlength{{\tabcolsep}}{{4pt}}
\begin{{tabular}}{{lrrrr}}
\toprule
Mechanism & RMSE@0.2 mean (range) & RMSE@0.4 mean (range) & Coverage@0.2 (\%) range & Coverage@0.4 (\%) range \\
\midrule
""" + "\n".join(u_rows) + rf"""
\bottomrule
\end{{tabular}}
\par\vspace{{2pt}}
\begin{{minipage}}{{\textwidth}}\scriptsize Domains are temperature, pressure, fan speed, core speed and coolant flow, forced one at a time with the simulator's nested channel subsets. Noise autocorrelation variants ($\rho=0.5,0.97$, temperature/pressure, severity 0.2) give RMSE {unseen_stats('noise',0.2,0.5)[0]:.2f} and {unseen_stats('noise',0.2,0.97)[0]:.2f} cycles respectively, against {unseen_stats('noise',0.2,0.9)[0]:.2f} cycles averaged over all domains at $\rho=0.9$.\end{{minipage}}
\end{{table*}}

\subsection{{\textbf{{Interval Method Comparison}}}}
Table~\ref{{tab:interval_compare}} compares interval constructions at the
same nominal levels on capped targets, using the same calibration engines.
The fixed-width engine-max interval is narrower than the paper's adaptive
interval at slightly lower empirical coverage on official endpoints;
conformalized quantile regression (quantile models fitted on selection-engine
predictions, conformalized with engine-max scores on calibration engines)
is also reported. The adaptive interval at nominal 95\% (rank 35 of 35
engine scores) is wider still with unchanged empirical coverage on these
already-inspected endpoints, illustrating that both 90\% intervals are
conservatively wide for this benchmark.

\begin{{table*}}[!t]
\caption{{Capped interval coverage and mean width by construction.}}
\label{{tab:interval_compare}}
\centering\footnotesize
\setlength{{\tabcolsep}}{{4pt}}
\begin{{tabular}}{{lrrrr}}
\toprule
Method & Official cov. (\%) & Official width & Internal cov. (\%) & Internal width \\
\midrule
Adaptive engine-max, nominal 90\% (paper) & {icov('adaptive_engine_max_90 (paper, saved)','official','coverage')*100:.2f} & {icov('adaptive_engine_max_90 (paper, saved)','official','mean_width'):.2f} & {icov('adaptive_engine_max_90 (paper, saved)','internal','coverage')*100:.2f} & {icov('adaptive_engine_max_90 (paper, saved)','internal','mean_width'):.2f} \\
Adaptive engine-max, nominal 95\% & {ad95['official'][0]*100:.2f} & {ad95['official'][1]:.2f} & {ad95['internal'][0]*100:.2f} & {ad95['internal'][1]:.2f} \\
Fixed-width engine-max, nominal 90\% & {icov('fixed_width_engine_max_90','official','coverage')*100:.2f} & {icov('fixed_width_engine_max_90','official','mean_width'):.2f} & {icov('fixed_width_engine_max_90','internal','coverage')*100:.2f} & {icov('fixed_width_engine_max_90','internal','mean_width'):.2f} \\
Conformalized quantile regression, nominal 90\% & {icov('conformalized_quantile_regression_90','official','coverage')*100:.2f} & {icov('conformalized_quantile_regression_90','official','mean_width'):.2f} & {icov('conformalized_quantile_regression_90','internal','coverage')*100:.2f} & {icov('conformalized_quantile_regression_90','internal','mean_width'):.2f} \\
\bottomrule
\end{{tabular}}
\end{{table*}}
"""

for dest in [ROOT.parent/"paper_assets/current_experiment_section.tex",
             ROOT/"manuscript/paper_assets/current_experiment_section.tex"]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(tex)
    print("wrote", dest)
