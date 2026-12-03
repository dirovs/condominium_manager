from typing import Optional
from pydantic import BaseModel

# ==============================================================================
# Pydantic Request & Response Schemas for CondoManager
# ==============================================================================

class ExpenseCreate(BaseModel):
    date: str
    category: str
    description: str
    amount: float

class ExpenseUpdate(BaseModel):
    date: str
    category: str
    description: str
    amount: float

class OtherIncomeCreate(BaseModel):
    date: str
    concept: str
    amount: float
    reference: Optional[str] = ""

class OtherIncomeUpdate(BaseModel):
    date: str
    concept: str
    amount: float
    reference: Optional[str] = ""

class ChargeCreate(BaseModel):
    unit: str
    type: str
    description: str
    amount: float
    issue_date: Optional[str] = None

class ChargeUpdate(BaseModel):
    amount: float
    description: str
    reference: Optional[str] = None
    payment_date: Optional[str] = None
    auto_reconcile: Optional[bool] = True

class AliquotUpdate(BaseModel):
    amount: Optional[float] = None
    reference: Optional[str] = None
    payment_date: Optional[str] = None
    auto_reconcile: Optional[bool] = True
    late_fee: Optional[float] = None

class AliquotEmitRequest(BaseModel):
    month: str
    year: int
    unit_id: Optional[str] = None
    amount: Optional[float] = None

class BankTransactionUpdate(BaseModel):
    reference: str
    date: Optional[str] = None
    amount: Optional[float] = None
    detail: Optional[str] = None

class BankTransactionCreate(BaseModel):
    date: str
    reference: str
    amount: float
    detail: str

class ReconcileManual(BaseModel):
    id: str  # Aliquot ID or Charge ID
    type: str  # 'aliquot' or 'charge'
    reference: str
    payment_date: str
    late_fee: Optional[float] = 0.0
    amount: Optional[float] = None
    receipt_recipient: Optional[str] = "inquilino"
    surplus_destination: Optional[str] = "future_aliquots"

class ReconcilePair(BaseModel):
    payment_id: str
    payment_type: str
    bank_reference: str
    receipt_recipient: Optional[str] = "inquilino"

class UndoPaymentRequest(BaseModel):
    id: str
    type: str  # 'aliquot' or 'charge'

class InitialBalanceUpdate(BaseModel):
    initial_bank_balance: float
    initial_reserve_fund: Optional[float] = 0.0
    cut_off_date: Optional[str] = ""
    description: Optional[str] = "Saldo inicial de apertura de cuentas"
    notes: Optional[str] = ""

class SettingsUpdate(BaseModel):
    spreadsheet_id: str
    google_credentials_json: str
    use_google_sheets: bool
    late_fee_day: int
    late_fee_amount: float
    initial_bank_balance: Optional[float] = 0.0
    default_aliquot_base: Optional[float] = 70.0
    smtp_host: Optional[str] = ""
    smtp_port: Optional[int] = 587
    smtp_user: Optional[str] = ""
    smtp_password: Optional[str] = ""
    smtp_from: Optional[str] = ""
    twilio_sid: Optional[str] = ""
    twilio_token: Optional[str] = ""
    twilio_whatsapp_from: Optional[str] = ""
    whatsapp_provider: Optional[str] = "simulated"
    meta_wa_token: Optional[str] = ""
    meta_wa_phone_number_id: Optional[str] = ""
    meta_wa_verify_token: Optional[str] = ""
    meta_wa_business_account_id: Optional[str] = ""
    directive_president: Optional[str] = ""
    directive_treasurer: Optional[str] = ""
    condo_name: Optional[str] = "Condominio El Mirador"
    condo_address: Optional[str] = ""
    condo_ruc: Optional[str] = ""
    exonerate_directiva: Optional[bool] = False
    receipt_recipient_type: Optional[str] = "inquilino"
    reserve_fund_percentage: Optional[float] = 5.0
    app_mode: Optional[str] = "produccion"
    db_type: Optional[str] = "sqlite"
    db_host: Optional[str] = ""
    db_port: Optional[int] = 5432
    db_user: Optional[str] = ""
    db_password: Optional[str] = ""
    db_name: Optional[str] = ""
    db_custom_url: Optional[str] = ""

class BoardMemberCreate(BaseModel):
    unit_id: str
    name: str
    role: str

class UnitCreate(BaseModel):
    id: str
    building_id: Optional[str] = "TORRE-6"
    floor: Optional[int] = 1
    aliquot_percentage: Optional[float] = 0.0
    owner: str
    cedula_owner: Optional[str] = ""
    phone1: Optional[str] = ""
    email1: Optional[str] = ""
    tenant: Optional[str] = ""
    cedula_tenant: Optional[str] = ""
    phone2: Optional[str] = ""
    email2: Optional[str] = ""
    aliquot_base: Optional[float] = None
    receipt_recipient_type: Optional[str] = "general"

class BuildingCreate(BaseModel):
    id: str
    name: str
    address: Optional[str] = ""
    floors_count: Optional[int] = 5
    default_aliquot_base: Optional[float] = 25.0
    bank_account: Optional[str] = ""
    notes: Optional[str] = ""

class BuildingUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    floors_count: Optional[int] = None
    default_aliquot_base: Optional[float] = None
    bank_account: Optional[str] = None
    notes: Optional[str] = None

class BuildingBulkUnitsCreate(BaseModel):
    floors: int = 5
    units_per_floor: int = 4
    start_floor: Optional[int] = 1
    prefix: Optional[str] = ""
    aliquot_base: Optional[float] = None

class CommonAreaCreate(BaseModel):
    id: str
    name: str
    building_id: Optional[str] = None
    description: Optional[str] = ""
    capacity: Optional[int] = 30
    rental_fee: Optional[float] = 0.0
    deposit_amount: Optional[float] = 0.0
    opening_time: Optional[str] = "08:00"
    closing_time: Optional[str] = "22:00"
    is_active: Optional[bool] = True
    requires_approval: Optional[bool] = True
    allow_debtors: Optional[bool] = False
    rules_text: Optional[str] = ""

class CommonAreaUpdate(BaseModel):
    name: Optional[str] = None
    building_id: Optional[str] = None
    description: Optional[str] = None
    capacity: Optional[int] = None
    rental_fee: Optional[float] = None
    deposit_amount: Optional[float] = None
    opening_time: Optional[str] = None
    closing_time: Optional[str] = None
    is_active: Optional[bool] = None
    requires_approval: Optional[bool] = None
    allow_debtors: Optional[bool] = None
    rules_text: Optional[str] = None

class CommonAreaReservationCreate(BaseModel):
    common_area_id: str
    unit_id: str
    date: str  # YYYY-MM-DD
    start_time: str  # HH:MM
    end_time: str  # HH:MM
    guest_count: Optional[int] = 1
    event_type: Optional[str] = "Reunión"
    reserved_by: Optional[str] = ""
    notes: Optional[str] = ""

class CommonAreaReservationStatusUpdate(BaseModel):
    status: str  # 'Aprobada', 'Rechazada', 'Cancelada', 'Finalizada'
    admin_response: Optional[str] = ""


class LoginRequest(BaseModel):
    cedula: Optional[str] = ""
    email: Optional[str] = ""
    role: Optional[str] = ""
    username: Optional[str] = ""
    identifier: Optional[str] = ""
    password: Optional[str] = ""

class RequestTempPasswordRequest(BaseModel):
    cedula: Optional[str] = ""
    email: Optional[str] = ""
    role: Optional[str] = ""
    identifier: Optional[str] = ""

class ResetPasswordRequest(BaseModel):
    cedula: Optional[str] = ""
    role: Optional[str] = ""
    identifier: Optional[str] = ""
    temp_password: str
    new_password: str

class AdminRegisterRequest(BaseModel):
    cedula: str
    email: str
    name: str
    password: str

class ReceiptResend(BaseModel):
    id: str
    type: str

class EmailTestRequest(BaseModel):
    recipient_email: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = None
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from: Optional[str] = None

class ReviewQueueApproveRequest(BaseModel):
    bank_reference: str
    payment_date: Optional[str] = None
    amount: Optional[float] = None
    late_fee: Optional[float] = None
    receipt_recipient: Optional[str] = "inquilino"
    surplus_destination: Optional[str] = "future_aliquots"

class ReviewQueueRejectRequest(BaseModel):
    reason: Optional[str] = "Comprobante no válido o no encontrado en extracto bancario"

class AutoReconcileBatchRequest(BaseModel):
    min_score: Optional[int] = 80
    selected_suggestion_ids: Optional[list[str]] = None

class PettyCashTransactionCreate(BaseModel):
    date: str  # YYYY-MM-DD
    type: str  # "Ingreso" o "Egreso"
    amount: float
    category: Optional[str] = "Varios"
    concept: str
    voucher_no: Optional[str] = ""
    responsible: Optional[str] = "Administración"

class TreasurySummaryResponse(BaseModel):
    total_bank_balance: float
    operating_fund: float
    reserve_fund: float
    petty_cash_balance: float
    reserve_percentage: float
    currency: str


