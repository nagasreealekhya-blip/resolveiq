# Kubernetes deployment assets

Manifests for running ResolveIQ on Kubernetes (API + web). They mirror what the
Docker images already are: non-root containers, `/health/live` + `/health/ready`
probes, and schema migrations as a **separate controlled step** (the API image
never runs them at startup).

## Files
| File | What it defines |
|---|---|
| `00-namespace.yaml` | `resolveiq` namespace |
| `configmap.yaml` | non-secret settings (`NODE_ENV`, `PORT`, `WEB_ORIGIN`, `UPLOAD_DIR`, optional integration URLs) |
| `secret.example.yaml` | **example only** - create the real Secret out-of-band |
| `api-deployment.yaml` | API Deployment: 2 replicas, startup/liveness/readiness probes, hardened securityContext, uploads volume |
| `web-deployment.yaml` | web Deployment: 2 replicas, `/login` probes |
| `services.yaml` | ClusterIP services (api:4000, web:3000) |
| `ingress.yaml` | nginx Ingress: `/api` -> API, `/` -> web |
| `scaling.yaml` | HPAs (CPU 70%, 2-6 replicas) + PodDisruptionBudgets |
| `uploads-pvc.yaml` | shared volume for attachments when S3 is not used |
| `kustomization.yaml` | applies everything in one command |

## Usage
```bash
# 1. Build and push images to your registry, then set them in the Deployments.
# 2. Create the Secret (never commit real credentials):
kubectl -n resolveiq create secret generic resolveiq-secrets \
  --from-literal=DATABASE_URL='postgresql://user:pass@postgres:5432/resolveiq?schema=public' \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=MFA_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
  --from-literal=METRICS_TOKEN="$(openssl rand -hex 16)"
# 3. Apply:
kubectl apply -k ops/k8s
# 4. Schema (one-off, controlled):
kubectl -n resolveiq run migrate --rm -it --restart=Never \
  --image=resolveiq-api:latest --command -- sh -c \
  "pnpm exec prisma migrate deploy --schema prisma/schema.prisma"
```
Postgres and Redis are expected to be provided by your platform (managed
service, or the `db`/`redis` services from `docker-compose.yml`).

## Notes
- `uploads-pvc.yaml` requests `ReadWriteMany` because several API replicas
  share local attachment storage. Use S3 (`S3_BUCKET`) instead if your storage
  class cannot do RWX.
- Web pods bake `NEXT_PUBLIC_API_URL` at image build time; rebuild the image
  when that URL changes.
- Validate locally without a cluster: `kubectl apply -k ops/k8s --dry-run=client --validate=false`.
