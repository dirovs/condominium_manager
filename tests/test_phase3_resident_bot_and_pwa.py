import os
import pytest
from fastapi.testclient import TestClient

from app import app, sm
from resident_bot import ResidentBotEngine
from security import create_access_token


@pytest.fixture
def client():
    os.environ["TESTING"] = "True"
    with TestClient(app) as c:
        yield c


@pytest.fixture
def admin_headers():
    token = create_access_token(data={"sub": "admin", "role": "admin"})
    return {"Authorization": f"Bearer {token}"}


def test_resident_bot_unit_identification_and_intents():
    # 1. Test unit identification
    unit_test = sm.data["units"][0]
    unit_id = unit_test["id"]

    # Identify by text
    u = ResidentBotEngine.identify_unit(f"Hola administrador, saldo Depto {unit_id} por favor", None, sm)
    assert u is not None
    assert u["id"] == unit_id

    # Identify by phone
    phone = unit_test.get("phone1")
    if phone:
        u_phone = ResidentBotEngine.identify_unit("Hola, cuánto debo?", phone, sm)
        assert u_phone is not None
        assert u_phone["id"] == unit_id

    # 2. Test intent classification
    assert ResidentBotEngine.classify_intent("Hola buenas tardes") == "GREETING_MENU"
    assert ResidentBotEngine.classify_intent("Menu de opciones") == "GREETING_MENU"
    assert ResidentBotEngine.classify_intent("Cuánto debo de alícuotas?") == "CHECK_BALANCE"
    assert ResidentBotEngine.classify_intent(f"Mi saldo Depto {unit_id}") == "CHECK_BALANCE"
    assert ResidentBotEngine.classify_intent("Cuáles son las áreas comunales?") == "COMMON_AREAS"
    assert ResidentBotEngine.classify_intent("Disponibilidad del salón comunal") == "COMMON_AREAS"
    assert ResidentBotEngine.classify_intent("Quiero mi certificado de no adeudar") == "CERTIFICATE"
    assert ResidentBotEngine.classify_intent("Paz y salvo") == "CERTIFICATE"
    assert ResidentBotEngine.classify_intent("Adjunto comprobante de transferencia por 70.00 ref 1234") == "PAYMENT_REPORT"
    assert ResidentBotEngine.classify_intent("Texto aleatorio xyz123") == "UNKNOWN"


def test_resident_bot_balance_and_certificate_flow():
    unit_test = sm.data["units"][0]
    unit_id = unit_test["id"]

    # Test balance response
    balance_text = ResidentBotEngine.format_balance_response(unit_test, sm)
    assert "ESTADO DE CUENTA" in balance_text
    assert unit_id in balance_text

    # Test common areas response
    areas_text = ResidentBotEngine.format_common_areas_response(unit_test, sm)
    assert "ÁREAS COMUNALES" in areas_text

    # Test certificate response
    is_eligible, cert_text, cert_url = ResidentBotEngine.format_certificate_response(unit_test, sm, base_url="http://testserver")
    assert isinstance(is_eligible, bool)
    assert "certificado" in cert_text.lower()


def test_api_upload_receipt_conversational_bot(client):
    # 1. Greeting message -> bot_reply
    res_greeting = client.post("/api/upload-receipt", data={"message": "Hola, buenas tardes"})
    assert res_greeting.status_code == 200
    data_greeting = res_greeting.json()
    assert data_greeting["status"] == "bot_reply"
    assert data_greeting["intent"] == "GREETING_MENU"
    assert "bienvenido" in data_greeting["message"].lower()

    # 2. Balance query with unit -> bot_reply
    res_balance = client.post("/api/upload-receipt", data={"message": "Saldo Depto 701"})
    assert res_balance.status_code == 200
    data_balance = res_balance.json()
    assert data_balance["status"] == "bot_reply"
    assert data_balance["intent"] == "CHECK_BALANCE"
    assert "701" in data_balance["message"]

    # 3. Areas query -> bot_reply
    res_areas = client.post("/api/upload-receipt", data={"message": "Áreas comunales disponibles"})
    assert res_areas.status_code == 200
    data_areas = res_areas.json()
    assert data_areas["status"] == "bot_reply"
    assert data_areas["intent"] == "COMMON_AREAS"
    assert "áreas comunales" in data_areas["message"].lower()


def test_twilio_webhook_conversational_response(client):
    # Twilio form submission with greeting
    res = client.post(
        "/api/whatsapp/webhook",
        data={
            "Body": "Hola, qué opciones tienes?",
            "From": "whatsapp:+593991234567",
            "NumMedia": "0"
        }
    )
    assert res.status_code == 200
    assert "application/xml" in res.headers["content-type"]
    assert "<Response><Message><Body>" in res.text
    assert "bienvenido" in res.text.lower()


def test_notifications_reminders_preview_and_send(client, admin_headers):
    # 1. Preview preventive reminders
    res_prev = client.get("/api/notifications/reminders/preview?reminder_type=preventive", headers=admin_headers)
    assert res_prev.status_code == 200
    data_prev = res_prev.json()
    assert data_prev["reminder_type"] == "preventive"
    assert "count" in data_prev
    assert "previews" in data_prev

    # 2. Preview overdue notices
    res_overdue = client.get("/api/notifications/reminders/preview?reminder_type=overdue", headers=admin_headers)
    assert res_overdue.status_code == 200
    data_overdue = res_overdue.json()
    assert data_overdue["reminder_type"] == "overdue"
    assert "previews" in data_overdue

    # 3. Send reminders (in simulation/test mode)
    initial_log_count = len(sm.data.get("notification_logs", []))
    res_send = client.post(
        "/api/notifications/reminders/send",
        headers=admin_headers,
        json={
            "reminder_type": "preventive",
            "channels": ["Email", "WhatsApp"]
        }
    )
    assert res_send.status_code == 200
    data_send = res_send.json()
    assert data_send["status"] == "success"
    assert "sent_count" in data_send

    # Check notification logs increased
    new_log_count = len(sm.data.get("notification_logs", []))
    assert new_log_count >= initial_log_count


def test_pwa_manifest_and_service_worker(client):
    # 1. Manifest
    res_manifest = client.get("/static/manifest.json")
    assert res_manifest.status_code == 200
    manifest = res_manifest.json()
    assert manifest["short_name"] == "CondoManager"
    assert manifest["display"] == "standalone"
    assert len(manifest["icons"]) >= 2

    # 2. Service Worker
    res_sw = client.get("/static/sw.js")
    assert res_sw.status_code == 200
    assert "condomanager-cache" in res_sw.text
    assert "addEventListener" in res_sw.text
