# maven-init Infrastructure (AWS CDK)

Everything about how this app runs in AWS is code in this directory. Nobody
clicks around the AWS console: to change the infrastructure you (or an AI
assistant) edit a JSON config file and run `cdk deploy`. That's the whole
operating model.

## Architecture

```
GitHub push ──► GitHub Actions ──► ECR (container image)
                                        │  (auto-deploy on push)
Cloudflare (DNS/TLS/WAF) ──► AWS App Runner ── maven-init-<env>
                                        │
                              Secrets Manager ──► MongoDB Atlas
```

**Why App Runner?** It matches both of your constraints at once:

- **Scales with volume, hands-off**: it adds instances automatically when
  concurrent requests exceed `maxConcurrency`, up to `maxInstances`. No
  cluster, no load balancer, no capacity planning.
- **Lean when small**: when idle, provisioned instances are billed for
  *memory only*. With the default `0.25 vCPU / 0.5 GB` and 1 min instance,
  an idle month is roughly **$2–3**, and there is no ALB (~$18/mo saved)
  because App Runner includes the HTTPS endpoint.

Cost scales smoothly: one small customer ≈ a few dollars/month; heavy
traffic just runs more instances for the hours they're needed.

## The files an AI (or you) edits

| File | Controls |
|---|---|
| `config/prod.json`, `config/dev.json` | instance size, min/max instances, concurrency, image tag, Mongo endpoint/db, extra env vars |
| `config/foundation.json` | ECR repo name, GitHub repo allowed to deploy, region |
| `../cloudflare/config/*.json` | DNS records, SSL mode, security/caching settings |

Stack code in `lib/` rarely needs to change. Typical operations:

```bash
cd infra
npm ci

# Preview what a config edit would change (always do this first)
npx cdk diff maven-init-service-prod

# Apply it
npx cdk deploy maven-init-service-prod
```

Examples of "tell the AI what you want" → the edit it makes:

- *"Traffic is growing, allow more headroom"* → raise
  `service.autoScaling.maxInstances` in `config/prod.json`, deploy.
- *"The app feels slow under load"* → bump `cpu`/`memory` (e.g. `"0.5 vCPU"`,
  `"1 GB"`) or lower `maxConcurrency`, deploy.
- *"Add an environment variable"* → add it to `app.extraEnvironment`, deploy.
- *"Point prod at a new Atlas cluster"* → change `app.mongoEndpoint`, deploy,
  and update the secret with `scripts/set-mongo-secret.sh`.

## One-time setup (~20 minutes, done once per AWS account)

Prereqs: AWS CLI with admin credentials, Node 22+, Docker.

```bash
# 1. Bootstrap CDK in the account/region (once ever)
cd infra && npm ci
npx cdk bootstrap

# 2. Create the ECR repo + GitHub deploy role
npx cdk deploy maven-init-foundation

# 3. Fill in real values in config/prod.json:
#    - app.mongoEndpoint: your Atlas SRV host, e.g. cluster0.ab12cd.mongodb.net
#    - app.mongoDbName
#    (aws.region if not us-east-1)

# 4. Push a first image (App Runner needs one to exist before the service
#    can be created)
AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REGION=us-east-1
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin $AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com
docker build -t $AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com/maven-init:prod ..
docker push $AWS_ACCOUNT.dkr.ecr.$REGION.amazonaws.com/maven-init:prod

# 5. Create the service (also creates the Mongo secret with a placeholder)
npx cdk deploy maven-init-service-prod

# 6. Store the real Atlas credentials, then restart the service
../scripts/set-mongo-secret.sh prod <atlas-username> '<atlas-password>'
aws apprunner start-deployment --service-arn $(aws apprunner list-services \
  --query "ServiceSummaryList[?ServiceName=='maven-init-prod'].ServiceArn" --output text)
```

In MongoDB Atlas, allow network access from `0.0.0.0/0` (App Runner egress
IPs are dynamic) — safe because auth + TLS are still required — or attach the
service to a VPC connector later if you want IP allowlisting.

Then wire up GitHub Actions (Settings → Secrets and variables → Actions →
**Variables**):

- `AWS_ACCOUNT_ID` — your 12-digit account id
- `AWS_REGION` — e.g. `us-east-1`

From then on, **every push to `main` tests, builds, and deploys prod**
automatically (`.github/workflows/deploy.yml`). No AWS keys are stored in
GitHub — the workflow assumes the `maven-init-github-deploy` role via OIDC.

## Day-2 operations

- **Deploys**: push to `main`. App Runner watches the `:prod` image tag and
  rolls out new pushes on its own with health-checked deployments.
- **Rollback**: `docker tag` a previous SHA image as `:prod` and push it, or
  re-run the workflow from an older commit.
- **Logs & metrics**: App Runner → your service in the AWS console, or
  `aws logs tail /aws/apprunner/maven-init-prod --follow` (application logs).
- **Secret rotation**: `scripts/set-mongo-secret.sh`, then start a deployment.
- **Second environment**: `config/dev.json` already exists — deploy it with
  `npx cdk deploy maven-init-service-dev` whenever you want a staging copy,
  and delete it with `npx cdk destroy maven-init-service-dev` to stop paying
  for it. Adding more environments = adding another JSON file.

## Scaling cheat-sheet

| Situation | Change |
|---|---|
| Just launched, 1–2 customers | defaults: `0.25 vCPU / 0.5 GB`, min 1 / max 5 |
| Steady traffic, occasional spikes | raise `maxInstances` (10–25) |
| Latency-sensitive, high RPS | lower `maxConcurrency` (e.g. 40) so it scales out sooner |
| CPU-heavy requests | `0.5–1 vCPU` per instance |
| Big launch coming | raise `minInstances` for the day, lower it after |

App Runner limits: `maxConcurrency` 1–200, instances up to 25 per service by
default (quota increase possible).
