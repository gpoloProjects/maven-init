#!/usr/bin/env node
/**
 * Declarative Cloudflare configuration.
 *
 * Desired state lives in a JSON file (see config/zone.example.json).
 * This script reads it and makes the Cloudflare zone match: zone settings
 * are patched and DNS records are created/updated (matched by type + name).
 * It is idempotent — running it twice changes nothing the second time —
 * so an AI operator can safely edit the config and re-run it any time.
 *
 * Usage:
 *   export CLOUDFLARE_API_TOKEN=...   # token with Zone:Read, DNS:Edit, Zone Settings:Edit
 *   node cloudflare/apply.mjs cloudflare/config/zone.json [--dry-run] [--prune]
 *
 *   --dry-run  show what would change without touching anything
 *   --prune    delete DNS records this tool created (comment tag) that are
 *              no longer present in the config
 */

import { readFileSync } from 'node:fs';

const API = 'https://api.cloudflare.com/client/v4';
const MANAGED_TAG = 'managed-by:maven-init-devops';

const args = process.argv.slice(2);
const configPath = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const prune = args.includes('--prune');

if (!configPath) {
  console.error('usage: node cloudflare/apply.mjs <config.json> [--dry-run] [--prune]');
  process.exit(1);
}
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('CLOUDFLARE_API_TOKEN environment variable is required');
  process.exit(1);
}

const config = JSON.parse(readFileSync(configPath, 'utf8'));

async function cf(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.success) {
    throw new Error(`${method} ${path} failed: ${JSON.stringify(data.errors)}`);
  }
  return data;
}

async function getZoneId(zoneName) {
  const data = await cf('GET', `/zones?name=${encodeURIComponent(zoneName)}`);
  if (data.result.length === 0) {
    throw new Error(`Zone "${zoneName}" not found on this account (check the token's zone access)`);
  }
  return data.result[0].id;
}

async function syncSettings(zoneId, settings) {
  for (const [key, desired] of Object.entries(settings ?? {})) {
    const current = (await cf('GET', `/zones/${zoneId}/settings/${key}`)).result.value;
    if (JSON.stringify(current) === JSON.stringify(desired)) {
      console.log(`  setting ${key}: OK (${JSON.stringify(desired)})`);
      continue;
    }
    console.log(`  setting ${key}: ${JSON.stringify(current)} -> ${JSON.stringify(desired)}${dryRun ? ' [dry-run]' : ''}`);
    if (!dryRun) {
      await cf('PATCH', `/zones/${zoneId}/settings/${key}`, { value: desired });
    }
  }
}

function fqdn(name, zoneName) {
  if (name === '@' || name === zoneName) return zoneName;
  return name.endsWith(`.${zoneName}`) ? name : `${name}.${zoneName}`;
}

async function listAllDnsRecords(zoneId) {
  const records = [];
  let page = 1;
  for (;;) {
    const data = await cf('GET', `/zones/${zoneId}/dns_records?per_page=100&page=${page}`);
    records.push(...data.result);
    if (page >= (data.result_info?.total_pages ?? 1)) break;
    page += 1;
  }
  return records;
}

async function syncDnsRecords(zoneId, zoneName, desiredRecords) {
  const existing = await listAllDnsRecords(zoneId);
  const desired = (desiredRecords ?? []).map((r) => ({
    type: r.type,
    name: fqdn(r.name, zoneName),
    content: r.content,
    proxied: r.proxied ?? true,
    ttl: r.ttl ?? 1, // 1 = automatic
    comment: MANAGED_TAG,
  }));

  for (const record of desired) {
    const match = existing.find((e) => e.type === record.type && e.name === record.name);
    if (!match) {
      console.log(`  dns ${record.type} ${record.name}: CREATE -> ${record.content}${dryRun ? ' [dry-run]' : ''}`);
      if (!dryRun) await cf('POST', `/zones/${zoneId}/dns_records`, record);
    } else if (
      match.content !== record.content ||
      match.proxied !== record.proxied ||
      (match.ttl !== record.ttl && !(match.proxied && record.proxied))
    ) {
      console.log(
        `  dns ${record.type} ${record.name}: UPDATE ${match.content} -> ${record.content}${dryRun ? ' [dry-run]' : ''}`,
      );
      if (!dryRun) await cf('PUT', `/zones/${zoneId}/dns_records/${match.id}`, record);
    } else {
      console.log(`  dns ${record.type} ${record.name}: OK`);
    }
  }

  if (prune) {
    const wanted = new Set(desired.map((r) => `${r.type}|${r.name}`));
    const stale = existing.filter((e) => e.comment === MANAGED_TAG && !wanted.has(`${e.type}|${e.name}`));
    for (const record of stale) {
      console.log(`  dns ${record.type} ${record.name}: DELETE (no longer in config)${dryRun ? ' [dry-run]' : ''}`);
      if (!dryRun) await cf('DELETE', `/zones/${zoneId}/dns_records/${record.id}`);
    }
  }
}

const zoneId = await getZoneId(config.zone);
console.log(`Zone ${config.zone} (${zoneId})${dryRun ? ' — DRY RUN, no changes will be made' : ''}`);

console.log('Zone settings:');
await syncSettings(zoneId, config.settings);

console.log('DNS records:');
await syncDnsRecords(zoneId, config.zone, config.dns_records);

console.log('Done.');
