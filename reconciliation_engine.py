import os
import re
from datetime import datetime
from typing import List, Dict, Any, Optional

class SmartReconciliationEngine:
    """
    Intelligent bank reconciliation engine for condominium administration.
    Applies multi-factor heuristic scoring (amount, voucher reference, unit ID, resident names, cédula, date proximity)
    to match unreconciled bank statement credits with pending aliquots and additional charges.
    """

    @staticmethod
    def normalize_str(s: Any) -> str:
        if s is None:
            return ""
        return str(s).lower().strip()

    @staticmethod
    def extract_unit_candidates(text: str) -> List[str]:
        """
        Extracts potential apartment/unit numbers from transaction descriptions.
        Recognizes prefixes like 'depto', 'dpto', 'unidad', 'alicuota', 'torre', and standalone 2-4 digit codes.
        """
        if not text:
            return []
        candidates = []
        text_clean = text.lower()

        # Matches expressions like 'depto 106', 'dpto. 201', 'unidad 304', 'alicuota 402'
        matches = re.findall(
            r'(?:depto|dpto|dep|departamento|unidad|alicuota|alícuota|torre\s*\d*)\s*[:#\.-]?\s*([a-zA-Z0-9_-]{2,6})\b',
            text_clean
        )
        for m in matches:
            candidates.append(m.upper().strip())

        # Also check for standalone numbers with 2 to 4 digits (e.g. 101, 102, 601, 106)
        num_matches = re.findall(r'\b([1-9]\d{1,3}[a-zA-Z]?)\b', text_clean)
        for m in num_matches:
            val = m.upper().strip()
            if val not in candidates:
                candidates.append(val)

        return candidates

    @classmethod
    def score_match(
        cls,
        bank_tx: Dict[str, Any],
        obligation: Dict[str, Any],
        obligation_type: str,  # "aliquot" or "charge"
        unit_info: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Evaluates compatibility between an unreconciled bank transaction and a pending obligation.
        Returns a score (0 to 100), confidence level, and list of human-readable matching reasons.
        """
        b_amount = float(bank_tx.get("amount", 0.0) or 0.0)
        b_ref = cls.normalize_str(bank_tx.get("reference", ""))
        b_detail = cls.normalize_str(bank_tx.get("detail", ""))
        b_date = str(bank_tx.get("date", "")).strip()

        o_amount = float(obligation.get("amount", 0.0) or 0.0)
        o_late_fee = float(obligation.get("late_fee", 0.0) or 0.0)
        o_ref = cls.normalize_str(obligation.get("reference", ""))
        o_unit = str(obligation.get("unit", "")).strip().upper()
        o_slip_date = str(obligation.get("payment_date", "")).strip()

        score = 0
        reasons = []

        # 1. AMOUNT MATCHING (Max 50 pts)
        expected_total = round(o_amount + o_late_fee, 2)
        expected_base = round(o_amount, 2)
        diff_total = abs(b_amount - expected_total)
        diff_base = abs(b_amount - expected_base)

        if diff_total < 0.01:
            score += 50
            if o_late_fee > 0:
                reasons.append(f"Monto exacto alícuota + recargo por mora (${expected_total:.2f})")
            else:
                reasons.append(f"Monto exacto de la cuota (${b_amount:.2f})")
        elif diff_base < 0.01:
            score += 45
            reasons.append(f"Monto exacto valor base (${b_amount:.2f})")
        elif 0 < b_amount < expected_total:
            # Viable partial payment / abono
            score += 25
            reasons.append(f"Monto viable como abono parcial (${b_amount:.2f} de ${expected_total:.2f})")
        else:
            # Significant mismatch
            score -= 35

        # 2. REFERENCE MATCHING (Max 40 pts)
        if b_ref and o_ref and len(b_ref) >= 3 and len(o_ref) >= 3:
            if b_ref == o_ref:
                score += 40
                reasons.append(f"Número de referencia/comprobante idéntico ({b_ref})")
            elif b_ref in o_ref or o_ref in b_ref:
                score += 35
                reasons.append(f"Referencia bancaria contiene coincidencia ({b_ref})")
            elif len(b_ref) >= 4 and len(o_ref) >= 4 and (b_ref[-4:] == o_ref[-4:] or b_ref[-6:] == o_ref[-6:]):
                score += 30
                reasons.append(f"Últimos dígitos de comprobante coinciden ({b_ref[-4:]})")

        # 3. CONCEPT / DETAIL & RESIDENT MATCHING (Max 40 pts)
        if b_detail:
            mentioned_units = cls.extract_unit_candidates(b_detail)
            if o_unit in mentioned_units:
                score += 35
                reasons.append(f"Detalle bancario menciona directamente Depto {o_unit}")

            if unit_info:
                owner = cls.normalize_str(unit_info.get("owner", ""))
                tenant = cls.normalize_str(unit_info.get("tenant", ""))
                ced_owner = cls.normalize_str(unit_info.get("cedula_owner", ""))
                ced_tenant = cls.normalize_str(unit_info.get("cedula_tenant", ""))

                # Check cédula match
                if (ced_owner and len(ced_owner) >= 6 and ced_owner in b_detail) or \
                   (ced_tenant and len(ced_tenant) >= 6 and ced_tenant in b_detail):
                    score += 40
                    reasons.append("Cédula de identidad del residente verificada en el detalle bancario")

                # Check surname / name tokens
                for person in [owner, tenant]:
                    if person:
                        tokens = [t for t in person.split() if len(t) >= 4]
                        matched_tokens = [t for t in tokens if t in b_detail]
                        if matched_tokens:
                            score += 25
                            reasons.append(f"Titular identificado en transferencia ({', '.join(matched_tokens).title()})")
                            break

        # 4. DATE PROXIMITY (Max 15 pts)
        date_target = o_slip_date if o_slip_date else ""
        if b_date and date_target:
            try:
                dt_bank = datetime.strptime(b_date[:10], "%Y-%m-%d")
                dt_target = datetime.strptime(date_target[:10], "%Y-%m-%d")
                days_diff = abs((dt_bank - dt_target).days)
                if days_diff == 0:
                    score += 15
                    reasons.append("Misma fecha que el comprobante registrado")
                elif days_diff <= 3:
                    score += 10
                    reasons.append(f"Fecha bancaria muy cercana (ventana de {days_diff} día(s))")
                elif days_diff <= 7:
                    score += 5
                    reasons.append("Fecha dentro de la misma semana")
            except Exception:
                pass

        final_score = max(0, min(100, score))
        if final_score >= 80:
            confidence_level = "Alta"
        elif final_score >= 50:
            confidence_level = "Media"
        else:
            confidence_level = "Baja"

        return {
            "score": final_score,
            "confidence_level": confidence_level,
            "reasons": reasons
        }

    @classmethod
    def generate_suggestions(cls, sm) -> List[Dict[str, Any]]:
        """
        Scans all unreconciled bank transactions against pending aliquots and additional charges.
        Returns candidate suggestions sorted by score descending.
        """
        unreconciled_txs = [
            b for b in sm.data.get("bank_statement", [])
            if not b.get("reconciled") and float(b.get("amount", 0.0) or 0.0) > 0
        ]
        if not unreconciled_txs:
            return []

        # Units index
        units_by_id = {str(u["id"]).strip().upper(): u for u in sm.data.get("units", [])}

        # Pending obligations
        pending_aliquots = [
            a for a in sm.data.get("aliquots", [])
            if a.get("status") in ["Pendiente", "Validación Manual"]
        ]
        pending_charges = [
            c for c in sm.data.get("additional_charges", [])
            if c.get("status") in ["Pendiente", "Validación Manual"]
        ]

        suggestions = []
        assigned_targets = set()  # prevent pairing multiple bank txs to the exact same obligation in suggestions

        for b_idx, tx in enumerate(unreconciled_txs):
            best_match = None
            best_score = -1

            # Check aliquots
            for a in pending_aliquots:
                target_key = f"aliquot_{a['id']}"
                if target_key in assigned_targets:
                    continue

                u_info = units_by_id.get(str(a.get("unit", "")).strip().upper())
                scored = cls.score_match(tx, a, "aliquot", u_info)

                if scored["score"] > best_score and scored["score"] >= 45:
                    best_score = scored["score"]
                    best_match = {
                        "id": f"sug_a_{b_idx}_{a['id']}",
                        "score": scored["score"],
                        "confidence_level": scored["confidence_level"],
                        "reasons": scored["reasons"],
                        "bank_transaction": {
                            "reference": str(tx.get("reference", "")),
                            "date": str(tx.get("date", "")),
                            "amount": float(tx.get("amount", 0.0)),
                            "detail": str(tx.get("detail", ""))
                        },
                        "target_type": "aliquot",
                        "target_id": a["id"],
                        "unit": a["unit"],
                        "concept": f"Alícuota {a.get('month', '')} {a.get('year', '')}",
                        "expected_amount": float(a.get("amount", 0.0)) + float(a.get("late_fee", 0.0)),
                        "resident_name": u_info.get("owner", "") if u_info else a.get("owner", ""),
                        "comprobante_url": a.get("comprobante_url", "")
                    }

            # Check charges
            for c in pending_charges:
                target_key = f"charge_{c['id']}"
                if target_key in assigned_targets:
                    continue

                u_info = units_by_id.get(str(c.get("unit", "")).strip().upper())
                scored = cls.score_match(tx, c, "charge", u_info)

                if scored["score"] > best_score and scored["score"] >= 45:
                    best_score = scored["score"]
                    best_match = {
                        "id": f"sug_c_{b_idx}_{c['id']}",
                        "score": scored["score"],
                        "confidence_level": scored["confidence_level"],
                        "reasons": scored["reasons"],
                        "bank_transaction": {
                            "reference": str(tx.get("reference", "")),
                            "date": str(tx.get("date", "")),
                            "amount": float(tx.get("amount", 0.0)),
                            "detail": str(tx.get("detail", ""))
                        },
                        "target_type": "charge",
                        "target_id": c["id"],
                        "unit": c["unit"],
                        "concept": f"{c.get('type', 'Cargo Extra')}: {c.get('description', '')}",
                        "expected_amount": float(c.get("amount", 0.0)),
                        "resident_name": u_info.get("owner", "") if u_info else "",
                        "comprobante_url": c.get("comprobante_url", "")
                    }

            if best_match:
                assigned_targets.add(f"{best_match['target_type']}_{best_match['target_id']}")
                suggestions.append(best_match)

        # Sort descending by score
        suggestions.sort(key=lambda x: x["score"], reverse=True)
        return suggestions

    @classmethod
    def execute_batch_reconcile(
        cls,
        sm,
        min_score: int = 80,
        selected_ids: Optional[List[str]] = None,
        receipts_dir: str = "receipts"
    ) -> Dict[str, Any]:
        """
        Executes automatic reconciliation for suggestions satisfying minimum score or explicitly selected IDs.
        """
        suggestions = cls.generate_suggestions(sm)
        if selected_ids:
            sel_set = set(selected_ids)
            filtered_sugs = [s for s in suggestions if s["id"] in sel_set]
        else:
            filtered_sugs = [s for s in suggestions if s["score"] >= min_score]

        if not filtered_sugs:
            return {
                "status": "success",
                "reconciled_count": 0,
                "total_amount": 0.0,
                "message": "No se encontraron sugerencias que cumplan el criterio de puntuación."
            }

        reconciled_count = 0
        total_amount = 0.0
        details = []

        for sug in filtered_sugs:
            target_type = sug["target_type"]
            target_id = sug["target_id"]
            b_tx = sug["bank_transaction"]
            b_ref = b_tx["reference"]
            b_date = b_tx["date"]
            b_amt = b_tx["amount"]
            unit = sug["unit"]

            try:
                if target_type == "aliquot":
                    # Find aliquot in sm.data
                    aliquot = next((a for a in sm.data.get("aliquots", []) if a["id"] == target_id), None)
                    if not aliquot or aliquot.get("status") == "Pagado":
                        continue

                    # Execute reconciliation
                    res = sm.reconcile_payment(
                        unit=unit,
                        month=aliquot["month"],
                        year=int(aliquot["year"]),
                        amount=b_amt,
                        reference=b_ref,
                        payment_date=b_date,
                        late_fee=aliquot.get("late_fee"),
                        reset_existing=True,
                        surplus_destination="future_aliquots"
                    )

                    # Mark bank statement transaction as reconciled
                    for b in sm.data.get("bank_statement", []):
                        if str(b.get("reference", "")).strip() == b_ref.strip():
                            b["reconciled"] = True
                            break

                    # Generate PDF receipt
                    dest_pdf = os.path.join(receipts_dir, f"recibo_{aliquot['id']}.pdf")
                    receipt_no = f"REC-AL-{aliquot['id']}"
                    recipient_name = sm.get_receipt_recipient_name(unit)
                    concept = f"Pago de Alícuota Ordinaria - Mes: {aliquot['month']} / {aliquot['year']}"
                    aliquot_base = float(aliquot.get("amount", 70.0))
                    aliquot_late_fee = float(aliquot.get("late_fee", 0.0))

                    try:
                        from receipt_processor import ReceiptProcessor
                        ReceiptProcessor.generate_receipt_pdf(
                            dest_path=dest_pdf,
                            receipt_no=receipt_no,
                            date_str=b_date,
                            unit=unit,
                            resident_name=recipient_name,
                            concept=concept,
                            amount=b_amt,
                            reference=b_ref,
                            payment_type="Transferencia Bancaria",
                            aliquot_base=aliquot_base,
                            late_fee=aliquot_late_fee,
                            aliquot_month=aliquot["month"],
                            aliquot_year=int(aliquot["year"]),
                            notes=f"Auto-conciliado inteligentemente (Certeza: {sug['score']}%)"
                        )
                    except Exception as err:
                        print(f"[AutoReconcile] Error generating receipt PDF: {err}")

                    reconciled_count += 1
                    total_amount += b_amt
                    details.append({
                        "type": "aliquot",
                        "unit": unit,
                        "reference": b_ref,
                        "amount": b_amt,
                        "score": sug["score"]
                    })

                elif target_type == "charge":
                    charge = next((c for c in sm.data.get("additional_charges", []) if c["id"] == target_id), None)
                    if not charge or charge.get("status") == "Pagado":
                        continue

                    res = sm.reconcile_charge_payment(
                        charge_id=charge["id"],
                        amount=b_amt,
                        reference=b_ref,
                        payment_date=b_date,
                        reset_existing=True
                    )

                    for b in sm.data.get("bank_statement", []):
                        if str(b.get("reference", "")).strip() == b_ref.strip():
                            b["reconciled"] = True
                            break

                    dest_pdf = os.path.join(receipts_dir, f"recibo_charge_{charge['id']}.pdf")
                    receipt_no = f"REC-AC-{charge['id']}"
                    recipient_name = sm.get_receipt_recipient_name(unit)
                    concept = f"Pago de Cargo Adicional: {charge.get('description', '')}"

                    try:
                        from receipt_processor import ReceiptProcessor
                        ReceiptProcessor.generate_receipt_pdf(
                            dest_path=dest_pdf,
                            receipt_no=receipt_no,
                            date_str=b_date,
                            unit=unit,
                            resident_name=recipient_name,
                            concept=concept,
                            amount=b_amt,
                            reference=b_ref,
                            payment_type="Transferencia Bancaria",
                            notes=f"Auto-conciliado inteligentemente (Certeza: {sug['score']}%)"
                        )
                    except Exception as err:
                        print(f"[AutoReconcile] Error generating receipt PDF: {err}")

                    reconciled_count += 1
                    total_amount += b_amt
                    details.append({
                        "type": "charge",
                        "unit": unit,
                        "reference": b_ref,
                        "amount": b_amt,
                        "score": sug["score"]
                    })

            except Exception as e:
                print(f"[AutoReconcile] Error reconciling suggestion {sug['id']}: {e}")

        sm.sync()

        return {
            "status": "success",
            "reconciled_count": reconciled_count,
            "total_amount": round(total_amount, 2),
            "details": details,
            "message": f"Se auto-conciliaron exitosamente {reconciled_count} pago(s) por un total de ${total_amount:.2f}."
        }
