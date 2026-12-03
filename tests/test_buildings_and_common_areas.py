import pytest
from fastapi.testclient import TestClient
from app import app
from security import create_access_token

client = TestClient(app)

@pytest.fixture
def superadmin_headers():
    token = create_access_token({"sub": "9999999999", "role": "superadmin", "name": "Super Admin"})
    return {"Authorization": f"Bearer {token}"}

@pytest.fixture
def resident_headers():
    token = create_access_token({"sub": "1700000402", "role": "owner", "unit_id": "402", "name": "Residente 402"})
    return {"Authorization": f"Bearer {token}"}

@pytest.fixture
def resident_debtor_headers():
    token = create_access_token({"sub": "1700000101", "role": "owner", "unit_id": "101", "name": "Residente 101"})
@pytest.fixture(autouse=True)
def cleanup_test_data(superadmin_headers):
    from app import sm
    from sqlmodel import text
    with sm.engine.begin() as conn:
        conn.execute(text("DELETE FROM common_area_reservations WHERE date IN ('2026-12-20', '2026-12-25', '2026-12-28')"))
        conn.execute(text("DELETE FROM additional_charges WHERE id LIKE 'AC-RES-%'"))
        conn.execute(text("DELETE FROM common_areas WHERE id LIKE 'CANCHA-TEST%'"))
        conn.execute(text("DELETE FROM units WHERE id LIKE 'BT%'"))
        conn.execute(text("DELETE FROM buildings WHERE id IN ('TORRE-TEST', 'TORRE-BULK')"))
    sm.load_data()
    yield
    with sm.engine.begin() as conn:
        conn.execute(text("DELETE FROM common_area_reservations WHERE date IN ('2026-12-20', '2026-12-25', '2026-12-28')"))
        conn.execute(text("DELETE FROM additional_charges WHERE id LIKE 'AC-RES-%'"))
        conn.execute(text("DELETE FROM common_areas WHERE id LIKE 'CANCHA-TEST%'"))
        conn.execute(text("DELETE FROM units WHERE id LIKE 'BT%'"))
        conn.execute(text("DELETE FROM buildings WHERE id IN ('TORRE-TEST', 'TORRE-BULK')"))
    sm.load_data()

def test_get_and_create_building(superadmin_headers):
    # 1. Get buildings list
    res = client.get("/api/buildings", headers=superadmin_headers)
    assert res.status_code == 200
    buildings = res.json()
    assert len(buildings) >= 1
    default_b = next((b for b in buildings if b["id"] == "TORRE-6"), None)
    assert default_b is not None
    assert default_b["units_count"] > 0

    # 2. Create new building
    b_payload = {
        "id": "TORRE-TEST",
        "name": "Torre de Pruebas",
        "address": "Calle Falsa 123",
        "floors_count": 3,
        "default_aliquot_base": 30.0,
        "bank_account": "Cta Corriente 999",
        "notes": "Edificio secundario"
    }
    create_res = client.post("/api/buildings", json=b_payload, headers=superadmin_headers)
    assert create_res.status_code == 200
    assert create_res.json()["status"] == "success"

    # 3. Duplicate building ID check
    dup_res = client.post("/api/buildings", json=b_payload, headers=superadmin_headers)
    assert dup_res.status_code == 400

    # 4. Update building
    upd_res = client.put("/api/buildings/TORRE-TEST", json={"name": "Torre de Pruebas Modificada"}, headers=superadmin_headers)
    assert upd_res.status_code == 200
    assert upd_res.json()["building"]["name"] == "Torre de Pruebas Modificada"

    # 5. Delete empty building
    del_res = client.delete("/api/buildings/TORRE-TEST", headers=superadmin_headers)
    assert del_res.status_code == 200


def test_building_bulk_units_and_delete_protection(superadmin_headers):
    # Create building
    b_payload = {
        "id": "TORRE-BULK",
        "name": "Torre Bulk Test",
        "floors_count": 2,
        "default_aliquot_base": 28.0
    }
    client.post("/api/buildings", json=b_payload, headers=superadmin_headers)

    # Bulk create 2 floors x 2 units = 4 units (B101, B102, B201, B202)
    bulk_payload = {
        "floors": 2,
        "units_per_floor": 2,
        "start_floor": 1,
        "prefix": "BT"
    }
    bulk_res = client.post("/api/buildings/TORRE-BULK/bulk-units", json=bulk_payload, headers=superadmin_headers)
    assert bulk_res.status_code == 200
    assert bulk_res.json()["created_count"] == 4
    assert "BT101" in bulk_res.json()["created_units"]

    # Try to delete building with units -> MUST FAIL with 400
    del_fail = client.delete("/api/buildings/TORRE-BULK", headers=superadmin_headers)
    assert del_fail.status_code == 400
    assert "contiene 4 departamentos" in del_fail.json()["detail"]

    # Delete the created units
    for u in ["BT101", "BT102", "BT201", "BT202"]:
        client.delete(f"/api/units/{u}", headers=superadmin_headers)

    # Now delete building should succeed
    del_ok = client.delete("/api/buildings/TORRE-BULK", headers=superadmin_headers)
    assert del_ok.status_code == 200


def test_common_areas_crud(superadmin_headers):
    # 1. List common areas
    res = client.get("/api/common-areas", headers=superadmin_headers)
    assert res.status_code == 200
    areas = res.json()
    assert len(areas) >= 2  # Salón comunal and BBQ seeded

    # 2. Create custom area
    area_payload = {
        "id": "CANCHA-TEST",
        "name": "Cancha Sintética",
        "capacity": 14,
        "rental_fee": 15.0,
        "deposit_amount": 10.0,
        "opening_time": "08:00",
        "closing_time": "21:00",
        "requires_approval": True,
        "allow_debtors": False,
        "rules_text": "Usar calzado adecuado para césped sintético."
    }
    c_res = client.post("/api/common-areas", json=area_payload, headers=superadmin_headers)
    assert c_res.status_code == 200
    assert c_res.json()["common_area"]["id"] == "CANCHA-TEST"

    # 3. Update area
    upd_res = client.put("/api/common-areas/CANCHA-TEST", json={"rental_fee": 18.0}, headers=superadmin_headers)
    assert upd_res.status_code == 200
    assert upd_res.json()["common_area"]["rental_fee"] == 18.0

    # 4. Delete area
    del_res = client.delete("/api/common-areas/CANCHA-TEST", headers=superadmin_headers)
    assert del_res.status_code == 200


def test_reservation_debtor_block(resident_debtor_headers):
    # Resident 101 has debt -> must be blocked
    res_payload = {
        "common_area_id": "SALON-COMUNAL",
        "unit_id": "101",
        "date": "2026-12-25",
        "start_time": "14:00",
        "end_time": "18:00",
        "guest_count": 20,
        "event_type": "Navidad"
    }
    res = client.post("/api/common-areas/reservations", json=res_payload, headers=resident_debtor_headers)
    assert res.status_code == 400
    assert "registra un saldo pendiente" in res.json()["detail"]


def test_reservation_clean_unit_and_anti_overbooking(superadmin_headers, resident_headers):
    # Unit 402 is clean (0 debt)
    res_payload = {
        "common_area_id": "ZONA-BBQ",
        "unit_id": "402",
        "date": "2026-12-28",
        "start_time": "11:00",
        "end_time": "15:00",
        "guest_count": 12,
        "event_type": "Asado"
    }
    r1 = client.post("/api/common-areas/reservations", json=res_payload, headers=resident_headers)
    assert r1.status_code == 200
    r1_data = r1.json()["reservation"]
    res_id = r1_data["id"]
    assert r1_data["fee_charged"] == 10.0
    assert r1_data["charge_id"].startswith("AC-RES-")

    # Overbooking attempt with another clean unit 407: overlapping slot 13:00 to 17:00 on same date and area
    overlap_payload = {
        "common_area_id": "ZONA-BBQ",
        "unit_id": "407",
        "date": "2026-12-28",
        "start_time": "13:00",
        "end_time": "17:00",
        "guest_count": 8,
        "event_type": "Reunión"
    }
    r_overlap = client.post("/api/common-areas/reservations", json=overlap_payload, headers=superadmin_headers)
    assert r_overlap.status_code == 400
    assert "conflicto con una reserva existente" in r_overlap.json()["detail"]

    # Admin approves reservation
    appr_res = client.put(f"/api/common-areas/reservations/{res_id}/status", json={"status": "Aprobada", "admin_response": "Aprobado por administración"}, headers=superadmin_headers)
    assert appr_res.status_code == 200
    assert appr_res.json()["reservation"]["status"] == "Aprobada"

    # Resident cancels reservation
    cancel_res = client.delete(f"/api/common-areas/reservations/{res_id}", headers=resident_headers)
    assert cancel_res.status_code == 200
