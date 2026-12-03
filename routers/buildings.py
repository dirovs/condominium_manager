from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, HTTPException, Depends

from schemas import BuildingCreate, BuildingUpdate, BuildingBulkUnitsCreate
from security import require_admin, get_current_user

router = APIRouter(prefix="/api/buildings", tags=["Buildings & Towers"])

def get_sm():
    from app import sm
    return sm

@router.get("")
def get_buildings(current_user: Optional[dict] = Depends(get_current_user)):
    sm = get_sm()
    buildings = sm.data.get("buildings", [])
    
    # Enrich with summary stats per building
    result = []
    for b in buildings:
        b_id = str(b.get("id"))
        units_in_building = [u for u in sm.data.get("units", []) if str(u.get("building_id") or "TORRE-6") == b_id]
        units_count = len(units_in_building)
        
        # Calculate debt for units in this building
        unit_ids = set(str(u["id"]) for u in units_in_building)
        debtors = sm.get_debtors()
        building_debt = sum(d.get("total_debt", 0.0) for d in debtors if str(d.get("unit")) in unit_ids)
        
        b_dict = dict(b)
        b_dict["units_count"] = units_count
        b_dict["total_debt"] = round(building_debt, 2)
        result.append(b_dict)
        
    return result

@router.get("/{building_id}")
def get_building(building_id: str, current_user: Optional[dict] = Depends(get_current_user)):
    sm = get_sm()
    buildings = sm.data.get("buildings", [])
    for b in buildings:
        if str(b.get("id")) == building_id:
            units = [u for u in sm.data.get("units", []) if str(u.get("building_id") or "TORRE-6") == building_id]
            b_dict = dict(b)
            b_dict["units_count"] = len(units)
            return b_dict
    raise HTTPException(status_code=404, detail="Edificio o torre no encontrado.")

@router.post("")
def create_building(b_in: BuildingCreate, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    buildings = sm.data.setdefault("buildings", [])
    
    b_id = b_in.id.strip().upper()
    if not b_id:
        raise HTTPException(status_code=400, detail="El ID del edificio no puede estar vacío.")
    if not b_in.name.strip():
        raise HTTPException(status_code=400, detail="El nombre del edificio es obligatorio.")
        
    for b in buildings:
        if str(b.get("id")).upper() == b_id:
            raise HTTPException(status_code=400, detail=f"Ya existe un edificio con el identificador '{b_id}'.")
            
    new_building = {
        "id": b_id,
        "name": b_in.name.strip(),
        "address": (b_in.address or "").strip(),
        "floors_count": b_in.floors_count or 5,
        "default_aliquot_base": float(b_in.default_aliquot_base or 25.0),
        "bank_account": (b_in.bank_account or "").strip(),
        "notes": (b_in.notes or "").strip(),
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }
    
    buildings.append(new_building)
    sm.save_local_db()
    return {"status": "success", "building": new_building}

@router.put("/{building_id}")
def update_building(building_id: str, b_in: BuildingUpdate, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    buildings = sm.data.setdefault("buildings", [])
    
    found = None
    for b in buildings:
        if str(b.get("id")) == building_id:
            found = b
            break
            
    if not found:
        raise HTTPException(status_code=404, detail="Edificio no encontrado.")
        
    if b_in.name is not None:
        found["name"] = b_in.name.strip()
    if b_in.address is not None:
        found["address"] = b_in.address.strip()
    if b_in.floors_count is not None:
        found["floors_count"] = b_in.floors_count
    if b_in.default_aliquot_base is not None:
        found["default_aliquot_base"] = float(b_in.default_aliquot_base)
    if b_in.bank_account is not None:
        found["bank_account"] = b_in.bank_account.strip()
    if b_in.notes is not None:
        found["notes"] = b_in.notes.strip()
        
    sm.save_local_db()
    return {"status": "success", "building": found}

@router.delete("/{building_id}")
def delete_building(building_id: str, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    buildings = sm.data.setdefault("buildings", [])
    
    # Safety Check: Cannot delete if it has units
    units = [u for u in sm.data.get("units", []) if str(u.get("building_id") or "TORRE-6") == building_id]
    if units:
        raise HTTPException(
            status_code=400,
            detail=f"No se puede eliminar el edificio '{building_id}' porque contiene {len(units)} departamentos asociados. Reubique o elimine los departamentos primero."
        )
        
    # Safety Check: Cannot delete the only or default building if it's TORRE-6
    if building_id == "TORRE-6" and len(buildings) <= 1:
        raise HTTPException(status_code=400, detail="No se puede eliminar el edificio principal del condominio.")
        
    found_idx = None
    for idx, b in enumerate(buildings):
        if str(b.get("id")) == building_id:
            found_idx = idx
            break
            
    if found_idx is None:
        raise HTTPException(status_code=404, detail="Edificio no encontrado.")
        
    deleted = buildings.pop(found_idx)
    sm.save_local_db()
    return {"status": "success", "message": f"Edificio '{deleted.get('name')}' eliminado correctamente."}

@router.post("/{building_id}/bulk-units")
def bulk_create_units(building_id: str, req: BuildingBulkUnitsCreate, current_user: dict = Depends(require_admin)):
    sm = get_sm()
    buildings = sm.data.setdefault("buildings", [])
    
    building = None
    for b in buildings:
        if str(b.get("id")) == building_id:
            building = b
            break
            
    if not building:
        raise HTTPException(status_code=404, detail="Edificio no encontrado.")
        
    floors = max(1, req.floors)
    units_per_floor = max(1, req.units_per_floor)
    start_floor = req.start_floor or 1
    base_aliquot = req.aliquot_base if req.aliquot_base is not None else building.get("default_aliquot_base", 25.0)
    prefix = (req.prefix or "").strip()
    
    existing_unit_ids = set(str(u.get("id")) for u in sm.data.get("units", []))
    created_count = 0
    created_ids = []
    
    for f in range(start_floor, start_floor + floors):
        for u_idx in range(1, units_per_floor + 1):
            if prefix:
                uid = f"{prefix}{f}{u_idx:02d}"
            else:
                uid = f"{f}{u_idx:02d}"
                
            if uid in existing_unit_ids:
                continue
                
            sm.add_or_update_unit(
                unit_id=uid,
                owner=f"Propietario Depto {uid}",
                building_id=building_id,
                floor=f,
                aliquot_base=base_aliquot,
                receipt_recipient_type="general"
            )
            existing_unit_ids.add(uid)
            created_count += 1
            created_ids.append(uid)
            
    return {
        "status": "success",
        "created_count": created_count,
        "created_units": created_ids,
        "message": f"Se generaron {created_count} departamentos en el edificio '{building.get('name')}'."
    }
