# Cloudflare as Code

Cloudflare (DNS, TLS, security, caching) is managed the same way as the AWS
side: desired state lives in a JSON config, and an idempotent script makes
the zone match it via the Cloudflare API. An AI assistant can safely operate
this — edit the JSON, dry-run, apply.

## Setup (once)

1. Add your domain as a zone in Cloudflare (free plan is fine) and point your
   registrar at the Cloudflare nameservers.
2. Create an API token at <https://dash.cloudflare.com/profile/api-tokens>
   with permissions for your zone: **Zone: Read**, **DNS: Edit**,
   **Zone Settings: Edit**. Never commit this token.
3. Copy the example config and fill in your zone:

```bash
cp cloudflare/config/zone.example.json cloudflare/config/zone.json
# edit zone.json: set "zone" to your domain and the CNAME content to your
# App Runner URL (the ServiceUrl output of `cdk deploy`, without https://)
```

## Usage

```bash
export CLOUDFLARE_API_TOKEN=...

# Preview changes (never modifies anything)
node cloudflare/apply.mjs cloudflare/config/zone.json --dry-run

# Apply
node cloudflare/apply.mjs cloudflare/config/zone.json

# Also delete records the tool created that were removed from the config
node cloudflare/apply.mjs cloudflare/config/zone.json --prune
```

The script only ever deletes records it created itself (it tags them with a
`managed-by:maven-init-devops` comment), so hand-made records are safe.

## Custom domain on App Runner

To serve `api.yourdomain.com` through Cloudflare with a valid certificate at
App Runner too:

```bash
aws apprunner associate-custom-domain \
  --service-arn <service-arn> --domain-name api.yourdomain.com
```

That command returns certificate-validation CNAME records — add them to the
`dns_records` list in `zone.json` (with `"proxied": false`) and apply. Keep
the `ssl` setting at `full` (or `full_strict`) so Cloudflare talks HTTPS to
App Runner.

## What goes in the config

- `settings` — any [zone setting](https://developers.cloudflare.com/api/resources/zones/subresources/settings/)
  by id: `ssl`, `always_use_https`, `min_tls_version`, `security_level`,
  `http3`, `browser_check`, `early_hints`, `brotli`, ...
- `dns_records` — records to enforce. `name` may be `@`, a subdomain, or a
  FQDN. `proxied` defaults to `true` (traffic flows through Cloudflare's
  CDN/WAF); set `false` for validation/verification records.
