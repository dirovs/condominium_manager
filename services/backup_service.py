import os
from typing import Dict, Any, List, Optional
from fastapi import HTTPException
from fastapi.responses import FileResponse

from scripts.backup_db import backup_database, list_backups, create_json_snapshot, get_backup_dir
from services.audit_service import AuditService

class BackupService:
    @classmethod
    def execute_backup(cls, sm: Any, request: Any = None, include_json: bool = True) -> Dict[str, Any]:
        """
        Executes an immediate system backup (DB file + JSON snapshot) and logs it in AuditLog.
        """
        db_path = None
        if hasattr(sm, "current_db_url") and sm.current_db_url and sm.current_db_url.startswith("sqlite:///"):
            raw_path = sm.current_db_url.replace("sqlite:///", "")
            if os.path.exists(raw_path):
                db_path = raw_path

        backup_file = backup_database(db_path=db_path)
        json_file = None
        if include_json and hasattr(sm, "data"):
            json_file = create_json_snapshot(sm.data)

        # Audit log
        AuditService.record(
            sm=sm,
            request=request,
            action="BACKUP",
            resource_type="system",
            resource_id=os.path.basename(backup_file) if backup_file else "json_snapshot",
            details=f"Respaldo generado con éxito. DB: {os.path.basename(backup_file) if backup_file else 'N/A'}, JSON: {os.path.basename(json_file) if json_file else 'N/A'}"
        )

        return {
            "status": "success",
            "message": "Respaldo generado exitosamente",
            "db_backup": os.path.basename(backup_file) if backup_file else None,
            "json_snapshot": os.path.basename(json_file) if json_file else None,
            "timestamp": os.path.basename(backup_file).split("_")[-1].replace(".db", "").replace(".sql", "") if backup_file else None
        }

    @classmethod
    def get_backups_list(cls) -> List[Dict[str, Any]]:
        return list_backups()

    @classmethod
    def get_backup_file_response(cls, filename: str) -> FileResponse:
        """
        Validates filename against path traversal and returns FileResponse.
        """
        clean_name = os.path.basename(filename).strip()
        if not clean_name or ".." in clean_name or "/" in clean_name or "\\" in clean_name:
            raise HTTPException(status_code=400, detail="Nombre de archivo inválido")

        backup_dir = get_backup_dir()
        target_path = os.path.join(backup_dir, clean_name)
        if not os.path.exists(target_path) or not os.path.isfile(target_path):
            raise HTTPException(status_code=404, detail="El archivo de respaldo solicitado no existe")

        media_type = "application/octet-stream"
        if clean_name.endswith(".json"):
            media_type = "application/json"
        elif clean_name.endswith(".sql"):
            media_type = "text/plain"

        return FileResponse(
            path=target_path,
            filename=clean_name,
            media_type=media_type
        )
