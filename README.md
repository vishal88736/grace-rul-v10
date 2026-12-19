# GRACE-RUL v10

Source code and numerical evaluation results for **Auditable Remaining Useful Life Prediction Under Correlated Sensor Failures: Guarded Recovery for Turbofan Engines** (Format-10 pooled C-MAPSS model, frozen bundle SHA-256 prefix `9b2b86ef0236351e`).

This repository ships the Python library, experiment and benchmark scripts, unit tests, configuration files, web demo code, Jupyter notebooks, and the latest numerical evidence (`artifacts/`). Raw NASA C-MAPSS datasets, trained `.pt` weights, execution logs, and third-party PDFs are intentionally excluded from this archive.

## Key Results (Frozen Format-10 Bundle)

- **Bundle SHA-256:** `9b2b86ef0236351e1d4d68b6a9ea8a5909515ad454060129e1259ad8293aa2a8`
- **Architecture:** `pooled-condition-aware-age-continuity-guarded-recovery-rul-v10` (348,976 trainable parameters; 1.331 MB float32 weights; 9.61M MACs per 70-cycle window; 5.40 ms median CPU batch-1 latency)
- **Engine-disjoint pooled partition:** 567 fit / 36 validation (selection) / 35 calibration / 71 internal test engines; evaluated against the 707 official C-MAPSS test engines (`FD001`–`FD004`).

### Clean Official C-MAPSS Benchmark (`artifacts/pooled_v10_paper_20261114_repaired/official_benchmark_metrics.csv`)

| Subset | Engines (`N`) | Capped-125 RMSE | Capped-125 MAE | Capped-125 NASA Score | Capped-125 R² | Uncapped RMSE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **POOLED** | 707 | **10.50** | **6.96** | **1433.13** | **0.9378** | 20.47 |
| `FD001` | 100 | 10.04 | 7.31 | 156.28 | 0.9373 | 11.33 |
| `FD002` | 259 | 10.92 | 7.20 | 530.77 | 0.9353 | 23.09 |
| `FD003` | 100 | 9.35 | 6.03 | 186.46 | 0.9431 | 10.90 |
| `FD004` | 248 | 10.67 | 6.95 | 559.61 | 0.9384 | 23.18 |

Internal held-out test (`484` prefixes across 71 engines, clean): capped-125 RMSE **11.80** (MAE **6.82**), uncapped RMSE **54.13**.
Official clean nominal-90% observable-scaled split-conformal coverage: **99.72%** (mean capped width **89.52** cycles).

### Inference-Time Component Ablation (`artifacts/component_ablation_v10/ablation_summary.csv`, official pooled capped-125)

| Condition | Full RMSE | Recovery-Bypassed RMSE | Full Coverage | Full Mean Width |
| --- | ---: | ---: | ---: | ---: |
| `clean` | 10.50 | 10.64 | 99.72% | 89.52 |
| `stuck@0.2` (3 reps) | 12.49 | 22.09 | 99.34% | 90.52 |
| `mixed@0.2` (3 reps) | 11.48 | 14.28 | 99.62% | 89.71 |
| `outage@0.2` (3 reps) | 11.19 | 12.67 | 99.72% | 89.32 |
| `block@0.2` (3 reps) | 10.76 | 11.47 | 99.72% | 89.33 |

### Broadband Noise & Channel Dropout (`artifacts/noise_benchmark_v10/noise_metrics.csv`, official pooled capped-125)

| `sigma_fraction` | `dropout_rate` | RMSE | MAE | Coverage |
| ---: | ---: | ---: | ---: | ---: |
| 0.0 | 0.00 | 10.50 | 6.96 | 99.72% |
| 0.0 | 0.02 | 10.66 | 6.95 | 99.72% |
| 0.0 | 0.05 | 10.84 | 7.13 | 99.72% |
| 0.2 | 0.00 | 11.44 | 7.58 | 99.43% |
| 0.5 | 0.00 | 13.44 | 9.34 | 99.01% |
| 0.5 | 0.05 | 13.84 | 9.84 | 98.87% |

### Matched Baselines & Variant Ablations (Official Pooled Capped-125 RMSE)

- **Simple baselines (`artifacts/experiment_results/age_simple_baseline_summary.json`):** `age_only` **34.77** (uncapped 41.45), `sensor_age_simple` **18.18** (uncapped 26.70).
- **Matched neural baselines (`artifacts/experiment_results/matched_baselines/matched_baselines_summary.json`):**
  - `cnn_gru`: clean **14.40**, stuck@0.2 **21.95**, mixed@0.2 **17.23**
  - `transformer`: clean **12.13**, stuck@0.2 **15.45**, mixed@0.2 **13.24**
- **Variant ablations & refinement seed repeats (`artifacts/variant_ablations/*/variant_summary.json`):**
  - `full_seed43`: clean **10.88**, stuck@0.2 **12.17**, mixed@0.2 **11.37**
  - `full_seed44`: clean **10.77**, stuck@0.2 **12.23**, mixed@0.2 **11.34**
  - `no_age_seed42`: clean **12.14**, stuck@0.2 **12.96**, mixed@0.2 **12.57**
  - `recovery_free_seed42`: clean **10.80**, stuck@0.2 **14.38**, mixed@0.2 **11.82**

## Repository Structure

```text
grace-rul-v10/
├── grace_rul/                      # Core package (model, detection, repair, calibration, benchmarks)
├── scripts/                        # Training, ablation, baseline, robustness, and asset scripts
├── tests/                          # Unit and regression tests
├── configs/                        # Experiment configuration JSON files
├── website/                        # FastAPI backend and vanilla ES-modules frontend demo
├── GRACE_RUL_pooled.ipynb          # Pooled workflow notebook
├── GRACE_RUL_all_subsets.ipynb     # Per-subset workflow notebook
├── requirements.txt                # Python dependencies
└── artifacts/
    ├── pooled_v10_paper_20261114_repaired/  # Frozen Format-10 metrics, manifests, audits, predictions
    ├── component_ablation_v10/              # Full vs recovery-bypassed/plain/no-correction ablations
    ├── efficiency_benchmark_v10/            # Parameter, MAC, latency, throughput, and RSS measurements
    ├── noise_benchmark_v10/                 # Broadband Gaussian noise and dropout sweep
    ├── recovery_benchmark_v10/              # Per-family detection, repair, and intact-displacement metrics
    ├── experiment_results/                  # Matched baselines, age baselines, unseen faults, intervals
    └── variant_ablations/                   # Seed repeats (43/44), no-age, and recovery-free variants
```

## Setup

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

To reproduce runs or launch the web demo, place the official NASA C-MAPSS text files (`train_FD00{1..4}.txt`, `test_FD00{1..4}.txt`, `RUL_FD00{1..4}.txt`) in `data/`, and place or generate the Format-10 checkpoint bundle `grace_rul_ALL.pt` under `artifacts/pooled_v10_paper_20261114_repaired/`.

## Running Tests

```bash
pytest
```

## Data Source & Provenance

- Benchmark data: NASA C-MAPSS turbofan engine degradation dataset (Saxena et al., 2008). Not redistributed in this repository.
- Run manifests under `artifacts/` retain the original hashes, partition counts, and execution metadata from the local evaluation environment.
