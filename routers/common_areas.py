import time
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, HTTPException, Depends, Request

from schemas import (
    CommonAreaCreate,
    CommonAreaUpdate,
    CommonAreaReservationCreate,
    CommonAreaReservationStatusUpdate
)
from security import require_admin, get_current_user
from services.audit_service import AuditService

router = APIRouter(prefix="/api/common-areas", tags=["Common Areas & Reservations"])

def get_sm():
    from app import sm
    return sm

# ==============================================================================
# Common Areas Catalog CRUD
# ==============================================================================

@router.get("")
def get_common_areas(
    building_id: Optional[str] = None,
    current_user: Optional[dict] = Depends(get_current_user)
):
    sm = get_sm()
    areas = sm.data.get("common_areas", [])
    
    if building_id:
        areas = [a for a in areas if a.get("building_id") is None or str(a.get("building_id")) == building_id]
        
    return areas

@router.get("/{area_id}")
def get_common_area(area_id: str, current_user: Optional[dict] = Depends(get_current_user)):
    sm = get_sm()
    areas = sm.data.get("common_areas", [])
    for a in areas:
        if str(a.get("id")) == area_id:
            return a
    raise HTTPException(status_code=404, detail="Área comunal no encontrada.")

@router.post("")
def create_common_area(area_in: CommonAreaCreate, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    areas = sm.data.setdefault("common_areas", [])
    
    a_id = area_in.id.strip().upper()
    if not a_id:
        raise HTTPException(status_code=400, detail="El ID del área comunal no puede estar vacío.")
    if not area_in.name.strip():
        raise HTTPException(status_code=400, detail="El nombre del área comunal es obligatorio.")
        
    for a in areas:
        if str(a.get("id")).upper() == a_id:
            raise HTTPException(status_code=400, detail=f"Ya existe un área con el identificador '{a_id}'.")
            
    new_area = {
        "id": a_id,
        "building_id": area_in.building_id.strip() if area_in.building_id else None,
        "name": area_in.name.strip(),
        "description": (area_in.description or "").strip(),
        "capacity": int(area_in.capacity or 30),
        "rental_fee": float(area_in.rental_fee or 0.0),
        "deposit_amount": float(area_in.deposit_amount or 0.0),
        "opening_time": area_in.opening_time or "08:00",
        "closing_time": area_in.closing_time or "22:00",
        "is_active": bool(area_in.is_active if area_in.is_active is not None else True),
        "requires_approval": bool(area_in.requires_approval if area_in.requires_approval is not None else True),
        "allow_debtors": bool(area_in.allow_debtors if area_in.allow_debtors is not None else False),
        "rules_text": (area_in.rules_text or "").strip(),
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }
    
    areas.append(new_area)
    sm.save_local_db()
    return {"status": "success", "common_area": new_area}

@router.put("/{area_id}")
def update_common_area(area_id: str, area_in: CommonAreaUpdate, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    areas = sm.data.setdefault("common_areas", [])
    
    found = None
    for a in areas:
        if str(a.get("id")) == area_id:
            found = a
            break
            
    if not found:
        raise HTTPException(status_code=404, detail="Área comunal no encontrada.")
        
    if area_in.name is not None:
        found["name"] = area_in.name.strip()
    if area_in.building_id is not None:
        found["building_id"] = area_in.building_id.strip() if area_in.building_id else None
    if area_in.description is not None:
        found["description"] = area_in.description.strip()
    if area_in.capacity is not None:
        found["capacity"] = int(area_in.capacity)
    if area_in.rental_fee is not None:
        found["rental_fee"] = float(area_in.rental_fee)
    if area_in.deposit_amount is not None:
        found["deposit_amount"] = float(area_in.deposit_amount)
    if area_in.opening_time is not None:
        found["opening_time"] = area_in.opening_time
    if area_in.closing_time is not None:
        found["closing_time"] = area_in.closing_time
    if area_in.is_active is not None:
        found["is_active"] = bool(area_in.is_active)
    if area_in.requires_approval is not None:
        found["requires_approval"] = bool(area_in.requires_approval)
    if area_in.allow_debtors is not None:
        found["allow_debtors"] = bool(area_in.allow_debtors)
    if area_in.rules_text is not None:
        found["rules_text"] = area_in.rules_text.strip()
        
    sm.save_local_db()
    return {"status": "success", "common_area": found}

@router.delete("/{area_id}")
def delete_common_area(area_id: str, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    areas = sm.data.setdefault("common_areas", [])
    
    # Check for active future reservations
    today_str = datetime.now().strftime("%Y-%m-%d")
    reservations = sm.data.get("common_area_reservations", [])
    active_res = [
        r for r in reservations
        if str(r.get("common_area_id")) == area_id
        and r.get("date", "") >= today_str
        and r.get("status") in ["Pendiente", "Aprobada"]
    ]
    if active_res:
        raise HTTPException(
            status_code=400,
            detail=f"No se puede eliminar el área comunal porque tiene {len(active_res)} reservas activas o futuras pendientes. Cancele las reservas primero."
        )
        
    found_idx = None
    for idx, a in enumerate(areas):
        if str(a.get("id")) == area_id:
            found_idx = idx
            break
            
    if found_idx is None:
        raise HTTPException(status_code=404, detail="Área comunal no encontrada.")
        
    deleted = areas.pop(found_idx)
    sm.save_local_db()
    return {"status": "success", "message": f"Área '{deleted.get('name')}' eliminada correctamente."}

# ==============================================================================
# Reservations Engine
# ==============================================================================

@router.get("/reservations/list")
def list_reservations(
    common_area_id: Optional[str] = None,
    date: Optional[str] = None,
    month: Optional[str] = None,
    year: Optional[int] = None,
    unit_id: Optional[str] = None,
    status: Optional[str] = None,
    current_user: Optional[dict] = Depends(get_current_user)
):
    sm = get_sm()
    reservations = sm.data.get("common_area_reservations", [])
    areas_map = {str(a["id"]): a for a in sm.data.get("common_areas", [])}
    units_map = {str(u["id"]): u for u in sm.data.get("units", [])}
    
    # Filter by user role if resident
    user_role = ""
    my_unit = ""
    if current_user and isinstance(current_user, dict):
        user_role = str(current_user.get("role", "")).lower()
        my_unit = str(current_user.get("unit_id") or current_user.get("unit") or "")
        
    filtered = []
    for r in reservations:
        if common_area_id and str(r.get("common_area_id")) != common_area_id:
            continue
        if date and str(r.get("date")) != date:
            continue
        if unit_id and str(r.get("unit_id")) != unit_id:
            continue
        if status and str(r.get("status")).lower() != status.lower():
            continue
            
        r_dict = dict(r)
        area_info = areas_map.get(str(r.get("common_area_id")), {})
        r_dict["common_area_name"] = area_info.get("name", r.get("common_area_id"))
        
        unit_info = units_map.get(str(r.get("unit_id")), {})
        r_dict["unit_owner"] = unit_info.get("owner", "")
        
        # Privacy filter for residents: if viewing another unit's reservation, hide private notes
        if user_role in ["owner", "tenant"] and str(r.get("unit_id")) != my_unit:
            r_dict["notes"] = ""
            r_dict["reserved_by"] = f"Depto {r.get('unit_id')}"
            
        filtered.append(r_dict)
        
    # Sort by date and start_time ascending
    filtered.sort(key=lambda x: (x.get("date", ""), x.get("start_time", "")))
    return filtered

@router.post("/reservations")
def create_reservation(
    req: CommonAreaReservationCreate,
    current_user: Optional[dict] = Depends(get_current_user)
):
    sm = get_sm()
    areas = sm.data.get("common_areas", [])
    
    # Check permissions & unit ownership
    req_unit = str(req.unit_id).strip()
    if current_user and isinstance(current_user, dict):
        role = str(current_user.get("role", "")).lower()
        my_unit = str(current_user.get("unit_id") or current_user.get("unit") or "")
        if role in ["owner", "tenant"] and req_unit != my_unit:
            raise HTTPException(status_code=403, detail="No puede reservar a nombre de otro departamento.")
            
    # 1. Verify area exists and is active
    area = None
    for a in areas:
        if str(a.get("id")) == req.common_area_id:
            area = a
            break
            
    if not area:
        raise HTTPException(status_code=404, detail="El área comunal especificada no existe.")
    if not area.get("is_active", True):
        raise HTTPException(status_code=400, detail="Esta área comunal se encuentra temporalmente inactiva o en mantenimiento.")
        
    # 2. Verify capacity
    guest_count = req.guest_count or 1
    if guest_count > int(area.get("capacity", 30)):
        raise HTTPException(
            status_code=400,
            detail=f"El número de personas ({guest_count}) excede el aforo máximo permitido ({area.get('capacity')})."
        )
        
    # 3. Verify schedule within operating hours
    start_time = req.start_time.strip()
    end_time = req.end_time.strip()
    opening = area.get("opening_time", "08:00")
    closing = area.get("closing_time", "22:00")
    
    if start_time >= end_time:
        raise HTTPException(status_code=400, detail="La hora de inicio debe ser anterior a la hora de finalización.")
    if start_time < opening or end_time > closing:
        raise HTTPException(
            status_code=400,
            detail=f"El horario solicitado está fuera del rango de atención de esta área ({opening} a {closing})."
        )
        
    # 4. Debtor Check: Block reservation if unit owes money and area restricts debtors
    if not area.get("allow_debtors", False):
        debtors = sm.get_debtors(unit=req_unit)
        unit_debt = sum(d.get("total_debt", 0.0) for d in debtors if str(d.get("unit")) == req_unit)
        if unit_debt > 0.01:
            raise HTTPException(
                status_code=400,
                detail=f"El departamento {req_unit} registra un saldo pendiente de ${unit_debt:.2f} en el condominio. No es posible reservar áreas comunales hasta regularizar sus pagos."
            )
            
    # 5. Overbooking / Time overlap check
    date_str = req.date.strip()
    existing_reservations = sm.data.get("common_area_reservations", [])
    for er in existing_reservations:
        if str(er.get("common_area_id")) == req.common_area_id and str(er.get("date")) == date_str:
            if er.get("status") in ["Pendiente", "Aprobada"]:
                er_start = er.get("start_time", "")
                er_end = er.get("end_time", "")
                # Time overlap check: start < er_end and end > er_start
                if (start_time < er_end) and (end_time > er_start):
                    raise HTTPException(
                        status_code=400,
                        detail=f"El horario solicitado entra en conflicto con una reserva existente ({er_start} a {er_end}) para esta área."
                    )
                    
    # 6. Pricing & Auto Additional Charge
    rental_fee = float(area.get("rental_fee", 0.0))
    deposit_amount = float(area.get("deposit_amount", 0.0))
    
    res_id = f"RES-{int(time.time())}-{req_unit}"
    charge_id = ""
    
    if rental_fee > 0:
        charge_id = f"AC-{res_id}"
        new_charge = {
            "id": charge_id,
            "unit": req_unit,
            "type": "Uso de Área Comunal",
            "description": f"Alquiler {area.get('name')} ({date_str} {start_time}-{end_time})",
            "amount": rental_fee,
            "initial_amount": rental_fee,
            "paid_amount": 0.0,
            "issue_date": date_str,
            "status": "Pendiente",
            "reference": "",
            "payment_date": "",
            "abonos_history": ""
        }
        sm.data.setdefault("additional_charges", []).append(new_charge)
        
    # Determine initial status
    initial_status = "Pendiente" if area.get("requires_approval", True) else "Aprobada"
    
    # Look up requester name
    requester_name = req.reserved_by or ""
    if not requester_name:
        units = sm.data.get("units", [])
        for u in units:
            if str(u.get("id")) == req_unit:
                requester_name = u.get("owner") or u.get("tenant") or f"Residente Depto {req_unit}"
                break
                
    new_reservation = {
        "id": res_id,
        "common_area_id": req.common_area_id,
        "unit_id": req_unit,
        "reserved_by": requester_name,
        "date": date_str,
        "start_time": start_time,
        "end_time": end_time,
        "guest_count": guest_count,
        "event_type": req.event_type or "Reunión",
        "status": initial_status,
        "fee_charged": rental_fee,
        "deposit_charged": deposit_amount,
        "charge_id": charge_id,
        "notes": (req.notes or "").strip(),
        "admin_response": "",
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }
    
    sm.data.setdefault("common_area_reservations", []).append(new_reservation)
    sm.save_local_db()
    
    return {
        "status": "success",
        "reservation": new_reservation,
        "message": "Solicitud de reserva registrada exitosamente." if initial_status == "Pendiente" else "Reserva aprobada y confirmada."
    }

@router.put("/reservations/{res_id}/status")
def update_reservation_status(
    res_id: str,
    status_in: CommonAreaReservationStatusUpdate,
    request: Request = None,
    current_user: dict = Depends(require_admin)
):
    sm = get_sm()
    reservations = sm.data.setdefault("common_area_reservations", [])
    
    target_res = None
    for r in reservations:
        if str(r.get("id")) == res_id:
            target_res = r
            break
            
    if not target_res:
        raise HTTPException(status_code=404, detail="Reserva no encontrada.")
        
    new_status = status_in.status.strip().capitalize()
    valid_statuses = ["Pendiente", "Aprobada", "Rechazada", "Cancelada", "Finalizada"]
    if new_status not in valid_statuses:
        raise HTTPException(status_code=400, detail=f"Estado inválido. Debe ser uno de: {', '.join(valid_statuses)}")
        
    old_status = target_res.get("status")
    old_copy = dict(target_res)
    target_res["status"] = new_status
    if status_in.admin_response:
        target_res["admin_response"] = status_in.admin_response.strip()
        
    # If rejected or canceled, eliminate or exonerate unpaid linked charge
    if new_status in ["Rechazada", "Cancelada"] and target_res.get("charge_id"):
        charge_id = target_res["charge_id"]
        charges = sm.data.get("additional_charges", [])
        for c in charges:
            if c.get("id") == charge_id and c.get("status") == "Pendiente":
                c["status"] = "Exonerado"
                c["reference"] = f"CANCELADO_RESERVA_{res_id}"
                
    sm.save_local_db()
    AuditService.record(
        sm=sm,
        request=request,
        action="APPROVE" if new_status == "Aprobada" else ("REJECT" if new_status == "Rechazada" else "UPDATE"),
        resource_type="common_area_reservation",
        resource_id=res_id,
        details=f"Estado de reserva cambiado de '{old_status}' a '{new_status}' (Área: {target_res.get('common_area_id')}, Depto: {target_res.get('unit_id')})",
        before_state=old_copy,
        after_state=target_res,
        user_override=current_user
    )
    return {"status": "success", "reservation": target_res}

@router.delete("/reservations/{res_id}")
def cancel_reservation(
    res_id: str,
    request: Request = None,
    current_user: Optional[dict] = Depends(get_current_user)
):
    sm = get_sm()
    reservations = sm.data.setdefault("common_area_reservations", [])
    
    found_idx = None
    target_res = None
    for idx, r in enumerate(reservations):
        if str(r.get("id")) == res_id:
            found_idx = idx
            target_res = r
            break
            
    if found_idx is None:
        raise HTTPException(status_code=404, detail="Reserva no encontrada.")
        
    # Check permissions
    if current_user and isinstance(current_user, dict):
        role = str(current_user.get("role", "")).lower()
        my_unit = str(current_user.get("unit_id") or current_user.get("unit") or "")
        if role in ["owner", "tenant"]:
            if str(target_res.get("unit_id")) != my_unit:
                raise HTTPException(status_code=403, detail="No puede cancelar reservas de otro departamento.")
            if target_res.get("status") not in ["Pendiente", "Aprobada"]:
                raise HTTPException(status_code=400, detail="Esta reserva no puede ser cancelada en su estado actual.")
                
    old_copy = dict(target_res)
    # If there was a linked charge, mark as Exonerado/Cancelled if unpaid
    if target_res.get("charge_id"):
        charge_id = target_res["charge_id"]
        charges = sm.data.get("additional_charges", [])
        for c in charges:
            if c.get("id") == charge_id and c.get("status") == "Pendiente":
                c["status"] = "Exonerado"
                c["reference"] = f"CANCELADO_RESERVA_{res_id}"
                
    target_res["status"] = "Cancelada"
    sm.save_local_db()
    AuditService.record(
        sm=sm,
        request=request,
        action="CANCEL",
        resource_type="common_area_reservation",
        resource_id=res_id,
        details=f"Reserva cancelada para Depto {target_res.get('unit_id')} en {target_res.get('common_area_id')}",
        before_state=old_copy,
        after_state=target_res,
        user_override=current_user
    )
    return {"status": "success", "message": "Reserva cancelada correctamente."}
