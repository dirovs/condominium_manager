#!/usr/bin/env python3
"""
Automated Database Backup and Snapshot Utility for CondoManager.
Supports SQLite database snapshots, PostgreSQL SQL dumps, and JSON data exports.
"""

import os
import json
import shutil
import subprocess
from datetime import datetime
from typing import List, Dict, Any, Optional


def get_backup_dir() -> str:
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    backup_dir = os.path.join(base_dir, "backups")
    os.makedirs(backup_dir, exist_ok=True)
    return backup_dir


def rotate_backups(max_backups: int = 20) -> int:
    """Removes oldest backups if count exceeds max_backups."""
    backup_dir = get_backup_dir()
    files = [
        os.path.join(backup_dir, f)
        for f in os.listdir(backup_dir)
        if os.path.isfile(os.path.join(backup_dir, f))
    ]
    files.sort(key=lambda x: os.path.getmtime(x), reverse=True)
    removed = 0
    if len(files) > max_backups:
        for f in files[max_backups:]:
            try:
                os.remove(f)
                removed += 1
            except Exception:
                pass
    return removed


def list_backups() -> List[Dict[str, Any]]:
    """Returns a list of all backups sorted by modification time descending."""
    backup_dir = get_backup_dir()
    backups = []
    for f in os.listdir(backup_dir):
        fp = os.path.join(backup_dir, f)
        if os.path.isfile(fp):
            stat = os.stat(fp)
            ext = os.path.splitext(f)[1].lower()
            b_type = "SQLite DB" if ext == ".db" else ("Postgres SQL" if ext == ".sql" else ("JSON Snapshot" if ext == ".json" else "Archivo"))
            backups.append({
                "filename": f,
                "size_bytes": stat.st_size,
                "size_kb": round(stat.st_size / 1024, 2),
                "created_at": datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
                "type": b_type
            })
    backups.sort(key=lambda x: x["created_at"], reverse=True)
    return backups


def create_json_snapshot(data: dict, prefix: str = "backup_snapshot") -> Optional[str]:
    """Saves a JSON snapshot of the in-memory/loaded database."""
    backup_dir = get_backup_dir()
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = os.path.join(backup_dir, f"{prefix}_{timestamp}.json")
    try:
        # Sanitize data for sensitive credentials
        safe_data = {}
        for k, v in data.items():
            if k == "system_config" and isinstance(v, dict):
                cfg_copy = dict(v)
                for secret_field in ["smtp_password", "meta_wa_token", "twilio_token", "db_password", "google_credentials_json"]:
                    if cfg_copy.get(secret_field):
                        cfg_copy[secret_field] = "********"
                safe_data[k] = cfg_copy
            else:
                safe_data[k] = v

        with open(dest, "w", encoding="utf-8") as f:
            json.dump(safe_data, f, ensure_ascii=False, indent=2, default=str)
        return dest
    except Exception as e:
        print(f"[Backup Error] Failed to create JSON snapshot: {e}")
        return None


def backup_database(db_path: str = None) -> Optional[str]:
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    backup_dir = get_backup_dir()
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    db_type = os.environ.get("DB_TYPE", "sqlite").lower()

    dest_backup = None

    if db_type == "sqlite":
        if not db_path or not os.path.exists(db_path):
            candidates = [
                os.path.join(base_dir, "condominium.db"),
                os.path.join(base_dir, "condomanager.db"),
                os.path.join(base_dir, "condominium_local.db"),
            ]
            for cand in candidates:
                if os.path.exists(cand):
                    db_path = cand
                    break

        if db_path and os.path.exists(db_path):
            dest_backup = os.path.join(backup_dir, f"backup_sqlite_{timestamp}.db")
            shutil.copy2(db_path, dest_backup)
            print(f"[Backup] SQLite database successfully backed up to: {dest_backup}")
        else:
            print("[Backup] No local SQLite database file found to backup.")

    elif db_type == "postgres":
        host = os.environ.get("DB_HOST", "localhost")
        port = os.environ.get("DB_PORT", "5432")
        dbname = os.environ.get("DB_NAME", "condomanager")
        user = os.environ.get("DB_USER", "postgres")
        pwd = os.environ.get("DB_PASSWORD", "")

        dest_backup = os.path.join(backup_dir, f"backup_pg_{dbname}_{timestamp}.sql")
        env = os.environ.copy()
        if pwd:
            env["PGPASSWORD"] = pwd

        cmd = [
            "pg_dump",
            "-h", host,
            "-p", str(port),
            "-U", user,
            "-d", dbname,
            "-f", dest_backup
        ]
        try:
            subprocess.run(cmd, env=env, check=True)
            print(f"[Backup] PostgreSQL database successfully dumped to: {dest_backup}")
        except Exception as e:
            print(f"[Backup Error] Failed to dump PostgreSQL database: {e}")
            dest_backup = None

    rotate_backups(20)
    return dest_backup


if __name__ == "__main__":
    backup_database()
