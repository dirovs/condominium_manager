import os
import tempfile
import pytest
from fastapi.testclient import TestClient
from app import app, sm
from reconciliation_engine import SmartReconciliationEngine
from receipt_processor import BankStatementParser

client = TestClient(app)

@pytest.fixture(autouse=True)
def cleanup_test_phase2():
    # Setup test data
    test_unit_id = "901"
    # Ensure test unit exists
    existing = [u for u in sm.data.get("units", []) if u["id"] == test_unit_id]
    if not existing:
        sm.add_or_update_unit(
            unit_id=test_unit_id,
            owner="Carlos Andrade",
            phone1="0991112233",
            email1="candrade@test.com",
            cedula_owner="1710001112",
            building_id="TORRE-6",
            floor=9,
            aliquot_percentage=3.0
        )
    yield
    # Cleanup any test artifacts
    sm.data["bank_statement"] = [b for b in sm.data.get("bank_statement", []) if not str(b.get("reference", "")).startswith("TEST-P2-")]
    sm.data["aliquots"] = [a for a in sm.data.get("aliquots", []) if str(a.get("unit")) != test_unit_id or a.get("month") != "Diciembre" or int(a.get("year", 0)) != 2029]
    sm.data["petty_cash_transactions"] = [p for p in sm.data.get("petty_cash_transactions", []) if "TEST-VALE" not in str(p.get("voucher_no", ""))]
    sm.sync()

def test_smart_reconciliation_heuristics():
    # 1. Test unit extraction
    candidates = SmartReconciliationEngine.extract_unit_candidates("Transf depto 204 pago alicuota")
    assert "204" in candidates

    candidates2 = SmartReconciliationEngine.extract_unit_candidates("DPTO. 106 OCTUBRE")
    assert "106" in candidates2

    # 2. Test scoring exact amount + reference
    bank_tx = {
        "reference": "REF999888",
        "date": "2026-10-05",
        "amount": 70.0,
        "detail": "TRANSFERENCIA PICHINCHA"
    }
    aliquot = {
        "id": 9991,
        "unit": "301",
        "amount": 70.0,
        "late_fee": 0.0,
        "reference": "REF999888",
        "payment_date": "2026-10-05"
    }
    unit_info = {"owner": "Esteban Quito", "cedula_owner": "1720000001"}

    score_res = SmartReconciliationEngine.score_match(bank_tx, aliquot, "aliquot", unit_info)
    assert score_res["score"] >= 90
    assert score_res["confidence_level"] == "Alta"
    assert any("idéntico" in r.lower() or "referencia" in r.lower() for r in score_res["reasons"])

    # 3. Test scoring when reference does NOT match but detail mentions Depto and exact amount
    bank_tx2 = {
        "reference": "BANK-TX-555",
        "date": "2026-10-06",
        "amount": 70.0,
        "detail": "TRANSFERENCIA DIRECTA DEPTO 301 CUOTA"
    }
    aliquot2 = {
        "id": 9992,
        "unit": "301",
        "amount": 70.0,
        "late_fee": 0.0,
        "reference": "VOUCHER-CLIENT-123",  # resident uploaded different number
        "payment_date": "2026-10-05"
    }
    score_res2 = SmartReconciliationEngine.score_match(bank_tx2, aliquot2, "aliquot", unit_info)
    assert score_res2["score"] >= 80
    assert score_res2["confidence_level"] == "Alta"
    assert any("depto 301" in r.lower() for r in score_res2["reasons"])

def test_bank_statement_format_detection_and_txt_parser():
    # 1. Detection of Ecuadorian Banks
    pichincha_sample = "BANCO PICHINCHA C.A. \n FECHA VALOR \t DOCUMENTO \t CONCEPTO \t CREDITO \t SALDO"
    guayaquil_sample = "Banco de Guayaquil S.A. \n No. de Cuenta \t Fecha \t No. Comprobante \t Créditos \t Saldo"
    produbanco_sample = "PRODUBANCO Grupo Promerica \n Fecha Proceso \t Tipo \t Monto \t Saldo"
    coop_sample = "COOPERATIVA DE AHORRO Y CREDITO JEP \n Fecha \t Documento \t Ahorros \t Monto"

    assert BankStatementParser.detect_bank_format("", ".txt", pichincha_sample) == "Banco Pichincha"
    assert BankStatementParser.detect_bank_format("", ".csv", guayaquil_sample) == "Banco Guayaquil"
    assert BankStatementParser.detect_bank_format("", ".xlsx", produbanco_sample) == "Produbanco (Grupo Promerica)"
    assert BankStatementParser.detect_bank_format("", ".txt", coop_sample) == "Cooperativa de Ahorro y Crédito"

    # 2. Parsing a tab-separated TXT file (Pichincha layout)
    txt_content = (
        "FECHA\tREFERENCIA\tCONCEPTO\tCREDITO\n"
        "2026-10-15\tTEST-P2-001\tTRANSF INTERBANCARIA DEPTO 101\t70.00\n"
        "2026-10-16\tTEST-P2-002\tPAGO ALICUOTA 102 PICHINCHA\t80.00\n"
    )
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
        f.write(txt_content)
        temp_file = f.name

    try:
        txs = BankStatementParser.parse_statement_file(temp_file, ".txt")
        assert len(txs) == 2
        assert txs[0]["reference"] == "TEST-P2-001"
        assert abs(txs[0]["amount"] - 70.0) < 0.01
        assert "DEPTO 101" in txs[0]["detail"]
        assert txs[1]["reference"] == "TEST-P2-002"
        assert abs(txs[1]["amount"] - 80.0) < 0.01
    finally:
        if os.path.exists(temp_file):
            os.remove(temp_file)

def test_api_reconciliation_suggestions_and_auto_batch():
    # Seed an unreconciled bank transaction
    sm.add_bank_transaction(
        date="2029-12-05",
        reference="TEST-P2-RECON-777",
        amount=70.0,
        detail="TRANSFERENCIA BANCO GUAYAQUIL DEPTO 901 ALICUOTA DIC"
    )

    # Seed pending aliquot for unit 901
    aliquot_id = "test-aliquot-p2-901"
    existing_aliquot = next((a for a in sm.data.get("aliquots", []) if a["id"] == aliquot_id), None)
    if not existing_aliquot:
        sm.data["aliquots"].append({
            "id": aliquot_id,
            "unit": "901",
            "month": "Diciembre",
            "year": 2029,
            "amount": 70.0,
            "late_fee": 0.0,
            "status": "Pendiente",
            "payment_date": "2029-12-05",
            "reference": "TEST-P2-RECON-777"
        })
        sm.sync()

    # 1. Query suggestions
    res = client.get("/api/bank/reconciliation-suggestions")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert "suggestions" in data

    match_sug = next((s for s in data["suggestions"] if s.get("unit") == "901" and s.get("target_id") == aliquot_id), None)
    assert match_sug is not None
    assert match_sug["score"] >= 80
    assert match_sug["confidence_level"] == "Alta"

    # 2. Execute auto-reconcile batch for this suggestion
    batch_res = client.post("/api/bank/auto-reconcile-batch", json={
        "min_score": 80,
        "selected_suggestion_ids": [match_sug["id"]]
    })
    assert batch_res.status_code == 200
    b_data = batch_res.json()
    assert b_data["status"] == "success"
    assert b_data["reconciled_count"] >= 1

    # Verify aliquot is now 'Pagado'
    updated_aliquot = next((a for a in sm.data.get("aliquots", []) if a["id"] == aliquot_id), None)
    assert updated_aliquot["status"] == "Pagado"

    # Verify bank transaction is reconciled
    bank_tx = next((b for b in sm.data.get("bank_statement", []) if b["reference"] == "TEST-P2-RECON-777"), None)
    assert bank_tx["reconciled"] is True

def test_treasury_and_petty_cash_lifecycle():
    # 1. Query initial treasury summary
    res = client.get("/api/treasury/summary")
    assert res.status_code == 200
    ts = res.json()
    assert "total_bank_balance" in ts
    assert "operating_fund" in ts
    assert "reserve_fund" in ts
    assert "petty_cash_balance" in ts
    assert ts["reserve_percentage"] >= 0.0

    initial_petty = ts["petty_cash_balance"]

    # 2. Register Petty Cash Ingreso (Apertura/Reposición)
    in_res = client.post("/api/treasury/petty-cash", json={
        "date": "2026-11-19",
        "type": "Ingreso",
        "amount": 100.0,
        "category": "Apertura / Reposición",
        "concept": "Reposición de caja chica con cheque 001",
        "voucher_no": "TEST-VALE-IN-01",
        "responsible": "Administrador General"
    })
    assert in_res.status_code == 200
    tx_in = in_res.json()["transaction"]

    # 3. Register Petty Cash Egreso (Gasto menor)
    out_res = client.post("/api/treasury/petty-cash", json={
        "date": "2026-11-19",
        "type": "Egreso",
        "amount": 25.50,
        "category": "Cerrajería",
        "concept": "Copia de llaves puerta comunal",
        "voucher_no": "TEST-VALE-OUT-01",
        "responsible": "Conserje"
    })
    assert out_res.status_code == 200
    tx_out = out_res.json()["transaction"]

    # 4. Verify updated petty cash balance: initial + 100 - 25.50 = initial + 74.50
    res2 = client.get("/api/treasury/summary")
    assert res2.status_code == 200
    ts2 = res2.json()
    assert abs(ts2["petty_cash_balance"] - (initial_petty + 74.50)) < 0.01

    # 5. List petty cash transactions
    list_res = client.get("/api/treasury/petty-cash")
    assert list_res.status_code == 200
    items = list_res.json()
    assert any(i.get("voucher_no") == "TEST-VALE-IN-01" for i in items)
    assert any(i.get("voucher_no") == "TEST-VALE-OUT-01" for i in items)

    # 6. Delete transaction and verify rollback
    del_target = next(i for i in items if i.get("voucher_no") == "TEST-VALE-OUT-01")
    del_res = client.delete(f"/api/treasury/petty-cash/{del_target['id']}")
    assert del_res.status_code == 200

    res3 = client.get("/api/treasury/summary")
    assert abs(res3.json()["petty_cash_balance"] - (initial_petty + 100.0)) < 0.01
