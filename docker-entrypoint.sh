#!/bin/sh
# Materialize MongoDB credentials from the MONGO_CREDS_JSON environment
# variable (injected by App Runner from AWS Secrets Manager) into the
# JSON file that MongoConfig.java reads. This keeps the app code unchanged
# while letting the platform own secret delivery.
set -e

CREDS_FILE="${MONGO_WRITE_CREDS:-/mnt/mongo/write-creds.json}"

if [ -n "$MONGO_CREDS_JSON" ]; then
  mkdir -p "$(dirname "$CREDS_FILE")"
  printf '%s' "$MONGO_CREDS_JSON" > "$CREDS_FILE"
  chmod 600 "$CREDS_FILE"
fi

exec java $JAVA_OPTS -jar /app/app.jar
