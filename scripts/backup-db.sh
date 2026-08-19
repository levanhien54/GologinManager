#!/bin/bash
# ==============================================================================
# GologinManager - Automated PostgreSQL Daily Backup Script
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/gologin-db}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
CONTAINER_NAME="${CONTAINER_NAME:-gologin_postgres_prod}"
DB_USER="${DB_USER:-gologin_admin}"
DB_NAME="${DB_NAME:-gologin_db}"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/gologin_backup_${TIMESTAMP}.sql.gz"

echo "[$(date)] Starting GologinManager Database Backup..."

# Create backup directory if not exists
mkdir -p "${BACKUP_DIR}"

# Execute pg_dump inside container and compress output
docker exec -t "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists | gzip > "${BACKUP_FILE}"

echo "[$(date)] Backup completed successfully: ${BACKUP_FILE} ($(du -h "${BACKUP_FILE}" | cut -f1))"

# Purge backups older than RETENTION_DAYS
echo "[$(date)] Cleaning up backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -name "gologin_backup_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date)] Backup maintenance routine finished."
