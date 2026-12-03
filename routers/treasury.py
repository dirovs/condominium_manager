from fastapi import APIRouter, HTTPException, Depends, Request
from schemas import PettyCashTransactionCreate, TreasurySummaryResponse
from security import require_admin
from services.audit_service import AuditService

router = APIRouter(prefix="/api/treasury", tags=["Treasury & Petty Cash"])

def get_sm():
    from app import sm
    return sm

@router.get("/summary", response_model=TreasurySummaryResponse)
def get_treasury_summary(current_user: dict = Depends(require_admin)):
    """
    Returns financial breakdown: Total Bank Balance, Operating Fund,
    Reserve Fund (statutory 5%-10% per Ecuadorian law), and Petty Cash balance.
    """
    sm = get_sm()
    return sm.get_treasury_summary()

@router.get("/petty-cash")
def get_petty_cash(current_user: dict = Depends(require_admin)):
    """
    Returns chronological list of petty cash movements (ingresos y egresos).
    """
    sm = get_sm()
    return sm.get_petty_cash_list()

@router.post("/petty-cash")
def add_petty_cash(
    req: PettyCashTransactionCreate,
    request: Request = None,
    current_user: dict = Depends(require_admin)
):
    """
    Registers an entry (Ingreso/reposición) or exit (Egreso/gasto menor) in petty cash.
    """
    sm = get_sm()
    if req.amount <= 0:
        raise HTTPException(status_code=400, detail="El monto debe ser mayor a cero.")
    if req.type not in ["Ingreso", "Egreso"]:
        raise HTTPException(status_code=400, detail="El tipo debe ser 'Ingreso' o 'Egreso'.")

    tx = sm.add_petty_cash_transaction(
        date=req.date,
        type=req.type,
        amount=req.amount,
        category=req.category or "Varios",
        concept=req.concept,
        voucher_no=req.voucher_no or "",
        responsible=req.responsible or current_user.get("name", "Administración")
    )
    AuditService.record(
        sm=sm,
        request=request,
        action="CREATE",
        resource_type="petty_cash",
        resource_id=str(tx.get("id", "")),
        details=f"Movimiento Caja Chica ({req.type}): {req.concept} por ${req.amount:.2f}",
        after_state=tx,
        user_override=current_user
    )
    return {"status": "success", "message": "Movimiento de caja chica registrado con éxito.", "transaction": tx}

@router.delete("/petty-cash/{tx_id}")
def delete_petty_cash(
    tx_id: int,
    request: Request = None,
    current_user: dict = Depends(require_admin)
):
    """
    Deletes or cancels a petty cash transaction.
    """
    sm = get_sm()
    target = next((p for p in sm.data.get("petty_cash_transactions", []) if p.get("id") == tx_id), None)
    target_copy = dict(target) if target else None
    success = sm.delete_petty_cash_transaction(tx_id)
    if not success:
        raise HTTPException(status_code=404, detail="Movimiento de caja chica no encontrado.")
    AuditService.record(
        sm=sm,
        request=request,
        action="DELETE",
        resource_type="petty_cash",
        resource_id=str(tx_id),
        details=f"Movimiento Caja Chica eliminado (ID: {tx_id})",
        before_state=target_copy,
        user_override=current_user
    )
    return {"status": "success", "message": "Movimiento eliminado exitosamente."}
