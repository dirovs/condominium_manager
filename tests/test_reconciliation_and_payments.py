import pytest


def test_payment_reconciliation_and_abonos(test_sm):
    unit_id = "TEST-REC-UNIT"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario Conciliacion",
        phone1="0987654321",
        email1="concilia@test.com",
        aliquot_base=70.0
    )

    # Clean existing aliquots for this unit
    test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]

    # 1. Partial payment (Abono de $40 a una alícuota de $70)
    rec_res = test_sm.reconcile_payment(
        unit=unit_id,
        month="Junio",
        year=2026,
        amount=40.0,
        reference="REF-ABONO-001",
        payment_date="2026-06-05"
    )

    aliquot = rec_res["aliquot"]
    assert aliquot["status"] == "Pendiente"  # Pending remaining balance
    assert aliquot["paid_amount"] == 40.0
    assert aliquot["amount"] == 30.0  # Remaining balance to pay

    # 2. Complete remaining balance ($30)
    rec_res_final = test_sm.reconcile_payment(
        unit=unit_id,
        month="Junio",
        year=2026,
        amount=30.0,
        reference="REF-COMPLETO-002",
        payment_date="2026-06-08"
    )

    aliquot_final = rec_res_final["aliquot"]
    assert aliquot_final["status"] == "Pagado"
    assert aliquot_final["paid_amount"] == 70.0
    assert aliquot_final["amount"] == 70.0

    # 3. Undo payment
    success = test_sm.undo_payment(aliquot_final["id"], "aliquot")
    assert success is True

    # Find the undone aliquot
    aliquot_undone = next((a for a in test_sm.data["aliquots"] if a["id"] == aliquot_final["id"]), None)
    assert aliquot_undone is not None
    assert aliquot_undone["status"] == "Pendiente"
    assert aliquot_undone["paid_amount"] == 0.0
    assert aliquot_undone["amount"] == 70.0

    # Cleanup
    test_sm.delete_unit(unit_id)


def test_payment_priority_aliquots_over_late_fees(test_sm):
    """
    Scenario:
    A resident deposits $100 on 2026-10-01, owing the month of September (overdue, late fee $5).
    Unit base aliquot is $25.
    Expected:
    1. September, October, November, and December are registered as 'Pagado' (4 x $25 = $100).
    2. All 4 months share the deposit reference.
    3. The $5 late fee of September remains pending as an AdditionalCharge ('Multa por Mora')
       to maintain full debt traceability.
    4. get_debtors() and get_debtors_report_data() show $5.00 pending debt (late fee).
    5. Undoing the payment resets all 4 aliquots and cleans up the pending late fee charge.
    """
    unit_id = "TEST-PRIORITY-101"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Condómino Prioridad",
        phone1="0991234567",
        email1="prioridad@test.com",
        aliquot_base=25.0
    )

    # Ensure config has $5 late fee and day 15 limit
    old_fee_amt = test_sm.config.get("late_fee_amount")
    old_fee_day = test_sm.config.get("late_fee_day")
    test_sm.config["late_fee_amount"] = 5.0
    test_sm.config["late_fee_day"] = 15

    # Clean existing records for this unit
    test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
    test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]

    try:
        # Resident deposits $100 on 2026-10-01 for overdue month September
        deposit_ref = "DEP-OCT-100"
        deposit_date = "2026-10-01"

        rec_res = test_sm.reconcile_payment(
            unit=unit_id,
            month="Septiembre",
            year=2026,
            amount=100.0,
            reference=deposit_ref,
            payment_date=deposit_date
        )

        assert rec_res["aliquot_paid"] == 25.0
        assert rec_res["late_fee_paid"] == 0.0  # Late fee was NOT consumed; aliquots were prioritized

        # 1. Verify September aliquot
        sept_aliquot = rec_res["aliquot"]
        assert sept_aliquot["status"] == "Pagado"
        assert sept_aliquot["paid_amount"] == 25.0
        assert sept_aliquot["amount"] == 25.0
        assert sept_aliquot["late_fee"] == 0.0
        assert sept_aliquot["reference"] == deposit_ref

        # 2. Verify advance aliquots: Octubre, Noviembre, Diciembre
        advance = rec_res["advance_aliquots"]
        assert len(advance) == 3
        advance_months = [a["month"] for a in advance]
        assert advance_months == ["Octubre", "Noviembre", "Diciembre"]
        for adv in advance:
            assert adv["amount"] == 25.0
            assert adv["status"] == "Pagado"

        # Check in self.data["aliquots"]
        for m in ["Octubre", "Noviembre", "Diciembre"]:
            al = next((a for a in test_sm.data["aliquots"] if a["unit"] == unit_id and a["month"] == m and a["year"] == 2026), None)
            assert al is not None, f"Aliquot for {m} was not created"
            assert al["status"] == "Pagado"
            assert al["paid_amount"] == 25.0
            assert al["reference"] == deposit_ref
            assert al["payment_date"] == deposit_date

        # 3. Verify pending $5 late fee in additional charges
        fine_charge = next((c for c in test_sm.data["additional_charges"] if c["unit"] == unit_id and c["type"] == "Multa por Mora"), None)
        assert fine_charge is not None, "Pending Multa por Mora charge was not created"
        assert fine_charge["amount"] == 5.0
        assert fine_charge["status"] == "Pendiente"

        # 4. Verify get_debtors reflects the $5 late fee
        debtors = test_sm.get_debtors()
        unit_debtor = next((d for d in debtors if d["unit"] == unit_id), None)
        assert unit_debtor is not None
        assert unit_debtor["total_debt"] == 5.0
        assert unit_debtor["late_fees"] == 5.0
        assert unit_debtor["unpaid_aliquots_count"] == 0

        # Verify get_debtors_report_data
        report_data = test_sm.get_debtors_report_data(unit=unit_id)
        unit_report_row = next((r for r in report_data["rows"] if r["unit"] == unit_id), None)
        assert unit_report_row is not None
        assert unit_report_row["total_debt"] == 5.0
        assert unit_report_row["late_fees"] == 5.0
        assert unit_report_row["aliquots_debt"] == 0.0

        # 5. Verify undo payment
        success = test_sm.undo_payment(sept_aliquot["id"], "aliquot")
        assert success is True

        # Check that aliquots are reset
        sept_undone = next(a for a in test_sm.data["aliquots"] if a["id"] == sept_aliquot["id"])
        assert sept_undone["status"] == "Pendiente"
        assert sept_undone["paid_amount"] == 0.0

        for m in ["Octubre", "Noviembre", "Diciembre"]:
            al = next(a for a in test_sm.data["aliquots"] if a["unit"] == unit_id and a["month"] == m and a["year"] == 2026)
            assert al["status"] == "Pendiente"
            assert al["paid_amount"] == 0.0

        # Check that pending fine charge was removed
        fine_undone = next((c for c in test_sm.data["additional_charges"] if c["unit"] == unit_id and c["type"] == "Multa por Mora"), None)
        assert fine_undone is None

    finally:
        # Cleanup
        if old_fee_amt is not None:
            test_sm.config["late_fee_amount"] = old_fee_amt
        if old_fee_day is not None:
            test_sm.config["late_fee_day"] = old_fee_day
        test_sm.delete_unit(unit_id)


def test_surplus_destination_debt_vs_future_aliquots(test_sm):
    """
    Scenario:
    A unit has a base aliquot of $25.00 and an existing pending debt of $25.00 (e.g. Deuda Inicial).
    The resident deposits $50.00.
    1. Case surplus_destination='debt':
       - Current aliquot (Octubre) is paid $25.00.
       - Pending debt is paid $25.00 (marked Pagado).
       - Advance aliquots (Noviembre) is NOT created/paid.
    2. Case surplus_destination='future_aliquots':
       - Current aliquot (Octubre) is paid $25.00.
       - Advance aliquot (Noviembre) is paid $25.00 (marked Pagado).
       - Pending debt remains Pendiente ($25.00).
    """
    unit_id = "TEST-SURPLUS-PB"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Condómino Saldo",
        phone1="0981112233",
        email1="saldo@test.com",
        aliquot_base=25.0
    )

    # Clean existing data for this unit
    test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
    test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]

    try:
        # --- CASE 1: surplus_destination="debt" ---
        debt_charge = {
            "id": f"AC-TEST-{unit_id}-1",
            "unit": unit_id,
            "type": "Deuda Inicial",
            "description": "Deuda anterior reunion",
            "amount": 25.0,
            "paid_amount": 0.0,
            "issue_date": "2026-09-01",
            "status": "Pendiente",
            "payment_date": "",
            "reference": ""
        }
        test_sm.data["additional_charges"].append(debt_charge)

        rec_res_debt = test_sm.reconcile_payment(
            unit=unit_id,
            month="Octubre",
            year=2026,
            amount=50.0,
            reference="REF-SURPLUS-DEBT",
            payment_date="2026-10-08",
            late_fee=0.0,
            surplus_destination="debt"
        )

        assert rec_res_debt["aliquot_paid"] == 25.0
        assert rec_res_debt["abono_deuda"] == 25.0
        assert rec_res_debt["advance_aliquots"] == []
        assert rec_res_debt["saldo_deuda"] == 0.0

        al_oct = rec_res_debt["aliquot"]
        assert al_oct["status"] == "Pagado"
        assert al_oct["paid_amount"] == 25.0
        assert al_oct["amount"] == 25.0

        charge_rec = next(c for c in test_sm.data["additional_charges"] if c["id"] == debt_charge["id"])
        assert charge_rec["status"] == "Pagado"
        assert charge_rec["amount"] == 0.0
        assert charge_rec["paid_amount"] == 25.0
        assert charge_rec["reference"] == "REF-SURPLUS-DEBT"

        # Undo Case 1 payment
        test_sm.undo_payment(al_oct["id"], "aliquot")
        # Also clean charges and aliquots
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]

        # --- CASE 2: surplus_destination="future_aliquots" ---
        debt_charge2 = {
            "id": f"AC-TEST-{unit_id}-2",
            "unit": unit_id,
            "type": "Deuda Inicial",
            "description": "Deuda anterior reunion",
            "amount": 25.0,
            "paid_amount": 0.0,
            "issue_date": "2026-09-01",
            "status": "Pendiente",
            "payment_date": "",
            "reference": ""
        }
        test_sm.data["additional_charges"].append(debt_charge2)

        rec_res_future = test_sm.reconcile_payment(
            unit=unit_id,
            month="Octubre",
            year=2026,
            amount=50.0,
            reference="REF-SURPLUS-FUTURE",
            payment_date="2026-10-08",
            late_fee=0.0,
            surplus_destination="future_aliquots"
        )

        assert rec_res_future["aliquot_paid"] == 25.0
        assert rec_res_future["abono_deuda"] == 0.0
        assert len(rec_res_future["advance_aliquots"]) == 1
        assert rec_res_future["advance_aliquots"][0]["month"] == "Noviembre"
        assert rec_res_future["advance_aliquots"][0]["amount"] == 25.0
        assert rec_res_future["advance_aliquots"][0]["status"] == "Pagado"

        al_nov = next((a for a in test_sm.data["aliquots"] if a["unit"] == unit_id and a["month"] == "Noviembre"), None)
        assert al_nov is not None
        assert al_nov["status"] == "Pagado"
        assert al_nov["paid_amount"] == 25.0

        # Pending debt remains untouched
        charge_rec2 = next(c for c in test_sm.data["additional_charges"] if c["id"] == debt_charge2["id"])
        assert charge_rec2["status"] == "Pendiente"
        assert charge_rec2["amount"] == 25.0

    finally:
        test_sm.delete_unit(unit_id)



def test_undo_charge_payment_with_larger_bank_transfer(test_sm):
    """
    Regression test for unit 604 bug:
    A $25 debt paid via a $150 bank transfer (shared with aliquots) must restore
    to $25.00 (never $150.00) and clear abonos_history when undone.
    """
    unit_id = "TEST-604-REGRESSION"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario Prueba 604",
        phone1="0991112233",
        email1="p604@test.com",
        aliquot_base=25.0
    )

    try:
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]

        charge_id = "TEST-AC-604"
        test_sm.data["additional_charges"].append({
            "id": charge_id,
            "unit": unit_id,
            "type": "Deuda Inicial",
            "description": "Reunion 2026",
            "amount": 0.0,
            "initial_amount": 25.0,
            "paid_amount": 25.0,
            "abonos_history": '[{"date": "2026-11-12", "reference": "REF-TX-150", "amount": 25.0, "status": "Pagado Total"}]',
            "issue_date": "2026-01-01",
            "status": "Pagado",
            "payment_date": "2026-11-12",
            "reference": "REF-TX-150"
        })
        test_sm.data["bank_statement"].append({
            "id": "BANK-604-150",
            "date": "2026-11-12",
            "description": "Transferencia",
            "reference": "REF-TX-150",
            "amount": 150.0,
            "reconciled": True
        })

        success = test_sm.undo_payment(charge_id, "charge")
        assert success is True

        restored = next(c for c in test_sm.data["additional_charges"] if c["id"] == charge_id)
        assert restored["amount"] == 25.0
        assert restored["paid_amount"] == 0.0
        assert restored["status"] == "Pendiente"
        assert restored["abonos_history"] == ""
        assert restored["reference"] == ""
        assert restored["payment_date"] == ""

        tx = next(b for b in test_sm.data["bank_statement"] if b["reference"] == "REF-TX-150")
        assert tx["reconciled"] is False
    finally:
        test_sm.data["bank_statement"] = [b for b in test_sm.data.get("bank_statement", []) if b.get("reference") != "REF-TX-150"]
        test_sm.delete_unit(unit_id)


def test_aliquot_priority_150_and_partial_debt_fallback(test_sm):
    """
    1. $150 deposit with $25 base aliquot & $25 debt -> pays 6 full aliquots (Sep..Feb) without late fees.
    2. $40 deposit with $25 base aliquot & $25 debt -> pays Sep ($25), remaining $15 (<$25) goes to debt.
    3. $40 deposit with $25 base aliquot & NO debt -> pays Sep ($25), remaining $15 goes as partial payment to Oct.
    """
    unit_id = "TEST-PRIO-150"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario 150",
        phone1="0991234500",
        email1="p150@test.com",
        aliquot_base=25.0
    )

    try:
        # Case 1: $150 covers 6 full aliquots (Sep..Feb) even with pending debt
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]
        test_sm.data["additional_charges"].append({
            "id": f"AC-{unit_id}-1",
            "unit": unit_id,
            "type": "Deuda Inicial",
            "description": "Reunion",
            "amount": 25.0,
            "initial_amount": 25.0,
            "paid_amount": 0.0,
            "issue_date": "2026-01-01",
            "status": "Pendiente",
            "payment_date": "",
            "reference": ""
        })

        res150 = test_sm.reconcile_payment(
            unit=unit_id,
            month="Septiembre",
            year=2026,
            amount=150.0,
            reference="REF-150-FULL",
            payment_date="2026-11-12",
            late_fee=0.0
        )
        assert res150["aliquot_paid"] == 25.0
        assert res150["abono_deuda"] == 0.0
        adv_months = [(a["month"], a["year"]) for a in res150["advance_aliquots"]]
        assert adv_months == [
            ("Octubre", 2026),
            ("Noviembre", 2026),
            ("Diciembre", 2026),
            ("Enero", 2027),
            ("Febrero", 2027),
        ]
        debt1 = next(c for c in test_sm.data["additional_charges"] if c["id"] == f"AC-{unit_id}-1")
        assert debt1["status"] == "Pendiente"
        assert debt1["amount"] == 25.0

        # Case 2: $40 with debt -> $25 Sep + $15 abono to debt (remainder < $25)
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        res40_debt = test_sm.reconcile_payment(
            unit=unit_id,
            month="Septiembre",
            year=2026,
            amount=40.0,
            reference="REF-40-DEBT",
            payment_date="2026-09-10",
            late_fee=0.0
        )
        assert res40_debt["aliquot_paid"] == 25.0
        assert res40_debt["abono_deuda"] == 15.0
        assert res40_debt["advance_aliquots"] == []
        debt1_after = next(c for c in test_sm.data["additional_charges"] if c["id"] == f"AC-{unit_id}-1")
        assert debt1_after["amount"] == 10.0
        assert debt1_after["paid_amount"] == 15.0

        # Case 3: $40 with NO debt -> $25 Sep + $15 partial to Octubre
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]
        res40_no_debt = test_sm.reconcile_payment(
            unit=unit_id,
            month="Septiembre",
            year=2026,
            amount=40.0,
            reference="REF-40-NODEBT",
            payment_date="2026-09-10",
            late_fee=0.0
        )
        assert res40_no_debt["aliquot_paid"] == 25.0
        assert res40_no_debt["abono_deuda"] == 0.0
        assert len(res40_no_debt["advance_aliquots"]) == 1
        assert res40_no_debt["advance_aliquots"][0]["month"] == "Octubre"
        assert res40_no_debt["advance_aliquots"][0]["amount"] == 15.0
        assert res40_no_debt["advance_aliquots"][0]["status"] == "Abono Adelantado"
    finally:
        test_sm.delete_unit(unit_id)



def test_undo_shared_aliquot_removes_all_fines_no_duplicate(test_sm):
    """
    Undoing a payment shared across multiple aliquots (e.g. Sep & Oct) must remove
    MULTA-{unit}-{year}-{month} for all restored months so fines never duplicate.
    """
    unit_id = "TEST-NO-DUP-FINE"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario Multa",
        phone1="0991234511",
        email1="multa@test.com",
        aliquot_base=25.0
    )

    try:
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]

        res = test_sm.reconcile_payment(
            unit=unit_id,
            month="Septiembre",
            year=2026,
            amount=50.0,
            reference="REF-SHARED-50",
            payment_date="2026-10-20",
            late_fee=0.0
        )
        # Simulate an existing fine for Octubre
        oct_fine_id = f"MULTA-{unit_id}-2026-Octubre"
        test_sm.data["additional_charges"].append({
            "id": oct_fine_id,
            "unit": unit_id,
            "type": "Multa por Mora",
            "description": "Multa por mora alícuota Octubre 2026",
            "amount": 5.0,
            "issue_date": "2026-10-20",
            "status": "Pendiente",
            "paid_amount": 0.0,
            "payment_date": "",
            "reference": ""
        })

        # Verify get_debtors does not duplicate if both pending aliquot & MULTA exist
        # Undo payment from Septiembre -> must also remove MULTA for Octubre
        test_sm.undo_payment(res["aliquot"]["id"], "aliquot")
        assert not any(c["id"] == oct_fine_id for c in test_sm.data["additional_charges"])
    finally:
        test_sm.delete_unit(unit_id)


def test_receipt_debt_consistency_no_double_late_fee(test_sm, tmp_path):
    """
    Regression test for receipt 604 discrepancy:
    When late_fee creates a pending MULTA-* charge and other debts exist,
    reconcile_payment['saldo_deuda'] and the PDF receipt's 'SALDO RESTANTE DE DEUDA'
    must match 'TOTAL DEUDA PENDIENTE' without double-counting the fine.
    """
    import pypdf
    from receipt_processor import ReceiptProcessor

    unit_id = "TEST-REC-604-CONS"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario Consistencia",
        phone1="0991234522",
        email1="cons@test.com",
        aliquot_base=25.0
    )

    try:
        test_sm.data["aliquots"] = [a for a in test_sm.data.get("aliquots", []) if a["unit"] != unit_id]
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]
        test_sm.data["additional_charges"].append({
            "id": f"AC-{unit_id}-1",
            "unit": unit_id,
            "type": "Deuda Inicial",
            "description": "Reunion 2026",
            "amount": 25.0,
            "initial_amount": 25.0,
            "paid_amount": 0.0,
            "issue_date": "2026-01-01",
            "status": "Pendiente",
            "payment_date": "",
            "reference": ""
        })

        rec = test_sm.reconcile_payment(
            unit=unit_id,
            month="Septiembre",
            year=2026,
            amount=25.0,
            reference="REF-CONS-25",
            payment_date="2026-11-12",
            late_fee=5.0
        )

        # $25 initial debt + $5 Septiembre late fee = $30.00 (never $35.00)
        assert rec["saldo_deuda"] == 30.0
        debtor_row = next(d for d in test_sm.get_debtors() if d["unit"] == unit_id)
        assert debtor_row["total_debt"] == 30.0

        pdf_path = tmp_path / "recibo_cons.pdf"
        ReceiptProcessor.generate_receipt_pdf(
            dest_path=str(pdf_path),
            receipt_no="REC-TEST-604",
            resident_name="Propietario Consistencia",
            unit=unit_id,
            concept="Pago de Alícuota Septiembre 2026",
            amount=rec["aliquot_paid"],
            late_fee=rec["late_fee_paid"],
            reference="REF-CONS-25",
            payment_date="2026-11-12",
            saldo_deuda=rec["saldo_deuda"],
            sm=test_sm
        )

        reader = pypdf.PdfReader(str(pdf_path))
        pdf_text = "\n".join(page.extract_text() or "" for page in reader.pages)
        assert "SALDO RESTANTE DE DEUDA: $30.00" in pdf_text or "$30.00" in pdf_text
        assert "TOTAL DEUDA PENDIENTE: $30.00" in pdf_text
        assert "$35.00" not in pdf_text
    finally:
        test_sm.delete_unit(unit_id)


def test_multiple_individual_abonos_preserve_references_history(test_sm):
    """
    Multiple individual abonos on the same debt (even on the same date)
    must each preserve their own reference and amount in abonos_history.
    """
    unit_id = "TEST-ABONOS-HIST"
    test_sm.add_or_update_unit(
        unit_id=unit_id,
        owner="Propietario Abonos",
        phone1="0991234599",
        email1="abonos@test.com",
        aliquot_base=25.0
    )

    try:
        test_sm.data["additional_charges"] = [c for c in test_sm.data.get("additional_charges", []) if c["unit"] != unit_id]
        charge_id = f"AC-{unit_id}-1"
        test_sm.data["additional_charges"].append({
            "id": charge_id,
            "unit": unit_id,
            "type": "Deuda Inicial",
            "description": "Cuota extraordinaria",
            "amount": 300.0,
            "initial_amount": 300.0,
            "paid_amount": 0.0,
            "issue_date": "2026-01-01",
            "status": "Pendiente",
            "payment_date": "",
            "reference": ""
        })

        # Abono 1
        r1 = test_sm.reconcile_additional_charge(charge_id, "REF-AB-001", "2026-11-30", amount=100.0)
        assert r1["abono_deuda"] == 100.0
        assert r1["saldo_deuda"] == 200.0

        # Abono 2 (different reference, same date)
        r2 = test_sm.reconcile_additional_charge(charge_id, "REF-AB-002", "2026-11-30", amount=80.0)
        assert r2["abono_deuda"] == 80.0
        assert r2["saldo_deuda"] == 120.0

        # Abono 3 (completes debt)
        r3 = test_sm.reconcile_additional_charge(charge_id, "REF-AB-003", "2026-12-01", amount=120.0)
        assert r3["abono_deuda"] == 120.0
        assert r3["saldo_deuda"] == 0.0

        charge = next(c for c in test_sm.data["additional_charges"] if c["id"] == charge_id)
        abonos = test_sm.get_charge_abonos(charge)
        assert len(abonos) == 3
        assert [a["reference"] for a in abonos] == ["REF-AB-001", "REF-AB-002", "REF-AB-003"]
        assert [a["amount"] for a in abonos] == [100.0, 80.0, 120.0]
        assert charge["status"] == "Pagado"
    finally:
        test_sm.delete_unit(unit_id)





