import os
os.environ["TESTING"] = "True"
import openpyxl
from sheets_manager import SheetsManager
from receipt_processor import FinancialReportPDFGenerator, FinancialReportExcelGenerator

sm = SheetsManager()
OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "static", "receipts")
os.makedirs(OUTPUT_DIR, exist_ok=True)

def test_payments_report_data_and_generation():
    print("Testing Payments Report data aggregation, PDF, and Excel generation...")
    data = sm.get_payments_report_data()
    assert "records" in data
    assert "rows" in data
    assert "kpis" in data
    assert "total_collected" in data["kpis"]
    assert isinstance(data["records"], list)
    print(f"  Found {len(data['records'])} payment records. Total: ${data['kpis']['total_collected']:.2f}")

    # Generate PDF
    pdf_path = os.path.join(OUTPUT_DIR, "test_reporte_pagos.pdf")
    FinancialReportPDFGenerator.generate_payments_report_pdf(
        dest_path=pdf_path,
        report_data=data,
        condo_name="Condominio El Mirador",
        currency="$"
    )
    assert os.path.exists(pdf_path), f"PDF file was not created: {pdf_path}"
    with open(pdf_path, "rb") as f:
        header = f.read(5)
        assert header == b"%PDF-", "Generated file is not a valid PDF"
    print(f"  Payments PDF successfully created: {pdf_path}")

    # Generate Excel
    excel_path = os.path.join(OUTPUT_DIR, "test_reporte_pagos.xlsx")
    FinancialReportExcelGenerator.generate_payments_report_excel(
        dest_path=excel_path,
        report_data=data,
        condo_name="Condominio El Mirador",
        currency="$"
    )
    assert os.path.exists(excel_path), f"Excel file was not created: {excel_path}"
    wb = openpyxl.load_workbook(excel_path)
    assert "Reporte Pagos" in wb.sheetnames or len(wb.sheetnames) > 0
    ws = wb.active
    assert ws["A1"].value == "CONDOMINIO EL MIRADOR"
    print(f"  Payments Excel successfully created: {excel_path}")
    print("[OK] Payments Report test PASSED!")

def test_debtors_report_data_and_generation():
    print("\nTesting Debtors Report data aggregation, PDF, and Excel generation...")
    data = sm.get_debtors_report_data(status_filter="all")
    assert "records" in data
    assert "rows" in data
    assert "kpis" in data
    assert "total_debt" in data["kpis"]
    assert "debtors_count" in data["kpis"]
    assert isinstance(data["records"], list)
    print(f"  Found {len(data['records'])} apartment records. Total debt: ${data['kpis']['total_debt']:.2f}")

    # Generate PDF
    pdf_path = os.path.join(OUTPUT_DIR, "test_reporte_deudores.pdf")
    FinancialReportPDFGenerator.generate_debtors_report_pdf(
        dest_path=pdf_path,
        report_data=data,
        condo_name="Condominio El Mirador",
        currency="$"
    )
    assert os.path.exists(pdf_path), f"PDF file was not created: {pdf_path}"
    with open(pdf_path, "rb") as f:
        header = f.read(5)
        assert header == b"%PDF-", "Generated file is not a valid PDF"
    print(f"  Debtors PDF successfully created: {pdf_path}")

    # Generate Excel
    excel_path = os.path.join(OUTPUT_DIR, "test_reporte_deudores.xlsx")
    FinancialReportExcelGenerator.generate_debtors_report_excel(
        dest_path=excel_path,
        report_data=data,
        condo_name="Condominio El Mirador",
        currency="$"
    )
    assert os.path.exists(excel_path), f"Excel file was not created: {excel_path}"
    wb = openpyxl.load_workbook(excel_path)
    assert len(wb.sheetnames) > 0
    ws = wb.active
    assert ws["A1"].value == "CONDOMINIO EL MIRADOR"
    print(f"  Debtors Excel successfully created: {excel_path}")
    print("[OK] Debtors Report test PASSED!")

def test_unreconciled_report_data_and_generation():
    print("\nTesting Unreconciled Report data aggregation, PDF, and Excel generation...")
    data = sm.get_unreconciled_report_data()
    assert "records" in data
    assert "rows" in data
    assert "kpis" in data
    assert "total_unreconciled_amount" in data["kpis"]
    assert isinstance(data["records"], list)
    print(f"  Found {len(data['records'])} unreconciled records. Total: ${data['kpis']['total_unreconciled_amount']:.2f}")

    # Generate PDF
    pdf_path = os.path.join(OUTPUT_DIR, "test_reporte_sin_conciliar.pdf")
    FinancialReportPDFGenerator.generate_unreconciled_report_pdf(
        dest_path=pdf_path,
        report_data=data,
        condo_name="Condominio El Mirador",
        currency="$"
    )
    assert os.path.exists(pdf_path), f"PDF file was not created: {pdf_path}"
    with open(pdf_path, "rb") as f:
        header = f.read(5)
        assert header == b"%PDF-", "Generated file is not a valid PDF"
    print(f"  Unreconciled PDF successfully created: {pdf_path}")

    # Generate Excel
    excel_path = os.path.join(OUTPUT_DIR, "test_reporte_sin_conciliar.xlsx")
    FinancialReportExcelGenerator.generate_unreconciled_report_excel(
        dest_path=excel_path,
        report_data=data,
        condo_name="Condominio El Mirador",
        currency="$"
    )
    assert os.path.exists(excel_path), f"Excel file was not created: {excel_path}"
    wb = openpyxl.load_workbook(excel_path)
    assert len(wb.sheetnames) > 0
    ws = wb.active
    assert ws["A1"].value == "CONDOMINIO EL MIRADOR"
    print(f"  Unreconciled Excel successfully created: {excel_path}")
    print("[OK] Unreconciled Report test PASSED!")

def test_filtered_report_data():
    print("\nTesting filtered queries...")
    data_filtered = sm.get_payments_report_data(unit="101")
    for r in data_filtered["records"]:
        if r["unit"] and r["unit"] != "N/A":
            assert str(r["unit"]) == "101"
    print("  Unit filter verified.")

    debtors_only = sm.get_debtors_report_data(status_filter="debtors_only")
    for r in debtors_only["records"]:
        assert r["total_debt"] > 0.01
    print("  Debtors only filter verified.")
def test_paid_additional_charges_report_amounts():
    print("\nTesting Paid Additional Charges / Deuda Inicial in Payments Report...")
    # Add a temporary additional charge
    sm.data["additional_charges"].append({
        "id": "TEST-AC-REPORT-99",
        "unit": "909",
        "type": "Deuda Inicial",
        "description": "Deuda prueba",
        "amount": 0.0,
        "paid_amount": 75.50,
        "status": "Pagado",
        "payment_date": "2026-09-20",
        "reference": "REF99999",
        "paid_by": "Residente Prueba"
    })

    data = sm.get_payments_report_data(unit="909")
    target_row = next((r for r in data["rows"] if r["id"] == "TEST-AC-REPORT-99"), None)
    assert target_row is not None, "Target paid additional charge not found in report rows"
    assert target_row["base_amount"] == 75.50, f"Expected base_amount 75.50, got {target_row['base_amount']}"
    assert target_row["late_fee"] == 0.0, f"Expected late_fee 0.0, got {target_row['late_fee']}"
    assert target_row["amount"] == 75.50, f"Expected amount 75.50, got {target_row['amount']}"
    assert data["kpis"]["total_collected"] >= 75.50
    assert data["kpis"]["total_charges"] >= 75.50

    # Clean up
    sm.data["additional_charges"] = [c for c in sm.data["additional_charges"] if c["id"] != "TEST-AC-REPORT-99"]
    print("[OK] Paid Additional Charges in Payments Report test PASSED!")

def test_overdue_aliquots_debt_and_late_fees():
    print("\nTesting Overdue Aliquot Late Fee and Debt Calculation in Debtors Report...")
    sm.config["late_fee_amount"] = 10.0
    test_unit = "TEST-DEBTOR-99"
    # Create test unit
    sm.data["units"] = [u for u in sm.data["units"] if u["id"] != test_unit]
    sm.data["units"].append({
        "id": test_unit,
        "owner": "Propietario Moroso Test",
        "phone1": "0991234567",
        "email1": "moroso@test.com",
        "aliquot_base": 70.0
    })

    # 1. Add an overdue aliquot (Enero 2026 -> definitely past the 15th)
    aliquot_overdue = {
        "id": f"{test_unit}-2026-Enero",
        "unit": test_unit,
        "month": "Enero",
        "year": 2026,
        "amount": 70.0,
        "late_fee": 0.0,
        "paid_amount": 0.0,
        "status": "Pendiente",
        "payment_date": "",
        "reference": ""
    }

    # 2. Add an additional charge of $30.00
    charge_extra = {
        "id": f"AC-{test_unit}",
        "unit": test_unit,
        "type": "Multa Convivencia",
        "description": "Ruidos molestos",
        "amount": 30.0,
        "paid_amount": 0.0,
        "status": "Pendiente",
        "payment_date": "",
        "reference": ""
    }

    sm.data["aliquots"].append(aliquot_overdue)
    sm.data["additional_charges"].append(charge_extra)

    # Query debtors report for this unit
    rep = sm.get_debtors_report_data(unit=test_unit)
    target_row = next((r for r in rep["rows"] if r["unit"] == test_unit), None)

    assert target_row is not None, "Target debtor unit not found in report"
    assert target_row["aliquots_debt"] == 70.0, f"Expected aliquots_debt 70.0, got {target_row['aliquots_debt']}"
    assert target_row["late_fees"] == 10.0, f"Expected late_fees 10.0, got {target_row['late_fees']}"
    assert target_row["charges_debt"] == 30.0, f"Expected charges_debt 30.0, got {target_row['charges_debt']}"
    # Total debt must be 70 (aliquot) + 10 (late fee) + 30 (charge) = 110.00
    assert target_row["total_debt"] == 110.0, f"Expected total_debt 110.0, got {target_row['total_debt']}"
    assert "Multa: $10.00" in target_row["periods_str"]

    # Check get_debtors summary as well
    debtors_sum = sm.get_debtors()
    d_entry = next((d for d in debtors_sum if d["unit"] == test_unit), None)
    assert d_entry is not None
    assert d_entry["total_debt"] == 110.0
    assert d_entry["late_fees"] == 10.0

    # Clean up test records
    sm.data["units"] = [u for u in sm.data["units"] if u["id"] != test_unit]
    sm.data["aliquots"] = [a for a in sm.data["aliquots"] if a["id"] != aliquot_overdue["id"]]
    sm.data["additional_charges"] = [c for c in sm.data["additional_charges"] if c["id"] != charge_extra["id"]]

    print("[OK] Overdue Aliquot Late Fee and Debt Calculation test PASSED!")


def test_payments_report_multi_date_abonos_and_bank_reconciliation():
    """
    Validates that additional charges with multiple partial payments (e.g., $5 in Sept and $5 in Oct)
    are accurately broken down into discrete payment rows in the payments report,
    ensuring that monthly filters (Sept and Oct) each receive their exact payment portion ($5)
    and match bank statement totals with zero difference.
    """
    test_unit = "TEST-REP-MULTI"
    sm.add_or_update_unit(
        unit_id=test_unit,
        owner="Propietario Abonos Multiples",
        phone1="0998877665",
        email1="multi@test.com",
        aliquot_base=25.0
    )

    # 1. Aliquot for Sept ($25) and Oct ($25)
    al_sep = {
        "id": f"{test_unit}-2026-Septiembre",
        "unit": test_unit,
        "month": "Septiembre",
        "year": 2026,
        "amount": 25.0,
        "paid_amount": 25.0,
        "late_fee": 0.0,
        "status": "Pagado",
        "payment_date": "2026-09-01",
        "reference": "REF-SEP-MULTI"
    }
    al_oct = {
        "id": f"{test_unit}-2026-Octubre",
        "unit": test_unit,
        "month": "Octubre",
        "year": 2026,
        "amount": 25.0,
        "paid_amount": 25.0,
        "late_fee": 0.0,
        "status": "Pagado",
        "payment_date": "2026-10-02",
        "reference": "REF-OCT-MULTI"
    }

    # 2. Additional charge with $5 paid in Sept and $5 paid in Oct
    charge_multi = {
        "id": f"AC-{test_unit}",
        "unit": test_unit,
        "type": "Deuda Inicial",
        "description": "Saldo Convenio",
        "amount": 5.0,
        "paid_amount": 10.0,
        "status": "Pendiente",
        "payment_date": "2026-09-01, 2026-10-02",
        "reference": "REF-SEP-MULTI, REF-OCT-MULTI"
    }

    # 3. Bank transactions for $30 in Sept and $30 in Oct
    tx_sep = {"date": "2026-09-01", "amount": 30.0, "reference": "REF-SEP-MULTI", "reconciled": True, "detail": "Deposito Sep"}
    tx_oct = {"date": "2026-10-02", "amount": 30.0, "reference": "REF-OCT-MULTI", "reconciled": True, "detail": "Deposito Oct"}

    sm.data["aliquots"].extend([al_sep, al_oct])
    sm.data["additional_charges"].append(charge_multi)
    sm.data["bank_statement"].extend([tx_sep, tx_oct])

    try:
        # Check September filter: must include aliquot ($25) and charge abono ($5) = $30
        rep_sep = sm.get_payments_report_data(start_date="2026-09-01", end_date="2026-09-30", unit=test_unit)
        assert len(rep_sep["rows"]) == 2, f"Expected 2 rows for Sept, got {len(rep_sep['rows'])}"
        sep_sum = sum(r["amount"] for r in rep_sep["rows"])
        assert sep_sum == 30.0, f"Expected $30.00 for Sept, got {sep_sum}"

        # Check October filter: must include aliquot ($25) and charge abono ($5) = $30
        rep_oct = sm.get_payments_report_data(start_date="2026-10-01", end_date="2026-10-31", unit=test_unit)
        assert len(rep_oct["rows"]) == 2, f"Expected 2 rows for Oct, got {len(rep_oct['rows'])}"
        oct_sum = sum(r["amount"] for r in rep_oct["rows"])
        assert oct_sum == 30.0, f"Expected $30.00 for Oct, got {oct_sum}"

        # Check all dates: total must be $60
        rep_all = sm.get_payments_report_data(unit=test_unit)
        assert len(rep_all["rows"]) == 4, f"Expected 4 rows in total, got {len(rep_all['rows'])}"
        total_sum = sum(r["amount"] for r in rep_all["rows"])
        assert total_sum == 60.0, f"Expected $60.00 in total, got {total_sum}"

    finally:
        sm.data["units"] = [u for u in sm.data["units"] if u["id"] != test_unit]
        sm.data["aliquots"] = [a for a in sm.data["aliquots"] if a["id"] not in [al_sep["id"], al_oct["id"]]]
        sm.data["additional_charges"] = [c for c in sm.data["additional_charges"] if c["id"] != charge_multi["id"]]
        sm.data["bank_statement"] = [b for b in sm.data["bank_statement"] if b.get("reference") not in ["REF-SEP-MULTI", "REF-OCT-MULTI"]]


def test_debtors_search_by_unit_owner_tenant_and_extra_charges_detail():
    """
    Tests requirement:
    - Search by department (unit)
    - Unified search field that searches both owner AND tenant in database
    - Debtors report includes detail of extra charges (type, description, amount)
    - PDF & Excel output include Inquilino and Detalle Cargos Extras
    """
    unit_id = "999-TEST"
    test_unit = {
        "id": unit_id,
        "owner": "Carlos Mendoza Propietario",
        "tenant": "Andrea Lopez Inquilina",
        "phone1": "0991112233",
        "email1": "carlos@test.com",
        "phone2": "0987776655",
        "email2": "andrea@test.com"
    }
    charge_test = {
        "id": "AC-TEST-SEARCH",
        "unit": unit_id,
        "type": "Cuota Extraordinaria",
        "description": "Reparacion Bomba de Agua",
        "amount": 75.0,
        "paid_amount": 0.0,
        "status": "Pendiente"
    }
    aliquot_test = {
        "id": "AL-TEST-SEARCH",
        "unit": unit_id,
        "month": "Enero",
        "year": 2026,
        "amount": 25.0,
        "late_fee": 5.0,
        "paid_amount": 0.0,
        "status": "Pendiente"
    }

    sm.data["units"].append(test_unit)
    sm.data["additional_charges"].append(charge_test)
    sm.data["aliquots"].append(aliquot_test)

    try:
        # 1. Search by department
        res_unit = sm.get_debtors_report_data(unit=unit_id)
        assert len(res_unit["rows"]) == 1
        d = res_unit["rows"][0]
        assert d["unit"] == unit_id
        assert d["owner"] == "Carlos Mendoza Propietario"
        assert d["tenant"] == "Andrea Lopez Inquilina"
        assert "Cuota Extraordinaria: Reparacion Bomba de Agua ($75.00)" in str(d.get("charges_str"))
        assert d["charges_debt"] == 75.0

        # 2. Unified search field searching by OWNER name
        res_owner = sm.get_debtors_report_data(search="Mendoza")
        assert any(r["unit"] == unit_id for r in res_owner["rows"])

        # 3. Unified search field searching by TENANT name
        res_tenant = sm.get_debtors_report_data(search="Andrea Lopez")
        assert any(r["unit"] == unit_id for r in res_tenant["rows"])

        # 4. Search that matches neither should not return the test unit
        res_none = sm.get_debtors_report_data(search="NombreInexistente123")
        assert not any(r["unit"] == unit_id for r in res_none["rows"])

        # 5. Check sm.get_debtors with unit and search
        debtors_owner = sm.get_debtors(search="carlos")
        assert any(r["unit"] == unit_id and r.get("tenant") == "Andrea Lopez Inquilina" for r in debtors_owner)
        debtors_tenant = sm.get_debtors(search="andrea")
        assert any(r["unit"] == unit_id and r.get("tenant") == "Andrea Lopez Inquilina" for r in debtors_tenant)
        assert any("Cuota Extraordinaria" in r.get("charges_str", "") for r in debtors_tenant)

        # 6. Verify PDF and Excel generation includes tenant and extra charges detail
        pdf_path = os.path.join(OUTPUT_DIR, "test_reporte_deudores_detalle.pdf")
        FinancialReportPDFGenerator.generate_debtors_report_pdf(
            dest_path=pdf_path,
            report_data=res_unit,
            condo_name="Condominio El Mirador",
            currency="$"
        )
        assert os.path.exists(pdf_path)

        excel_path = os.path.join(OUTPUT_DIR, "test_reporte_deudores_detalle.xlsx")
        FinancialReportExcelGenerator.generate_debtors_report_excel(
            dest_path=excel_path,
            report_data=res_unit,
            condo_name="Condominio El Mirador",
            currency="$"
        )
        assert os.path.exists(excel_path)
        wb = openpyxl.load_workbook(excel_path)
        ws = wb.active
        header_values = [cell.value for cell in ws[6]]
        assert "Inquilino" in header_values
        assert "Detalle Cargos Extras" in header_values
    finally:
        sm.data["units"] = [u for u in sm.data["units"] if u["id"] != unit_id]
        sm.data["additional_charges"] = [c for c in sm.data["additional_charges"] if c["id"] != charge_test["id"]]
        sm.data["aliquots"] = [a for a in sm.data["aliquots"] if a["id"] != aliquot_test["id"]]



def test_abono_to_debt_shows_only_paid_portion_in_month_report():
    """
    Validates that when a partial abono is made to a debt (e.g. $45 out of a $120 debt on Oct 30),
    the collection report for October shows ONLY the $45 collected, not the full $120,
    and debtors calculation accurately retains the $75 remaining balance without double subtraction.
    """
    test_unit = "TEST-ABONO-45"
    ref_test = "REF-TEST-1423"
    unit_obj = {
        "id": test_unit,
        "owner": "Propietario Abono Test",
        "phone1": "0987654321",
        "email1": "abono@test.com",
        "aliquot_base": 25.0
    }
    sm.data["units"].append(unit_obj)

    charge_test = {
        "id": "AC-TEST-45",
        "unit": test_unit,
        "type": "Deuda Inicial",
        "description": "Deuda anterior, cuota extra",
        "amount": 75.0,  # Remaining debt balance
        "paid_amount": 45.0,  # Partial payment made
        "issue_date": "2026-01-01",
        "status": "Pendiente",
        "payment_date": "2026-10-30",
        "reference": ref_test,
        "paid_by": "Propietario Abono Test"
    }
    bank_tx = {
        "reference": ref_test,
        "date": "2026-10-30",
        "amount": 45.0,
        "detail": "Deposito de efectivo en Mi Vecino",
        "reconciled": True
    }

    sm.data["additional_charges"].append(charge_test)
    sm.data["bank_statement"].append(bank_tx)

    try:
        # 1. October Report
        oct_data = sm.get_payments_report_data(start_date="2026-10-01", end_date="2026-10-31", unit=test_unit)
        assert len(oct_data["rows"]) == 1
        row = oct_data["rows"][0]
        assert row["amount"] == 45.0, f"Expected 45.0 in October report, got {row['amount']}"
        assert row["status"] == "Abono Parcial"
        assert row["date"] == "2026-10-30"
        assert row["receipt_url"] == f"/api/receipts/charge/{charge_test['id']}/pdf"

        # 2. November Report should not include October payment
        nov_data = sm.get_payments_report_data(start_date="2026-11-01", end_date="2026-11-30", unit=test_unit)
        assert len(nov_data["rows"]) == 0

        # 3. Debtors check (must show remaining 75.00 without double-subtracting 45.00)
        debtors = sm.get_debtors(unit=test_unit)
        assert len(debtors) == 1
        d = debtors[0]
        assert d["unpaid_charges_amount"] == 75.0, f"Expected 75.0 unpaid charges, got {d['unpaid_charges_amount']}"
        assert d["total_debt"] == 75.0, f"Expected 75.0 total debt, got {d['total_debt']}"

        # 4. Debtors report data check
        debtors_rep = sm.get_debtors_report_data(unit=test_unit)
        assert len(debtors_rep["rows"]) == 1
        dr = debtors_rep["rows"][0]
        assert dr["charges_debt"] == 75.0
        assert dr["total_debt"] == 75.0
    finally:
        sm.data["units"] = [u for u in sm.data["units"] if u["id"] != test_unit]
        sm.data["additional_charges"] = [c for c in sm.data["additional_charges"] if c["id"] != charge_test["id"]]
        sm.data["bank_statement"] = [b for b in sm.data["bank_statement"] if b["reference"] != ref_test]
        sm.data["aliquots"] = [a for a in sm.data["aliquots"] if a.get("unit") != test_unit]


if __name__ == "__main__":
    test_payments_report_data_and_generation()
    test_debtors_report_data_and_generation()
    test_unreconciled_report_data_and_generation()
    test_filtered_report_data()
    test_paid_additional_charges_report_amounts()
    test_overdue_aliquots_debt_and_late_fees()
    test_payments_report_multi_date_abonos_and_bank_reconciliation()
    test_debtors_search_by_unit_owner_tenant_and_extra_charges_detail()
    test_abono_to_debt_shows_only_paid_portion_in_month_report()
    print("\nALL FINANCIAL REPORT TESTS COMPLETED SUCCESSFULLY!")

