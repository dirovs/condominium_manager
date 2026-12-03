from typing import Optional
from fastapi import APIRouter, Depends, Query, Request

from security import require_admin
from services.audit_service import AuditService

router = APIRouter(tags=["Audit Logs & Governance"])

def get_sm():
    from app import sm
    return sm

@router.get("/api/audit-logs")
def get_audit_logs(
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    action: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    user_id: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user: dict = Depends(require_admin)
):
    """
    Returns immutable audit logs with filtering, searching, and pagination.
    Protected for administrative and audit roles.
    """
    sm = get_sm()
    res = sm.get_audit_logs(
        limit=limit,
        offset=offset,
        action=action,
        resource_type=resource_type,
        user_id=user_id,
        search=search
    )
    return {
        "status": "success",
        **res
    }

@router.get("/api/audit-logs/stats")
def get_audit_stats(current_user: dict = Depends(require_admin)):
    """
    Returns summary statistics for the audit trail.
    """
    sm = get_sm()
    logs = sm.data.get("audit_logs", [])
    total_events = len(logs)
    actions = {}
    resources = {}
    for item in logs:
        act = str(item.get("action", "")).upper()
        res = str(item.get("resource_type", "")).lower()
        actions[act] = actions.get(act, 0) + 1
        resources[res] = resources.get(res, 0) + 1

    last_event = logs[-1]["timestamp"] if logs else None

    return {
        "status": "success",
        "total_events": total_events,
        "actions_breakdown": actions,
        "resources_breakdown": resources,
        "last_event_timestamp": last_event
    }
