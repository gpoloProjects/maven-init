#!/usr/bin/env bash
# Store real MongoDB Atlas credentials in the Secrets Manager secret that
# the App Runner service reads. Run once per environment (and on rotation).
#
# Usage:
#   ./scripts/set-mongo-secret.sh <env> <username> <password>
# Example:
#   ./scripts/set-mongo-secret.sh prod myAtlasUser 's3cret!'
set -euo pipefail

ENV_NAME="${1:?usage: set-mongo-secret.sh <env> <username> <password>}"
USERNAME="${2:?usage: set-mongo-secret.sh <env> <username> <password>}"
PASSWORD="${3:?usage: set-mongo-secret.sh <env> <username> <password>}"

SECRET_ID="maven-init/${ENV_NAME}/mongo-write-creds"

aws secretsmanager put-secret-value \
  --secret-id "$SECRET_ID" \
  --secret-string "$(printf '{"username":"%s","password":"%s"}' "$USERNAME" "$PASSWORD")" \
  > /dev/null

echo "Updated $SECRET_ID."
echo "App Runner picks up the new value on the next deployment; trigger one with:"
echo "  aws apprunner start-deployment --service-arn \$(aws apprunner list-services --query \"ServiceSummaryList[?ServiceName=='maven-init-${ENV_NAME}'].ServiceArn\" --output text)"
