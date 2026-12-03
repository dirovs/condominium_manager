from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from notifications import NotificationManager
from security import require_admin


router = APIRouter(prefix="/api/notifications", tags=["Notifications & Reminders"])


def get_sm():
    from app import sm
    return sm


class SendRemindersRequest(BaseModel):
    reminder_type: str = "preventive"  # "preventive" | "overdue"
    specific_unit: Optional[str] = None
    channels: Optional[List[str]] = ["Email", "WhatsApp"]


@router.get("/reminders/preview")
def preview_reminders(
    reminder_type: str = Query("preventive", pattern="^(preventive|overdue)$"),
    unit: Optional[str] = None,
    current_user: dict = Depends(require_admin)
):
    """
    Preview pending reminder notifications (preventive due date or overdue notice).
    """
    sm = get_sm()
    previews = NotificationManager.preview_payment_reminders(
        sm=sm,
        reminder_type=reminder_type,
        specific_unit=unit
    )
    return {
        "reminder_type": reminder_type,
        "count": len(previews),
        "previews": previews
    }


@router.post("/reminders/send")
def send_reminders(
    payload: SendRemindersRequest,
    current_user: dict = Depends(require_admin)
):
    """
    Send batch payment reminder notifications to residents via Email and/or WhatsApp.
    """
    sm = get_sm()
    if payload.reminder_type not in ["preventive", "overdue"]:
        raise HTTPException(status_code=400, detail="reminder_type debe ser 'preventive' o 'overdue'.")

    results = NotificationManager.send_payment_reminders(
        sm=sm,
        reminder_type=payload.reminder_type,
        specific_unit=payload.specific_unit,
        channels=payload.channels,
        background=True
    )

    return {
        "status": "success",
        "sent_count": len(results),
        "reminder_type": payload.reminder_type,
        "results": results
    }
