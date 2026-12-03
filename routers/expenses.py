import io
import csv
from fastapi import APIRouter, HTTPException, Response, Request
from schemas import ExpenseCreate, ExpenseUpdate, OtherIncomeCreate, OtherIncomeUpdate
from services.audit_service import AuditService

router = APIRouter(tags=["Expenses & Other Incomes"])

def get_sm():
    from app import sm
    return sm

@router.get("/api/expenses")
def get_expenses():
    sm = get_sm()
    return sm.get_expenses_list()

@router.post("/api/expenses")
def create_expense(expense: ExpenseCreate, request: Request = None):
    sm = get_sm()
    created = sm.add_expense(expense.date, expense.category, expense.description, expense.amount)
    AuditService.record(
        sm=sm,
        request=request,
        action="CREATE",
        resource_type="expense",
        resource_id=created.get("id", ""),
        details=f"Gasto registrado: {expense.description} por ${expense.amount:.2f} ({expense.category})",
        after_state=created
    )
    return created

@router.put("/api/expenses/{id}")
def update_expense(id: str, exp: ExpenseUpdate, request: Request = None):
    sm = get_sm()
    old = next((e for e in sm.data.get("expenses", []) if e.get("id") == id), None)
    old_copy = dict(old) if old else None
    updated = sm.update_expense(id, exp.date, exp.category, exp.description, exp.amount)
    if not updated:
        raise HTTPException(status_code=404, detail="Gasto no encontrado")
    AuditService.record(
        sm=sm,
        request=request,
        action="UPDATE",
        resource_type="expense",
        resource_id=id,
        details=f"Gasto modificado: {exp.description} por ${exp.amount:.2f}",
        before_state=old_copy,
        after_state=updated
    )
    return updated

@router.delete("/api/expenses/{id}")
def delete_expense(id: str, request: Request = None):
    sm = get_sm()
    old = next((e for e in sm.data.get("expenses", []) if e.get("id") == id), None)
    old_copy = dict(old) if old else None
    success = sm.delete_expense(id)
    if not success:
        raise HTTPException(status_code=404, detail="Gasto no encontrado")
    AuditService.record(
        sm=sm,
        request=request,
        action="DELETE",
        resource_type="expense",
        resource_id=id,
        details=f"Gasto eliminado (ID: {id})",
        before_state=old_copy
    )
    return {"status": "success"}

@router.get("/api/expenses/export/csv")
def export_expenses_csv():
    sm = get_sm()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["ID", "Fecha", "Categoría", "Descripción", "Monto"])
    for e in sm.data["expenses"]:
        writer.writerow([e["id"], e["date"], e["category"], e["description"], f"{e['amount']:.2f}"])

    csv_data = output.getvalue()
    output.close()
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=reporte_gastos.csv"}
    )

@router.get("/api/other-incomes")
def get_other_incomes():
    sm = get_sm()
    return sm.data.get("other_incomes", [])

@router.post("/api/other-incomes")
def create_other_income(inc: OtherIncomeCreate):
    sm = get_sm()
    return sm.add_other_income(inc.date, inc.concept, inc.amount, inc.reference)

@router.put("/api/other-incomes/{id}")
def update_other_income(id: int, inc: OtherIncomeUpdate):
    sm = get_sm()
    updated = sm.update_other_income(id, inc.date, inc.concept, inc.amount, inc.reference)
    if not updated:
        raise HTTPException(status_code=404, detail="Ingreso no encontrado")
    return updated

@router.delete("/api/other-incomes/{id}")
def delete_other_income(id: int):
    sm = get_sm()
    success = sm.delete_other_income(id)
    if not success:
        raise HTTPException(status_code=404, detail="Ingreso no encontrado")
    return {"status": "success"}
