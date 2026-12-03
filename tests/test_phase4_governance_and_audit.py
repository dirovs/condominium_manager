import os
import pytest
from datetime import datetime
from services.audit_service import AuditService
from services.backup_service import BackupService


def test_audit_log_recording_and_retrieval(test_sm):
    # Record direct audit event
    event = test_sm.record_audit_event(
        action="UPDATE",
        resource_type="aliquot",
        resource_id="101-2026-Abril",
        user_id="admin_test",
        user_role="admin",
        ip_address="192.168.1.100",
        details="Ajuste manual de recargo por mora",
        before_state={"late_fee": 10.0},
        after_state={"late_fee": 0.0}
    )
    assert event["action"] == "UPDATE"
    assert event["resource_type"] == "aliquot"
    assert event["user_id"] == "admin_test"
    assert '"late_fee": 10.0' in event["before_state"]
    assert '"late_fee": 0.0' in event["after_state"]

    # Retrieval and filtering
    logs_res = test_sm.get_audit_logs(action="UPDATE", resource_type="aliquot")
    assert logs_res["total"] >= 1
    found = any(item["resource_id"] == "101-2026-Abril" for item in logs_res["logs"])
    assert found, "El evento registrado no fue recuperado por el filtro"

    # Search filter
    search_res = test_sm.get_audit_logs(search="Ajuste manual")
    assert search_res["total"] >= 1
    assert any("Ajuste manual" in item["details"] for item in search_res["logs"])


def test_audit_api_endpoints_and_rbac(client, admin_headers):
    # Query audit logs as admin
    res = client.get("/api/audit-logs?limit=10", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert "total" in data
    assert "logs" in data
    assert isinstance(data["logs"], list)

    # Query audit stats
    stats_res = client.get("/api/audit-logs/stats", headers=admin_headers)
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["status"] == "success"
    assert "total_events" in stats
    assert "actions_breakdown" in stats

    # Resident cannot access audit logs
    owner_headers = {"X-User-Role": "owner", "X-User-Unit": "101"}
    unauth_res = client.get("/api/audit-logs", headers=owner_headers)
    assert unauth_res.status_code == 403


def test_audit_logged_on_expense_lifecycle(client, test_sm, admin_headers):
    # 1. Create expense
    exp_payload = {
        "date": "2026-04-10",
        "category": "Mantenimiento",
        "description": "Reparación bomba de agua Torre 6",
        "amount": 125.50
    }
    create_res = client.post("/api/expenses", json=exp_payload, headers=admin_headers)
    assert create_res.status_code == 200
    exp_data = create_res.json()
    exp_id = exp_data["id"]

    # Verify audit log recorded CREATE
    logs = test_sm.get_audit_logs(action="CREATE", resource_type="expense")
    assert any(item["resource_id"] == exp_id for item in logs["logs"])

    # 2. Delete expense
    del_res = client.delete(f"/api/expenses/{exp_id}", headers=admin_headers)
    assert del_res.status_code == 200

    # Verify audit log recorded DELETE
    del_logs = test_sm.get_audit_logs(action="DELETE", resource_type="expense")
    assert any(item["resource_id"] == exp_id for item in del_logs["logs"])


def test_audit_logged_on_petty_cash_lifecycle(client, test_sm, admin_headers):
    # 1. Add petty cash movement
    tx_payload = {
        "date": "2026-04-12",
        "type": "Egreso",
        "amount": 15.0,
        "category": "Cerrajería",
        "concept": "Copia llaves puerta comunal",
        "voucher_no": "VALE-099",
        "responsible": "Conserjería"
    }
    create_res = client.post("/api/treasury/petty-cash", json=tx_payload, headers=admin_headers)
    assert create_res.status_code == 200
    tx_id = create_res.json()["transaction"]["id"]

    # Verify audit log recorded CREATE for petty_cash
    logs = test_sm.get_audit_logs(action="CREATE", resource_type="petty_cash")
    assert any(item["resource_id"] == str(tx_id) for item in logs["logs"])

    # 2. Delete petty cash transaction
    del_res = client.delete(f"/api/treasury/petty-cash/{tx_id}", headers=admin_headers)
    assert del_res.status_code == 200

    # Verify audit log recorded DELETE
    del_logs = test_sm.get_audit_logs(action="DELETE", resource_type="petty_cash")
    assert any(item["resource_id"] == str(tx_id) for item in del_logs["logs"])


def test_audit_logged_on_reservation_status_update(client, test_sm, admin_headers):
    # Seed a reservation
    res_id = "RES-AUDIT-TEST-001"
    reservation = {
        "id": res_id,
        "common_area_id": "SALON-COMUNAL",
        "unit_id": "101",
        "reserved_by": "Residente Prueba",
        "date": "2026-08-15",
        "start_time": "10:00",
        "end_time": "14:00",
        "guest_count": 10,
        "event_type": "Reunión",
        "status": "Pendiente",
        "fee_charged": 0.0,
        "deposit_charged": 0.0
    }
    test_sm.data.setdefault("common_area_reservations", []).append(reservation)
    test_sm.save_local_db()

    # Update status to Aprobada
    upd_res = client.put(
        f"/api/common-areas/reservations/{res_id}/status",
        json={"status": "Aprobada", "admin_response": "Aprobado por administración"},
        headers=admin_headers
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["reservation"]["status"] == "Aprobada"

    # Verify audit log
    logs = test_sm.get_audit_logs(resource_type="common_area_reservation")
    assert any(item["resource_id"] == res_id and item["action"] == "APPROVE" for item in logs["logs"])

    # Cleanup
    test_sm.data["common_area_reservations"] = [
        r for r in test_sm.data["common_area_reservations"] if r["id"] != res_id
    ]
    test_sm.save_local_db()


def test_backup_service_and_api(client, test_sm, admin_headers):
    # 1. Trigger backup via API
    create_res = client.post("/api/settings/backups/create", headers=admin_headers)
    assert create_res.status_code == 200
    data = create_res.json()
    assert data["status"] == "success"
    assert data["json_snapshot"] is not None

    # Verify audit log recorded BACKUP
    backup_logs = test_sm.get_audit_logs(action="BACKUP")
    assert len(backup_logs["logs"]) >= 1

    # 2. List backups via API
    list_res = client.get("/api/settings/backups", headers=admin_headers)
    assert list_res.status_code == 200
    backups_data = list_res.json()
    assert backups_data["status"] == "success"
    assert len(backups_data["backups"]) >= 1
    target_backup = backups_data["backups"][0]["filename"]

    # 3. Download backup
    dl_res = client.get(f"/api/settings/backups/download/{target_backup}", headers=admin_headers)
    assert dl_res.status_code == 200
    assert len(dl_res.content) > 0

    # 4. Path traversal attempt is blocked
    bad_res = client.get("/api/settings/backups/download/..%2F..%2Fwindows%2Fwin.ini", headers=admin_headers)
    assert bad_res.status_code in [400, 404]
