#!/usr/bin/env bash
set -euo pipefail

# MongoDB Restore Script (ALWAYS test restore onto an isolated DB first — NEVER overwrite production blindly)
# Usage: TARGET_MONGODB_URI="mongodb://localhost:27017/lms_restore_drill" ./scripts/restore-mongo.sh /path/to/backup.archive.gz

BACKUP_FILE="${1:-}"
TARGET_URI="${TARGET_MONGODB_URI:-}"

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "[ERROR] Valid backup archive path is required as first argument." >&2
  exit 1
fi

if [[ -z "${TARGET_URI}" ]]; then
  echo "[ERROR] TARGET_MONGODB_URI must be set explicitly." >&2
  exit 1
fi

echo "[INFO] Starting restore from ${BACKUP_FILE}..."
mongorestore --uri="${TARGET_URI}" --archive="${BACKUP_FILE}" --gzip --drop
echo "[INFO] Restore completed successfully."
