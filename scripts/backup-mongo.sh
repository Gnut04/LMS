#!/usr/bin/env bash
set -euo pipefail

# Automated MongoDB Backup Script (Replica Set consistent + gzip archive + optional off-site R2/S3 upload)
# Usage: MONGODB_URI="mongodb://..." BACKUP_DIR="/var/backups/lms" ./scripts/backup-mongo.sh

BACKUP_DIR="${BACKUP_DIR:-/var/backups/lms}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
BACKUP_FILE="${BACKUP_DIR}/lms_backup_${TIMESTAMP}.archive.gz"

if [[ -z "${MONGODB_URI:-}" ]]; then
  echo "[ERROR] MONGODB_URI is not set." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"

echo "[INFO] Starting MongoDB backup at ${TIMESTAMP}..."
if ! mongodump --uri="${MONGODB_URI}" --oplog --archive="${BACKUP_FILE}" --gzip --quiet; then
  echo "[ERROR] mongodump failed!" >&2
  rm -f "${BACKUP_FILE}"
  exit 1
fi

if [[ ! -s "${BACKUP_FILE}" ]]; then
  echo "[ERROR] Backup file is empty: ${BACKUP_FILE}" >&2
  exit 1
fi

FILE_SIZE=$(stat -c%s "${BACKUP_FILE}" 2>/dev/null || stat -f%z "${BACKUP_FILE}")
echo "[INFO] Backup created: ${BACKUP_FILE} (${FILE_SIZE} bytes)"

# Optional off-site upload to S3 / Cloudflare R2
if [[ -n "${BACKUP_S3_BUCKET:-}" ]] && command -v aws >/dev/null 2>&1; then
  S3_ARGS=()
  if [[ -n "${BACKUP_S3_ENDPOINT:-}" ]]; then
    S3_ARGS+=(--endpoint-url "${BACKUP_S3_ENDPOINT}")
  fi
  echo "[INFO] Uploading backup to off-site bucket s3://${BACKUP_S3_BUCKET}/..."
  aws "${S3_ARGS[@]}" s3 cp "${BACKUP_FILE}" "s3://${BACKUP_S3_BUCKET}/$(basename "${BACKUP_FILE}")" --only-show-errors
  echo "[INFO] Off-site upload completed."
fi

# Retention cleanup (local)
find "${BACKUP_DIR}" -name "lms_backup_*.archive.gz" -type f -mtime +"${RETENTION_DAYS}" -delete
echo "[INFO] Backup completed successfully."
