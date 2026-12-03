import pytest
from datetime import datetime


def test_late_fee_calculation_rules(test_sm):
    month = "Abril"
    year = 2026
    late_day = int(test_sm.config.get("late_fee_day", 15))
    fee_amount = float(test_sm.config.get("late_fee_amount", 10.0))

    # 1. Paid on or before late_fee_day: No fine (0.0)
    assert test_sm.check_late_fee(f"2026-04-{late_day:02d}", month, year) == 0.0
    assert test_sm.check_late_fee("2026-04-01", month, year) == 0.0

    # 2. Paid after late_fee_day in same month: Fine applied
    next_day = min(late_day + 1, 28)
    assert test_sm.check_late_fee(f"2026-04-{next_day:02d}", month, year) == fee_amount
    assert test_sm.check_late_fee("2026-04-30", month, year) == fee_amount

    # 3. Paid in subsequent month: Fine applied
    assert test_sm.check_late_fee("2026-05-02", month, year) == fee_amount


def test_individual_and_bulk_aliquot_emission(test_sm):
    unit_id = "TEST-PYTEST-UNIT"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Test Owner Pytest",
        phone1="0999999999",
        email1="test@pytest.com",
        aliquot_base=75.0
    )

    # 1. Emit individual aliquot
    aliquot = test_sm.emit_aliquot_individual(unit=unit_id, month="Mayo", year=2026, amount=75.0)
    assert aliquot is not None
    assert aliquot["unit"] == unit_id
    assert aliquot["month"] == "Mayo"
    assert aliquot["year"] == 2026
    assert aliquot["amount"] == 75.0
    assert aliquot["status"] == "Pendiente"

    # 2. Incremental emission should not duplicate
    count_first = test_sm.emit_aliquots_bulk(month="Mayo", year=2026)
    count_second = test_sm.emit_aliquots_bulk(month="Mayo", year=2026)
    assert count_second == 0, "Second bulk emission should not duplicate existing records"

    # Cleanup
    test_sm.delete_unit(unit_id)


def test_aliquot_owner_and_tenant_enrichment_and_csv(test_sm, client):
    unit_with_tenant = "TEST-TENANT-UNIT-1"
    unit_without_tenant = "TEST-TENANT-UNIT-2"

    test_sm.add_or_update_unit(
        unit_id=unit_with_tenant,
        owner="Carlos Dueno",
        tenant="Lucia Inquilina",
        phone1="0911111111",
        email1="carlos@test.com",
        aliquot_base=50.0
    )
    test_sm.add_or_update_unit(
        unit_id=unit_without_tenant,
        owner="Roberto Propietario",
        tenant="",
        phone1="0922222222",
        email1="roberto@test.com",
        aliquot_base=60.0
    )

    try:
        # Emit aliquots
        a1 = test_sm.emit_aliquot_individual(unit=unit_with_tenant, month="Junio", year=2026, amount=50.0)
        a2 = test_sm.emit_aliquot_individual(unit=unit_without_tenant, month="Junio", year=2026, amount=60.0)

        # 1. Verify get_aliquots_with_details() returns both owner and tenant
        details = test_sm.get_aliquots_with_details()
        item1 = next((x for x in details if x.get("id") == a1["id"]), None)
        item2 = next((x for x in details if x.get("id") == a2["id"]), None)

        assert item1 is not None
        assert item1["owner"] == "Carlos Dueno"
        assert item1["tenant"] == "Lucia Inquilina"

        assert item2 is not None
        assert item2["owner"] == "Roberto Propietario"
        assert item2["tenant"] == ""

        # 2. Verify /api/aliquots API response
        api_res = client.get("/api/aliquots")
        assert api_res.status_code == 200
        api_data = api_res.json()
        api_item1 = next((x for x in api_data if x.get("id") == a1["id"]), None)
        assert api_item1 is not None
        assert api_item1["owner"] == "Carlos Dueno"
        assert api_item1["tenant"] == "Lucia Inquilina"

        # 3. Verify /api/aliquots/export/csv contains Propietario and Inquilino columns
        csv_res = client.get("/api/aliquots/export/csv")
        assert csv_res.status_code == 200
        csv_text = csv_res.text
        lines = csv_text.strip().splitlines()
        header = lines[0]
        assert "Propietario" in header
        assert "Inquilino" in header
        assert "Carlos Dueno" in csv_text
        assert "Lucia Inquilina" in csv_text
        assert "Roberto Propietario" in csv_text

    finally:
        test_sm.delete_unit(unit_with_tenant)
        test_sm.delete_unit(unit_without_tenant)


def test_update_aliquot_payment_date_removes_late_fee_and_fine(client, test_sm):
    """
    Regression test for unit 606 bug:
    When updating an aliquot's payment_date to an on-time date (e.g. Nov 14 when limit is 15),
    both aliquot['late_fee'] and any pending MULTA-{unit}-{year}-{month} charge must be removed.
    """
    unit_id = "TEST-606-FINE"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario 606 Test",
        phone1="0991112244",
        email1="p606@test.com",
        aliquot_base=25.0
    )

    try:
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]

        # 1. Reconcile late (Nov 18 > day 15), generating a $5 pending fine
        rec = test_sm.reconcile_payment(
            unit=unit_id,
            month="Noviembre",
            year=2026,
            amount=25.0,
            reference="REF-LATE-606",
            payment_date="2026-11-18"
        )
        aliquot_id = rec["aliquot"]["id"]
        fine_id = f"MULTA-{unit_id}-2026-Noviembre"
        assert any(c["id"] == fine_id for c in test_sm.data["additional_charges"])

        # 2. Update payment_date to 2026-11-14 via PUT /api/aliquots/{id}
        res = client.put(f"/api/aliquots/{aliquot_id}", json={
            "amount": 25.0,
            "payment_date": "2026-11-14",
            "reference": "REF-LATE-606",
            "late_fee": 5.0  # Even if UI sends old late_fee value when only date changed
        })
        assert res.status_code == 200
        updated_al = res.json()["aliquot"]
        assert updated_al["payment_date"] == "2026-11-14"
        assert updated_al["late_fee"] == 0.0

        # 3. Verify pending fine was removed from memory and SQLite
        assert not any(c["id"] == fine_id for c in test_sm.data["additional_charges"])
    finally:
        test_sm.delete_unit(unit_id)


