# AeroGuard · GRACE-RUL Predictive Maintenance Platform

A fault-tolerant turbofan prognostics, sensor recovery, and assurance diagnostics platform built on NASA C-MAPSS data and the frozen Format-10 GRACE-RUL model (`pooled_v10_paper_20261114_repaired/grace_rul_ALL.pt`, SHA-256 `9b2b86ef0236351e1d4d68b6a9ea8a5909515ad454060129e1259ad8293aa2a8`).

Inspired by the AeroGuard predictive maintenance architecture, this platform features a pure Python/FastAPI backend and a native vanilla ES modules frontend (zero Node.js or npm build step required to run).

---

## 🚀 Quick Start

Run the server from the repository root (`cmapss-predictive-maintenance`):

```bash
./minor/bin/python -m uvicorn website.backend.app:app --host 127.0.0.1 --port 8000
```

Then open **<http://127.0.0.1:8000>** in your browser.

---

## 🎯 Key Features & Views

### 1. Fleet Dashboard (`/dashboard`)
- **Prognostic KPIs**: Total evaluated engines, health status breakdown (Healthy, Watch, Attention, Critical), fleet mean RUL, and flagged sensor faults across all four C-MAPSS subsets (`FD001`–`FD004`).
- **Certified Performance Banner**: Discloses verified Format-10 bundle metrics:
  - Official Capped Clean RMSE: **10.50 cycles** (Raw uncapped RMSE: **20.47 cycles** · Internal RMSE: **11.80 cycles**)
  - Stuck-fault RMSE (@0.20): **12.49 cycles**
  - Mixed-fault RMSE (@0.20): **11.48 cycles**
  - Clean Official Coverage (nominal 90%): **99.72%** (mean capped width **89.52** cycles)
  - Intact Sensor Displacement Ceiling: **≤ 0.02364 σ** (41-context recovery audit)
- **Interactive Visualizations**:
  - Remaining Useful Life Distribution (Histogram across the full evaluated fleet)
  - Fleet Health Breakdown (Donut Chart)
  - Engine Watchlist Table sorted by nearest maintenance requirement with RUL meters and 90% conformal intervals.

### 2. Engine Explorer (`/engines` and `/engines/:asset`)
- Search by engine ID/asset, filter by subset (`FD001`–`FD004`) and health status.
- **Deep Engine Detail View**:
  - Predicted RUL with central 90% observable-scaled split-conformal prediction interval.
  - RUL Trajectory line chart with shaded conformal prediction envelope.
  - **21-Sensor Robust Health Matrix**:
    - Raw observed vs soft-recovered sensor telemetry.
    - Fault detector score $p_j \in [0, 1]$.
    - Soft cubic gate weight $w_j = p_j^3$.
    - Sensor repair displacement $|\Delta x_j|$.
    - Sensor status classification (`Clean`, `Suspect`, `Fault Flagged`).
    - Interactive 40-cycle historical telemetry sparklines.

### 3. Assurance & Diagnostic Cases (`/assurance`)
- **Case 1: FD004 Engine 179 Failure Diagnostic (`unit 4000179`)**:
  - Fixed-grid prefix trajectory chart and full 420-cycle lifetime inspector.
  - Deep dive into the documented cycle 240 underprediction (predicted **7.780** vs capped target **125** / raw **195** cycles, interval `[0.000, 30.159]`, recovering to **127.31** at cycle 270).
  - Operating regime transitions across flight envelopes.
  - Honest safety disclosure: aggregate conformal coverage does not guarantee trajectory monotonicity or individual outlier safety.
- **Case 2: Live Fault Injection & Sensor Recovery Assurance Bench**:
  - Live interactive fault simulation: select target engine, fault family (`stuck`, `bias`, `drift`, `noise`, `outage`, `intermittent`, `block`, `mixed`), sensor channel, and severity $\alpha \in [0.05, 0.50]$.
  - Verifies intact-sensor displacement in linear standardized sensor coordinates ($\sigma$ units) against the certified **0.02364 σ** bound.
  - Real-time telemetry chart: Clean vs Injected Fault vs Soft-Repaired sensor signal.
- **Case 3: Conformal Prediction & Plateau Assurance**:
  - Observable 4-bin predicted-RUL adaptive calibration (`[0, 35)`, `[35, 75)`, `[75, 125)`, `[125, ∞)`).
  - Official coverage by true raw-RUL band and interval construction comparison (Adaptive 90%, Fixed-width 90%, CQR 90%).
  - Monotone plateau stretch ($\alpha = 0.150$, knee `105` cycles) bounding raw long-horizon bias.

### 4. Test Data Upload & Batch Evaluation (`/upload`)
- **File Upload**: Drag-and-drop or browse NASA C-MAPSS whitespace-delimited text files (e.g. `test_FD001.txt`) or headered CSV files up to 25 MB.
- **1-Click Preloaded Benchmark Fleets (with official `RUL_FD00X.txt` ground truth)**:
  - `Sample Fleet (5 Engines)`
  - `Official FD001 (100 Engines)`
  - `Official FD002 (259 Engines)`
  - `Official FD003 (100 Engines)`
  - `Official FD004 (248 Engines)`
  - `Official Pooled (707 Engines · All 4 Subsets)`
- **Batch Evaluation Summary**: Engines evaluated, inference latency, fleet mean RUL, capped & raw RMSE, and empirical conformal coverage.
- **Export**: One-click **Download Results CSV** button (`/api/download-results`).

### 5. Model Registry & Provenance (`/models`)
- Frozen Format-10 bundle details (`348,976` trainable parameters / `353,456` with static positional buffer; `1.33 MB` float32; `9.61 M` MACs; `5.40 ms` median CPU window latency; corrector disabled with bound `0`).
- Per-subset official & internal breakdown (`POOLED`, `FD001`–`FD004`).
- Matched baselines (`HGBR`, `CNN–GRU`, `Transformer`), variant ablations (`no-age`, `recovery-free`, seeds 43/44 repeats), inference-time component ablation (`Full` vs `−Recovery`), and broadband noise/dropout robustness.
- Cryptographic SHA-256 hashes for model weights (`9b2b86ef0236…`) and manuscript assets.

---

## 📡 REST API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Service health status and format version |
| `GET` | `/api/status` | Model bundle readiness, parameters, and hardware device |
| `GET` | `/api/dashboard` | Fleet summary KPIs, health breakdown, and benchmark values |
| `GET` | `/api/engines` | Filterable, paginated fleet engine list |
| `GET` | `/api/engines/{asset}` | Detailed engine diagnostics and 21-sensor matrix |
| `POST` | `/api/upload` | Multipart file upload for batch prognostics |
| `POST` | `/api/load-sample` | 1-Click quick load of official NASA test sets (including `POOLED`) |
| `GET` | `/api/assurance/engine179` | Full telemetry and prediction trace for Engine 179 |
| `POST` | `/api/assurance/simulate-fault` | Live sensor fault injection and intact displacement verification |
| `GET` | `/api/models` | Model registry, baselines, ablations, calibration bins, and provenance |
| `GET` | `/api/download-results` | Export current batch prognostic results as CSV |
| `GET` | `/api/sample` | Download standard sample test CSV |
