# Dizen Analytics

Web dashboard (Express + EJS + Chart.js + Leaflet) that queries **Google BigQuery** (gold/silver layers) and shows KPIs, charts, and a map from IP geolocation.

## Prerequisites

- **Node.js** 20+ (matches the `Dockerfile`)
- A GCP service account JSON key with BigQuery access (e.g. `keyfile.json`)
- **Docker** and Docker Compose (only if you run with containers)

## Setup

1. Put the service account key in the project root as `keyfile.json`, or pass another path via `KEYFILE` when running `make run`.
2. **Project ID** is taken from `GOOGLE_CLOUD_PROJECT` / `GCP_PROJECT_ID`, then from `project_id` inside the keyfile if the env value is missing or a placeholder like `tu_proyecto`, then defaults to `tp-integrador-493700`.
3. Optional BigQuery settings (see `src/app.js` and `docker-compose.yml`):
   - `BQ_GOLD_DATASET` (default `integrador_gold`, aligned with `integrador_silver`)
   - `BQ_SILVER_DATASET` (default `integrador_silver`)
   - `BQ_LOCATION` — BigQuery **region** for jobs (default **`southamerica-east1`**). Override if your datasets live elsewhere.

## Troubleshooting (BigQuery / IAM)

- **`Invalid project ID 'tu_proyecto'`** — A bad `GOOGLE_CLOUD_PROJECT` is set in your shell. Unset it or fix it; the app now falls back to `project_id` in the JSON key when the env value looks like a placeholder.
- **`Dataset ... not found in location ...`** — Wrong dataset name (`BQ_GOLD_DATASET` / `BQ_SILVER_DATASET`) or wrong `BQ_LOCATION` for where the dataset was created.
- **`Permission denied ... storage.objects.get ... gs://...`** — Your BigQuery tables are **external** (they read Parquet from GCS). The account in `keyfile.json` must be allowed to read those objects. This is **not** fixable in this repo; change IAM in GCP.

  1. **Who needs access:** the service account from your key (e.g. `data-viz@tp-integrador-493700.iam.gserviceaccount.com`).
  2. **What to grant:** **Storage Object Viewer** (`roles/storage.objectViewer`) on the bucket (e.g. `dizen-datalake`), or a narrower custom role that includes `storage.objects.get` on the prefix your tables use (`layers/silver/...`).
  3. **Console:** [Cloud Storage](https://console.cloud.google.com/storage/browser) → select the bucket → **Permissions** → **Grant access** → principal = that service account → role = *Storage Object Viewer*.
  4. **gcloud** (replace the bucket name if yours differs):

     ```bash
     gcloud storage buckets add-iam-policy-binding gs://dizen-datalake \
       --member="serviceAccount:data-viz@tp-integrador-493700.iam.gserviceaccount.com" \
       --role="roles/storage.objectViewer"
     ```

  5. **Alternative:** load data into **native BigQuery tables** (not external over GCS) so queries do not need GCS read permission for those tables.

  If the bucket is in **another project**, grant the same role on that bucket to the same service account (cross-project IAM is allowed).

## Makefile

| Command | Description |
|--------|-------------|
| `make help` | List available targets |
| `make install` | Run `npm install` |
| `make run` | Run the app **locally** with default credentials and project |
| `make local` | Same as `make run` |
| `make up` | Build and start the stack with Docker Compose (detached) |
| `make down` / `make stop` | Stop and remove Compose containers |
| `make logs` | Follow Docker Compose logs |
| `make restart` | `down` + `up` |

### Examples

```bash
# Install dependencies only
make install

# Run locally (http://localhost:3000)
make run

# Custom key path and GCP project
make run KEYFILE=/path/to/sa.json PROJECT=my-gcp-project

# Other BigQuery region (default is southamerica-east1)
make run BQ_LOCATION=us-central1

# Docker: start and follow logs
make up
make logs

# Docker: stop
make down
```

## Without Make

### Local

```bash
npm install
export GOOGLE_APPLICATION_CREDENTIALS="$(pwd)/keyfile.json"
export GOOGLE_CLOUD_PROJECT=tp-integrador-493700
export BQ_LOCATION=southamerica-east1
npm start
```

### Docker

```bash
docker compose up --build -d
docker compose down
```

The server listens on port **3000** unless you set `PORT`.

## Layout

- `src/app.js` — Express server and BigQuery queries
- `src/views/index.ejs` — Dashboard view
- `docker-compose.yml` — `dizen-app` service and `keyfile.json` volume
