"""
ResidentBotEngine - Conversational Self-Service Bot for Condominium Residents.
Handles:
- Greetings and interactive menu
- Balance and debt inquiries (aliquots, late fees, additional charges)
- Common area queries (amenities, fees, schedules, real-time availability)
- No-debt certificate emission checks and downloads
- Payment report handling with OCR pipeline
- Omnichannel resident identification (phone, unit regex, cédula)
"""

import os
import re
from datetime import datetime
from typing import Dict, Any, Optional, Tuple, List


class ResidentBotEngine:
    @staticmethod
    def clean_phone(phone: Optional[str]) -> str:
        if not phone:
            return ""
        return "".join(filter(str.isdigit, str(phone)))

    @staticmethod
    def identify_unit(
        text: str,
        phone_number: Optional[str],
        sm: Any,
        explicit_unit: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Resolves unit by:
        1. Explicit unit parameter if provided and valid.
        2. Phone number match against phone1 / phone2 of units.
        3. Regex patterns in text (e.g., 'depto 106', 'dpto 701', 'unidad PB1', '106').
        4. Resident cédula (10 digits).
        """
        all_units = sm.data.get("units", [])

        # 1. Explicit unit
        if explicit_unit:
            u_clean = str(explicit_unit).strip().upper()
            found = next((u for u in all_units if str(u.get("id", "")).upper() == u_clean), None)
            if found:
                return found

        # 2. Phone match
        clean_from = ResidentBotEngine.clean_phone(phone_number)
        if clean_from and len(clean_from) >= 7:
            for u in all_units:
                p1 = ResidentBotEngine.clean_phone(u.get("phone1", ""))
                p2 = ResidentBotEngine.clean_phone(u.get("phone2", ""))
                if p1 and (clean_from[-9:] == p1[-9:] or p1[-9:] == clean_from[-9:]):
                    return u
                if p2 and (clean_from[-9:] == p2[-9:] or p2[-9:] == clean_from[-9:]):
                    return u

        # 3. Text patterns for unit
        patterns = [
            r"(?:depto|departamento|dpto|unidad|casa|villa|torre\s*6\s*-\s*|apto)\s*[:#\-]?\s*([A-Za-z0-9\-]+)",
            r"\b([A-Z]{1,3}\d{1,3}|\d{3,4})\b"
        ]
        for pat in patterns:
            matches = re.findall(pat, text, re.IGNORECASE)
            for m in matches:
                m_clean = m.strip().upper()
                found = next((u for u in all_units if str(u.get("id", "")).upper() == m_clean), None)
                if found:
                    return found

        # 4. 10-digit cédula
        ced_matches = re.findall(r"\b(\d{10})\b", text)
        for ced in ced_matches:
            # Check aliquots or debtors
            for a in sm.data.get("aliquots", []):
                if a.get("cedula") and ced in str(a.get("cedula")):
                    found = next((u for u in all_units if str(u.get("id", "")).upper() == str(a.get("unit", "")).upper()), None)
                    if found:
                        return found

        return None

    @staticmethod
    def classify_intent(text: str, has_media: bool = False) -> str:
        """
        Classifies user query intent:
        - PAYMENT_REPORT
        - CHECK_BALANCE
        - COMMON_AREAS
        - CERTIFICATE
        - GREETING_MENU
        - UNKNOWN
        """
        if has_media:
            return "PAYMENT_REPORT"

        t = text.lower().strip()

        # Payment report intent
        payment_triggers = [
            "comprobante", "transferencia", "deposito", "abono", "pague",
            "adjunto", "voucher", "pago realizado", "envio mi pago", "reporte de pago",
            "pago alicuota", "pago de alicuota", "referencia", "tx-"
        ]
        # Check if contains trigger word AND numeric amount / ref or specific payment statement
        if any(k in t for k in payment_triggers) and any(c.isdigit() for c in t):
            return "PAYMENT_REPORT"

        # Certificate of no debt
        if any(k in t for k in ["certificado", "paz y salvo", "no adeudar", "no deudo", "pazysalvo"]):
            return "CERTIFICATE"

        # Balance and debt check
        if any(k in t for k in [
            "saldo", "deuda", "cuanto debo", "alicuota", "estado de cuenta",
            "mis pagos", "pagos pendientes", "debo", "cuenta", "valores pendientes", "valores a pagar"
        ]):
            return "CHECK_BALANCE"

        # Common areas and reservations
        if any(k in t for k in [
            "area", "areas", "comunal", "comunales", "amenidades", "disponibilidad",
            "reservar", "reserva", "salon", "bbq", "cancha", "piscina", "gimnasio"
        ]):
            return "COMMON_AREAS"

        # Greetings & menu
        if any(k in t for k in [
            "hola", "buenos dias", "buenas tardes", "buenas noches", "menu",
            "ayuda", "opciones", "info", "inicio", "empezar", "saludos", "buenas"
        ]):
            return "GREETING_MENU"

        return "UNKNOWN"

    @staticmethod
    def format_greeting_menu(condo_name: str, unit: Optional[Dict[str, Any]] = None) -> str:
        salutation = f"Hola *{unit.get('owner', 'Residente')}* (Depto {unit.get('id')})" if unit else "¡Hola!"
        return (
            f"👋 {salutation}, bienvenido al Asistente Virtual del *{condo_name}*.\n\n"
            f"¿En qué puedo ayudarte hoy? Elige una opción o escribe tu consulta:\n\n"
            f"1️⃣ *Consultar Saldo / Deuda*: Escribe *saldo* o *cuánto debo*\n"
            f"2️⃣ *Reportar Pago*: Envía la foto o PDF de tu comprobante bancario\n"
            f"3️⃣ *Áreas Comunales*: Escribe *áreas* o *disponibilidad*\n"
            f"4️⃣ *Certificado de No Adeudar*: Escribe *certificado*\n\n"
            f"💡 _Si tu teléfono no está registrado, puedes incluir tu departamento (ejemplo: 'Saldo Depto 106')._"
        )

    @staticmethod
    def format_balance_response(unit: Dict[str, Any], sm: Any) -> str:
        unit_id = unit["id"]
        owner_name = unit.get("owner", "Propietario")
        currency = sm.config.get("currency", "$")
        condo_name = sm.config.get("condo_name", "Condominio Casales San Pedro")
        condo_ruc = sm.config.get("condo_ruc", "1790012345001")

        # 1. Find pending aliquots
        pending_aliquots = [
            a for a in sm.data.get("aliquots", [])
            if str(a.get("unit")) == str(unit_id) and a.get("status") in ["Pendiente", "Validación Manual"]
        ]

        # 2. Find pending additional charges
        pending_charges = [
            c for c in sm.data.get("additional_charges", [])
            if str(c.get("unit")) == str(unit_id) and c.get("status") in ["Pendiente", "Validación Manual"]
        ]

        total_debt = sum((a.get("amount", 0.0) + a.get("late_fee", 0.0)) for a in pending_aliquots)
        total_debt += sum(c.get("amount", 0.0) for c in pending_charges)

        if total_debt <= 0.001:
            return (
                f"🎉 *¡Excelente noticia, {owner_name}! El Depto {unit_id} está AL DÍA.*\n\n"
                f"No registras valores pendientes de alícuotas ni cargos adicionales.\n\n"
                f"📜 Si necesitas tu certificado oficial, escribe *certificado* y te lo enviaré de inmediato."
            )

        # Build itemized breakdown
        items_text = []
        for a in pending_aliquots:
            m = a.get("month", "")
            y = a.get("year", datetime.now().year)
            amt = a.get("amount", 0.0)
            fee = a.get("late_fee", 0.0)
            status = a.get("status", "Pendiente")
            fee_str = f" (+ {currency}{fee:.2f} multa)" if fee > 0 else ""
            status_str = " _(En validación)_" if status == "Validación Manual" else ""
            items_text.append(f"• *Alícuota {m} {y}:* {currency}{amt:.2f}{fee_str}{status_str}")

        for c in pending_charges:
            desc = c.get("description") or c.get("type", "Cargo Adicional")
            amt = c.get("amount", 0.0)
            items_text.append(f"• *{desc}:* {currency}{amt:.2f}")

        items_str = "\n".join(items_text)

        return (
            f"📋 *ESTADO DE CUENTA - DEPARTAMENTO {unit_id}*\n"
            f"Residente: *{owner_name}*\n\n"
            f"*Detalle de Valores Pendientes:*\n"
            f"{items_str}\n\n"
            f"💰 *TOTAL A PAGAR:* *{currency}{total_debt:.2f}*\n\n"
            f"🏦 *Datos para Transferencia / Depósito:*\n"
            f"• Banco: *Banco Pichincha* (Cta. Corriente)\n"
            f"• Titular: *{condo_name}*\n"
            f"• RUC: `{condo_ruc}`\n\n"
            f"📸 _Una vez realizada la transferencia, envía la foto o captura de pantalla de tu comprobante por este chat para conciliarlo automáticamente._"
        )

    @staticmethod
    def format_common_areas_response(unit: Optional[Dict[str, Any]], sm: Any, query_text: str = "") -> str:
        areas = [a for a in sm.data.get("common_areas", []) if a.get("active", True)]
        currency = sm.config.get("currency", "$")

        if not areas:
            return "ℹ️ Actualmente no hay áreas comunales configuradas para reservas en el condominio."

        areas_list = []
        for a in areas:
            fee = f"{currency}{a.get('hourly_rate', 0.0):.2f}" if a.get('hourly_rate', 0.0) > 0 else "Gratuito"
            dep = f" | Garantía: {currency}{a.get('deposit_amount', 0.0):.2f}" if a.get('deposit_amount', 0.0) > 0 else ""
            hours = f"{a.get('open_time', '09:00')} - {a.get('close_time', '22:00')}"
            areas_list.append(
                f"🔹 *{a.get('name')}* ({a.get('type')})\n"
                f"   • Aforo: {a.get('capacity', 0)} personas\n"
                f"   • Costo: {fee}{dep}\n"
                f"   • Horario: {hours}\n"
            )

        areas_str = "\n".join(areas_list)

        # Debt warning if unit is identified and has debt
        debt_warning = ""
        if unit:
            debtors = sm.get_debtors()
            is_debtor = any(d["unit"] == str(unit["id"]) and d["total_debt"] > 0 for d in debtors)
            if is_debtor:
                debt_warning = "\n⚠️ *Nota:* Tu departamento registra valores pendientes. De acuerdo con el reglamento interno, debes estar al día para poder reservar áreas comunales.\n"

        return (
            f"🏢 *ÁREAS COMUNALES DISPONIBLES*\n\n"
            f"{areas_str}\n"
            f"{debt_warning}"
            f"📅 Para solicitar una reserva, puedes hacerlo ingresando al portal del condominio en la pestaña *Áreas Comunales* o contactar a la administración."
        )

    @staticmethod
    def format_certificate_response(
        unit: Dict[str, Any],
        sm: Any,
        base_url: str = ""
    ) -> Tuple[bool, str, Optional[str]]:
        """
        Returns (is_eligible, response_text, certificate_url)
        """
        unit_id = unit["id"]
        owner_name = unit.get("owner", "Propietario")
        currency = sm.config.get("currency", "$")

        debtors = sm.get_debtors()
        debt_entry = next((d for d in debtors if str(d["unit"]) == str(unit_id) and d["total_debt"] > 0), None)

        if debt_entry:
            debt_amt = debt_entry.get("total_debt", 0.0)
            return (
                False,
                f"⚠️ *No es posible emitir el Certificado de No Adeudar.*\n\n"
                f"El Depto *{unit_id}* ({owner_name}) registra un saldo pendiente de *{currency}{debt_amt:.2f}*.\n\n"
                f"Por favor cancela tus valores pendientes y repórtalos por este medio para desbloquear tu certificado oficial.",
                None
            )

        clean_base = base_url.rstrip("/") if base_url else ""
        cert_url = f"{clean_base}/api/units/{unit_id}/no-debt-certificate"

        return (
            True,
            f"📜 *CERTIFICADO DE NO ADEUDAR DISPONIBLE*\n\n"
            f"El Depto *{unit_id}* ({owner_name}) se encuentra al día y libre de gravámenes con el condominio.\n\n"
            f"Puedes descargar tu certificado oficial firmado en PDF aquí:\n"
            f"🔗 {cert_url}\n\n"
            f"_(Este documento cuenta con validez legal para trámites municipales, arriendo y venta)._",
            cert_url
        )

    @staticmethod
    def process_message(
        text: str,
        phone_number: Optional[str],
        sm: Any,
        has_media: bool = False,
        explicit_unit: Optional[str] = None,
        base_url: str = ""
    ) -> Dict[str, Any]:
        """
        Master dispatcher for conversational bot messages.
        Returns a dict with:
        - intent: str
        - unit_identified: bool
        - unit_id: Optional[str]
        - reply_text: str
        - action_url: Optional[str]
        - is_payment: bool
        """
        condo_name = sm.config.get("condo_name", "Condominio Casales San Pedro")
        intent = ResidentBotEngine.classify_intent(text, has_media=has_media)
        unit = ResidentBotEngine.identify_unit(text, phone_number, sm, explicit_unit=explicit_unit)

        if intent == "PAYMENT_REPORT":
            return {
                "intent": "PAYMENT_REPORT",
                "unit_identified": bool(unit),
                "unit_id": unit["id"] if unit else None,
                "unit": unit,
                "reply_text": "",
                "action_url": None,
                "is_payment": True
            }

        if intent == "GREETING_MENU":
            return {
                "intent": "GREETING_MENU",
                "unit_identified": bool(unit),
                "unit_id": unit["id"] if unit else None,
                "unit": unit,
                "reply_text": ResidentBotEngine.format_greeting_menu(condo_name, unit=unit),
                "action_url": None,
                "is_payment": False
            }

        if intent == "CHECK_BALANCE":
            if not unit:
                return {
                    "intent": "CHECK_BALANCE",
                    "unit_identified": False,
                    "unit_id": None,
                    "unit": None,
                    "reply_text": (
                        "🔍 Para consultar tu saldo, por favor indícame tu número de departamento.\n\n"
                        "Ejemplo: *Saldo Depto 106* o *Cuánto debo Depto 701*."
                    ),
                    "action_url": None,
                    "is_payment": False
                }
            return {
                "intent": "CHECK_BALANCE",
                "unit_identified": True,
                "unit_id": unit["id"],
                "unit": unit,
                "reply_text": ResidentBotEngine.format_balance_response(unit, sm),
                "action_url": None,
                "is_payment": False
            }

        if intent == "COMMON_AREAS":
            return {
                "intent": "COMMON_AREAS",
                "unit_identified": bool(unit),
                "unit_id": unit["id"] if unit else None,
                "unit": unit,
                "reply_text": ResidentBotEngine.format_common_areas_response(unit, sm, query_text=text),
                "action_url": None,
                "is_payment": False
            }

        if intent == "CERTIFICATE":
            if not unit:
                return {
                    "intent": "CERTIFICATE",
                    "unit_identified": False,
                    "unit_id": None,
                    "unit": None,
                    "reply_text": (
                        "📜 Para emitir tu Certificado de No Adeudar, indícame tu departamento.\n\n"
                        "Ejemplo: *Certificado Depto 106*."
                    ),
                    "action_url": None,
                    "is_payment": False
                }
            _, cert_reply, cert_url = ResidentBotEngine.format_certificate_response(unit, sm, base_url=base_url)
            return {
                "intent": "CERTIFICATE",
                "unit_identified": True,
                "unit_id": unit["id"],
                "unit": unit,
                "reply_text": cert_reply,
                "action_url": cert_url,
                "is_payment": False
            }

        # UNKNOWN intent
        salutation = f"Hola *{unit.get('owner', 'Residente')}* (Depto {unit.get('id')}). " if unit else "Hola. "
        return {
            "intent": "UNKNOWN",
            "unit_identified": bool(unit),
            "unit_id": unit["id"] if unit else None,
            "unit": unit,
            "reply_text": (
                f"{salutation}No entendí bien tu mensaje.\n\n"
                f"Puedes escribir:\n"
                f"• *Saldo*: Para ver valores pendientes\n"
                f"• *Áreas*: Para ver amenidades y horarios\n"
                f"• *Certificado*: Para certificado de no adeudar\n"
                f"• O enviar la foto de tu comprobante bancario para registrar tu pago."
            ),
            "action_url": None,
            "is_payment": False
        }
