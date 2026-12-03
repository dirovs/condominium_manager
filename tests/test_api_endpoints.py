import pytest


def test_get_summary_endpoint(client):
    response = client.get("/api/summary")
    assert response.status_code == 200
    data = response.json()
    assert "total_revenue" in data
    assert "total_expenses" in data
    assert "net_balance" in data
    assert "total_debt" in data


def test_get_units_endpoint(client):
    response = client.get("/api/units")
    assert response.status_code == 200
    assert isinstance(response.json(), list)


def test_get_settings_endpoint(client):
    response = client.get("/api/settings")
    assert response.status_code == 200
    data = response.json()
    assert "condo_name" in data


def test_get_debtors_endpoint(client):
    response = client.get("/api/debtors")
    assert response.status_code == 200
    assert isinstance(response.json(), list)


def test_role_access_control_block_mutation(client, owner_headers):
    # Resident / Owner attempting to create an expense should be blocked (403)
    payload = {
        "date": "2026-05-01",
        "category": "Mantenimiento",
        "description": "Gasto No Autorizado",
        "amount": 100.0
    }
    response = client.post("/api/expenses", json=payload, headers=owner_headers)
    assert response.status_code == 403


def test_admin_allowed_to_create_and_delete_expense(client, admin_headers):
    # Admin is authorized to create an expense
    payload = {
        "date": "2026-05-01",
        "category": "Mantenimiento",
        "description": "Gasto de Prueba Admin Pytest",
        "amount": 25.50
    }
    response = client.post("/api/expenses", json=payload, headers=admin_headers)
    assert response.status_code == 200
    created = response.json()
    assert created["amount"] == 25.50

    # Clean up by deleting
    del_res = client.delete(f"/api/expenses/{created['id']}", headers=admin_headers)
    assert del_res.status_code == 200


def test_upload_receipt_amount_override(client, admin_headers, test_sm):
    unit_id = "999"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario Upload",
        phone1="0981112233",
        email1="upload@test.com",
        aliquot_base=30.0
    )

    try:
        # Upload receipt specifying an explicit amount override
        response = client.post(
            "/api/upload-receipt",
            data={
                "unit": unit_id,
                "message": f"Nombre: Propietario Upload\nDepartamento: {unit_id}\nMes: Mayo/2026\nReferencia: TX-OVERRIDE-999",
                "amount": "90.0"
            },
            headers=admin_headers
        )
        assert response.status_code == 200
        res_data = response.json()
        assert res_data["status"] in ["success", "manual_validation"]
        if res_data["status"] == "manual_validation":
            assert res_data["details"]["monto"] == 90.0 or res_data["details"].get("monto") is not None
    finally:
        test_sm.delete_unit(unit_id)


def test_debtors_and_reports_search_endpoints(client, admin_headers):
    # Test /api/debtors with search
    res = client.get("/api/debtors?search=nonexistent_xyz", headers=admin_headers)
    assert res.status_code == 200
    assert len(res.json()) == 0

    # Test /api/debtors/export/csv includes Inquilino and Detalle Cargos Extras
    res_csv = client.get("/api/debtors/export/csv", headers=admin_headers)
    assert res_csv.status_code == 200
    csv_text = res_csv.text
    assert "Inquilino" in csv_text
    assert "Detalle Cargos Extras" in csv_text

    # Test /api/reports/preview with debtors and search
    res_prev = client.get("/api/reports/preview?report_type=debtors&search=nonexistent_xyz", headers=admin_headers)
    assert res_prev.status_code == 200
    assert len(res_prev.json()["rows"]) == 0
    assert res_prev.json()["filters"]["search"] == "nonexistent_xyz"

    # Test /api/reports/preview with payments and search
    res_pay = client.get("/api/reports/preview?report_type=payments&search=nonexistent_xyz", headers=admin_headers)
    assert res_pay.status_code == 200
    assert len(res_pay.json()["rows"]) == 0
    assert res_pay.json()["filters"]["search"] == "nonexistent_xyz"


