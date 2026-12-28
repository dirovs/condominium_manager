// CondoManager - Frontend Logic
// Integrates statistics, charts, tables, forms, and WhatsApp simulator.

function getAuthToken() {
    if (currentUser && (currentUser.access_token || currentUser.token)) {
        return currentUser.access_token || currentUser.token;
    }
    try {
        const saved = JSON.parse(localStorage.getItem('currentUser'));
        if (saved && (saved.access_token || saved.token)) {
            return saved.access_token || saved.token;
        }
    } catch (e) {}
    return null;
}

function getAuthUrl(url) {
    if (!url) return url;
    const token = getAuthToken();
    if (!token) return url;
    if (url.includes('token=')) return url;
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}token=${encodeURIComponent(token)}`;
}
window.getAuthUrl = getAuthUrl;

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
window.escapeHtml = escapeHtml;

function formatMoney(amount, currency = '$') {
    const num = Number(amount) || 0;
    return `${currency} ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
window.formatMoney = formatMoney;

function getTableSkeletonHtml(cols = 5, rows = 4) {
    let html = '';
    for (let r = 0; r < rows; r++) {
        html += '<tr>';
        for (let c = 0; c < cols; c++) {
            const width = c === 0 ? '60px' : (c === cols - 1 ? '100px' : '130px');
            html += `<td><span class="skeleton-box" style="width: ${width}; height: 18px;"></span></td>`;
        }
        html += '</tr>';
    }
    return html;
}
window.getTableSkeletonHtml = getTableSkeletonHtml;


// Intercept fetch globally to pass Authorization Bearer and X-User-Role headers
const originalFetch = window.fetch;
window.fetch = async function(url, options) {
    options = options || {};
    options.headers = options.headers || {};
    
    const token = getAuthToken();
    const role = currentUser ? currentUser.role : null;

    if (options.headers instanceof Headers) {
        if (token && !options.headers.has('Authorization')) {
            options.headers.set('Authorization', `Bearer ${token}`);
        }
        if (role && !options.headers.has('X-User-Role')) {
            options.headers.set('X-User-Role', role);
        }
    } else if (Array.isArray(options.headers)) {
        if (token) options.headers.push(['Authorization', `Bearer ${token}`]);
        if (role) options.headers.push(['X-User-Role', role]);
    } else {
        if (token && !options.headers['Authorization']) {
            options.headers['Authorization'] = `Bearer ${token}`;
        }
        if (role && !options.headers['X-User-Role']) {
            options.headers['X-User-Role'] = role;
        }
    }

    const response = await originalFetch(url, options);
    if (response.status === 401 && typeof url === 'string' && !url.includes('/api/auth/')) {
        console.warn('Sesión no autorizada o token expirado (401). Cerrando sesión...');
        if (typeof logoutUser === 'function') {
            logoutUser();
        }
    }
    return response;
};

let currentTab = 'resumen';
let summaryStats = {};
let aliquotsData = [];
let expensesData = [];
let otherIncomesData = [];
let boardMembersData = [];
let debtorsData = [];
let additionalChargesData = [];
let bankStatementData = [];
let settingsData = {};
let unitsData = [];
let buildingsData = [];
let commonAreasData = [];
let reservationsData = [];
let selectedBuildingFilter = "";
let editingBuildingId = null;
let editingCommonAreaId = null;
let unitsSortKey = 'id';
let unitsSortAsc = true;
let editingUnitId = null;
let editingExpenseId = null;
let editingOtherIncomeId = null;

// Pagination variables
let aliquotsPage = 1;
const aliquotsLimit = 10;
let expensesPage = 1;
const expensesLimit = 10;
let otherIncomesPage = 1;
const otherIncomesLimit = 10;
let bankPage = 1;
const bankLimit = 10;


// Charts instances
let cashflowChart = null;
let expensesChart = null;

// File Upload variables
let attachedFile = null;
let uploadingAliquotId = null;

// Interactive reconciliation state
let selectedPayment = null; 
let selectedBankTx = null;
let statementUploadedFile = null;

// Phase 2: Treasury and Smart Auto-Reconciliation state
let smartSuggestionsData = [];
let treasuryData = {};
let pettyCashData = [];

// Global User state
let currentUser = null;

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    // Initialise Lucide Icons
    lucide.createIcons();
    
    // Set default dates to forms
    const todayStr = new Date().toISOString().split('T')[0];
    document.getElementById('expense-date').value = todayStr;
    document.getElementById('bank-date').value = todayStr;
    document.getElementById('other-income-date').value = todayStr;
    const pettyDateEl = document.getElementById('petty-date');
    if (pettyDateEl) pettyDateEl.value = todayStr;
    
    // Tab Switching
    document.querySelectorAll('.top-nav .nav-item').forEach(item => {
        item.addEventListener('click', () => {
            const targetTab = item.getAttribute('data-tab');
            switchTab(targetTab);
        });
    });

    // Submenu accordion toggle in sidebar navigation
    document.querySelectorAll('.submenu-trigger').forEach(trigger => {
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const parent = trigger.closest('.has-submenu');
            if (parent) {
                parent.classList.toggle('mobile-open');
            }
        });
    });

    // Close modals on clicking outside of modal-content
    window.addEventListener('click', (event) => {
        if (event.target.classList.contains('modal')) {
            event.target.classList.remove('open');
        }
        const dropdown = document.getElementById('profile-dropdown');
        if (dropdown && !event.target.closest('.user-profile')) {
            dropdown.style.display = 'none';
        }
    });

    // Close mobile drawer on Escape key
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            toggleNavDrawer(false);
        }
    });

    // Form Event Listeners
    document.getElementById('form-add-expense').addEventListener('submit', handleAddExpense);
    document.getElementById('form-add-other-income').addEventListener('submit', handleAddOtherIncome);
    document.getElementById('form-add-board-member').addEventListener('submit', handleAddBoardMember);
    document.getElementById('form-add-charge').addEventListener('submit', handleAddCharge);
    document.getElementById('form-add-bank').addEventListener('submit', handleAddBankTransaction);
    document.getElementById('form-settings-google').addEventListener('submit', handleSaveGoogleSettings);
    document.getElementById('form-settings-rules').addEventListener('submit', handleSaveRulesSettings);
    document.getElementById('form-whatsapp-chat').addEventListener('submit', handleSendWhatsapp);
    document.getElementById('form-reconcile-manual').addEventListener('submit', handleSubmitManualValidation);
    document.getElementById('form-upload-receipt-manual').addEventListener('submit', handleUploadReceiptManual);
    document.getElementById('form-add-unit').addEventListener('submit', handleAddUnit);
    document.getElementById('form-settings-initial-balance').addEventListener('submit', handleSaveInitialBalance);
    document.getElementById('form-add-initial-debt').addEventListener('submit', handleAddInitialDebt);
    document.getElementById('form-edit-charge').addEventListener('submit', handleEditChargeSubmit);
    document.getElementById('form-edit-aliquot').addEventListener('submit', handleEditAliquotSubmit);
    document.getElementById('form-edit-bank-transaction').addEventListener('submit', handleEditBankTransactionSubmit);
    document.getElementById('form-settings-notifications').addEventListener('submit', handleSaveNotificationSettings);
    document.getElementById('btn-test-smtp')?.addEventListener('click', handleTestSmtpConnection);
    document.getElementById('form-settings-database').addEventListener('submit', handleSaveDatabaseSettings);
    
    // Config change visibility toggles
    document.getElementById('config-whatsapp-provider').addEventListener('change', toggleWhatsappSettingsVisibility);
    document.getElementById('config-db-type').addEventListener('change', toggleDatabaseSettingsVisibility);
    
    // Board Member Exoneration Checkbox Auto-Save
    document.getElementById('config-exonerate-directiva').addEventListener('change', async function() {
        const exonerate_directiva = this.checked;
        const res = await saveSettings({ exonerate_directiva });
        if (res && res.ok) {
            showToast(`Regla de exoneración ${exonerate_directiva ? 'activada' : 'desactivada'} correctamente.`);
            loadAllData();
        } else {
            showToast("Error al guardar regla de exoneración.", "error");
            this.checked = !exonerate_directiva;
        }
    });
    
    // Attached file listener
    document.getElementById('chat-file-upload').addEventListener('change', handleFileSelected);
    
    // Search Aliquots Listener
    document.getElementById('filter-aliquot-search').addEventListener('input', () => {
        aliquotsPage = 1;
        renderAliquotsTable();
    });
    document.getElementById('filter-aliquot-month').addEventListener('change', () => {
        aliquotsPage = 1;
        renderAliquotsTable();
    });
    document.getElementById('filter-aliquot-year').addEventListener('change', () => {
        aliquotsPage = 1;
        renderAliquotsTable();
    });
    document.getElementById('filter-aliquot-status').addEventListener('change', () => {
        aliquotsPage = 1;
        renderAliquotsTable();
    });

    // Initialize Drag & Drop statement upload
    initStatementUpload();

    // Session Checking & URL Actions
    const urlParams = new URLSearchParams(window.location.search);
    const action = urlParams.get('action');
    if (action === 'reset') {
        const cedula = urlParams.get('cedula');
        const role = urlParams.get('role');
        document.getElementById('reset-cedula').value = cedula;
        document.getElementById('reset-role').value = role;
        toggleLoginScreen(true);
        setLoginMode('reset');
    } else {
        currentUser = JSON.parse(localStorage.getItem('currentUser'));
        if (currentUser) {
            const token = currentUser.access_token || currentUser.token;
            if (token) {
                document.cookie = `access_token=${encodeURIComponent(token)}; path=/; max-age=86400; SameSite=Lax`;
            }
            toggleLoginScreen(false);
            applyRoleAccess(currentUser);
            loadAllData();
        } else {
            toggleLoginScreen(true);
            onLoginRoleChange();
        }
    }
});

// Toast Notifications Helper
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = 'check-circle';
    if (type === 'warning') icon = 'alert-triangle';
    if (type === 'error') icon = 'alert-circle';
    
    toast.innerHTML = `
        <i data-lucide="${icon}"></i>
        <div>${message}</div>
    `;
    container.appendChild(toast);
    lucide.createIcons();
    
    setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s ease forwards';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Responsive Mobile/Tablet Drawer Toggle
function toggleNavDrawer(forceOpen) {
    const appContainer = document.querySelector('.app-container');
    const sidebarNav = document.getElementById('sidebar-nav');
    const navMenu = document.getElementById('main-nav-menu');
    const backdrop = document.getElementById('nav-drawer-backdrop');
    const target = sidebarNav || navMenu;
    if (!target) return;

    // Desktop mode (> 1024px): toggle collapsible sidebar only on explicit toggle
    if (window.innerWidth > 1024) {
        if (typeof forceOpen !== 'boolean' && appContainer) {
            appContainer.classList.toggle('sidebar-collapsed');
        }
        return;
    }

    // Mobile/Tablet drawer mode (<= 1024px)
    const isOpen = typeof forceOpen === 'boolean' ? forceOpen : !target.classList.contains('open');
    if (isOpen) {
        if (sidebarNav) sidebarNav.classList.add('open');
        if (navMenu) navMenu.classList.add('open');
        if (backdrop) backdrop.classList.add('open');
        if (window.lucide) lucide.createIcons();
    } else {
        if (sidebarNav) sidebarNav.classList.remove('open');
        if (navMenu) navMenu.classList.remove('open');
        if (backdrop) backdrop.classList.remove('open');
    }
}
window.toggleNavDrawer = toggleNavDrawer;

// Auto-sync sidebar/drawer state when resizing viewport
window.addEventListener('resize', () => {
    if (window.innerWidth > 1024) {
        const sidebarNav = document.getElementById('sidebar-nav');
        const navMenu = document.getElementById('main-nav-menu');
        const backdrop = document.getElementById('nav-drawer-backdrop');
        if (sidebarNav) sidebarNav.classList.remove('open');
        if (navMenu) navMenu.classList.remove('open');
        if (backdrop) backdrop.classList.remove('open');
    }
});

// Switch Tabs
function switchTab(tabId) {
    // Close mobile drawer if open
    toggleNavDrawer(false);

    if (currentUser && (currentUser.role === 'owner' || currentUser.role === 'tenant')) {
        tabId = 'mis-finanzas';
    }

    // Update active nav item
    document.querySelectorAll('.top-nav .nav-item').forEach(item => {
        item.classList.remove('active');
        if (item.getAttribute('data-tab') === tabId) {
            item.classList.add('active');
        }
    });

    // Handle submenu active parent state
    document.querySelectorAll('.top-nav .nav-menu-item').forEach(menuItem => {
        menuItem.classList.remove('active-parent');
        const activeChild = menuItem.querySelector(`.nav-item[data-tab="${tabId}"]`);
        if (activeChild) {
            menuItem.classList.add('active-parent');
        }
    });

    // Update active content section
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active-tab');
    });
    
    const targetSection = document.getElementById(`tab-${tabId}`);
    if (targetSection) {
        targetSection.classList.add('active-tab');
    }

    currentTab = tabId;
    
    // Update header title
    const titles = {
        'resumen': 'Resumen General',
        'departamentos': 'Directorio de Departamentos',
        'edificios': 'Gestión de Edificios y Torres',
        'areas-comunales': 'Áreas Comunales y Reservas',
        'alicuotas': 'Control de Alícuotas',
        'gastos': 'Registro y Control de Gastos',
        'deudores': 'Control de Deudores y Cargos Adicionales',
        'banco': 'Estado de Cuenta Bancario',
        'reportes': 'Reportes Financieros',
        'whatsapp': 'Procesamiento e Integración WhatsApp',
        'config': 'Configuración del Sistema',
        'audit': 'Bitácora de Auditoría y Seguridad',
        'admins': 'Gestión de Administradores',
        'mis-finanzas': 'Mis Finanzas y Pagos'
    };
    const title = titles[tabId] || 'CondoManager';
    const vt = document.getElementById('view-title');
    if (vt) vt.innerText = title;
    const vtm = document.getElementById('view-title-main');
    if (vtm) vtm.innerText = title;

    // Load tab-specific views
    if (tabId === 'edificios') {
        renderBuildingsTable();
    }
    if (tabId === 'areas-comunales') {
        renderCommonAreasGrid();
        renderReservationsTable();
    }
    // Load admin list when switching to admins tab
    if (tabId === 'admins') {
        loadAdmins();
    }
    // Render condomino obligations list when switching to mis-finanzas
    if (tabId === 'mis-finanzas') {
        renderMyObligations();
    }
    // Initialize reports tab
    if (tabId === 'reportes') {
        initReportesTab();
    }
    // Load treasury and smart suggestions when switching to banco tab
    if (tabId === 'banco') {
        fetchTreasurySummary();
        fetchReconciliationSuggestions();
    }
    // Load audit logs and stats when switching to audit tab
    if (tabId === 'audit') {
        loadAuditStats();
        loadAuditLogs();
    }
    // Load backups when switching to config tab
    if (tabId === 'config') {
        loadBackupsList();
    }
}

// Modal Control Helpers
function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.add('open');
    }
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('open');
        
        if (modalId === 'modal-add-expense') {
            editingExpenseId = null;
            const titleEl = document.getElementById('modal-expense-title');
            const btnEl = document.getElementById('btn-submit-expense');
            if (titleEl) titleEl.innerText = "Registrar Nuevo Gasto";
            if (btnEl) btnEl.innerText = "Registrar Gasto";
            document.getElementById('form-add-expense').reset();
            const todayStr = new Date().toISOString().split('T')[0];
            document.getElementById('expense-date').value = todayStr;
        }
        if (modalId === 'modal-add-other-income') {
            editingOtherIncomeId = null;
            const titleEl = document.getElementById('modal-other-income-title');
            const btnEl = document.getElementById('btn-submit-other-income');
            if (titleEl) titleEl.innerText = "Registrar Otro Ingreso (General)";
            if (btnEl) btnEl.innerText = "Registrar Ingreso";
            document.getElementById('form-add-other-income').reset();
            const todayStr = new Date().toISOString().split('T')[0];
            document.getElementById('other-income-date').value = todayStr;
            document.getElementById('other-income-reference').value = "";
        }
    }
}

// Fetch all APIs
async function loadAllData() {
    try {
        await fetchSummary();
        await fetchSettings();
        await fetchBuildings();
        await fetchUnits();
        await fetchCommonAreas();
        await fetchReservations();
        await fetchAliquots();
        await fetchExpenses();
        await fetchOtherIncomes();
        await fetchBoardMembers();
        await fetchDebtors();
        await fetchAdditionalCharges();
        await fetchBankStatement();
        await fetchTreasurySummary();
        await fetchReconciliationSuggestions();
        await loadNotificationLogs();
        
        // Populate Unit and Building selection lists
        populateUnitDropdowns();
        populateBuildingFilterDropdowns();
        
        // Count manual validations pending for sidebar badge
        updateValidationBadge();
        
        // Build Dashboard Charts
        initCharts();
        
        // Render reconciliation lists
        renderReconciliationLists();
        
        // Load role specific UI data
        if (currentUser && currentUser.role === 'superadmin') {
            await loadAdmins();
        }
        if (currentUser && (currentUser.role === 'owner' || currentUser.role === 'tenant')) {
            renderMyObligations();
        }
    } catch (error) {
        console.error("Error loading data:", error);
        showToast("Error de conexión con el servidor.", "error");
    }
}

async function fetchSummary() {
    const res = await fetch('/api/summary');
    summaryStats = await res.json();
    
    const currency = summaryStats.currency || '$';
    
    if (currentUser && (currentUser.role === 'owner' || currentUser.role === 'tenant')) {
        // Calculate personal stats
        const personalPaid = aliquotsData
            .filter(a => String(a.unit) === String(currentUser.unit_id) && a.status !== 'Exonerado')
            .reduce((sum, a) => {
                let paid = 0;
                if (a.paid_amount && a.paid_amount > 0) {
                    paid = a.paid_amount + (a.status === 'Pagado' ? (a.late_fee || 0) : 0);
                } else if (a.status === 'Pagado') {
                    paid = (a.amount || 0) + (a.late_fee || 0);
                }
                return sum + paid;
            }, 0) +
            additionalChargesData
            .filter(c => String(c.unit) === String(currentUser.unit_id) && c.status !== 'Exonerado')
            .reduce((sum, c) => {
                let paid = 0;
                if (c.paid_amount && c.paid_amount > 0) {
                    paid = c.paid_amount;
                } else if (c.status === 'Pagado') {
                    paid = (c.amount || 0);
                }
                return sum + paid;
            }, 0);

        const personalDebt = aliquotsData
            .filter(a => String(a.unit) === String(currentUser.unit_id) && a.status !== 'Pagado' && a.status !== 'Exonerado')
            .reduce((sum, a) => sum + (a.amount || 0) + (a.late_fee || 0), 0) +
            additionalChargesData
            .filter(c => String(c.unit) === String(currentUser.unit_id) && c.status !== 'Pagado' && c.status !== 'Exonerado')
            .reduce((sum, c) => sum + (c.amount || 0), 0);

        document.getElementById('kpi-revenue').innerText = `${currency}${personalPaid.toFixed(2)}`;
        document.getElementById('kpi-expenses').innerText = `${currency}${summaryStats.total_expenses.toFixed(2)}`;
        document.getElementById('kpi-balance').innerText = `${currency}${summaryStats.net_balance.toFixed(2)}`;
        document.getElementById('kpi-debt').innerText = `${currency}${personalDebt.toFixed(2)}`;
        
        const debtLabel = document.getElementById('kpi-debtors-count');
        if (personalDebt > 0) {
            debtLabel.innerText = `Posee Deudas Pendientes`;
            debtLabel.className = "kpi-label text-red";
        } else {
            debtLabel.innerText = `Al día con el Condominio`;
            debtLabel.className = "kpi-label text-green";
        }
        
        const progressCard = document.querySelector('.progress-card');
        if (progressCard) progressCard.style.display = 'none';
        
        const chartsGrid = document.querySelector('.charts-grid');
        if (chartsGrid) chartsGrid.style.display = 'none';
    } else {
        document.getElementById('kpi-revenue').innerText = `${currency}${summaryStats.total_revenue.toFixed(2)}`;
        document.getElementById('kpi-expenses').innerText = `${currency}${summaryStats.total_expenses.toFixed(2)}`;
        document.getElementById('kpi-balance').innerText = `${currency}${summaryStats.net_balance.toFixed(2)}`;
        document.getElementById('kpi-debt').innerText = `${currency}${summaryStats.total_debt.toFixed(2)}`;
        
        const debtLabel = document.getElementById('kpi-debtors-count');
        debtLabel.innerText = `${summaryStats.debtors_count} Propietarios en Mora`;
        debtLabel.className = "kpi-label";
        
        const progressCard = document.querySelector('.progress-card');
        if (progressCard) progressCard.style.display = 'block';
        
        const chartsGrid = document.querySelector('.charts-grid');
        if (chartsGrid) chartsGrid.style.display = 'grid';
        
        const labelEl = document.getElementById('gauge-month-label');
        if (labelEl && summaryStats.current_month && summaryStats.current_year) {
            labelEl.innerText = `${summaryStats.current_month} ${summaryStats.current_year}`;
        }
        const percentEl = document.getElementById('gauge-percent');
        if (percentEl && summaryStats.current_month_progress !== undefined) {
            percentEl.innerText = `${summaryStats.current_month_progress}%`;
        }
        const fillEl = document.getElementById('gauge-fill');
        if (fillEl && summaryStats.current_month_progress !== undefined) {
            fillEl.style.transform = `rotate(${Math.min(summaryStats.current_month_progress * 1.8, 180)}deg)`;
        }
        const subtitleEl = document.getElementById('gauge-subtitle');
        if (subtitleEl && summaryStats.current_month_paid_count !== undefined) {
            subtitleEl.innerText = `${summaryStats.current_month_paid_count} de ${summaryStats.current_month_total_count} deptos pagados`;
        }
    }
}

async function fetchSettings() {
    const res = await fetch('/api/settings');
    settingsData = await res.json();
    
    // Update Connection Widget
    const widget = document.getElementById('connection-status-widget');
    const dot = widget.querySelector('.status-dot');
    const text = widget.querySelector('.status-text');
    
    if (settingsData.use_google_sheets) {
        widget.className = "connection-status online";
        text.innerText = "Sincronizado: Google Sheets";
    } else {
        widget.className = "connection-status offline";
        text.innerText = "Base Local (Simulada)";
    }
    
    // Populate form fields in Settings Tab
    document.getElementById('config-use-sheets').checked = settingsData.use_google_sheets;
    document.getElementById('config-spreadsheet-id').value = settingsData.spreadsheet_id || "";
    document.getElementById('config-credentials-json').value = settingsData.google_credentials_json || "";
    document.getElementById('config-late-day').value = settingsData.late_fee_day || 15;
    document.getElementById('config-late-amount').value = settingsData.late_fee_amount || 10.00;
    document.getElementById('config-currency').value = settingsData.currency || "$";
    const resPctInput = document.getElementById('config-reserve-percentage');
    if (resPctInput) resPctInput.value = settingsData.reserve_fund_percentage !== undefined ? settingsData.reserve_fund_percentage : 5.0;
    document.getElementById('config-initial-bank-balance').value = settingsData.initial_bank_balance || 0.00;
    document.getElementById('config-default-aliquot').value = settingsData.default_aliquot_base || 70.00;
    document.getElementById('config-exonerate-directiva').checked = !!settingsData.exonerate_directiva;
    document.getElementById('config-receipt-recipient').value = settingsData.receipt_recipient_type || "inquilino";
    document.getElementById('config-app-mode').value = settingsData.app_mode || "produccion";
    
    const condoName = settingsData.condo_name || "Condominio El Mirador";
    document.getElementById('config-condo-name').value = condoName;
    const rucInput = document.getElementById('config-condo-ruc');
    if (rucInput) rucInput.value = settingsData.condo_ruc || "";
    const addrInput = document.getElementById('config-condo-address');
    if (addrInput) addrInput.value = settingsData.condo_address || "";
    
    const chatbotTitle = document.getElementById('chatbot-title');
    if (chatbotTitle) chatbotTitle.innerText = `Asistente Administrativo ${condoName}`;
    const chatbotIntro = document.getElementById('chatbot-intro-message');
    if (chatbotIntro) {
        chatbotIntro.innerHTML = `¡Hola! Soy el asistente virtual del <b>${condoName}</b>. Por favor, envíame los datos de tu comprobante de pago de alícuotas o expensas y adjunta tu comprobante físico (PDF o imagen) para registrarlo de inmediato.`;
    }
    
    // Notifications Settings
    document.getElementById('config-smtp-host').value = settingsData.smtp_host || "";
    document.getElementById('config-smtp-port').value = settingsData.smtp_port || 587;
    document.getElementById('config-smtp-user').value = settingsData.smtp_user || "";
    document.getElementById('config-smtp-password').value = settingsData.smtp_password || "";
    document.getElementById('config-smtp-from').value = settingsData.smtp_from || "";
    document.getElementById('config-twilio-sid').value = settingsData.twilio_sid || "";
    document.getElementById('config-twilio-token').value = settingsData.twilio_token || "";
    document.getElementById('config-twilio-from').value = settingsData.twilio_whatsapp_from || "";
    
    // WhatsApp Provider & Meta Cloud API settings
    const waProvider = settingsData.whatsapp_provider || "simulated";
    document.getElementById('config-whatsapp-provider').value = waProvider;
    document.getElementById('config-meta-token').value = settingsData.meta_wa_token || "";
    document.getElementById('config-meta-phone-id').value = settingsData.meta_wa_phone_number_id || "";
    document.getElementById('config-meta-waba-id').value = settingsData.meta_wa_business_account_id || "";
    document.getElementById('config-meta-verify-token').value = settingsData.meta_wa_verify_token || "";
    
    // Database Settings
    document.getElementById('config-db-type').value = settingsData.db_type || "sqlite";
    document.getElementById('config-db-host').value = settingsData.db_host || "";
    document.getElementById('config-db-port').value = settingsData.db_port || 5432;
    document.getElementById('config-db-user').value = settingsData.db_user || "";
    document.getElementById('config-db-password').value = settingsData.db_password || "";
    document.getElementById('config-db-name').value = settingsData.db_name || "";
    document.getElementById('config-db-custom-url').value = settingsData.db_custom_url || "";
    
    toggleWhatsappSettingsVisibility();
    toggleDatabaseSettingsVisibility();
}

async function fetchAliquots() {
    const res = await fetch('/api/aliquots');
    aliquotsData = await res.json();
    updateAliquotFilterOptions();
    renderAliquotsTable();
    renderRecentPayments();
}

async function fetchExpenses() {
    const res = await fetch('/api/expenses');
    expensesData = await res.json();
    renderExpensesTable();
    renderRecentExpenses();
}

async function fetchOtherIncomes() {
    const res = await fetch('/api/other-incomes');
    otherIncomesData = await res.json();
    renderOtherIncomesTable();
}

async function fetchBoardMembers() {
    const res = await fetch('/api/board-members');
    boardMembersData = await res.json();
    renderBoardMembersTable();
}

async function fetchDebtors() {
    const res = await fetch('/api/debtors');
    debtorsData = await res.json();
    renderDebtorsTable();
}

async function fetchAdditionalCharges() {
    const res = await fetch('/api/additional-charges');
    additionalChargesData = await res.json();
    renderAdditionalChargesTable();
    renderInitialDebtsTable();
}

async function fetchBankStatement() {
    const res = await fetch('/api/bank-statement');
    bankStatementData = await res.json();
    renderBankTransactionsTable();
}

// Update manual validation badge
function updateValidationBadge() {
    const validationCount = aliquotsData.filter(a => a.status === 'Validación Manual').length + 
                            additionalChargesData.filter(c => c.status === 'Validación Manual').length;
    
    const badge = document.getElementById('badge-validation-count');
    if (validationCount > 0) {
        badge.innerText = validationCount;
        badge.style.display = 'block';
    } else {
        badge.style.display = 'none';
    }
}

// Populate Dropdowns with apartments
function populateUnitDropdowns() {
    let uniqueUnits = [];
    if (unitsData && unitsData.length > 0) {
        uniqueUnits = unitsData.map(u => u.id).sort();
    } else {
        uniqueUnits = [...new Set(aliquotsData.map(a => a.unit))].sort();
    }
    
    const dropdowns = [
        document.getElementById('charge-unit'),
        document.getElementById('receipt-manual-unit'),
        document.getElementById('initial-debt-unit'),
        document.getElementById('board-unit'),
        document.getElementById('res-unit-id')
    ];
    
    dropdowns.forEach(dropdown => {
        if (!dropdown) return;
        const currentVal = dropdown.value;
        dropdown.innerHTML = '<option value="">Selecciona Unidad</option>';
        uniqueUnits.forEach(unit => {
            const option = document.createElement('option');
            option.value = unit;
            option.innerText = `Depto ${unit}`;
            dropdown.appendChild(option);
        });
        dropdown.value = currentVal;
    });

    // Populate Reports Unit Dropdown
    const repUnitSelect = document.getElementById('rep-filter-unit');
    if (repUnitSelect) {
        const currentRepVal = repUnitSelect.value || '';
        repUnitSelect.innerHTML = '<option value="">Todos los departamentos</option>';
        uniqueUnits.forEach(unit => {
            const option = document.createElement('option');
            option.value = unit;
            option.innerText = `Depto ${unit}`;
            repUnitSelect.appendChild(option);
        });
        repUnitSelect.value = currentRepVal;
    }

    // Populate Emission Unit Dropdown (Masivo o Individual)
    const emitUnitSelect = document.getElementById('emit-aliquot-unit');
    if (emitUnitSelect) {
        const currentEmitVal = emitUnitSelect.value || 'all';
        emitUnitSelect.innerHTML = '<option value="all">🏢 Todos los Deptos (Masivo)</option>';
        uniqueUnits.forEach(unit => {
            const option = document.createElement('option');
            option.value = unit;
            option.innerText = `Depto ${unit}`;
            emitUnitSelect.appendChild(option);
        });
        emitUnitSelect.value = currentEmitVal;
        handleEmitUnitChange();
    }
}

// Handle emission unit dropdown change
function handleEmitUnitChange() {
    const emitUnitSelect = document.getElementById('emit-aliquot-unit');
    const amountInput = document.getElementById('emit-aliquot-amount');
    const btnText = document.getElementById('btn-emit-text');
    
    if (!emitUnitSelect) return;
    const val = emitUnitSelect.value;
    
    if (val === 'all' || !val) {
        if (amountInput) amountInput.style.display = 'none';
        if (btnText) btnText.innerText = 'Emitir Alícuotas (Masivo)';
    } else {
        if (amountInput) {
            amountInput.style.display = 'inline-block';
            // Pre-fill with unit's base aliquot if available
            const u = unitsData.find(unit => String(unit.id) === String(val));
            if (u && u.aliquot_base) {
                amountInput.value = u.aliquot_base;
            } else if (settingsData && settingsData.default_aliquot_base) {
                amountInput.value = settingsData.default_aliquot_base;
            }
        }
        if (btnText) btnText.innerText = `Generar Depto ${val}`;
    }
}

// Initialize and render Charts
function initCharts() {
    const currency = settingsData.currency || '$';
    
    // 1. Data calculation for cash flow (grouped by month)
    const monthsOrder = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    const revenueByMonth = new Array(12).fill(0);
    const expensesByMonth = new Array(12).fill(0);
    
    // Helper to get month index from date string (YYYY-MM-DD) or month name
    function getMonthIndex(dateStr, defaultMonthName) {
        if (dateStr) {
            const parts = String(dateStr).split('T')[0].split('-');
            if (parts.length >= 2) {
                const monthNum = parseInt(parts[1], 10);
                if (monthNum >= 1 && monthNum <= 12) {
                    return monthNum - 1;
                }
            }
            const d = new Date(dateStr);
            if (!isNaN(d.getTime())) {
                return d.getMonth();
            }
        }
        if (defaultMonthName) {
            const idx = monthsOrder.indexOf(defaultMonthName);
            if (idx !== -1) return idx;
        }
        return -1;
    }

    // Revenue (from paid aliquots & partial abonos)
    aliquotsData.forEach(a => {
        if (a.status === 'Exonerado') return;
        
        let amt = 0;
        if (a.paid_amount && a.paid_amount > 0) {
            amt = a.paid_amount + (a.status === 'Pagado' ? (a.late_fee || 0) : 0);
        } else if (a.status === 'Pagado') {
            amt = (a.amount || 0) + (a.late_fee || 0);
        }
        
        if (amt > 0) {
            const idx = getMonthIndex(a.payment_date, a.month);
            if (idx !== -1) {
                revenueByMonth[idx] += amt;
            }
        }
    });

    // Revenue from additional charges & debt abonos
    additionalChargesData.forEach(c => {
        if (c.status === 'Exonerado') return;
        
        let amt = 0;
        if (c.paid_amount && c.paid_amount > 0) {
            amt = c.paid_amount;
        } else if (c.status === 'Pagado') {
            amt = (c.amount || 0);
        }
        
        if (amt > 0) {
            let idx = getMonthIndex(c.payment_date, null);
            if (idx === -1) idx = getMonthIndex(c.issue_date, null);
            if (idx !== -1) {
                revenueByMonth[idx] += amt;
            }
        }
    });

    // Revenue from other incomes (intereses, arriendos, varios)
    if (Array.isArray(otherIncomesData)) {
        otherIncomesData.forEach(o => {
            const amt = parseFloat(o.amount) || 0;
            if (amt > 0) {
                const idx = getMonthIndex(o.date, null);
                if (idx !== -1) {
                    revenueByMonth[idx] += amt;
                }
            }
        });
    }

    // Expenses (from expenses logs)
    expensesData.forEach(e => {
        const amt = parseFloat(e.amount) || 0;
        if (amt > 0) {
            const idx = getMonthIndex(e.date, null);
            if (idx !== -1) {
                expensesByMonth[idx] += amt;
            }
        }
    });

    // Render Cashflow Chart
    const ctxCashflow = document.getElementById('cashflowChart').getContext('2d');
    if (cashflowChart) cashflowChart.destroy();
    
    cashflowChart = new Chart(ctxCashflow, {
        type: 'bar',
        data: {
            labels: monthsOrder,
            datasets: [
                {
                    label: 'Ingresos Recaudados',
                    data: revenueByMonth,
                    backgroundColor: '#7BD3EA',
                    borderColor: '#5CC2DF',
                    borderWidth: 0,
                    borderRadius: 6
                },
                {
                    label: 'Gastos Ejecutados',
                    data: expensesByMonth,
                    backgroundColor: '#F6C365',
                    borderColor: '#E8B04A',
                    borderWidth: 0,
                    borderRadius: 6
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: '#5A6577', font: { family: 'Plus Jakarta Sans', size: 11 } } }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: '#8E98A8', font: { size: 11 } } },
                y: { 
                    grid: { color: 'rgba(15, 23, 42, 0.06)' }, 
                    ticks: { color: '#8E98A8', font: { size: 11 }, callback: (val) => `${currency}${val}` } 
                }
            }
        }
    });

    // 2. Data calculation for expense categories
    const categories = {};
    expensesData.forEach(e => {
        categories[e.category] = (categories[e.category] || 0) + e.amount;
    });
    
    const catLabels = Object.keys(categories);
    const catValues = Object.values(categories);
    const catColors = [
        '#7BD3EA', // Sky Blue
        '#F6C365', // Soft Amber
        '#47526E', // Slate Navy
        '#00B69B', // Mint Emerald
        '#F16063', // Soft Coral
        '#94A3B8'  // Cool Grey
    ];

    // Render Expenses Chart
    const ctxExpenses = document.getElementById('expensesChart').getContext('2d');
    if (expensesChart) expensesChart.destroy();
    
    expensesChart = new Chart(ctxExpenses, {
        type: 'doughnut',
        data: {
            labels: catLabels,
            datasets: [{
                data: catValues,
                backgroundColor: catColors.slice(0, catLabels.length),
                borderWidth: 3,
                borderColor: '#ffffff'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '66%',
            plugins: {
                legend: { 
                    position: 'right',
                    labels: { color: '#5A6577', font: { family: 'Plus Jakarta Sans', size: 11 } } 
                }
            }
        }
    });

    // Update gauge and month selector
    populateGaugeMonthSelect();
    const select = document.getElementById('gauge-month-select');
    changeGaugeMonth(select ? select.value : null);
}

// Populate and handle gauge month selector
function populateGaugeMonthSelect() {
    const select = document.getElementById('gauge-month-select');
    if (!select || !aliquotsData || aliquotsData.length === 0) return;

    const monthsOrder = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    
    // Extract unique month + year pairs
    const pairsMap = new Map();
    aliquotsData.forEach(a => {
        if (a.month && a.year) {
            const key = `${a.month} ${a.year}`;
            if (!pairsMap.has(key)) {
                pairsMap.set(key, { month: a.month, year: parseInt(a.year, 10) });
            }
        }
    });

    const sortedPairs = Array.from(pairsMap.values()).sort((a, b) => {
        if (b.year !== a.year) return b.year - a.year;
        return monthsOrder.indexOf(b.month) - monthsOrder.indexOf(a.month);
    });

    if (sortedPairs.length === 0) return;

    const currentSelected = select.value;
    select.innerHTML = "";
    
    const defaultKey = (summaryStats && summaryStats.current_month && summaryStats.current_year) 
        ? `${summaryStats.current_month} ${summaryStats.current_year}` 
        : `${sortedPairs[0].month} ${sortedPairs[0].year}`;

    sortedPairs.forEach(p => {
        const key = `${p.month} ${p.year}`;
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = key;
        select.appendChild(opt);
    });

    if (currentSelected && pairsMap.has(currentSelected)) {
        select.value = currentSelected;
    } else if (pairsMap.has(defaultKey)) {
        select.value = defaultKey;
    } else {
        select.value = `${sortedPairs[0].month} ${sortedPairs[0].year}`;
    }
}

function changeGaugeMonth(selectedVal) {
    if (!selectedVal) {
        const select = document.getElementById('gauge-month-select');
        selectedVal = select ? select.value : null;
    }
    
    let targetMonth = (summaryStats && summaryStats.current_month) ? summaryStats.current_month : "Noviembre";
    let targetYear = (summaryStats && summaryStats.current_year) ? summaryStats.current_year : 2026;

    if (selectedVal) {
        const parts = selectedVal.split(' ');
        if (parts.length >= 2) {
            targetMonth = parts[0];
            targetYear = parseInt(parts[1], 10);
        }
    }

    if (aliquotsData && aliquotsData.length > 0) {
        const curAliquots = aliquotsData.filter(a => a.month === targetMonth && parseInt(a.year, 10) === targetYear && a.status !== 'Exonerado');
        const paidCount = curAliquots.filter(a => a.status === 'Pagado').length;
        const totalCount = curAliquots.length;
        const percent = totalCount > 0 ? Math.round((paidCount / totalCount) * 1000) / 10 : 0;

        const percentEl = document.getElementById('gauge-percent');
        const fillEl = document.getElementById('gauge-fill');
        const subtitleEl = document.getElementById('gauge-subtitle');
        const labelEl = document.getElementById('gauge-month-label');

        if (percentEl) percentEl.innerText = `${percent}%`;
        if (fillEl) fillEl.style.transform = `rotate(${Math.min(percent * 1.8, 180)}deg)`;
        if (subtitleEl) subtitleEl.innerText = `${paidCount} de ${totalCount} deptos pagados`;
        if (labelEl) labelEl.innerText = `${targetMonth} ${targetYear}`;
    }
}
window.changeGaugeMonth = changeGaugeMonth;

// Render Recent Payments on Dashboard
function renderRecentPayments() {
    const list = document.getElementById('table-recent-payments').querySelector('tbody');
    list.innerHTML = "";
    
    let paidAliquots = aliquotsData
        .filter(a => a.status === 'Pagado' && a.payment_date)
        .sort((a,b) => new Date(b.payment_date) - new Date(a.payment_date));
        
    if (currentUser && (currentUser.role === 'owner' || currentUser.role === 'tenant')) {
        paidAliquots = paidAliquots.filter(a => String(a.unit) === String(currentUser.unit_id));
    }
    
    paidAliquots = paidAliquots.slice(0, 5);
        
    const currency = settingsData.currency || '$';

    if (paidAliquots.length === 0) {
        list.innerHTML = getTableEmptyStateHtml(5, 'inbox', 'No hay cobros registrados.');
        lucide.createIcons();
        return;
    }

    paidAliquots.forEach(a => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><strong>${a.unit}</strong></td>
            <td>${a.owner}</td>
            <td>${a.month} ${a.year}</td>
            <td>${currency}${(a.amount + a.late_fee).toFixed(2)}</td>
            <td><span class="status-badge paid">Pagado</span></td>
        `;
        list.appendChild(row);
    });
}

// Render Recent Expenses on Dashboard
function renderRecentExpenses() {
    const list = document.getElementById('table-recent-expenses').querySelector('tbody');
    list.innerHTML = "";
    
    const recentExp = expensesData.slice(0, 5);
    const currency = settingsData.currency || '$';

    if (recentExp.length === 0) {
        list.innerHTML = getTableEmptyStateHtml(4, 'wallet', 'No hay egresos registrados.');
        lucide.createIcons();
        return;
    }

    recentExp.forEach(e => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${e.date}</td>
            <td><span class="status-badge manual">${e.category}</span></td>
            <td>${e.description}</td>
            <td><strong>${currency}${e.amount.toFixed(2)}</strong></td>
        `;
        list.appendChild(row);
    });
}

// Update aliquot filter month and year options dynamically from available aliquots
function updateAliquotFilterOptions() {
    const monthSelect = document.getElementById('filter-aliquot-month');
    const yearSelect = document.getElementById('filter-aliquot-year');
    if (!monthSelect || !yearSelect) return;
    
    const selectedMonth = monthSelect.value;
    const selectedYear = yearSelect.value;
    
    // Get unique months and years from aliquotsData
    const months = [...new Set(aliquotsData.map(a => a.month).filter(Boolean))];
    const years = [...new Set(aliquotsData.map(a => a.year).filter(Boolean))];
    
    // Sort months correctly (Spanish month order)
    const monthOrder = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    months.sort((a, b) => monthOrder.indexOf(a) - monthOrder.indexOf(b));
    
    // Sort years ascending
    years.sort((a, b) => a - b);
    
    // Populate months
    monthSelect.innerHTML = '<option value="">Todos los Meses</option>';
    months.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = m;
        monthSelect.appendChild(opt);
    });
    
    // Populate years
    yearSelect.innerHTML = '<option value="">Todos los Años</option>';
    years.forEach(y => {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = y;
        yearSelect.appendChild(opt);
    });
    
    // Restore previous selection if still available
    if (months.includes(selectedMonth)) {
        monthSelect.value = selectedMonth;
    }
    if (years.map(String).includes(selectedYear)) {
        yearSelect.value = selectedYear;
    }
}

// Render detailed Aliquots Tab table
function renderAliquotsTable() {
    const tableBody = document.getElementById('table-aliquots').querySelector('tbody');
    tableBody.innerHTML = "";
    
    const searchVal = document.getElementById('filter-aliquot-search').value.toLowerCase();
    const monthVal = document.getElementById('filter-aliquot-month').value;
    const yearVal = document.getElementById('filter-aliquot-year').value;
    const statusVal = document.getElementById('filter-aliquot-status').value;
    const currency = settingsData.currency || '$';

    let filtered = aliquotsData;
    
    if (searchVal) {
        filtered = filtered.filter(a => 
            (a.unit && a.unit.toLowerCase().includes(searchVal)) || 
            (a.owner && a.owner.toLowerCase().includes(searchVal)) ||
            (a.tenant && a.tenant.toLowerCase().includes(searchVal))
        );
    }
    if (monthVal) {
        filtered = filtered.filter(a => a.month === monthVal);
    }
    if (yearVal) {
        filtered = filtered.filter(a => String(a.year) === yearVal);
    }
    if (statusVal) {
        filtered = filtered.filter(a => a.status === statusVal);
    }
    if (selectedBuildingFilter) {
        filtered = filtered.filter(a => {
            const u = (unitsData || []).find(x => x.id === a.unit);
            return u && u.building_id === selectedBuildingFilter;
        });
    }

    // Sort by unit first, then year, then month index
    filtered.sort((a,b) => {
        if (a.unit !== b.unit) return a.unit.localeCompare(b.unit);
        if (a.year !== b.year) return b.year - a.year;
        return a.month.localeCompare(b.month);
    });

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / aliquotsLimit) || 1;
    
    // Adjust current page if it is out of bounds
    if (aliquotsPage > totalPages) {
        aliquotsPage = totalPages;
    }

    if (filtered.length === 0) {
        tableBody.innerHTML = getTableEmptyStateHtml(12, 'receipt', 'No se encontraron alícuotas', 'Modifica los filtros de búsqueda para reintentar.');
        const pagContainer = document.getElementById('pagination-aliquots');
        if (pagContainer) pagContainer.innerHTML = "";
        lucide.createIcons();
        return;
    }

    const startIdx = (aliquotsPage - 1) * aliquotsLimit;
    const endIdx = startIdx + aliquotsLimit;
    const paginatedItems = filtered.slice(startIdx, endIdx);

    paginatedItems.forEach(a => {
        const row = document.createElement('tr');
        
        let statusClass = "pending";
        let statusText = "Pendiente";
        if (a.status === 'Pagado') {
            statusClass = "paid";
            statusText = "Pagado";
        } else if (a.status === 'Exonerado') {
            statusClass = "exonerated";
            statusText = "Exonerado";
        } else if (a.status === 'Validación Manual') {
            statusClass = "manual";
            statusText = "Val. Manual";
        }
        
        // Actions buttons depending on state
        let actions = '<div class="aliquot-actions">';
        if (a.status === 'Pagado') {
            actions += `<a href="${getAuthUrl(`/api/receipts/aliquot/${a.id}/pdf`)}" target="_blank" class="btn btn-secondary-sm" title="Ver / Imprimir Recibo Oficial"><i data-lucide="printer" style="width:12px;height:12px;"></i> Recibo</a> 
                        <button class="btn btn-secondary-sm" onclick="resendReceipt('${a.id}', 'aliquot')" title="Reenviar por Mail y WhatsApp"><i data-lucide="send" style="width:12px;height:12px;"></i> Reenviar</button>
                        <button class="btn btn-secondary-sm" onclick="openEditAliquotModal('${a.id}', '${a.unit}', '${a.month} ${a.year}', ${a.amount}, '${(a.reference || '').replace(/'/g, "\\'")}', '${a.payment_date || ''}')" title="Editar Referencia / Alícuota"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>
                        <button class="btn btn-secondary-sm text-red" onclick="confirmUndoPayment('${a.id}', 'aliquot')" title="Eliminar/Deshacer Pago"><i data-lucide="trash-2" style="width:12px;height:12px;"></i> Deshacer</button>`;
        } else if (a.status === 'Exonerado') {
            actions += `<span style="font-size:12px;color:#60a5fa;display:inline-flex;align-items:center;gap:4px;font-weight:500;"><i data-lucide="shield-check" style="width:14px;height:14px;"></i> Directiva</span>`;
        } else if (a.status === 'Validación Manual') {
            actions += `<button class="btn btn-primary" onclick="openManualValidationModal('${a.id}', 'aliquot', '${a.unit}', '${a.month} ${a.year}', ${a.amount})"><i data-lucide="check" style="width:12px;height:12px;"></i> Validar</button>
                        <button class="btn btn-secondary-sm" onclick="openEditAliquotModal('${a.id}', '${a.unit}', '${a.month} ${a.year}', ${a.amount}, '${(a.reference || '').replace(/'/g, "\\'")}', '${a.payment_date || ''}')" title="Editar Referencia / Alícuota"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>
                        <button class="btn btn-secondary-sm" onclick="triggerReceiptUpload('${a.id}')" title="Subir Comprobante Físico"><i data-lucide="upload" style="width:12px;height:12px;"></i> Subir</button>
                        <button class="btn btn-secondary-sm text-red" onclick="confirmUndoPayment('${a.id}', 'aliquot')" title="Rechazar/Deshacer"><i data-lucide="trash-2" style="width:12px;height:12px;"></i> Deshacer</button>`;
        } else {
            actions += `<button class="btn btn-secondary-sm" onclick="openManualValidationModal('${a.id}', 'aliquot', '${a.unit}', '${a.month} ${a.year}', ${a.amount})">Registrar</button>
                        <button class="btn btn-secondary-sm" onclick="openEditAliquotModal('${a.id}', '${a.unit}', '${a.month} ${a.year}', ${a.amount}, '${(a.reference || '').replace(/'/g, "\\'")}', '${a.payment_date || ''}')" title="Editar Referencia / Alícuota"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>
                        <button class="btn btn-secondary-sm" onclick="triggerReceiptUpload('${a.id}')" title="Subir Comprobante Físico"><i data-lucide="upload" style="width:12px;height:12px;"></i> Subir</button>`;
        }

        if (a.comprobante_url) {
            actions += `<a href="${getAuthUrl(a.comprobante_url)}" target="_blank" class="btn btn-secondary-sm" title="Ver Comprobante Original" style="border-color: rgba(99, 102, 241, 0.3); background: rgba(99, 102, 241, 0.05); color: #c7d2fe;"><i data-lucide="image" style="width:12px;height:12px;"></i> Foto</a>`;
        }
        
        if (currentUser && currentUser.role === 'superadmin') {
            actions += `<button class="btn btn-secondary-sm text-red" onclick="deleteAliquot('${a.id}', '${a.unit}', '${a.month}', ${a.year})" title="Eliminar Alícuota (Solo Superadministrador)"><i data-lucide="trash" style="width:12px;height:12px;"></i> Eliminar</button>`;
        }
        actions += '</div>';

        const amountEditBtn = (a.status !== 'Pagado' && a.status !== 'Exonerado') ? `<button class="btn-icon-subtle" onclick="openEditAliquotModal('${a.id}', '${a.unit}', '${a.month} ${a.year}', ${a.amount}, '${(a.reference || '').replace(/'/g, "\\'")}', '${a.payment_date || ''}')" title="Editar Valor de Alícuota" style="background:transparent;border:none;color:var(--text-muted);cursor:pointer;margin-left:4px;vertical-align:middle;"><i data-lucide="edit-2" style="width:12px;height:12px;"></i></button>` : '';

        let aliquotAmtDisplay = `${currency}${a.amount.toFixed(2)}${amountEditBtn}`;
        if (a.paid_amount && a.paid_amount > 0 && a.status !== 'Pagado' && a.status !== 'Exonerado') {
            aliquotAmtDisplay = `${currency}${a.amount.toFixed(2)}${amountEditBtn}<br/><small style="color:#10b981;font-weight:600;font-size:11px;">(Abonado: ${currency}${a.paid_amount.toFixed(2)})</small>`;
        }

        const refEditBtn = `<button class="btn-icon-subtle" onclick="openEditAliquotModal('${a.id}', '${a.unit}', '${a.month} ${a.year}', ${a.amount}, '${(a.reference || '').replace(/'/g, "\\'")}', '${a.payment_date || ''}')" title="Editar Referencia Bancaria" style="background:transparent;border:none;color:var(--text-muted);cursor:pointer;margin-left:4px;vertical-align:middle;"><i data-lucide="edit-3" style="width:12px;height:12px;"></i></button>`;
        const refDisplay = a.reference ? `<code>${a.reference}</code>${refEditBtn}` : `<span class="text-muted">-</span>${refEditBtn}`;

        const ownerDisplay = a.owner ? escapeHtml(a.owner) : '<span class="text-muted">Desconocido</span>';
        const tenantDisplay = a.tenant ? escapeHtml(a.tenant) : '<span class="text-muted">-</span>';

        const deliveryLogsCount = Array.isArray(a.receipt_delivery_logs) ? a.receipt_delivery_logs.length : 0;
        let deliveryStatusHtml = '';
        if (a.receipt_sent) {
            deliveryStatusHtml = `<br/><button type="button" onclick="openReceiptDeliveryModal('${a.id}')" title="Verificar estado de envío del recibo" style="margin-top:4px; padding:2px 7px; font-size:10.5px; font-weight:600; color:#047857; background:#d1fae5; border:1px solid #a7f3d0; border-radius:9999px; cursor:pointer; display:inline-flex; align-items:center; gap:3px;"><i data-lucide="check-check" style="width:11px;height:11px;"></i> Enviado</button>`;
        } else if (a.status === 'Pagado') {
            deliveryStatusHtml = `<br/><button type="button" onclick="openReceiptDeliveryModal('${a.id}')" title="Verificar estado de envío del recibo" style="margin-top:4px; padding:2px 7px; font-size:10.5px; font-weight:500; color:#64748b; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:9999px; cursor:pointer; display:inline-flex; align-items:center; gap:3px;"><i data-lucide="mail" style="width:11px;height:11px;"></i> ${deliveryLogsCount > 0 ? 'Ver envío' : 'No enviado'}</button>`;
        }

        row.innerHTML = `
            <td><small>${escapeHtml(a.id || '')}</small></td>
            <td><strong>${escapeHtml(a.unit || '')}</strong></td>
            <td>${ownerDisplay}</td>
            <td>${tenantDisplay}</td>
            <td>${escapeHtml(a.month || '')} ${a.year || ''}</td>
            <td>${aliquotAmtDisplay}</td>
            <td>${currency}${a.late_fee.toFixed(2)}</td>
            <td><strong>${currency}${(a.amount + a.late_fee).toFixed(2)}</strong></td>
            <td>${a.payment_date || '-'}</td>
            <td>${refDisplay}</td>
            <td><span class="status-badge ${statusClass}">${statusText}</span>${deliveryStatusHtml}</td>
            <td>${actions}</td>
        `;
        tableBody.appendChild(row);
    });

    renderPagination('pagination-aliquots', aliquotsPage, totalItems, aliquotsLimit, (page) => {
        aliquotsPage = page;
        renderAliquotsTable();
    });
    lucide.createIcons();
}

// Delete Aliquot (Superadmin only)
async function deleteAliquot(aliquotId, unit, month, year) {
    if (!currentUser || currentUser.role !== 'superadmin') {
        showToast("Permiso denegado. Solo el Superadministrador puede eliminar alícuotas.", "error");
        return;
    }

    const confirmMsg = `¿Estás seguro de que deseas eliminar permanentemente la alícuota del Depto ${unit} correspondiente a ${month} ${year}?\n\nEsta acción es irreversible y solo puede ser ejecutada por el Superadministrador.`;
    if (!confirm(confirmMsg)) {
        return;
    }

    try {
        const res = await fetch(`/api/aliquots/${aliquotId}`, {
            method: 'DELETE',
            headers: {
                'X-User-Role': currentUser.role
            }
        });

        if (res.ok) {
            const data = await res.json();
            showToast(data.message || "Alícuota eliminada exitosamente.");
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al eliminar la alícuota.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
    }
}

// Emit aliquots (bulk or individual per unit)
async function emitAliquots() {
    const unitSelect = document.getElementById('emit-aliquot-unit');
    const unit_id = unitSelect ? unitSelect.value : 'all';
    const month = document.getElementById('emit-aliquot-month').value;
    const year = parseInt(document.getElementById('emit-aliquot-year').value);
    const amountInput = document.getElementById('emit-aliquot-amount');
    const amount = (amountInput && amountInput.value && parseFloat(amountInput.value) >= 0) ? parseFloat(amountInput.value) : null;
    
    const isIndividual = unit_id && unit_id !== 'all';
    const label = isIndividual ? `alícuota para el Depto ${unit_id}` : `alícuotas masivas`;
    
    showToast(`Generando ${label} (${month} ${year})...`, 'warning');
    
    try {
        const payload = {
            month,
            year,
            unit_id: isIndividual ? unit_id : null,
            amount: amount
        };
        
        const res = await fetch('/api/aliquots/emit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        if (res.ok) {
            const data = await res.json();
            showToast(data.message || `Emisión exitosa.`);
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al emitir alícuota.", "error");
        }
    } catch (err) {
        showToast("Error de conexión con el servidor.", "error");
    }
}

// Row-level receipt uploading triggers
function triggerReceiptUpload(id) {
    uploadingAliquotId = id;
    document.getElementById('aliquot-file-input').click();
}

// Handle file input change event for aliquot
async function handleAliquotFileChange(event) {
    const file = event.target.files[0];
    if (!file || !uploadingAliquotId) return;
    
    const id = uploadingAliquotId;
    uploadingAliquotId = null; // reset
    event.target.value = ''; // reset input
    
    await uploadReceiptForAliquot(id, file);
}

// Upload receipt file for aliquot
async function uploadReceiptForAliquot(id, file) {
    showToast("Subiendo y validando comprobante...", "warning");
    
    const formData = new FormData();
    formData.append('file', file);
    
    try {
        const res = await fetch(`/api/aliquots/${id}/upload-receipt`, {
            method: 'POST',
            body: formData
        });
        
        if (res.ok) {
            const result = await res.json();
            if (result.status === 'success') {
                showToast("¡Comprobante procesado y conciliado en banco!");
                loadAllData();
                promptSendReceiptAfterReconcile(
                    result.item_id || id,
                    result.item_type || 'aliquot',
                    result.unit_id || (result.details && result.details.unidad),
                    result.receipt_url
                );
                return;
            } else if (result.status === 'manual_validation') {
                showToast("Comprobante registrado: Referencia no coincide (Validación Manual).", "warning");
            } else if (result.status === 'error') {
                showToast(result.message || "Error al validar el comprobante.", "error");
            } else {
                showToast("Error inesperado en el servidor.", "error");
            }
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error de red al procesar comprobante.", "error");
        }
    } catch (err) {
        showToast("Error de conexión al servidor.", "error");
    }
}

// Render detailed Expenses history
function renderExpensesTable() {
    const tbody = document.getElementById('table-expenses').querySelector('tbody');
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const totalItems = expensesData.length;
    const totalPages = Math.ceil(totalItems / expensesLimit) || 1;
    
    if (expensesPage > totalPages) {
        expensesPage = totalPages;
    }

    if (expensesData.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(4, 'wallet', 'No hay egresos registrados.');
        const pagContainer = document.getElementById('pagination-expenses');
        if (pagContainer) pagContainer.innerHTML = "";
        lucide.createIcons();
        return;
    }

    const startIdx = (expensesPage - 1) * expensesLimit;
    const endIdx = startIdx + expensesLimit;
    const paginatedItems = expensesData.slice(startIdx, endIdx);

    paginatedItems.forEach(e => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${e.date}</td>
            <td><span class="status-badge manual">${e.category}</span></td>
            <td>${e.description}</td>
            <td><strong>${currency}${e.amount.toFixed(2)}</strong></td>
            <td>
                <div class="aliquot-actions">
                    <button class="btn btn-secondary-sm" onclick="editExpense('${e.id}')" title="Editar Gasto">
                        <i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar
                    </button>
                    <button class="btn btn-secondary-sm text-red" onclick="confirmDeleteExpense('${e.id}')" title="Eliminar Gasto">
                        <i data-lucide="trash-2" style="width:12px;height:12px;"></i> Eliminar
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });

    renderPagination('pagination-expenses', expensesPage, totalItems, expensesLimit, (page) => {
        expensesPage = page;
        renderExpensesTable();
    });
    lucide.createIcons();
}

function renderOtherIncomesTable() {
    const tbody = document.getElementById('table-other-incomes').querySelector('tbody');
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const totalItems = otherIncomesData.length;
    const totalPages = Math.ceil(totalItems / otherIncomesLimit) || 1;
    
    if (otherIncomesPage > totalPages) {
        otherIncomesPage = totalPages;
    }

    if (otherIncomesData.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(5, 'coins', 'No hay otros ingresos registrados.');
        const pagContainer = document.getElementById('pagination-other-incomes');
        if (pagContainer) pagContainer.innerHTML = "";
        lucide.createIcons();
        return;
    }

    const startIdx = (otherIncomesPage - 1) * otherIncomesLimit;
    const endIdx = startIdx + otherIncomesLimit;
    const paginatedItems = otherIncomesData.slice(startIdx, endIdx);

    paginatedItems.forEach(o => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${o.date}</td>
            <td>${o.concept}</td>
            <td><code>${o.reference || 'N/A'}</code></td>
            <td><strong>${currency}${o.amount.toFixed(2)}</strong></td>
            <td>
                <div class="aliquot-actions">
                    <button class="btn btn-secondary-sm" onclick="editOtherIncome(${o.id})" title="Editar Ingreso">
                        <i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar
                    </button>
                    <button class="btn btn-secondary-sm text-red" onclick="confirmDeleteOtherIncome(${o.id})" title="Eliminar/Deshacer Ingreso">
                        <i data-lucide="trash-2" style="width:12px;height:12px;"></i> Eliminar
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });

    renderPagination('pagination-other-incomes', otherIncomesPage, totalItems, otherIncomesLimit, (page) => {
        otherIncomesPage = page;
        renderOtherIncomesTable();
    });
    lucide.createIcons();
}

async function confirmDeleteOtherIncome(id) {
    if (!confirm("¿Está seguro de que desea eliminar este ingreso? Si estaba conciliado con una transacción bancaria, esta volverá a estar pendiente.")) {
        return;
    }
    try {
        const res = await fetch(`/api/other-incomes/${id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Ingreso eliminado con éxito.");
            await loadAllData();
        } else {
            const data = await res.json();
            showToast(data.detail || "Error al eliminar el ingreso", "error");
        }
    } catch (e) {
        console.error(e);
        showToast("Error de conexión", "error");
    }
}

function editOtherIncome(id) {
    const o = otherIncomesData.find(x => x.id === id);
    if (!o) return;
    
    editingOtherIncomeId = id;
    const titleEl = document.getElementById('modal-other-income-title');
    const btnEl = document.getElementById('btn-submit-other-income');
    if (titleEl) titleEl.innerText = "Editar Otros Ingresos";
    if (btnEl) btnEl.innerText = "Actualizar Ingreso";
    
    document.getElementById('other-income-date').value = o.date;
    document.getElementById('other-income-concept').value = o.concept;
    document.getElementById('other-income-amount').value = o.amount;
    document.getElementById('other-income-reference').value = o.reference || "";
    
    openModal('modal-add-other-income');
}

function editExpense(id) {
    const exp = expensesData.find(x => x.id === id);
    if (!exp) return;
    
    editingExpenseId = id;
    const titleEl = document.getElementById('modal-expense-title');
    const btnEl = document.getElementById('btn-submit-expense');
    if (titleEl) titleEl.innerText = "Editar Gasto";
    if (btnEl) btnEl.innerText = "Actualizar Gasto";
    
    document.getElementById('expense-date').value = exp.date;
    document.getElementById('expense-category').value = exp.category;
    document.getElementById('expense-amount').value = exp.amount;
    document.getElementById('expense-description').value = exp.description;
    
    openModal('modal-add-expense');
}

async function confirmDeleteExpense(id) {
    if (!confirm("¿Está seguro de que desea eliminar este egreso/gasto?")) {
        return;
    }
    try {
        const res = await fetch(`/api/expenses/${id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Egreso eliminado con éxito.");
            await loadAllData();
        } else {
            const data = await res.json();
            showToast(data.detail || "Error al eliminar el egreso", "error");
        }
    } catch (e) {
        console.error(e);
        showToast("Error de conexión", "error");
    }
}

function renderBoardMembersTable() {
    const tbody = document.getElementById('table-board-members').querySelector('tbody');
    tbody.innerHTML = "";
    
    if (boardMembersData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted">No hay miembros de la directiva registrados.</td></tr>`;
        return;
    }
    
    boardMembersData.forEach(m => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><strong>Depto ${m.unit_id}</strong></td>
            <td>${m.name}</td>
            <td><span class="status-badge manual">${m.role}</span></td>
            <td>
                <button class="btn-action-small btn-undo" onclick="confirmDeleteBoardMember(${m.id})" title="Eliminar Miembro">
                    <i data-lucide="trash-2"></i> Eliminar
                </button>
            </td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

async function confirmDeleteBoardMember(id) {
    if (!confirm("¿Está seguro de que desea eliminar a este miembro de la directiva?")) {
        return;
    }
    try {
        const res = await fetch(`/api/board-members/${id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Miembro de la directiva eliminado con éxito.");
            await loadAllData();
        } else {
            const data = await res.json();
            showToast(data.detail || "Error al eliminar el miembro", "error");
        }
    } catch (e) {
        console.error(e);
        showToast("Error de conexión", "error");
    }
}

async function handleAddBoardMember(e) {
    e.preventDefault();
    const unit_id = document.getElementById('board-unit').value;
    const name = document.getElementById('board-name').value;
    const role = document.getElementById('board-role').value;

    try {
        const res = await fetch('/api/board-members', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ unit_id, name, role })
        });
        
        if (res.ok) {
            showToast("Miembro de la directiva registrado correctamente.");
            document.getElementById('form-add-board-member').reset();
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al registrar miembro.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

// Render Debtors table
function clearDebtorsFilter() {
    const u = document.getElementById('debtors-filter-unit');
    const s = document.getElementById('debtors-filter-search');
    if (u) u.value = '';
    if (s) s.value = '';
    renderDebtorsTable();
}

function renderDebtorsTable() {
    const table = document.getElementById('table-debtors');
    if (!table) return;
    const tbody = table.querySelector('tbody');
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const unitFilter = (document.getElementById('debtors-filter-unit')?.value || '').trim().toLowerCase();
    const searchFilter = (document.getElementById('debtors-filter-search')?.value || '').trim().toLowerCase();

    let moraData = debtorsData.filter(d => d.total_debt > 0);

    if (unitFilter) {
        moraData = moraData.filter(d => String(d.unit || '').toLowerCase().includes(unitFilter));
    }
    if (searchFilter) {
        moraData = moraData.filter(d => 
            String(d.owner || '').toLowerCase().includes(searchFilter) ||
            String(d.tenant || '').toLowerCase().includes(searchFilter)
        );
    }
    if (selectedBuildingFilter) {
        moraData = moraData.filter(d => {
            const u = (unitsData || []).find(x => x.id === d.unit);
            return u && u.building_id === selectedBuildingFilter;
        });
    }

    if (moraData.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(8, 'check-circle-2', '¡Sin deudores!', 'No se encontraron registros de deudores con los filtros aplicados.');
        lucide.createIcons();
        return;
    }

    moraData.forEach(d => {
        const row = document.createElement('tr');
        
        // List unpaid details as small items
        const detailsList = (d.details || []).map(item => `<li><small>${item}</small></li>`).join('');
        
        // Extra charges detail formatting
        let chargesHtml = '<span class="text-muted">-</span>';
        if (d.charges_str && d.charges_str !== '-') {
            chargesHtml = `<span style="color: #fbbf24; font-size: 0.82rem;">${d.charges_str}</span>`;
            if (d.charges_str.includes('Abonado:')) {
                chargesHtml += `<br/><button type="button" class="btn btn-secondary-sm" onclick="showAbonosHistory('${d.unit}')" title="Ver Historial de Abonos" style="padding: 2px 7px; font-size: 11px; margin-top: 4px; display: inline-flex; align-items: center; gap: 4px; color: #0369a1; background: #e0f2fe; border: 1px solid #bae6fd; border-radius: 4px; cursor: pointer; font-weight: 500;"><i data-lucide="history" style="width:11px;height:11px;"></i> Ver abonos</button>`;
            }
        }

        // Prefilled warning message
        const condoName = settingsData.condo_name || 'Condominio El Mirador';
        const warningMessage = `Estimado(a) ${d.owner}, de la administración del ${condoName} le escribimos para recordarle que tiene un saldo pendiente de ${currency}${Number(d.total_debt).toFixed(2)} correspondiente a: ${(d.details || []).join(', ')}. Agradecemos su puntualidad y pronto pago.`;
        const encodedMsg = encodeURIComponent(warningMessage);
        
        // WhatsApp button logic
        const whatsappBtn = `<a href="https://web.whatsapp.com/send?text=${encodedMsg}" target="_blank" class="btn btn-secondary-sm text-red"><i data-lucide="bell" style="width:12px;height:12px;"></i> Cobrar</a>`;

        row.innerHTML = `
            <td><strong>Depto ${d.unit}</strong></td>
            <td><b>${d.owner || '-'}</b></td>
            <td>${d.tenant ? '<span style="color: #94a3b8;">' + d.tenant + '</span>' : '<span style="color: #64748b;">-</span>'}</td>
            <td class="text-center"><span class="badge" style="position:relative; right:auto;">${d.unpaid_aliquots_count || 0}</span></td>
            <td>
                <ul style="list-style-type:none; padding-left:0; margin:0;">
                    ${detailsList}
                </ul>
            </td>
            <td>${chargesHtml}</td>
            <td><strong class="text-red">${currency}${Number(d.total_debt).toFixed(2)}</strong></td>
            <td>${whatsappBtn}</td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

let additionalChargesSortCol = 'unit';
let additionalChargesSortAsc = true;

function sortAdditionalChargesTable(col) {
    if (additionalChargesSortCol === col) {
        additionalChargesSortAsc = !additionalChargesSortAsc;
    } else {
        additionalChargesSortCol = col;
        additionalChargesSortAsc = true;
    }
    renderAdditionalChargesTable();
}
window.sortAdditionalChargesTable = sortAdditionalChargesTable;

// Render Additional Charges Log table
function renderAdditionalChargesTable() {
    const tbody = document.getElementById('table-additional-charges').querySelector('tbody');
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const searchInput = document.getElementById('search-additional-charges');
    const statusSelect = document.getElementById('filter-additional-charges-status');
    const searchTerm = searchInput ? searchInput.value.trim().toLowerCase() : '';
    const statusFilter = statusSelect ? statusSelect.value.trim() : '';

    let filtered = (additionalChargesData || []).filter(c => {
        if (statusFilter && c.status !== statusFilter) return false;
        if (searchTerm) {
            const haystack = [
                c.id, c.unit, c.owner, c.owner_name, c.tenant, c.tenant_name,
                c.type, c.description, c.reference
            ].map(x => String(x || '').toLowerCase()).join(' ');
            if (!haystack.includes(searchTerm)) return false;
        }
        return true;
    });

    filtered.sort((a, b) => {
        let va = a[additionalChargesSortCol];
        let vb = b[additionalChargesSortCol];
        if (additionalChargesSortCol === 'owner') {
            va = a.owner || a.owner_name || '';
            vb = b.owner || b.owner_name || '';
        }
        if (additionalChargesSortCol === 'amount') {
            const na = Number(va || 0);
            const nb = Number(vb || 0);
            return additionalChargesSortAsc ? na - nb : nb - na;
        }
        if (additionalChargesSortCol === 'unit') {
            const sa = String(va || '');
            const sb = String(vb || '');
            const cmp = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
            return additionalChargesSortAsc ? cmp : -cmp;
        }
        const sa = String(va || '').toLowerCase();
        const sb = String(vb || '').toLowerCase();
        if (sa < sb) return additionalChargesSortAsc ? -1 : 1;
        if (sa > sb) return additionalChargesSortAsc ? 1 : -1;
        return 0;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(9, 'alert-triangle', 'No hay cobros extraordinarios que coincidan con el filtro.');
        lucide.createIcons();
        return;
    }

    filtered.forEach(c => {
        const row = document.createElement('tr');
        
        const hasReceipt = c.reference && c.reference.trim() !== "";
        let statusClass = "pending";
        let statusText = "Pendiente";
        let action = '<div class="aliquot-actions" style="display:flex; gap:6px; align-items:center;">';
        if (c.status === 'Pagado') {
            statusClass = "paid";
            statusText = "Pagado";
            action += `<a href="${getAuthUrl(`/api/receipts/charge/${c.id}/pdf`)}" target="_blank" class="btn btn-secondary-sm" title="Ver / Imprimir Recibo Oficial"><i data-lucide="printer" style="width:12px;height:12px;"></i> Recibo</a>
                       <button class="btn btn-secondary-sm" onclick="resendReceipt('${c.id}', 'charge')" title="Reenviar por Mail y WhatsApp"><i data-lucide="send" style="width:12px;height:12px;"></i> Reenviar</button>
                       <button class="btn btn-secondary-sm" onclick="editInitialDebt('${c.id}')" title="Editar Monto / Referencia"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>
                       <button class="btn btn-secondary-sm text-red" onclick="confirmUndoPayment('${c.id}', 'charge')" title="Eliminar/Deshacer Pago"><i data-lucide="trash-2" style="width:12px;height:12px;"></i> Deshacer</button>`;
        } else if (c.status === 'Validación Manual') {
            statusClass = "manual";
            statusText = "Val. Manual";
            action += `<button class="btn btn-primary" onclick="openManualValidationModal('${c.id}', 'charge', '${c.unit}', '${c.type}: ${c.description}', ${c.amount})"><i data-lucide="check" style="width:12px;height:12px;"></i> Validar</button>
                       <button class="btn btn-secondary-sm" onclick="editInitialDebt('${c.id}')" title="Editar Monto / Referencia"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>`;
            if (hasReceipt) {
                action += `<a href="${getAuthUrl(`/api/receipts/charge/${c.id}/pdf`)}" target="_blank" class="btn btn-secondary-sm" title="Ver / Imprimir Recibo"><i data-lucide="printer" style="width:12px;height:12px;"></i> Recibo</a>
                           <button class="btn btn-secondary-sm" onclick="resendReceipt('${c.id}', 'charge')" title="Reenviar"><i data-lucide="send" style="width:12px;height:12px;"></i> Reenviar</button>`;
            }
            action += `<button class="btn btn-secondary-sm text-red" onclick="confirmUndoPayment('${c.id}', 'charge')" title="Rechazar/Deshacer"><i data-lucide="trash-2" style="width:12px;height:12px;"></i> Deshacer</button>`;
        } else {
            const btnLabel = (c.paid_amount && c.paid_amount > 0) ? 'Abonar' : 'Cobrar';
            action += `<button class="btn btn-secondary-sm" onclick="openManualValidationModal('${c.id}', 'charge', '${c.unit}', '${c.type}: ${c.description}', ${c.amount})" title="Registrar pago o abono individual">${btnLabel}</button>
                       <button class="btn btn-secondary-sm" onclick="editInitialDebt('${c.id}')" title="Editar Monto / Referencia"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>`;
            if (hasReceipt) {
                action += `<a href="${getAuthUrl(`/api/receipts/charge/${c.id}/pdf`)}" target="_blank" class="btn btn-secondary-sm" title="Ver / Imprimir Recibo"><i data-lucide="printer" style="width:12px;height:12px;"></i> Recibo</a>
                           <button class="btn btn-secondary-sm" onclick="resendReceipt('${c.id}', 'charge')" title="Reenviar"><i data-lucide="send" style="width:12px;height:12px;"></i> Reenviar</button>
                           <button class="btn btn-secondary-sm text-red" onclick="confirmUndoPayment('${c.id}', 'charge')" title="Rechazar/Deshacer"><i data-lucide="trash-2" style="width:12px;height:12px;"></i> Deshacer</button>`;
            }
        }
        action += '</div>';

        const typeBadge = c.type === 'Multa' ? 'text-red' : 'text-purple';

        let chargeAmtDisplay = `<strong>${currency}${c.amount.toFixed(2)}</strong>`;
        const hasAbonos = c.abonos && Array.isArray(c.abonos) && c.abonos.length > 0;
        const abonosBtn = hasAbonos ? `<br/><button type="button" class="btn btn-secondary-sm" onclick="showAbonosHistory('${c.id}')" title="Ver Historial de Abonos" style="padding: 2px 7px; font-size: 11px; margin-top: 4px; display: inline-flex; align-items: center; gap: 4px; color: #0369a1; background: #e0f2fe; border: 1px solid #bae6fd; border-radius: 4px; cursor: pointer; font-weight: 500;"><i data-lucide="history" style="width:11px;height:11px;"></i> ${c.abonos.length} abono${c.abonos.length > 1 ? 's' : ''}</button>` : '';

        if (c.status === 'Pagado') {
            const totalPaid = c.paid_amount || c.initial_amount || c.amount;
            chargeAmtDisplay = `<strong>${currency}${totalPaid.toFixed(2)}</strong><br/><small style="color:#10b981;font-weight:600;font-size:11px;">(Total Pagado)</small>${abonosBtn}`;
        } else if (c.paid_amount && c.paid_amount > 0 && c.status !== 'Exonerado') {
            const initAmt = c.initial_amount || (c.amount + c.paid_amount);
            chargeAmtDisplay = `<strong>Saldo: ${currency}${c.amount.toFixed(2)}</strong><br/><small style="color:#64748b;font-size:11px;">Inicial: ${currency}${initAmt.toFixed(2)}</small><br/><small style="color:#10b981;font-weight:600;font-size:11px;">Abonado: ${currency}${c.paid_amount.toFixed(2)}</small>${abonosBtn}`;
        } else {
            chargeAmtDisplay = `<strong>${currency}${c.amount.toFixed(2)}</strong>${abonosBtn}`;
        }

        row.innerHTML = `
            <td><small>${c.id}</small></td>
            <td><strong>${c.unit}</strong></td>
            <td>${c.owner}</td>
            <td><span class="${typeBadge}"><b>${c.type}</b></span></td>
            <td><small>${c.description}</small></td>
            <td>${chargeAmtDisplay}</td>
            <td>${c.issue_date}</td>
            <td><span class="status-badge ${statusClass}">${statusText}</span></td>
            <td>${action}</td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

// Render Bank statement table
function renderBankTransactionsTable() {
    const tbody = document.getElementById('table-bank-transactions').querySelector('tbody');
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const totalItems = bankStatementData.length;
    const totalPages = Math.ceil(totalItems / bankLimit) || 1;
    
    if (bankPage > totalPages) {
        bankPage = totalPages;
    }

    if (bankStatementData.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(5, 'landmark', 'No hay transacciones registradas en el banco.', 'Carga un archivo de extracto bancario para empezar.');
        const pagContainer = document.getElementById('pagination-bank');
        if (pagContainer) pagContainer.innerHTML = "";
        lucide.createIcons();
        return;
    }

    const startIdx = (bankPage - 1) * bankLimit;
    const endIdx = startIdx + bankLimit;
    const paginatedItems = bankStatementData.slice(startIdx, endIdx);

    paginatedItems.forEach(b => {
        const row = document.createElement('tr');
        const statusClass = b.reconciled ? "paid" : "unreconciled";
        const statusText = b.reconciled ? "Conciliado" : "Pendiente";
        const safeDetail = (b.detail || '').replace(/'/g, "\\'");
        const safeRef = (b.reference || '').replace(/'/g, "\\'");
        
        const actionHtml = `
            <div style="display:flex; gap:5px; align-items:center;">
                ${!b.reconciled ? `
                <button class="btn btn-secondary-sm" onclick="openReconcileOtherIncomeModal('${safeRef}', '${b.date}', ${b.amount}, '${safeDetail}')" title="Conciliar como Otro Ingreso">
                    <i data-lucide="coins" style="width:12px;height:12px;"></i> Conciliar
                </button>` : ''}
                <button class="btn btn-secondary-sm" onclick="openEditBankTransactionModal('${safeRef}', '${b.date}', ${b.amount}, '${safeDetail}')" title="Editar Referencia / Detalle">
                    <i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar
                </button>
                ${!b.reconciled ? `
                <button class="btn btn-danger-sm" onclick="deleteBankTransaction('${safeRef}')" style="background-color: var(--danger-color); color: white;" title="Eliminar Transacción">
                    <i data-lucide="trash-2" style="width:12px;height:12px;"></i>
                </button>` : ''}
            </div>
        `;

        const refEditBtn = `<button class="btn-icon-subtle" onclick="openEditBankTransactionModal('${safeRef}', '${b.date}', ${b.amount}, '${safeDetail}')" title="Editar Referencia Bancaria" style="background:transparent;border:none;color:var(--text-muted);cursor:pointer;margin-left:4px;vertical-align:middle;"><i data-lucide="edit-3" style="width:12px;height:12px;"></i></button>`;

        row.innerHTML = `
            <td>${b.date}</td>
            <td><code>${b.reference}</code>${refEditBtn}</td>
            <td><strong>${currency}${b.amount.toFixed(2)}</strong></td>
            <td>${b.detail}</td>
            <td><span class="status-badge ${statusClass}">${statusText}</span></td>
            <td>${actionHtml}</td>
        `;
        tbody.appendChild(row);
    });

    renderPagination('pagination-bank', bankPage, totalItems, bankLimit, (page) => {
        bankPage = page;
        renderBankTransactionsTable();
    });
    lucide.createIcons();
}

// Delete bank transaction
async function deleteBankTransaction(reference) {
    if (!confirm("¿Está seguro de que desea eliminar este registro del estado de cuenta?")) {
        return;
    }
    try {
        const res = await fetch(`/api/bank-statement/${encodeURIComponent(reference)}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Transacción bancaria eliminada.");
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al eliminar la transacción.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

// Handle Forms
async function handleAddExpense(e) {
    e.preventDefault();
    const date = document.getElementById('expense-date').value;
    const category = document.getElementById('expense-category').value;
    const amount = parseFloat(document.getElementById('expense-amount').value);
    const description = document.getElementById('expense-description').value;

    const url = editingExpenseId ? `/api/expenses/${editingExpenseId}` : '/api/expenses';
    const method = editingExpenseId ? 'PUT' : 'POST';

    try {
        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date, category, description, amount })
        });
        
        if (res.ok) {
            showToast(editingExpenseId ? "Gasto actualizado correctamente." : "Gasto registrado correctamente.");
            closeModal('modal-add-expense');
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al guardar el gasto.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

function openReconcileOtherIncomeModal(ref, date, amount, detail) {
    document.getElementById('other-income-reference').value = ref;
    // Set date (if it's in DD/MM/YYYY, convert to YYYY-MM-DD for date input)
    let formattedDate = date;
    if (date.includes("/")) {
        const parts = date.split("/");
        if (parts.length === 3) {
            // Check if parts[0] is year or day
            if (parts[2].length === 4) {
                formattedDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
            }
        }
    }
    document.getElementById('other-income-date').value = formattedDate;
    document.getElementById('other-income-amount').value = amount;
    document.getElementById('other-income-concept').value = `Otros Ingresos: ${detail}`;
    openModal('modal-add-other-income');
}

async function handleAddOtherIncome(e) {
    e.preventDefault();
    const date = document.getElementById('other-income-date').value;
    const concept = document.getElementById('other-income-concept').value;
    const amount = parseFloat(document.getElementById('other-income-amount').value);
    const reference = document.getElementById('other-income-reference').value;

    const url = editingOtherIncomeId ? `/api/other-incomes/${editingOtherIncomeId}` : '/api/other-incomes';
    const method = editingOtherIncomeId ? 'PUT' : 'POST';

    try {
        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date, concept, amount, reference })
        });
        
        if (res.ok) {
            showToast(editingOtherIncomeId ? "Ingreso actualizado correctamente." : "Ingreso registrado correctamente.");
            closeModal('modal-add-other-income');
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al guardar el ingreso.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function handleAddCharge(e) {
    e.preventDefault();
    const unit = document.getElementById('charge-unit').value;
    const type = document.getElementById('charge-type').value;
    const amount = parseFloat(document.getElementById('charge-amount').value);
    const description = document.getElementById('charge-description').value;

    if (!unit) {
        showToast("Por favor selecciona una unidad.", "warning");
        return;
    }

    try {
        const res = await fetch('/api/additional-charges', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ unit, type, amount, description })
        });
        
        if (res.ok) {
            showToast("Cargo extraordinario emitido correctamente.");
            document.getElementById('form-add-charge').reset();
            closeModal('modal-add-charge');
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al emitir el cargo.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function handleAddBankTransaction(e) {
    e.preventDefault();
    const date = document.getElementById('bank-date').value;
    const reference = document.getElementById('bank-reference').value;
    const amount = parseFloat(document.getElementById('bank-amount').value);
    const detail = document.getElementById('bank-detail').value;

    try {
        const res = await fetch('/api/bank-statement-add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date, reference, amount, detail })
        });
        
        if (res.ok) {
            showToast("Transacción bancaria registrada.");
            document.getElementById('form-add-bank').reset();
            const todayStr = new Date().toISOString().split('T')[0];
            document.getElementById('bank-date').value = todayStr;
            closeModal('modal-add-bank');
            loadAllData();
        } else {
            showToast("Error al registrar transacción bancaria.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

// Generic settings save helper to avoid configuration loss
async function saveSettings(updatedFields) {
    const payload = { ...settingsData, ...updatedFields };
    delete payload.google_credentials_json_configured;
    
    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        return res;
    } catch (err) {
        console.error("Error saving settings:", err);
        return null;
    }
}

async function handleSaveGoogleSettings(e) {
    e.preventDefault();
    const use_google_sheets = document.getElementById('config-use-sheets').checked;
    const spreadsheet_id = document.getElementById('config-spreadsheet-id').value;
    const google_credentials_json = document.getElementById('config-credentials-json').value;
    
    const res = await saveSettings({ use_google_sheets, spreadsheet_id, google_credentials_json });
    if (res && res.ok) {
        showToast("Configuración de Google Sheets guardada.");
        loadAllData();
    } else if (res) {
        const err = await res.json();
        showToast(err.detail || "Error al configurar Google Sheets.", "error");
    } else {
        showToast("Error de comunicación.", "error");
    }
}

async function handleSaveRulesSettings(e) {
    e.preventDefault();
    const late_fee_day = parseInt(document.getElementById('config-late-day').value);
    const late_fee_amount = parseFloat(document.getElementById('config-late-amount').value);
    const default_aliquot_base = parseFloat(document.getElementById('config-default-aliquot').value);
    const currency = document.getElementById('config-currency').value;
    const reserve_fund_percentage = document.getElementById('config-reserve-percentage') ? parseFloat(document.getElementById('config-reserve-percentage').value) : 5.0;
    const condo_name = document.getElementById('config-condo-name').value;
    const condo_ruc = document.getElementById('config-condo-ruc') ? document.getElementById('config-condo-ruc').value : "";
    const condo_address = document.getElementById('config-condo-address') ? document.getElementById('config-condo-address').value : "";
    const receipt_recipient_type = document.getElementById('config-receipt-recipient').value;
    const app_mode = document.getElementById('config-app-mode').value;
    
    const res = await saveSettings({ late_fee_day, late_fee_amount, default_aliquot_base, currency, reserve_fund_percentage, condo_name, condo_ruc, condo_address, receipt_recipient_type, app_mode });
    if (res && res.ok) {
        showToast("Parámetros de reglas guardados.");
        loadAllData();
    } else {
        showToast("Error al guardar parámetros.", "error");
    }
}

// Test google sheets connection without saving checkbox
async function testGoogleConnection() {
    const spreadsheet_id = document.getElementById('config-spreadsheet-id').value;
    const google_credentials_json = document.getElementById('config-credentials-json').value;
    
    if (!spreadsheet_id || !google_credentials_json) {
        showToast("Por favor ingresa el Spreadsheet ID y las credenciales JSON.", "warning");
        return;
    }
    
    showToast("Probando conexión con Google Sheets...", "warning");
    
    try {
        const res = await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                spreadsheet_id,
                google_credentials_json,
                use_google_sheets: true,
                late_fee_day: parseInt(document.getElementById('config-late-day').value),
                late_fee_amount: parseFloat(document.getElementById('config-late-amount').value),
                initial_bank_balance: settingsData.initial_bank_balance || 0.00,
                default_aliquot_base: settingsData.default_aliquot_base || 70.00
            })
        });
        
        if (res.ok) {
            showToast("¡Conexión Exitosa con Google Sheets!");
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Conexión fallida. Revisa el ID y las credenciales.", "error");
        }
    } catch (err) {
        showToast("Error de red al intentar conectar.", "error");
    }
}

// Modal Manual Validation Logic
function calculateSuggestedLateFee(type, monthDesc, paymentDateStr) {
    if (type !== 'aliquot' || !monthDesc || !paymentDateStr) return 0.0;
    
    const parts = monthDesc.replace('/', ' ').trim().split(/\s+/);
    if (parts.length < 2) return 0.0;
    const monthName = parts[0].toLowerCase();
    const year = parseInt(parts[parts.length - 1], 10);
    if (!year) return 0.0;

    const monthMap = {
        'enero': 1, 'febrero': 2, 'marzo': 3, 'abril': 4, 'mayo': 5, 'junio': 6,
        'julio': 7, 'agosto': 8, 'septiembre': 9, 'octubre': 10, 'noviembre': 11, 'diciembre': 12
    };
    const targetMonth = monthMap[monthName];
    if (!targetMonth) return 0.0;

    const lateDay = parseInt((settingsData && settingsData.late_fee_day) || 15, 10);
    const lateFeeAmount = parseFloat((settingsData && settingsData.late_fee_amount) || 5.0);

    const pad = (n) => String(n).padStart(2, '0');
    let limitDayAdjusted = lateDay;
    if (targetMonth === 2) limitDayAdjusted = Math.min(limitDayAdjusted, 28);
    else if ([4, 6, 9, 11].includes(targetMonth)) limitDayAdjusted = Math.min(limitDayAdjusted, 30);

    const deadlineStr = `${year}-${pad(targetMonth)}-${pad(limitDayAdjusted)}`;

    if (paymentDateStr > deadlineStr) {
        return lateFeeAmount;
    }
    return 0.0;
}

function updateModalLateFee() {
    const type = document.getElementById('modal-item-type').value;
    const monthDesc = document.getElementById('modal-text-month').innerText;
    const payDate = document.getElementById('modal-input-payment-date').value;
    if (type === 'aliquot') {
        const fee = calculateSuggestedLateFee(type, monthDesc, payDate);
        document.getElementById('modal-input-late-fee').value = fee.toFixed(2);
    }
}
window.updateModalLateFee = updateModalLateFee;

function checkModalSurplus() {
    const type = document.getElementById('modal-item-type').value;
    const container = document.getElementById('modal-surplus-container');
    if (!container) return;

    if (type !== 'aliquot') {
        container.style.display = 'none';
        return;
    }

    const itemId = document.getElementById('modal-item-id').value;
    const existingAliquot = aliquotsData.find(a => String(a.id) === String(itemId));
    const unitId = existingAliquot ? existingAliquot.unit : (document.getElementById('modal-text-unit').innerText.replace('Depto', '').trim());
    
    // Find unit base aliquot
    const unitObj = unitsData.find(u => String(u.id) === String(unitId));
    const baseAliquot = unitObj ? parseFloat(unitObj.aliquot_base || 25.0) : 25.0;
    
    const depositAmount = parseFloat(document.getElementById('modal-input-amount').value) || 0.0;
    const currency = (settingsData && settingsData.currency) || '$';

    if (depositAmount > baseAliquot) {
        const surplus = depositAmount - baseAliquot;
        container.style.display = 'block';
        
        // Check if unit has pending debt in additionalChargesData
        const pendingDebts = additionalChargesData.filter(c => 
            String(c.unit) === String(unitId) && 
            c.status === 'Pendiente' && 
            parseFloat(c.amount || 0) > 0
        );
        const totalPendingDebt = pendingDebts.reduce((sum, c) => sum + parseFloat(c.amount || 0), 0);
        
        const surplusText = document.getElementById('modal-surplus-text');
        const debtDesc = document.getElementById('modal-surplus-debt-desc');
        const optDebt = document.getElementById('modal-surplus-dest-debt');
        const optFuture = document.getElementById('modal-surplus-dest-future');
        const debtLabel = document.getElementById('modal-surplus-opt-debt-label');

        surplusText.innerHTML = `El monto depositado (<strong>${currency}${depositAmount.toFixed(2)}</strong>) cubre la alícuota de <strong>${currency}${baseAliquot.toFixed(2)}</strong>. Existe un saldo disponible de <strong>${currency}${surplus.toFixed(2)}</strong>.`;

        if (totalPendingDebt > 0) {
            debtLabel.style.display = 'flex';
            const firstDebt = pendingDebts[0];
            const debtName = firstDebt.description || firstDebt.type;
            debtDesc.innerText = `Existe una deuda pendiente total de ${currency}${totalPendingDebt.toFixed(2)} (${debtName}: ${currency}${parseFloat(firstDebt.amount).toFixed(2)}).`;
            optDebt.checked = true;
        } else {
            debtLabel.style.display = 'none';
            optFuture.checked = true;
        }
        
        // Update future aliquots description with next month name
        const monthDesc = document.getElementById('modal-text-month').innerText;
        const parts = monthDesc.replace('/', ' ').trim().split(/\s+/);
        if (parts.length >= 2) {
            const curMonth = parts[0];
            const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
            const mIdx = MONTHS.findIndex(m => m.toLowerCase() === curMonth.toLowerCase());
            const nextM = (mIdx !== -1 && mIdx < 11) ? MONTHS[mIdx + 1] : "Siguiente Mes";
            document.getElementById('modal-surplus-future-desc').innerText = `Se abonará el saldo a la alícuota de ${nextM} y meses posteriores.`;
        }
        if (window.lucide) lucide.createIcons();
    } else {
        container.style.display = 'none';
    }
}
window.checkModalSurplus = checkModalSurplus;

function openManualValidationModal(id, type, unit, monthDesc, amount) {
    document.getElementById('modal-item-id').value = id;
    document.getElementById('modal-item-type').value = type;
    document.getElementById('modal-text-unit').innerText = `Depto ${unit}`;
    document.getElementById('modal-text-month').innerText = monthDesc;
    let existingItem = null;
    if (type === 'aliquot') {
        existingItem = aliquotsData.find(a => String(a.id) === String(id));
    } else {
        existingItem = additionalChargesData.find(c => String(c.id) === String(id));
    }

    const hasPreviousAbonos = Boolean(
        existingItem &&
        existingItem.status === 'Pendiente' &&
        ((existingItem.paid_amount && Number(existingItem.paid_amount) > 0) ||
         (existingItem.abonos && Array.isArray(existingItem.abonos) && existingItem.abonos.length > 0))
    );

    let initialAmount = (existingItem && existingItem.voucher_amount) ? Number(existingItem.voucher_amount) : amount;
    if (!hasPreviousAbonos && type === 'charge' && existingItem && existingItem.reference && (!existingItem.voucher_amount)) {
        const bankTx = (bankStatementData || []).find(b => String(b.reference).trim().toLowerCase() === String(existingItem.reference).trim().toLowerCase());
        if (bankTx && bankTx.amount) {
            initialAmount = Number(bankTx.amount);
        }
    }
    document.getElementById('modal-text-amount').innerText = `${settingsData.currency || '$'}${Number(initialAmount).toFixed(2)}`;
    document.getElementById('modal-input-amount').value = Number(initialAmount).toFixed(2);
    
    // Set payment date: for a new individual abono use today; otherwise use existing single date if valid
    let effectiveDate = new Date().toISOString().split('T')[0];
    if (!hasPreviousAbonos && existingItem && existingItem.payment_date && !String(existingItem.payment_date).includes(',')) {
        effectiveDate = existingItem.payment_date;
    }
    document.getElementById('modal-input-payment-date').value = effectiveDate;
    
    // Suggest reference: for a new individual abono generate a fresh reference so previous ones are not overwritten
    if (!hasPreviousAbonos && existingItem && existingItem.reference) {
        document.getElementById('modal-input-reference').value = existingItem.reference;
    } else {
        document.getElementById('modal-input-reference').value = `MAN-${intDate()}`;
    }
    
    // Suggest calculated late fee from actual payment date
    if (type === 'aliquot') {
        const fee = calculateSuggestedLateFee(type, monthDesc, effectiveDate);
        document.getElementById('modal-input-late-fee').value = fee.toFixed(2);
    } else if (existingItem && existingItem.late_fee !== undefined && existingItem.late_fee !== null) {
        document.getElementById('modal-input-late-fee').value = Number(existingItem.late_fee).toFixed(2);
    } else {
        document.getElementById('modal-input-late-fee').value = "0.00";
    }
    
    checkModalSurplus();
    document.getElementById('modal-reconcile-manual').classList.add('open');
}

function closeManualValidationModal() {
    document.getElementById('modal-reconcile-manual').classList.remove('open');
}

async function handleSubmitManualValidation(e) {
    e.preventDefault();
    const id = document.getElementById('modal-item-id').value;
    const type = document.getElementById('modal-item-type').value;
    const reference = document.getElementById('modal-input-reference').value;
    const payment_date = document.getElementById('modal-input-payment-date').value;
    const late_fee = parseFloat(document.getElementById('modal-input-late-fee').value);
    const amount = parseFloat(document.getElementById('modal-input-amount').value);
    const receipt_recipient = document.getElementById('modal-input-recipient').value;
    const surplusDestEl = document.querySelector('input[name="modal-surplus-destination"]:checked');
    const surplus_destination = surplusDestEl ? surplusDestEl.value : 'future_aliquots';

    try {
        const res = await fetch('/api/reconcile-manual', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, type, reference, payment_date, late_fee, amount, receipt_recipient, surplus_destination })
        });
        
        if (res.ok) {
            const result = await res.json();
            showToast("Pago validado manualmente. Recibo PDF generado.");
            closeManualValidationModal();
            loadAllData();
            promptSendReceiptAfterReconcile(result.item_id || id, result.item_type || type, result.unit_id, result.receipt_url);
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al validar el pago.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

function promptSendReceiptAfterReconcile(itemId, itemType, unitId, receiptUrl) {
    const modal = document.getElementById('modal-confirm-send-receipt');
    if (!modal || !itemId) return;

    const msgEl = document.getElementById('confirm-send-receipt-msg');
    if (msgEl) {
        const unitText = unitId ? ` para el <strong>Depto ${escapeHtml(String(unitId))}</strong>` : '';
        msgEl.innerHTML = `El recibo PDF oficial${unitText} ha sido generado correctamente. ¿Deseas enviarlo ahora al residente por Correo y WhatsApp?`;
    }

    const previewBtn = document.getElementById('confirm-send-receipt-preview');
    if (previewBtn) {
        if (receiptUrl) {
            previewBtn.href = getAuthUrl(receiptUrl);
            previewBtn.style.display = 'inline-flex';
        } else {
            previewBtn.style.display = 'none';
        }
    }

    const yesBtn = document.getElementById('btn-confirm-send-receipt-yes');
    if (yesBtn) {
        yesBtn.onclick = async () => {
            closeModal('modal-confirm-send-receipt');
            await resendReceipt(itemId, itemType || 'aliquot');
        };
    }

    openModal('modal-confirm-send-receipt');
    if (window.lucide) lucide.createIcons();
}
window.promptSendReceiptAfterReconcile = promptSendReceiptAfterReconcile;

// Helper intDate
function intDate() {
    return Math.floor(Date.now() / 1000);
}

// WHATSAPP CHAT SIMULATOR
function loadCaseTemplate(caseType) {
    const msgInput = document.getElementById('chat-message-text');
    let fileSimName = "";
    
    if (caseType === 'jenny') {
        msgInput.value = `Envío comprobante de pago del mes de Abril que hubo esté error.
Nombre: Jenny Portilla Bustamante 
Cédula: 171391685-4 
Departamento: 701
Mes: Abril/ 2026`;
        fileSimName = "comprobante_deposito_701.png";
    } 
    else if (caseType === 'sofia') {
        msgInput.value = `Hola, envío el pago de la alícuota del depto 302, correspondiente a Mayo de 2026.
Nombre: Sofia Herrera
Departamento: 302
Mes: Mayo / 2026`;
        fileSimName = "deposito_sofia_mayo.jpg";
    }
    else if (caseType === 'manual') {
        msgInput.value = `Envío el pago de Abril.
Nombre: Jenny Portilla
Departamento: 701
Mes: Abril`;
        fileSimName = "comprobante_falso_000000.pdf";
    }
    else if (caseType === 'extraordinaria') {
        msgInput.value = `Buenas tardes administrador, realizo la transferencia por concepto de la cuota extraordinaria para el mantenimiento del ascensor del depto 701.
Nombre: Jenny Portilla
Departamento: 701
Monto: 50.00`;
        fileSimName = "transferencia_ascensor_extra.jpg";
    }
    else if (caseType === 'saldo') {
        msgInput.value = "Hola, cuánto debo en el Depto 701?";
        fileSimName = "";
    }
    else if (caseType === 'areas') {
        msgInput.value = "Cuáles son las áreas comunales disponibles y sus normas?";
        fileSimName = "";
    }
    else if (caseType === 'certificado') {
        msgInput.value = "Deseo mi certificado de no adeudar Depto 106";
        fileSimName = "";
    }
    
    // Simulate file attachment
    if (fileSimName) {
        attachedFile = {
            name: fileSimName,
            isMock: true
        };
        const badge = document.getElementById('chat-file-badge');
        document.getElementById('file-name-text').innerText = fileSimName;
        badge.style.display = 'inline-flex';
    } else {
        clearAttachedFile();
    }
}

function sendQuickBotMessage(txt) {
    const input = document.getElementById('chat-message-text');
    if (input) {
        input.value = txt;
        const form = document.getElementById('form-whatsapp-chat');
        if (form) {
            form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
    }
}

function handleFileSelected(e) {
    const file = e.target.files[0];
    if (file) {
        attachedFile = file;
        const badge = document.getElementById('chat-file-badge');
        document.getElementById('file-name-text').innerText = file.name;
        badge.style.display = 'inline-flex';
    }
}

function clearAttachedFile() {
    attachedFile = null;
    document.getElementById('chat-file-upload').value = "";
    document.getElementById('chat-file-badge').style.display = 'none';
}

async function handleSendWhatsapp(e) {
    e.preventDefault();
    const msgText = document.getElementById('chat-message-text').value;
    if (!msgText.trim()) return;

    // Append outgoing message bubble to chat
    appendChatMessage(msgText, 'outgoing', attachedFile ? attachedFile.name : null);
    
    // Reset inputs
    document.getElementById('chat-message-text').value = "";
    const currentAttachment = attachedFile;
    clearAttachedFile();
    
    // Show bot typing indicator
    const typingIndicator = appendTypingIndicator();
    
    // Send request to API
    try {
        const formData = new FormData();
        formData.append('message', msgText);
        
        if (currentAttachment) {
            if (currentAttachment.isMock) {
                // If it's a mock demo file, we send a blank file with the target name so backend OCR-simulator handles it
                const blob = new Blob(["demo-content"], { type: 'image/png' });
                formData.append('file', blob, currentAttachment.name);
            } else {
                formData.append('file', currentAttachment);
            }
        }
        
        const res = await fetch('/api/upload-receipt', {
            method: 'POST',
            body: formData
        });
        
        // Remove typing indicator
        typingIndicator.remove();
        
        if (res.ok) {
            const result = await res.json();
            
            if (result.status === 'bot_reply') {
                // Conversational resident self-service response
                let formattedMsg = escapeHtml(result.message || '')
                    .replace(/\n/g, '<br/>')
                    .replace(/\*([^\*]+)\*/g, '<b>$1</b>')
                    .replace(/_([^_]+)_/g, '<i>$1</i>')
                    .replace(/`([^`]+)`/g, '<code>$1</code>');
                
                appendChatMessage(`<b>[ASISTENTE]</b><br/><br/>${formattedMsg}`, 'incoming', null, result.action_url);
            }
            else if (result.status === 'success') {
                // Bot success response
                const botReply = `<b>[ASISTENTE] ✅ CONCILIACIÓN AUTOMÁTICA EXITOSA</b><br/><br/>
                ${result.message}<br/><br/>
                <b>Detalles Procesados:</b><br/>
                • Propietario: ${result.details.propietario}<br/>
                • Depto: ${result.details.unidad}<br/>
                • Tipo: ${result.details.tipo}<br/>
                ${result.details.mes ? `• Mes: ${result.details.mes}<br/>` : ''}
                • Monto: ${settingsData.currency || '$'}${result.details.monto.toFixed(2)}<br/>
                ${result.details.multa > 0 ? `• Multa: ${settingsData.currency || '$'}${result.details.multa.toFixed(2)}<br/>` : ''}
                • Transacción Ref: <code>${result.details.referencia}</code><br/>
                • Fecha Banco: ${result.details.fecha_pago}<br/><br/>
                <i>Tu recibo ha sido generado oficialmente. Puedes descargarlo aquí abajo.</i>`;
                
                appendChatMessage(botReply, 'incoming', null, result.receipt_url);
                showToast("Comprobante conciliado y validado en banco.");
                if (result.item_id) {
                    promptSendReceiptAfterReconcile(
                        result.item_id,
                        result.item_type || 'aliquot',
                        result.unit_id || (result.details && result.details.unidad),
                        result.receipt_url
                    );
                }
            } 
            else if (result.status === 'manual_validation') {
                // Bot manual validation warning response
                const botReply = `<b>[ASISTENTE] ⚠️ ATENCIÓN: VALIDACIÓN MANUAL REQUERIDA</b><br/><br/>
                ${result.message}<br/><br/>
                El comprobante físico fue leído, pero la referencia bancaria <code>${result.details.referencia}</code> no coincide con un saldo disponible no conciliado en nuestro estado de cuenta bancario.<br/><br/>
                <b>Detalles Registrados:</b><br/>
                • Unidad: ${result.details.unidad} (${result.details.propietario})<br/>
                • Monto leído: ${settingsData.currency || '$'}${result.details.monto.toFixed(2)}<br/>
                • Periodo: ${result.details.mes || 'N/A'}<br/><br/>
                <i>El pago ha sido registrado en estado 'Validación Manual'. La administración verificará el caso a la brevedad.</i>`;
                
                appendChatMessage(botReply, 'incoming', null, null, 'warning-bubble');
                showToast("El depósito requiere validación manual del banco.", "warning");
            } 
            else {
                // Bot error
                appendChatMessage(`<b>[ASISTENTE] ❌ ERROR AL PROCESAR</b><br/><br/>${result.message}`, 'incoming', null, null, 'error-bubble');
                showToast(result.message, "error");
            }
            
            // Reload all lists to sync view
            loadAllData();
            
        } else {
            typingIndicator.remove();
            appendChatMessage("<b>[ASISTENTE] ❌ ERROR</b><br/>No se pudo comunicar con el servidor de análisis de comprobantes.", 'incoming');
            showToast("Error al procesar el mensaje.", "error");
        }
    } catch (err) {
        typingIndicator.remove();
        appendChatMessage("<b>[ASISTENTE] ❌ ERROR DE RED</b><br/>Ocurrió un fallo de red durante el procesamiento.", 'incoming');
        showToast("Error de conexión.", "error");
    }
}

function appendChatMessage(text, direction, fileName = null, receiptUrl = null, bubbleClass = '') {
    const container = document.getElementById('chat-messages-container');
    const msgDiv = document.createElement('div');
    msgDiv.className = `message message-${direction} ${bubbleClass}`;
    
    let filePreviewHtml = '';
    if (fileName) {
        filePreviewHtml = `
            <div class="attached-file-preview">
                <i data-lucide="image" style="width:14px;height:14px;"></i>
                <span>${fileName}</span>
            </div>
        `;
    }
    
    let receiptBtnHtml = '';
    if (receiptUrl) {
        receiptBtnHtml = `
            <a href="${getAuthUrl(receiptUrl)}" target="_blank" class="btn-chat-receipt">
                <i data-lucide="file-text" style="width:14px;height:14px;"></i>
                Descargar Recibo Oficial (PDF)
            </a>
        `;
    }

    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    msgDiv.innerHTML = `
        ${filePreviewHtml}
        <p>${text.replace(/\n/g, '<br/>')}</p>
        ${receiptBtnHtml}
        <span class="message-time">${timeStr}</span>
    `;
    
    container.appendChild(msgDiv);
    lucide.createIcons();
    
    // Scroll to bottom
    container.scrollTop = container.scrollHeight;
    return msgDiv;
}

function appendTypingIndicator() {
    const container = document.getElementById('chat-messages-container');
    const msgDiv = document.createElement('div');
    msgDiv.className = 'message message-incoming typing-message-container';
    msgDiv.innerHTML = `
        <div class="typing-indicator">
            <span></span>
            <span></span>
            <span></span>
        </div>
        <span class="typing-text">Asistente está conciliando comprobante con banco...</span>
    `;
    container.appendChild(msgDiv);
    container.scrollTop = container.scrollHeight;
    return msgDiv;
}

/* BANK STATEMENT MULTI-FORMAT UPLOAD & MANUAL RECONCILIATION CODES */

// Drag and Drop Zone Initialization
function initStatementUpload() {
    const dropZone = document.getElementById('statement-upload-zone');
    const fileInput = document.getElementById('statement-file-input');

    if (!dropZone || !fileInput) return;

    // Trigger file selection on click
    dropZone.addEventListener('click', () => fileInput.click());

    // Highlight drop zone on dragover
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    // Remove highlight on dragleave
    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    // Handle dropped file
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            handleStatementFile(e.dataTransfer.files[0]);
        }
    });

    // Handle selected file from dialog
    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleStatementFile(e.target.files[0]);
        }
    });
}

function handleStatementFile(file) {
    statementUploadedFile = file;
    document.getElementById('statement-file-name-text').innerText = file.name;
    document.getElementById('statement-file-info').style.display = 'flex';
    document.getElementById('statement-upload-zone').style.display = 'none';
}

function clearStatementFile() {
    statementUploadedFile = null;
    const finput = document.getElementById('statement-file-input');
    if (finput) finput.value = '';
    const finfo = document.getElementById('statement-file-info');
    if (finfo) finfo.style.display = 'none';
    const fzone = document.getElementById('statement-upload-zone');
    if (fzone) fzone.style.display = 'flex';
    const detBox = document.getElementById('statement-detected-bank-box');
    if (detBox) detBox.style.display = 'none';
}

async function uploadStatementFile() {
    if (!statementUploadedFile) {
        showToast("Selecciona o arrastra un archivo primero.", "warning");
        return;
    }

    const processBtn = document.getElementById('btn-process-statement');
    processBtn.disabled = true;
    processBtn.innerText = "Procesando...";

    const formData = new FormData();
    formData.append('file', statementUploadedFile);

    try {
        const res = await fetch('/api/upload-bank-statement', {
            method: 'POST',
            body: formData
        });

        if (res.ok) {
            const result = await res.json();
            const bankMsg = result.detected_bank ? ` Formato detectado: ${result.detected_bank}.` : '';
            showToast(`Estado de cuenta procesado con éxito.${bankMsg} ${result.added} transacciones nuevas, ${result.duplicates} duplicados omitidos.`, "success");
            clearStatementFile();
            closeModal('modal-upload-statement');
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al subir el estado de cuenta.", "error");
            processBtn.disabled = false;
            processBtn.innerText = "Procesar";
        }
    } catch (err) {
        showToast("Error de conexión al servidor.", "error");
        processBtn.disabled = false;
        processBtn.innerText = "Procesar";
    }
}

// Collapsible Form
function toggleManualBankForm() {
    const form = document.getElementById('form-add-bank');
    const icon = document.getElementById('icon-toggle-manual-bank');
    
    if (form.style.display === 'none') {
        form.style.display = 'flex';
        icon.style.transform = 'rotate(180deg)';
    } else {
        form.style.display = 'none';
        icon.style.transform = 'rotate(0deg)';
    }
}

// Interactive reconciliation lists rendering
function renderReconciliationLists() {
    const paymentsList = document.getElementById('reconcile-payments-list');
    const bankList = document.getElementById('reconcile-bank-list');
    
    if (!paymentsList || !bankList) return;

    paymentsList.innerHTML = "";
    bankList.innerHTML = "";

    const currency = settingsData.currency || '$';

    // 1. Gather all pending payments
    const pendingPayments = [];
    
    aliquotsData.forEach(a => {
        if (a.status === 'Pendiente' || a.status === 'Validación Manual') {
            pendingPayments.push({
                id: a.id,
                type: 'aliquot',
                unit: a.unit,
                owner: a.owner,
                label: `Depto ${a.unit} - Alícuota ${a.month}`,
                amount: a.amount + a.late_fee,
                status: a.status,
                meta: `Mes: ${a.month} / ${a.year}`
            });
        }
    });

    additionalChargesData.forEach(c => {
        if (c.status === 'Pendiente' || c.status === 'Validación Manual') {
            pendingPayments.push({
                id: c.id,
                type: 'charge',
                unit: c.unit,
                owner: c.owner,
                label: `Depto ${c.unit} - ${c.type}`,
                amount: c.amount,
                status: c.status,
                meta: c.description
            });
        }
    });

    document.getElementById('reconcile-payments-count').innerText = pendingPayments.length;

    if (pendingPayments.length === 0) {
        paymentsList.innerHTML = getEmptyStateHtml('inbox', 'No hay cobros pendientes.');
        lucide.createIcons();
    } else {
        pendingPayments.forEach(p => {
            const card = document.createElement('div');
            const isSelected = selectedPayment && selectedPayment.id === p.id && selectedPayment.type === p.type;
            card.className = `reconcile-card ${isSelected ? 'selected-payment' : ''}`;
            
            card.innerHTML = `
                <div class="reconcile-card-header">
                    <span class="reconcile-card-title">${p.label}</span>
                    <span class="reconcile-card-amount">${currency}${p.amount.toFixed(2)}</span>
                </div>
                <div class="reconcile-card-meta">${p.owner}</div>
                <div class="reconcile-card-desc">${p.meta}</div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                    <span class="status-badge ${p.status === 'Validación Manual' ? 'manual' : 'pending'}" style="font-size:0.65rem; padding: 2px 6px;">
                        ${p.status === 'Validación Manual' ? 'Val. Manual' : 'Pendiente'}
                    </span>
                </div>
            `;
            
            card.addEventListener('click', () => selectPaymentItem(p));
            paymentsList.appendChild(card);
        });
    }

    // 2. Gather unreconciled bank transactions
    const pendingBankTx = bankStatementData.filter(b => !b.reconciled);
    document.getElementById('reconcile-bank-count').innerText = pendingBankTx.length;

    if (pendingBankTx.length === 0) {
        bankList.innerHTML = getEmptyStateHtml('landmark', 'No hay depósitos sin conciliar.');
        lucide.createIcons();
    } else {
        pendingBankTx.forEach(b => {
            const card = document.createElement('div');
            const isSelected = selectedBankTx && selectedBankTx.reference === b.reference;
            card.className = `reconcile-card ${isSelected ? 'selected-bank' : ''}`;
            
            card.innerHTML = `
                <div class="reconcile-card-header">
                    <span class="reconcile-card-title">Ref: ${b.reference}</span>
                    <span class="reconcile-card-amount">${currency}${b.amount.toFixed(2)}</span>
                </div>
                <div class="reconcile-card-meta">${b.date}</div>
                <div class="reconcile-card-desc">${b.detail}</div>
            `;
            
            card.addEventListener('click', () => selectBankItem(b));
            bankList.appendChild(card);
        });
    }
}

function selectPaymentItem(p) {
    if (selectedPayment && selectedPayment.id === p.id && selectedPayment.type === p.type) {
        // Toggle off
        selectedPayment = null;
    } else {
        selectedPayment = p;
    }
    updateReconciliationDisplay();
    renderReconciliationLists();
}

function selectBankItem(b) {
    if (selectedBankTx && selectedBankTx.reference === b.reference) {
        // Toggle off
        selectedBankTx = null;
    } else {
        selectedBankTx = b;
    }
    updateReconciliationDisplay();
    renderReconciliationLists();
}

function updateReconciliationDisplay() {
    const paymentDisplay = document.getElementById('selected-payment-display');
    const bankDisplay = document.getElementById('selected-bank-display');
    const reconcileBtn = document.getElementById('btn-reconcile-pair');
    const warningText = document.getElementById('match-amount-diff-warning');
    const currency = settingsData.currency || '$';

    // Payment Box
    if (selectedPayment) {
        paymentDisplay.innerText = `${selectedPayment.label} (${currency}${selectedPayment.amount.toFixed(2)})`;
        paymentDisplay.className = "selected-match-display filled-payment";
    } else {
        paymentDisplay.innerText = "Ninguno seleccionado";
        paymentDisplay.className = "selected-match-display empty";
    }

    // Bank Box
    if (selectedBankTx) {
        bankDisplay.innerText = `Ref: ${selectedBankTx.reference} (${currency}${selectedBankTx.amount.toFixed(2)})`;
        bankDisplay.className = "selected-match-display filled-bank";
    } else {
        bankDisplay.innerText = "Ninguna seleccionada";
        bankDisplay.className = "selected-match-display empty";
    }

    // Warn if amounts differ
    if (selectedPayment && selectedBankTx) {
        const diff = Math.abs(selectedPayment.amount - selectedBankTx.amount);
        if (diff > 0.01) {
            warningText.style.display = 'flex';
        } else {
            warningText.style.display = 'none';
        }
        reconcileBtn.disabled = false;
    } else {
        warningText.style.display = 'none';
        reconcileBtn.disabled = true;
    }
}

function clearReconciliationSelection() {
    selectedPayment = null;
    selectedBankTx = null;
    updateReconciliationDisplay();
}

async function reconcileSelectedPair() {
    if (!selectedPayment || !selectedBankTx) return;

    const reconcileBtn = document.getElementById('btn-reconcile-pair');
    reconcileBtn.disabled = true;
    reconcileBtn.innerHTML = "Procesando...";

    try {
        const res = await fetch('/api/reconcile-pair', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                payment_id: selectedPayment.id,
                payment_type: selectedPayment.type,
                bank_reference: selectedBankTx.reference,
                receipt_recipient: document.getElementById('pair-input-recipient').value
            })
        });

        if (res.ok) {
            const result = await res.json();
            showToast("Vinculación y conciliación exitosa. Recibo PDF generado.");
            clearReconciliationSelection();
            loadAllData();
            promptSendReceiptAfterReconcile(
                result.item_id || selectedPayment.id,
                result.item_type || selectedPayment.type,
                result.unit_id,
                result.receipt_url
            );
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al realizar la conciliación.", "error");
            reconcileBtn.disabled = false;
            reconcileBtn.innerHTML = '<i data-lucide="link"></i> Vincular y Conciliar Seleccionados';
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
        reconcileBtn.disabled = false;
        reconcileBtn.innerHTML = '<i data-lucide="link"></i> Vincular y Conciliar Seleccionados';
    }
    lucide.createIcons();
}

// ==========================================
// PHASE 2: TREASURY AND SMART AUTO-RECONCILIATION
// ==========================================

async function fetchTreasurySummary() {
    try {
        const res = await fetch('/api/treasury/summary');
        if (res.ok) {
            treasuryData = await res.json();
            renderTreasuryCards();
        }
    } catch (err) {
        console.error("Error fetching treasury summary:", err);
    }
}

function renderTreasuryCards() {
    const currency = settingsData.currency || '$';
    const opFundEl = document.getElementById('treasury-operating-fund');
    const resFundEl = document.getElementById('treasury-reserve-fund');
    const resPctEl = document.getElementById('treasury-reserve-pct');
    const pettyEl = document.getElementById('treasury-petty-cash');
    const pettyBadgeEl = document.getElementById('petty-cash-current-badge');

    if (opFundEl) opFundEl.innerText = `${currency}${(treasuryData.operating_fund || 0).toFixed(2)}`;
    if (resFundEl) resFundEl.innerText = `${currency}${(treasuryData.reserve_fund || 0).toFixed(2)}`;
    if (resPctEl) resPctEl.innerText = treasuryData.reserve_fund_percentage !== undefined ? treasuryData.reserve_fund_percentage : 5;
    if (pettyEl) pettyEl.innerText = `${currency}${(treasuryData.petty_cash_balance || 0).toFixed(2)}`;
    if (pettyBadgeEl) pettyBadgeEl.innerText = `Saldo: ${currency}${(treasuryData.petty_cash_balance || 0).toFixed(2)}`;
}

async function fetchPettyCash() {
    try {
        const res = await fetch('/api/treasury/petty-cash');
        if (res.ok) {
            pettyCashData = await res.json();
            renderPettyCashTable();
        }
    } catch (err) {
        console.error("Error fetching petty cash:", err);
    }
}

function renderPettyCashTable() {
    const tbody = document.getElementById('petty-cash-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    const currency = settingsData.currency || '$';

    if (!pettyCashData || pettyCashData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 25px;">No hay movimientos de caja chica registrados.</td></tr>`;
        return;
    }

    pettyCashData.forEach(tx => {
        const tr = document.createElement('tr');
        const isEgreso = tx.type === 'Egreso';
        const typeBadge = isEgreso 
            ? `<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.25);">Egreso</span>`
            : `<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.25);">Ingreso</span>`;
        const amountSign = isEgreso ? `-${currency}${tx.amount.toFixed(2)}` : `+${currency}${tx.amount.toFixed(2)}`;
        const amountColor = isEgreso ? '#f87171' : '#34d399';

        tr.innerHTML = `
            <td>${escapeHtml(tx.date || '')}</td>
            <td>${typeBadge}</td>
            <td style="font-weight: 600; color: ${amountColor};">${amountSign}</td>
            <td><span class="badge badge-purple" style="font-size: 0.75rem;">${escapeHtml(tx.category || '')}</span></td>
            <td>${escapeHtml(tx.concept || '')}</td>
            <td>${escapeHtml(tx.voucher || '-')}</td>
            <td>${escapeHtml(tx.responsible || '-')}</td>
            <td>
                <button class="btn btn-secondary-sm" style="padding: 3px 7px; color: #f87171; border-color: rgba(239, 68, 68, 0.2);" onclick="deletePettyCash(${tx.id})" title="Eliminar movimiento">
                    <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>
                </button>
            </td>
        `;
        tbody.appendChild(tr);
    });
    lucide.createIcons();
}

async function openPettyCashHistoryModal() {
    await fetchPettyCash();
    openModal('modal-view-petty-cash');
}

async function handlePettyCashSubmit(e) {
    e.preventDefault();
    const type = document.getElementById('petty-type').value;
    const amount = parseFloat(document.getElementById('petty-amount').value);
    const date = document.getElementById('petty-date').value;
    const category = document.getElementById('petty-category').value;
    const concept = document.getElementById('petty-concept').value;
    const voucher = document.getElementById('petty-voucher').value;
    const responsible = document.getElementById('petty-responsible').value;

    try {
        const res = await fetch('/api/treasury/petty-cash', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type, amount, date, category, concept, voucher, responsible })
        });

        if (res.ok) {
            showToast("Movimiento de caja chica registrado con éxito.");
            document.getElementById('form-add-petty-cash').reset();
            const todayStr = new Date().toISOString().split('T')[0];
            document.getElementById('petty-date').value = todayStr;
            closeModal('modal-add-petty-cash');
            await fetchTreasurySummary();
            await fetchPettyCash();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al registrar movimiento.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function deletePettyCash(id) {
    if (!confirm("¿Está seguro de eliminar este vale/movimiento de caja chica?")) return;
    try {
        const res = await fetch(`/api/treasury/petty-cash/${id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Movimiento eliminado de caja chica.");
            await fetchTreasurySummary();
            await fetchPettyCash();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al eliminar movimiento.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function fetchReconciliationSuggestions() {
    try {
        const res = await fetch('/api/bank/reconciliation-suggestions');
        if (res.ok) {
            smartSuggestionsData = await res.json();
            renderReconciliationSuggestions();
        }
    } catch (err) {
        console.error("Error fetching reconciliation suggestions:", err);
    }
}

function renderReconciliationSuggestions() {
    const container = document.getElementById('smart-suggestions-container');
    const badgeCount = document.getElementById('badge-smart-sug-count');
    const highCountEl = document.getElementById('smart-sug-high-count');
    const btnAutoAll = document.getElementById('btn-auto-reconcile-all');

    if (!container) return;
    container.innerHTML = '';
    const currency = settingsData.currency || '$';

    const totalCount = smartSuggestionsData ? smartSuggestionsData.length : 0;
    const highMatches = smartSuggestionsData ? smartSuggestionsData.filter(s => s.score >= 80) : [];
    
    if (badgeCount) badgeCount.innerText = `${totalCount} sugerencias`;
    if (highCountEl) highCountEl.innerText = highMatches.length;
    if (btnAutoAll) btnAutoAll.disabled = highMatches.length === 0;

    if (!smartSuggestionsData || smartSuggestionsData.length === 0) {
        container.innerHTML = `
            <div style="padding: 24px; text-align: center; color: var(--text-muted); background: rgba(255, 255, 255, 0.02); border-radius: 8px; border: 1px dashed var(--border-glass);">
                <i data-lucide="check-circle" style="width: 32px; height: 32px; color: #10b981; margin-bottom: 8px;"></i>
                <p style="font-weight: 500; margin: 0; color: #e2e8f0;">No hay sugerencias automáticas pendientes</p>
                <span style="font-size: 0.8rem; color: #94a3b8;">Todos los movimientos bancarios están conciliados o no se encontraron coincidencias automáticas de alta certeza.</span>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    smartSuggestionsData.forEach(sug => {
        const card = document.createElement('div');
        card.className = 'glass-card';
        card.style.padding = '14px 18px';
        card.style.display = 'flex';
        card.style.justifyContent = 'space-between';
        card.style.alignItems = 'center';
        card.style.flexWrap = 'wrap';
        card.style.gap = '15px';
        card.style.border = sug.score >= 80 ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border-glass)';

        const scoreBadgeStyle = sug.score >= 80 
            ? 'background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3);'
            : (sug.score >= 60 
                ? 'background: rgba(245, 158, 11, 0.15); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.3);'
                : 'background: rgba(148, 163, 184, 0.15); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.3);');

        const reasonsHtml = (sug.match_reasons || []).map(r => 
            `<span style="font-size: 0.72rem; padding: 2px 7px; border-radius: 4px; background: rgba(99, 102, 241, 0.15); color: #c7d2fe; border: 1px solid rgba(99, 102, 241, 0.25); display: inline-flex; align-items: center; gap: 3px;">
                <i data-lucide="check" style="width: 10px; height: 10px;"></i> ${escapeHtml(r)}
            </span>`
        ).join(' ');

        card.innerHTML = `
            <div style="display: flex; align-items: center; gap: 15px; flex: 1; min-width: 320px;">
                <div style="text-align: center; min-width: 65px;">
                    <span class="badge" style="${scoreBadgeStyle} font-size: 0.85rem; font-weight: 700; padding: 4px 8px; border-radius: 6px; display: block;">
                        ${sug.score}%
                    </span>
                    <span style="font-size: 0.65rem; color: var(--text-muted); text-transform: uppercase; font-weight: 600; margin-top: 3px; display: block;">
                        ${sug.confidence_level}
                    </span>
                </div>

                <div style="flex: 1;">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <span style="font-weight: 600; color: #60a5fa; font-size: 0.95rem;">
                            <i data-lucide="landmark" style="width: 14px; height: 14px; vertical-align: middle;"></i> Ref: ${escapeHtml(sug.bank_reference)}
                        </span>
                        <span style="color: var(--text-muted); font-size: 0.8rem;">(${escapeHtml(sug.bank_date || '')})</span>
                        <span style="font-weight: 700; color: #34d399; font-size: 0.95rem;">${currency}${sug.bank_amount.toFixed(2)}</span>
                    </div>
                    <div style="color: var(--text-muted); font-size: 0.8rem; margin: 3px 0 6px 0; max-width: 450px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                        ${escapeHtml(sug.bank_detail || '')}
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 5px;">
                        ${reasonsHtml}
                    </div>
                </div>

                <div style="display: flex; align-items: center; color: var(--text-muted); padding: 0 5px;">
                    <i data-lucide="arrow-right" style="width: 18px; height: 18px; color: var(--accent-light);"></i>
                </div>

                <div style="min-width: 180px;">
                    <div style="font-weight: 600; color: #e2e8f0; font-size: 0.9rem;">
                        <i data-lucide="home" style="width: 13px; height: 13px; vertical-align: middle; color: #a5b4fc;"></i> Depto ${escapeHtml(sug.unit)}
                    </div>
                    <div style="color: var(--accent-light); font-size: 0.8rem; font-weight: 500;">
                        ${escapeHtml(sug.target_label || '')}
                    </div>
                    <div style="color: var(--text-muted); font-size: 0.78rem;">
                        ${escapeHtml(sug.resident_name || '')}
                    </div>
                </div>
            </div>

            <div>
                <button class="btn btn-primary" style="padding: 7px 14px; font-size: 0.82rem;" onclick="reconcileSingleSmartSuggestion('${escapeHtml(sug.suggestion_id)}')">
                    <i data-lucide="check-check"></i> Conciliar
                </button>
            </div>
        `;
        container.appendChild(card);
    });
    lucide.createIcons();
}

async function runSmartAutoReconciliation() {
    const highMatches = smartSuggestionsData ? smartSuggestionsData.filter(s => s.score >= 80) : [];
    if (highMatches.length === 0) {
        showToast("No hay sugerencias con certeza >= 80% para conciliar automáticamente.", "warning");
        return;
    }

    if (!confirm(`¿Deseas conciliar automáticamente las ${highMatches.length} transacciones de alta certeza (>= 80%) y generar los comprobantes oficiales PDF?`)) {
        return;
    }

    const btnAutoAll = document.getElementById('btn-auto-reconcile-all');
    if (btnAutoAll) {
        btnAutoAll.disabled = true;
        btnAutoAll.innerHTML = '<i data-lucide="loader-2" class="spin"></i> Conciliando...';
    }

    try {
        const res = await fetch('/api/bank/auto-reconcile-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ min_score: 80, receipt_recipient: settingsData.receipt_recipient_type || "inquilino" })
        });

        if (res.ok) {
            const data = await res.json();
            showToast(`Auto-conciliación completada: ${data.reconciled_count} registros conciliados con éxito.`, "success");
            await loadAllData();
            await fetchTreasurySummary();
            await fetchReconciliationSuggestions();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error en auto-conciliación por lote.", "error");
        }
    } catch (err) {
        showToast("Error de conexión con el servidor.", "error");
    } finally {
        if (btnAutoAll) {
            btnAutoAll.disabled = false;
            btnAutoAll.innerHTML = `<i data-lucide="sparkles"></i> Auto-Conciliar Alta Certeza (>= 80%) (<span id="smart-sug-high-count">${highMatches.length}</span>)`;
            lucide.createIcons();
        }
    }
}

async function reconcileSingleSmartSuggestion(sugId) {
    try {
        const res = await fetch('/api/bank/auto-reconcile-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ selected_suggestion_ids: [sugId], receipt_recipient: settingsData.receipt_recipient_type || "inquilino" })
        });

        if (res.ok) {
            const data = await res.json();
            showToast(`Conciliación exitosa. Recibo PDF oficial generado.`, "success");
            await loadAllData();
            await fetchTreasurySummary();
            await fetchReconciliationSuggestions();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al conciliar la sugerencia.", "error");
        }
    } catch (err) {
        showToast("Error de conexión con el servidor.", "error");
    }
}

// Reports Exports Redirects
function exportAliquotsCsv() {
    window.location.href = getAuthUrl('/api/aliquots/export/csv');
}

function exportExpensesCsv() {
    window.location.href = getAuthUrl('/api/expenses/export/csv');
}

function exportDebtorsCsv() {
    const unit = (document.getElementById('debtors-filter-unit')?.value || '').trim();
    const search = (document.getElementById('debtors-filter-search')?.value || '').trim();
    const params = new URLSearchParams();
    if (unit) params.set('unit', unit);
    if (search) params.set('search', search);
    window.location.href = getAuthUrl(`/api/debtors/export/csv?${params.toString()}`);
}

function exportFinancialPdf() {
    window.location.href = getAuthUrl('/api/reports/financial-pdf');
}

async function handleUploadReceiptManual(e) {
    e.preventDefault();
    const fileInput = document.getElementById('receipt-manual-file');
    const textInput = document.getElementById('receipt-manual-text');
    const unitSelect = document.getElementById('receipt-manual-unit');
    const amountInput = document.getElementById('receipt-manual-amount');
    const btn = e.target.querySelector('button[type="submit"]');

    const file = fileInput.files[0];
    const message = textInput.value;
    const unit = unitSelect ? unitSelect.value : "";
    const manualAmount = amountInput && amountInput.value.trim() !== "" ? amountInput.value.trim() : null;

    btn.disabled = true;
    btn.innerText = "Procesando...";

    const formData = new FormData();
    formData.append('message', message);
    if (file) {
        formData.append('file', file);
    }
    if (unit) {
        formData.append('unit', unit);
    }
    if (manualAmount !== null) {
        formData.append('amount', manualAmount);
    }

    try {
        const res = await fetch('/api/upload-receipt', {
            method: 'POST',
            body: formData
        });

        if (res.ok) {
            const result = await res.json();
            if (result.status === 'success') {
                showToast(`Comprobante procesado: Conciliación automática exitosa!`);
                document.getElementById('form-upload-receipt-manual').reset();
                closeModal('modal-upload-receipt-manual');
                loadAllData();
                promptSendReceiptAfterReconcile(result.item_id, result.item_type || 'aliquot', result.unit_id, result.receipt_url);
                return;
            } else if (result.status === 'manual_validation') {
                showToast(`Comprobante registrado: Referencia pendiente de confirmación bancaria (Validación Manual).`, 'warning');
            } else {
                showToast(result.message || "Error al procesar el comprobante.", "error");
            }
            // Reset form
            document.getElementById('form-upload-receipt-manual').reset();
            closeModal('modal-upload-receipt-manual');
            loadAllData();
        } else {
            showToast("Error de comunicación con el servidor.", "error");
        }
    } catch (err) {
        showToast("Error de red.", "error");
    } finally {
        btn.disabled = false;
        btn.innerText = "Procesar Comprobante";
    }
}

async function runMassReconciliation() {
    showToast("Iniciando conciliación masiva de comprobantes...", "warning");
    
    try {
        const res = await fetch('/api/reconcile-mass', {
            method: 'POST'
        });

        if (res.ok) {
            const result = await res.json();
            showToast(`Conciliación masiva finalizada. Se conciliaron ${result.total_reconciled} registros automáticamente (Alícuotas: ${result.aliquots_reconciled}, Cargos: ${result.charges_reconciled}).`);
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al realizar la conciliación masiva.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
    }
}

// Units CRUD and Initial Balances Controller Logic
async function fetchUnits() {
    const res = await fetch('/api/units');
    unitsData = await res.json();
    sortUnitsData();
    renderUnitsTable();
    updateSortHeadersUI();
}

function sortUnitsData() {
    unitsData.sort((a, b) => {
        let valA = a[unitsSortKey] || '';
        let valB = b[unitsSortKey] || '';
        
        if (unitsSortKey === 'id') {
            const numA = parseInt(valA, 10);
            const numB = parseInt(valB, 10);
            if (!isNaN(numA) && !isNaN(numB)) {
                return unitsSortAsc ? numA - numB : numB - numA;
            }
        }
        
        valA = String(valA).toLowerCase();
        valB = String(valB).toLowerCase();
        
        if (valA < valB) return unitsSortAsc ? -1 : 1;
        if (valA > valB) return unitsSortAsc ? 1 : -1;
        return 0;
    });
}

function toggleSortUnits(key) {
    if (unitsSortKey === key) {
        unitsSortAsc = !unitsSortAsc;
    } else {
        unitsSortKey = key;
        unitsSortAsc = true;
    }
    sortUnitsData();
    renderUnitsTable();
    updateSortHeadersUI();
}

function updateSortHeadersUI() {
    const table = document.getElementById('table-units');
    if (!table) return;
    const headers = table.querySelectorAll('th.sortable');
    headers.forEach(h => {
        const icon = h.querySelector('i');
        if (icon) {
            icon.setAttribute('data-lucide', 'chevrons-up-down');
        }
    });
    
    // Match header elements by their onClick handler target
    headers.forEach(h => {
        const clickAttr = h.getAttribute('onclick') || '';
        if (clickAttr.includes(`'${unitsSortKey}'`)) {
            const icon = h.querySelector('i');
            if (icon) {
                icon.setAttribute('data-lucide', unitsSortAsc ? 'chevron-up' : 'chevron-down');
            }
        }
    });
    lucide.createIcons();
}

function renderUnitsTable() {
    const tbody = document.getElementById('table-units').querySelector('tbody');
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const unitFilter = (document.getElementById('units-filter-unit')?.value || '').trim().toLowerCase();
    const searchFilter = (document.getElementById('units-filter-search')?.value || '').trim().toLowerCase();

    let filtered = unitsData;
    if (selectedBuildingFilter) {
        filtered = filtered.filter(u => u.building_id === selectedBuildingFilter);
    }
    if (unitFilter) {
        filtered = filtered.filter(u => String(u.id || '').toLowerCase().includes(unitFilter));
    }
    if (searchFilter) {
        filtered = filtered.filter(u => 
            String(u.owner || '').toLowerCase().includes(searchFilter) ||
            String(u.tenant || '').toLowerCase().includes(searchFilter)
        );
    }

    if (filtered.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(5, 'home', 'No se encontraron departamentos.', 'Intenta ajustar los criterios de búsqueda.');
        lucide.createIcons();
        return;
    }

    filtered.forEach(u => {
        const row = document.createElement('tr');
        
        const ownerContact = [
            u.phone1 ? `Tlf: ${u.phone1}` : '',
            u.email1 ? `Mail: ${u.email1}` : ''
        ].filter(x => x).join('<br/>');

        const tenantContact = [
            u.phone2 ? `Tlf: ${u.phone2}` : '',
            u.email2 ? `Mail: ${u.email2}` : ''
        ].filter(x => x).join('<br/>');

        const bName = getBuildingName(u.building_id);
        const floorInfo = (u.floor !== null && u.floor !== undefined) ? `<div style="font-size:0.75rem; color:var(--text-muted);">Piso ${u.floor}</div>` : '';
        const aliquotPct = u.aliquot_percentage ? `<div style="font-size:0.72rem; color:var(--accent-light);">${u.aliquot_percentage}% alíc.</div>` : '';

        row.innerHTML = `
            <td><strong>${u.id}</strong></td>
            <td>
                <span class="badge" style="background: rgba(99, 102, 241, 0.15); color: #a5b4fc; font-weight: 500;">${bName}</span>
                ${floorInfo}
                ${aliquotPct}
            </td>
            <td>
                <div><b>${u.owner}</b></div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${ownerContact || '-'}</div>
            </td>
            <td>
                <div><b>${u.tenant || '-'}</b></div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${tenantContact || ''}</div>
            </td>
            <td>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button class="btn btn-secondary-sm" onclick="emitAdminCertificate('${u.id}')" title="Emitir Certificado de No Adeudar" style="display:flex; align-items:center; gap:4px; padding:6px 10px; border-color: rgba(99, 102, 241, 0.4); color: #c7d2fe;">
                        <i data-lucide="award" style="width:12px;height:12px;"></i> Certificado
                    </button>
                    <button class="btn btn-secondary-sm" onclick="editUnit('${u.id}')" style="display:flex; align-items:center; gap:4px; padding:6px 10px;"><i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar</button>
                    <button class="btn btn-secondary-sm" onclick="deleteUnit('${u.id}')" style="display:flex; align-items:center; gap:4px; padding:6px 10px; background:#ef4444; border-color:#ef4444; color:white;"><i data-lucide="trash-2" style="width:12px;height:12px;"></i> Eliminar</button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

function editUnit(id) {
    const u = unitsData.find(x => x.id === id);
    if (!u) return;

    editingUnitId = id;
    document.getElementById('unit-id').value = u.id;
    document.getElementById('unit-id').readOnly = true;
    const bSelect = document.getElementById('unit-building-id');
    if (bSelect) bSelect.value = u.building_id || 'TORRE-6';
    const floorInput = document.getElementById('unit-floor');
    if (floorInput) floorInput.value = (u.floor !== null && u.floor !== undefined) ? u.floor : '';
    const aliquotInput = document.getElementById('unit-aliquot-percentage');
    if (aliquotInput) aliquotInput.value = (u.aliquot_percentage !== null && u.aliquot_percentage !== undefined) ? u.aliquot_percentage : '';

    document.getElementById('unit-owner').value = u.owner;
    document.getElementById('unit-cedula-owner').value = u.cedula_owner || '';
    document.getElementById('unit-phone1').value = u.phone1 || '';
    document.getElementById('unit-email1').value = u.email1 || '';
    document.getElementById('unit-tenant').value = u.tenant || '';
    document.getElementById('unit-cedula-tenant').value = u.cedula_tenant || '';
    document.getElementById('unit-phone2').value = u.phone2 || '';
    document.getElementById('unit-email2').value = u.email2 || '';
    document.getElementById('unit-receipt-recipient').value = u.receipt_recipient_type || 'general';

    document.getElementById('department-form-title').innerHTML = `<i data-lucide="edit"></i> Editar Departamento ${u.id}`;
    document.getElementById('btn-cancel-edit-unit').style.display = 'inline-block';
    document.getElementById('btn-submit-unit').innerText = 'Actualizar Departamento';
    lucide.createIcons();
    
    openModal('modal-add-unit');
}

function cancelUnitEdit() {
    editingUnitId = null;
    document.getElementById('form-add-unit').reset();
    document.getElementById('unit-id').readOnly = false;
    const floorInput = document.getElementById('unit-floor');
    if (floorInput) floorInput.value = '';
    const aliquotInput = document.getElementById('unit-aliquot-percentage');
    if (aliquotInput) aliquotInput.value = '';
    document.getElementById('department-form-title').innerHTML = `<i data-lucide="home"></i> Registrar Departamento`;
    document.getElementById('btn-cancel-edit-unit').style.display = 'none';
    document.getElementById('btn-submit-unit').innerText = 'Guardar Departamento';
    lucide.createIcons();
    closeModal('modal-add-unit');
}

async function deleteUnit(id) {
    if (!confirm(`¿Estás seguro de que deseas eliminar el departamento ${id}? Esta acción es irreversible y eliminará todos sus usuarios, alícuotas y cargos asociados.`)) {
        return;
    }
    
    try {
        const res = await fetch(`/api/units/${id}`, {
            method: 'DELETE'
        });
        
        if (res.ok) {
            showToast(`Departamento ${id} eliminado exitosamente.`);
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al eliminar el departamento.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
    }
}

async function handleAddUnit(e) {
    e.preventDefault();
    const id = document.getElementById('unit-id').value;
    const building_id = document.getElementById('unit-building-id')?.value || 'TORRE-6';
    const floorRaw = document.getElementById('unit-floor')?.value;
    const floor = (floorRaw !== "" && floorRaw !== undefined) ? parseInt(floorRaw, 10) : null;
    const aliquotRaw = document.getElementById('unit-aliquot-percentage')?.value;
    const aliquot_percentage = (aliquotRaw !== "" && aliquotRaw !== undefined) ? parseFloat(aliquotRaw) : null;

    const owner = document.getElementById('unit-owner').value;
    const cedula_owner = document.getElementById('unit-cedula-owner').value;
    const phone1 = document.getElementById('unit-phone1').value;
    const email1 = document.getElementById('unit-email1').value;
    const tenant = document.getElementById('unit-tenant').value;
    const cedula_tenant = document.getElementById('unit-cedula-tenant').value;
    const phone2 = document.getElementById('unit-phone2').value;
    const email2 = document.getElementById('unit-email2').value;
    const receipt_recipient_type = document.getElementById('unit-receipt-recipient').value;

    try {
        const res = await fetch('/api/units', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id, owner, phone1, email1, tenant, phone2, email2,
                cedula_owner, cedula_tenant, receipt_recipient_type,
                building_id, floor, aliquot_percentage
            })
        });

        if (res.ok) {
            showToast(editingUnitId ? "Departamento actualizado exitosamente." : "Departamento registrado exitosamente.");
            cancelUnitEdit();
            loadAllData();
        } else {
            showToast("Error al guardar el departamento.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function handleSaveInitialBalance(e) {
    e.preventDefault();
    const initial_bank_balance = parseFloat(document.getElementById('config-initial-bank-balance').value) || 0.0;
    
    try {
        const res = await fetch('/api/initial-balances', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                initial_bank_balance,
                initial_reserve_fund: 0.0,
                cut_off_date: '',
                description: 'Saldo inicial de apertura'
            })
        });
        if (res.ok) {
            showToast("Saldo inicial de banco guardado exitosamente en base de datos.");
            loadAllData();
        } else {
            showToast("Error al guardar saldo inicial.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function handleAddInitialDebt(e) {
    e.preventDefault();
    const unit = document.getElementById('initial-debt-unit').value;
    const amount = parseFloat(document.getElementById('initial-debt-amount').value);
    const description = document.getElementById('initial-debt-description').value;

    if (!unit) {
        showToast("Por favor selecciona una unidad.", "warning");
        return;
    }

    try {
        const res = await fetch('/api/additional-charges', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                unit,
                type: 'Deuda Inicial',
                amount,
                description,
                issue_date: '2026-01-01'
            })
        });

        if (res.ok) {
            showToast("Deuda inicial registrada correctamente.");
            document.getElementById('form-add-initial-debt').reset();
            document.getElementById('initial-debt-description').value = "Saldo Deudor Histórico Inicial";
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al registrar la deuda inicial.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function uploadUnitsFile(event) {
    const file = event.target.files[0];
    if (!file) return;

    showToast("Subiendo y procesando departamentos...", "warning");

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch('/api/upload-units', {
            method: 'POST',
            body: formData
        });

        if (res.ok) {
            const result = await res.json();
            showToast(`Carga masiva completada: ${result.message}`);
            event.target.value = '';
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al subir los departamentos.", "error");
        }
    } catch (err) {
        showToast("Error de conexión al servidor.", "error");
    }
}

async function handleSaveNotificationSettings(e) {
    e.preventDefault();
    const smtp_host = document.getElementById('config-smtp-host').value;
    const smtp_port = parseInt(document.getElementById('config-smtp-port').value);
    const smtp_user = document.getElementById('config-smtp-user').value;
    const smtp_password = document.getElementById('config-smtp-password').value;
    const smtp_from = document.getElementById('config-smtp-from').value;
    const twilio_sid = document.getElementById('config-twilio-sid').value;
    const twilio_token = document.getElementById('config-twilio-token').value;
    const twilio_whatsapp_from = document.getElementById('config-twilio-from').value;
    const whatsapp_provider = document.getElementById('config-whatsapp-provider').value;
    const meta_wa_token = document.getElementById('config-meta-token').value;
    const meta_wa_phone_number_id = document.getElementById('config-meta-phone-id').value;
    const meta_wa_business_account_id = document.getElementById('config-meta-waba-id').value;
    const meta_wa_verify_token = document.getElementById('config-meta-verify-token').value;

    const res = await saveSettings({
        smtp_host,
        smtp_port,
        smtp_user,
        smtp_password,
        smtp_from,
        twilio_sid,
        twilio_token,
        twilio_whatsapp_from,
        whatsapp_provider,
        meta_wa_token,
        meta_wa_phone_number_id,
        meta_wa_business_account_id,
        meta_wa_verify_token
    });

    if (res && res.ok) {
        showToast("Configuración de notificaciones guardada.");
        loadAllData();
    } else if (res) {
        const err = await res.json();
        showToast(err.detail || "Error al guardar notificaciones.", "error");
    } else {
        showToast("Error de comunicación.", "error");
    }
}

async function handleTestSmtpConnection() {
    const btn = document.getElementById('btn-test-smtp');
    const statusEl = document.getElementById('smtp-test-status');
    
    const smtp_host = document.getElementById('config-smtp-host').value.trim();
    const smtp_port = parseInt(document.getElementById('config-smtp-port').value) || 465;
    const smtp_user = document.getElementById('config-smtp-user').value.trim();
    const smtp_password = document.getElementById('config-smtp-password').value.trim();
    const smtp_from = document.getElementById('config-smtp-from').value.trim();
    
    if (!smtp_host || !smtp_user) {
        showToast("Por favor ingresa el servidor y usuario SMTP antes de probar.", "error");
        return;
    }
    
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> Probando conexión...`;
    if (window.lucide) lucide.createIcons();
    if (statusEl) {
        statusEl.style.display = 'inline';
        statusEl.style.color = '#3b82f6';
        statusEl.innerText = "Conectando al servidor SMTP y enviando correo de prueba...";
    }
    
    try {
        const res = await fetch('/api/settings/test-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                smtp_host,
                smtp_port,
                smtp_user,
                smtp_password,
                smtp_from
            })
        });
        
        const data = await res.json();
        if (res.ok) {
            showToast(data.message || "Correo de prueba enviado con éxito.", "success");
            if (statusEl) {
                statusEl.style.color = '#16a34a';
                statusEl.innerText = "✅ Conexión exitosa. Correo recibido en la bandeja.";
            }
        } else {
            showToast(data.detail || "Error en la prueba SMTP.", "error");
            if (statusEl) {
                statusEl.style.color = '#dc2626';
                statusEl.innerText = `❌ Error: ${data.detail}`;
            }
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
        if (statusEl) {
            statusEl.style.color = '#dc2626';
            statusEl.innerText = "❌ Error de conexión al servidor.";
        }
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="send"></i> Probar Conexión SMTP`;
        if (window.lucide) lucide.createIcons();
    }
}

async function loadNotificationLogs() {
    const tableBody = document.getElementById('table-notification-logs').querySelector('tbody');
    if (!tableBody) return;
    
    try {
        const res = await fetch('/api/notification-logs');
        if (!res.ok) return;
        const logs = await res.json();
        
        tableBody.innerHTML = "";
        if (logs.length === 0) {
            tableBody.innerHTML = getTableEmptyStateHtml(8, 'history', 'No se han registrado envíos de notificaciones.', 'Las notificaciones enviadas aparecerán aquí.');
            lucide.createIcons();
            return;
        }
        
        // Show newest first
        const sortedLogs = [...logs].reverse();
        
        sortedLogs.forEach(l => {
            const row = document.createElement('tr');
            
            let statusClass = "pending";
            if (l.status === 'Enviado') statusClass = "paid";
            else if (l.status === 'Error') statusClass = "pending";
            
            const badgeClass = l.channel === 'Email' ? 'text-purple' : 'text-blue';
            const modeBadge = l.mode === 'Real' ? '<span class="status-badge paid" style="background:var(--blue); color:white;">Real</span>' : '<span class="status-badge pending" style="background:#64748b; color:white;">Simulado</span>';
            
            row.innerHTML = `
                <td><small>${l.timestamp}</small></td>
                <td><strong>${l.unit}</strong></td>
                <td>${l.recipient}</td>
                <td><span class="${badgeClass}"><b>${l.channel}</b></span></td>
                <td><small>${l.destination}</small></td>
                <td>${modeBadge}</td>
                <td><span class="status-badge ${statusClass}">${l.status}</span></td>
                <td><small>${l.details || '-'}</small></td>
            `;
            tableBody.appendChild(row);
        });
    } catch (err) {
        console.error("Error loading notification logs:", err);
    }
}

async function resendReceipt(id, type) {
    showToast("Reenviando recibo por Email y WhatsApp...", "warning");
    
    try {
        const res = await fetch('/api/receipts/resend', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, type })
        });
        
        if (res.ok) {
            const data = await res.json();
            showToast(data.message || "Recibo reenviado correctamente.");
            loadNotificationLogs();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al reenviar el recibo.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
    }
}

// UI/UX empty state helpers
function getEmptyStateHtml(iconName, message, subtitle = "") {
    return `
        <div class="empty-state-wrapper">
            <i data-lucide="${iconName}"></i>
            <p>${message}</p>
            ${subtitle ? `<span>${subtitle}</span>` : ""}
        </div>
    `;
}

function getTableEmptyStateHtml(cols, iconName, message, subtitle = "") {
    return `
        <tr>
            <td colspan="${cols}" style="padding:0; border:none;">
                <div class="empty-state-wrapper" style="margin: 20px;">
                    <i data-lucide="${iconName}"></i>
                    <p>${message}</p>
                    ${subtitle ? `<span>${subtitle}</span>` : ""}
                </div>
            </td>
        </tr>
    `;
}

// Render pagination controls dynamically
function renderPagination(containerId, currentPage, totalItems, limit, onPageChange) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const totalPages = Math.ceil(totalItems / limit) || 1;
    
    // Calculate range info
    const startRange = totalItems === 0 ? 0 : (currentPage - 1) * limit + 1;
    const endRange = Math.min(currentPage * limit, totalItems);

    // Build the info text
    let html = `
        <div class="pagination-info">
            Mostrando <strong>${startRange}-${endRange}</strong> de <strong>${totalItems}</strong> registros
        </div>
    `;

    // Only render page buttons if we have more than 1 page
    if (totalPages > 1) {
        html += `<div class="pagination-buttons">`;
        
        // Previous button
        const prevDisabled = currentPage === 1 ? 'disabled' : '';
        html += `<button class="pagination-btn" ${prevDisabled} data-page="${currentPage - 1}">
            <i data-lucide="chevron-left" style="width:14px;height:14px;"></i>
        </button>`;

        // Numbered page buttons
        const range = 2; // How many buttons around current page
        for (let i = 1; i <= totalPages; i++) {
            if (i === 1 || i === totalPages || (i >= currentPage - range && i <= currentPage + range)) {
                const activeClass = i === currentPage ? 'active' : '';
                html += `<button class="pagination-btn ${activeClass}" data-page="${i}">${i}</button>`;
            } else if (i === currentPage - range - 1 || i === currentPage + range + 1) {
                html += `<span style="color:var(--text-muted); padding:0 4px;">...</span>`;
            }
        }

        // Next button
        const nextDisabled = currentPage === totalPages ? 'disabled' : '';
        html += `<button class="pagination-btn" ${nextDisabled} data-page="${currentPage + 1}">
            <i data-lucide="chevron-right" style="width:14px;height:14px;"></i>
        </button>`;

        html += `</div>`;
    }

    container.innerHTML = html;

    // Attach event listeners to buttons
    container.querySelectorAll('.pagination-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const page = parseInt(btn.getAttribute('data-page'));
            if (page && page >= 1 && page <= totalPages && page !== currentPage) {
                onPageChange(page);
            }
        });
    });

    lucide.createIcons();
}

function toggleWhatsappSettingsVisibility() {
    const provider = document.getElementById('config-whatsapp-provider').value;
    const twilioGroup = document.getElementById('settings-group-twilio');
    const metaGroup = document.getElementById('settings-group-meta');
    
    if (provider === 'twilio') {
        twilioGroup.style.display = 'block';
        metaGroup.style.display = 'none';
    } else if (provider === 'meta') {
        twilioGroup.style.display = 'none';
        metaGroup.style.display = 'block';
    } else {
        twilioGroup.style.display = 'none';
        metaGroup.style.display = 'none';
    }
}

// Authentication & Roles UI Functions
function showLoginAlert(message, type = 'error', html = false) {
    const alertBox = document.getElementById('login-alert-box');
    if (!alertBox) return;
    alertBox.className = `login-alert-box ${type}`;
    let icon = 'alert-circle';
    if (type === 'success') icon = 'check-circle-2';
    if (type === 'warning') icon = 'alert-triangle';
    
    if (html) {
        alertBox.innerHTML = `<i data-lucide="${icon}" style="flex-shrink:0; margin-top:2px;"></i><div>${message}</div>`;
    } else {
        alertBox.innerHTML = `<i data-lucide="${icon}" style="flex-shrink:0; margin-top:2px;"></i><div>${escapeHtml(message)}</div>`;
    }
    alertBox.style.display = 'flex';
    if (window.lucide) lucide.createIcons({ root: alertBox });
}

function clearLoginAlert() {
    const alertBox = document.getElementById('login-alert-box');
    if (alertBox) alertBox.style.display = 'none';
}

function setLoginMode(mode) {
    clearLoginAlert();
    const loginForm = document.getElementById('form-login');
    const recoverForm = document.getElementById('form-recover');
    const resetForm = document.getElementById('form-reset-password');
    const tabLogin = document.getElementById('btn-tab-login');
    const tabRecover = document.getElementById('btn-tab-recover');
    const subtitle = document.getElementById('login-subtitle');
    const tabsContainer = document.getElementById('login-form-tabs');

    if (mode === 'login') {
        if (loginForm) loginForm.style.display = 'flex';
        if (recoverForm) recoverForm.style.display = 'none';
        if (resetForm) resetForm.style.display = 'none';
        if (tabLogin) tabLogin.classList.add('active');
        if (tabRecover) tabRecover.classList.remove('active');
        if (tabsContainer) tabsContainer.style.display = 'flex';
        if (subtitle) subtitle.innerText = "Ingresa tus credenciales para acceder al sistema";

        const currentRecoverIdent = document.getElementById('recover-identifier') ? document.getElementById('recover-identifier').value.trim() : '';
        const loginIdent = document.getElementById('login-identifier');
        if (loginIdent && currentRecoverIdent && !loginIdent.value.trim()) {
            loginIdent.value = currentRecoverIdent;
        }
    } else if (mode === 'recover') {
        if (loginForm) loginForm.style.display = 'none';
        if (recoverForm) recoverForm.style.display = 'flex';
        if (resetForm) resetForm.style.display = 'none';
        if (tabLogin) tabLogin.classList.remove('active');
        if (tabRecover) tabRecover.classList.add('active');
        if (tabsContainer) tabsContainer.style.display = 'flex';
        if (subtitle) subtitle.innerText = "Solicita una clave temporal de acceso";

        const currentIdent = document.getElementById('login-identifier') ? document.getElementById('login-identifier').value.trim() : '';
        const recoverIdent = document.getElementById('recover-identifier');
        if (recoverIdent && currentIdent) {
            recoverIdent.value = currentIdent;
        }
    } else if (mode === 'reset') {
        if (loginForm) loginForm.style.display = 'none';
        if (recoverForm) recoverForm.style.display = 'none';
        if (resetForm) resetForm.style.display = 'flex';
        if (tabsContainer) tabsContainer.style.display = 'none';
        if (subtitle) subtitle.innerText = "Establece tu nueva contraseña permanente";
    }
}

function onLoginRoleChange() {
    clearLoginAlert();
    const identInput = document.getElementById('login-identifier');
    const passwordInput = document.getElementById('login-password');
    if (passwordInput) passwordInput.value = '';
}

function onRecoverRoleChange() {
    clearLoginAlert();
}

window.setLoginMode = setLoginMode;
window.onLoginRoleChange = onLoginRoleChange;
window.onRecoverRoleChange = onRecoverRoleChange;

async function handleLoginSubmit(e) {
    e.preventDefault();
    clearLoginAlert();
    const identEl = document.getElementById('login-identifier');
    const identifier = identEl ? identEl.value.trim() : (document.getElementById('login-email') ? document.getElementById('login-email').value.trim() : '');
    const password = (document.getElementById('login-password').value || '').trim();

    if (!identifier || !password) {
        showLoginAlert("Por favor ingresa tu cédula o correo y tu contraseña.", "error");
        return;
    }

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                identifier: identifier,
                username: identifier,
                cedula: identifier,
                email: identifier,
                password: password
            })
        });

        const data = await res.json();
        if (res.ok) {
            currentUser = {
                ...data.user,
                access_token: data.access_token,
                token_type: data.token_type
            };
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
            if (data.access_token) {
                document.cookie = `access_token=${encodeURIComponent(data.access_token)}; path=/; max-age=86400; SameSite=Lax`;
            }
            
            showToast(`¡Bienvenido, ${currentUser.name}!`);
            toggleLoginScreen(false);
            
            applyRoleAccess(currentUser);
            loadAllData();
            
            if (data.needs_password_change) {
                showToast("Has ingresado con clave temporal. Establece tu contraseña permanente.", "warning");
                if (document.getElementById('reset-cedula')) document.getElementById('reset-cedula').value = currentUser.cedula || identifier;
                if (document.getElementById('reset-role')) document.getElementById('reset-role').value = currentUser.role || '';
                if (document.getElementById('reset-temp-pin')) document.getElementById('reset-temp-pin').value = password;
                toggleLoginScreen(true);
                setLoginMode('reset');
                showLoginAlert("Has ingresado con un PIN temporal. Por favor define tu nueva contraseña permanente a continuación.", "warning");
            }
        } else {
            const errorMsg = data.detail || "Credenciales incorrectas.";
            showLoginAlert(errorMsg, "error");
            showToast(errorMsg, "error");
        }
    } catch (err) {
        const errorMsg = "Error al conectar con el servidor: " + (err.message || err);
        showLoginAlert(errorMsg, "error");
        showToast(errorMsg, "error");
    }
}

async function handleRecoverSubmit(e) {
    e.preventDefault();
    clearLoginAlert();
    const identEl = document.getElementById('recover-identifier');
    const identifier = identEl ? identEl.value.trim() : (document.getElementById('recover-email') ? document.getElementById('recover-email').value.trim() : '');

    if (!identifier) {
        showLoginAlert("Por favor ingresa tu cédula o correo electrónico.", "error");
        return;
    }

    try {
        const res = await fetch('/api/auth/request-temp-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier })
        });

        const data = await res.json();
        if (res.ok) {
            if (data.simulated || data.temp_pin) {
                const pin = data.temp_pin || '';
                const alertHtml = `<strong>PIN Temporal Generado: <span style="font-size: 1.15rem; color: #60a5fa; letter-spacing: 2px; font-family: monospace;">${pin}</span></strong><br><span style="font-size: 0.85rem; color: #cbd5e1;">(Válido por 15 min). El correo no está configurado en el servidor. Usa este PIN directamente en el campo de contraseña para ingresar.</span>`;
                
                // Pre-fill fields on login form and reset form
                if (document.getElementById('login-identifier')) document.getElementById('login-identifier').value = identifier;
                if (document.getElementById('login-password')) document.getElementById('login-password').value = pin;
                
                if (document.getElementById('reset-cedula')) document.getElementById('reset-cedula').value = identifier;
                if (document.getElementById('reset-temp-pin')) document.getElementById('reset-temp-pin').value = pin;
                
                setLoginMode('login');
                showLoginAlert(alertHtml, "warning", true);
                showToast(`PIN Temporal: ${pin}`, "warning");
            } else {
                const msg = data.message || "Clave temporal enviada a tu correo registrado. Revisa tu bandeja de entrada o spam.";
                if (document.getElementById('login-identifier')) document.getElementById('login-identifier').value = identifier;
                setLoginMode('login');
                showLoginAlert(msg, "success");
                showToast("Correo enviado con PIN temporal");
            }
        } else {
            const errorMsg = data.detail || "Error al solicitar clave temporal.";
            showLoginAlert(errorMsg, "error");
            showToast(errorMsg, "error");
        }
    } catch (err) {
        const errorMsg = "Error de comunicación: " + (err.message || err);
        showLoginAlert(errorMsg, "error");
        showToast(errorMsg, "error");
    }
}

async function handleResetSubmit(e) {
    e.preventDefault();
    clearLoginAlert();
    const cedula = (document.getElementById('reset-cedula').value || '').trim();
    const role = (document.getElementById('reset-role').value || '').trim();
    const temp_password = (document.getElementById('reset-temp-pin').value || '').trim();
    const new_password = (document.getElementById('reset-new-password').value || '').trim();

    if (!temp_password || !new_password) {
        showLoginAlert("Por favor ingresa el PIN temporal y la nueva contraseña.", "error");
        return;
    }
    if (new_password.length < 4) {
        showLoginAlert("La nueva contraseña debe tener al menos 4 caracteres.", "error");
        return;
    }

    try {
        const res = await fetch('/api/auth/reset-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cedula, role, temp_password, new_password })
        });

        const data = await res.json();
        if (res.ok) {
            const msg = data.message || "¡Contraseña actualizada exitosamente! Ya puedes iniciar sesión.";
            showToast(msg);
            setLoginMode('login');
            showLoginAlert(msg, "success");
            
            // Populate credentials to make it easy
            if (document.getElementById('login-identifier')) document.getElementById('login-identifier').value = cedula;
            if (document.getElementById('login-password')) document.getElementById('login-password').value = new_password;
        } else {
            const errorMsg = data.detail || "Error al restablecer contraseña.";
            showLoginAlert(errorMsg, "error");
            showToast(errorMsg, "error");
        }
    } catch (err) {
        const errorMsg = "Error de comunicación: " + (err.message || err);
        showLoginAlert(errorMsg, "error");
        showToast(errorMsg, "error");
    }
}

function toggleProfileDropdown(e) {
    e.stopPropagation();
    const dropdown = document.getElementById('profile-dropdown');
    dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
}

function logoutUser() {
    localStorage.removeItem('currentUser');
    currentUser = null;
    document.cookie = "access_token=; path=/; max-age=0; SameSite=Lax";
    const profileDropdown = document.getElementById('profile-dropdown');
    if (profileDropdown) profileDropdown.style.display = 'none';
    toggleLoginScreen(true);
    setLoginMode('login');
    onLoginRoleChange();
}

function applyRoleAccess(user) {
    // Top Nav menu selections
    const navResumen = document.getElementById('nav-resumen');
    const subDirectorio = document.getElementById('submenu-directorio');
    const subFinanzas = document.getElementById('submenu-finanzas');
    const subAjustes = document.getElementById('submenu-ajustes');
    const navMisFinanzas = document.getElementById('nav-mis-finanzas');
    const navAdmins = document.getElementById('nav-admins');
    
    // User profile widget
    if (document.getElementById('user-display-name')) {
        document.getElementById('user-display-name').innerText = user.name || 'Usuario';
    }
    
    // Default visibility toggles
    if (user.role === 'superadmin') {
        if (navResumen) navResumen.style.display = 'flex';
        if (subDirectorio) subDirectorio.style.display = 'flex';
        if (subFinanzas) subFinanzas.style.display = 'flex';
        if (subAjustes) subAjustes.style.display = 'flex';
        if (navMisFinanzas) navMisFinanzas.style.display = 'none';
        if (navAdmins) navAdmins.style.display = 'flex';
        if (document.getElementById('user-display-role')) {
            document.getElementById('user-display-role').innerText = 'Super Administrador';
        }
        
        switchTab('resumen');
    } else if (user.role === 'admin') {
        if (navResumen) navResumen.style.display = 'flex';
        if (subDirectorio) subDirectorio.style.display = 'flex';
        if (subFinanzas) subFinanzas.style.display = 'flex';
        if (subAjustes) subAjustes.style.display = 'flex';
        if (navMisFinanzas) navMisFinanzas.style.display = 'none';
        if (navAdmins) navAdmins.style.display = 'none';
        if (document.getElementById('user-display-role')) {
            document.getElementById('user-display-role').innerText = 'Administrador';
        }
        
        switchTab('resumen');
    } else if (user.role === 'owner' || user.role === 'tenant') {
        if (navResumen) navResumen.style.display = 'none';
        if (subDirectorio) subDirectorio.style.display = 'none';
        if (subFinanzas) subFinanzas.style.display = 'none';
        if (subAjustes) subAjustes.style.display = 'none';
        if (navMisFinanzas) navMisFinanzas.style.display = 'flex';
        if (navAdmins) navAdmins.style.display = 'none';
        
        const roleText = user.role === 'owner' ? 'Propietario' : 'Inquilino';
        if (document.getElementById('user-display-role')) {
            document.getElementById('user-display-role').innerText = `${roleText} Depto ${user.unit_id || ''}`;
        }
        
        switchTab('mis-finanzas');
    }
}

// Admins Management (Superadmin only)
async function registerAdmin(e) {
    e.preventDefault();
    const name = document.getElementById('admin-name').value;
    const cedula = document.getElementById('admin-cedula').value;
    const email = document.getElementById('admin-email').value;
    const password = document.getElementById('admin-password').value;

    try {
        const res = await fetch('/api/admin/register', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-User-Role': 'superadmin'
            },
            body: JSON.stringify({ name, cedula, email, password })
        });

        if (res.ok) {
            showToast("Administrador registrado exitosamente.");
            document.getElementById('form-register-admin').reset();
            loadAdmins();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al registrar administrador.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

async function loadAdmins() {
    if (!currentUser || currentUser.role !== 'superadmin') return;
    
    try {
        const res = await fetch('/api/admins', {
            headers: { 'X-User-Role': 'superadmin' }
        });
        if (res.ok) {
            const list = await res.json();
            renderAdminsList(list);
        }
    } catch (err) {
        console.error("Error loading admins:", err);
    }
}

function renderAdminsList(list) {
    const tbody = document.getElementById('table-admins-list').querySelector('tbody');
    tbody.innerHTML = "";
    
    if (list.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(4, 'users', 'No hay administradores registrados.');
        return;
    }
    
    list.forEach(a => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><b>${a.name}</b></td>
            <td>${a.cedula}</td>
            <td>${a.email}</td>
            <td><span class="status-badge paid">Activo</span></td>
        `;
        tbody.appendChild(row);
    });
}

// Condomino specific obligations list
function renderMyObligations() {
    if (!currentUser || (currentUser.role !== 'owner' && currentUser.role !== 'tenant')) return;
    
    const tbody = document.getElementById('table-my-obligations').querySelector('tbody');
    tbody.innerHTML = "";
    
    const unit_id = String(currentUser.unit_id);
    const currency = settingsData.currency || '$';
    
    // Get personal aliquots and additional charges
    const myAliquots = aliquotsData.filter(a => String(a.unit) === unit_id);
    const myCharges = additionalChargesData.filter(c => String(c.unit) === unit_id);
    
    let obligations = [];
    
    myAliquots.forEach(a => {
        obligations.push({
            id: a.id,
            concept: `Alícuota Ordinaria ${a.month} ${a.year}`,
            amount: a.amount,
            late_fee: a.late_fee,
            total: a.amount + a.late_fee,
            payment_date: a.payment_date || '-',
            reference: a.reference || '-',
            status: a.status,
            type: 'aliquot'
        });
    });
    
    myCharges.forEach(c => {
        obligations.push({
            id: c.id,
            concept: `${c.type}: ${c.description}`,
            amount: c.amount,
            late_fee: 0.0,
            total: c.amount,
            payment_date: c.payment_date || '-',
            reference: c.reference || '-',
            status: c.status,
            type: 'charge'
        });
    });
    
    // Sort pending first, then by date/id desc
    obligations.sort((a, b) => {
        if (a.status !== 'Pagado' && b.status === 'Pagado') return -1;
        if (a.status === 'Pagado' && b.status !== 'Pagado') return 1;
        return b.id.localeCompare(a.id);
    });
    
    if (obligations.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(8, 'inbox', 'No tienes obligaciones de pago registradas.');
        return;
    }
    
    // Render rows
    obligations.forEach(o => {
        const row = document.createElement('tr');
        
        let badgeClass = 'pending';
        if (o.status === 'Pagado') badgeClass = 'paid';
        if (o.status === 'Validación Manual') badgeClass = 'validation';
        
        let actionBtnHtml = '';
        if (o.status === 'Pendiente') {
            actionBtnHtml = `<button class="btn btn-primary-sm" style="display:flex; align-items:center; gap:4px; padding:6px 10px;" onclick="openUploadMyReceipt('${o.id}', '${o.type}')"><i data-lucide="upload-cloud" style="width:12px;height:12px;"></i> Registrar Pago</button>`;
        } else if (o.status === 'Pagado') {
            const receiptLink = getAuthUrl(`/api/receipts/${o.type}/${o.id}/pdf`);
            actionBtnHtml = `<div style="display:flex; gap:4px; align-items:center;">
                <a href="${receiptLink}" target="_blank" class="btn btn-secondary-sm" style="display:flex; align-items:center; gap:4px; padding:6px 10px;" title="Ver / Imprimir Recibo Oficial"><i data-lucide="printer" style="width:12px;height:12px;"></i> Recibo</a>
                <button class="btn btn-secondary-sm" style="display:flex; align-items:center; gap:4px; padding:6px 10px;" onclick="resendReceipt('${o.id}', '${o.type}')" title="Reenviar a mi correo"><i data-lucide="refresh-cw" style="width:12px;height:12px;"></i> Reenviar</button>
            </div>`;
        } else {
            actionBtnHtml = `<span style="font-size:0.8rem; color:var(--text-muted);">En proceso</span>`;
        }
        
        row.innerHTML = `
            <td><b>${o.concept}</b></td>
            <td>${currency}${o.amount.toFixed(2)}</td>
            <td>${currency}${o.late_fee.toFixed(2)}</td>
            <td><strong>${currency}${o.total.toFixed(2)}</strong></td>
            <td>${o.payment_date}</td>
            <td>${o.reference}</td>
            <td><span class="status-badge ${badgeClass}">${o.status}</span></td>
            <td>${actionBtnHtml}</td>
        `;
        tbody.appendChild(row);
    });
    
    lucide.createIcons();
    
    // Calculate total debt and update certificate status
    const totalDebt = obligations
        .filter(o => o.status !== 'Pagado')
        .reduce((sum, o) => sum + o.total, 0);
        
    const statusText = document.getElementById('cert-panel-status-text');
    const downloadBtn = document.getElementById('btn-download-cert');
    
    if (totalDebt > 0) {
        statusText.innerHTML = `Tienes un saldo pendiente de <strong>${currency}${totalDebt.toFixed(2)}</strong>. Por favor, regulariza tus pagos para habilitar el Certificado de No Adeudar.`;
        downloadBtn.disabled = true;
    } else {
        statusText.innerHTML = `🎉 ¡Excelente! Te encuentras al día en todas tus obligaciones de pago. Ya puedes descargar tu certificado oficial firmado.`;
        downloadBtn.disabled = false;
    }
}

function openUploadMyReceipt(id, type) {
    openModal('modal-upload-receipt-manual');
    document.getElementById('receipt-manual-unit').value = currentUser.unit_id;
    document.getElementById('receipt-manual-text').value = `Nombre: ${currentUser.name}\nDepartamento: ${currentUser.unit_id}\nConcepto: ${id}\nMes: ${id.split('-')[2] || 'Actual'}\nReferencia: (Ingresa código banco aquí)\nMonto Pagado:`;
}

function downloadMyCertificate() {
    if (!currentUser || !currentUser.unit_id) return;
    window.open(getAuthUrl(`/api/units/${currentUser.unit_id}/no-debt-certificate`), '_blank');
}

async function openAdminCertificateModal(preselectedUnitId = null) {
    const select = document.getElementById('cert-admin-unit-select');
    if (!select) return;
    
    if (!unitsData || unitsData.length === 0) {
        try {
            const res = await fetch('/api/units');
            if (res.ok) {
                unitsData = await res.json();
            }
        } catch (_) {}
    }
    
    select.innerHTML = '<option value="">-- Selecciona Departamento --</option>';
    
    if (unitsData && unitsData.length > 0) {
        unitsData.forEach(u => {
            const opt = document.createElement('option');
            opt.value = u.id;
            opt.innerText = `Depto ${u.id} - ${u.owner}`;
            select.appendChild(opt);
        });
    }
    
    if (preselectedUnitId) {
        select.value = preselectedUnitId;
        checkAdminCertStatus(preselectedUnitId);
    } else {
        const statusBox = document.getElementById('cert-admin-status-box');
        if (statusBox) statusBox.style.display = 'none';
        const downloadBtn = document.getElementById('btn-admin-download-cert');
        if (downloadBtn) downloadBtn.disabled = true;
    }
    
    openModal('modal-admin-certificate');
    lucide.createIcons();
}

function checkAdminCertStatus(unit_id) {
    const statusBox = document.getElementById('cert-admin-status-box');
    const downloadBtn = document.getElementById('btn-admin-download-cert');
    if (!unit_id) {
        if (statusBox) statusBox.style.display = 'none';
        if (downloadBtn) downloadBtn.disabled = true;
        return;
    }
    
    const currency = settingsData.currency || '$';
    const unit = unitsData.find(u => String(u.id) === String(unit_id));
    const ownerName = unit ? unit.owner : `Depto ${unit_id}`;
    
    // Calculate pending debt
    const pendingAliquots = aliquotsData.filter(a => String(a.unit) === String(unit_id) && a.status !== 'Pagado' && a.status !== 'Exonerado');
    const pendingCharges = additionalChargesData.filter(c => String(c.unit) === String(unit_id) && c.status !== 'Pagado' && c.status !== 'Exonerado');
    
    let totalDebt = 0;
    let debtDetails = [];
    
    pendingAliquots.forEach(a => {
        const amt = (a.amount + a.late_fee) - (a.paid_amount || 0);
        if (amt > 0.01) {
            totalDebt += amt;
            debtDetails.push(`Alícuota ${a.month} ${a.year}: ${currency}${amt.toFixed(2)}`);
        }
    });
    
    pendingCharges.forEach(c => {
        const amt = c.amount - (c.paid_amount || 0);
        if (amt > 0.01) {
            totalDebt += amt;
            debtDetails.push(`${c.type || 'Cargo'} (${c.description}): ${currency}${amt.toFixed(2)}`);
        }
    });
    
    if (statusBox) {
        statusBox.style.display = 'block';
        
        if (totalDebt > 0.01) {
            statusBox.innerHTML = `
                <div style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 8px; padding: 14px;">
                    <div style="display: flex; align-items: center; gap: 8px; color: #f87171; font-weight: 600; font-size: 0.95rem;">
                        <i data-lucide="alert-triangle" style="width: 18px; height: 18px;"></i>
                        <span>Departamento en Mora - Deuda Total: ${currency}${totalDebt.toFixed(2)}</span>
                    </div>
                    <p style="font-size: 0.85rem; color: #cbd5e1; margin: 8px 0 6px 0;">
                        El <strong>Depto ${unit_id}</strong> (${ownerName}) posee obligaciones pendientes y <u>no califica</u> para la emisión del certificado de solvencia:
                    </p>
                    <ul style="margin: 0; padding-left: 20px; font-size: 0.82rem; color: #fca5a5;">
                        ${debtDetails.map(d => `<li>${d}</li>`).join('')}
                    </ul>
                </div>
            `;
            if (downloadBtn) downloadBtn.disabled = true;
        } else {
            statusBox.innerHTML = `
                <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 14px;">
                    <div style="display: flex; align-items: center; gap: 8px; color: #34d399; font-weight: 600; font-size: 0.95rem;">
                        <i data-lucide="check-circle" style="width: 18px; height: 18px;"></i>
                        <span>¡Departamento al Día! (Solvente)</span>
                    </div>
                    <p style="font-size: 0.85rem; color: #cbd5e1; margin: 8px 0 0 0;">
                        El <strong>Depto ${unit_id}</strong> (${ownerName}) no registra deudas ni alícuotas pendientes a la fecha. Califica para el <strong>Certificado Oficial de No Adeudar</strong>.
                    </p>
                </div>
            `;
            if (downloadBtn) downloadBtn.disabled = false;
        }
    }
    lucide.createIcons();
}

function downloadAdminCertificate() {
    const select = document.getElementById('cert-admin-unit-select');
    const unit_id = select ? select.value : null;
    if (!unit_id) {
        showToast("Por favor selecciona un departamento.", "warning");
        return;
    }
    window.open(getAuthUrl(`/api/units/${unit_id}/no-debt-certificate`), '_blank');
    showToast(`Descargando Certificado de No Adeudar para Depto ${unit_id}...`);
}

function emitAdminCertificate(unit_id) {
    const pendingAliquots = aliquotsData.filter(a => String(a.unit) === String(unit_id) && a.status !== 'Pagado' && a.status !== 'Exonerado');
    const pendingCharges = additionalChargesData.filter(c => String(c.unit) === String(unit_id) && c.status !== 'Pagado' && c.status !== 'Exonerado');
    
    let totalDebt = 0;
    pendingAliquots.forEach(a => {
        totalDebt += (a.amount + a.late_fee) - (a.paid_amount || 0);
    });
    pendingCharges.forEach(c => {
        totalDebt += c.amount - (c.paid_amount || 0);
    });
    
    if (totalDebt > 0.01) {
        openAdminCertificateModal(unit_id);
        showToast(`El Depto ${unit_id} registra valores pendientes de pago.`, 'warning');
    } else {
        window.open(getAuthUrl(`/api/units/${unit_id}/no-debt-certificate`), '_blank');
        showToast(`Certificado de No Adeudar generado para Depto ${unit_id}`, 'success');
    }
}

window.openAdminCertificateModal = openAdminCertificateModal;
window.checkAdminCertStatus = checkAdminCertStatus;
window.downloadAdminCertificate = downloadAdminCertificate;
window.emitAdminCertificate = emitAdminCertificate;

function toggleLoginScreen(showLogin) {
    const loginOverlay = document.getElementById('login-overlay');
    const appContainer = document.querySelector('.app-container');
    if (showLogin) {
        loginOverlay.style.display = 'flex';
        appContainer.style.display = 'none';
    } else {
        loginOverlay.style.display = 'none';
        appContainer.style.display = 'flex';
    }
}

async function confirmUndoPayment(id, type) {
    const term = type === 'aliquot' ? 'esta alícuota' : 'este cargo adicional';
    const confirmMsg = `¿Estás seguro de que deseas eliminar/deshacer el pago registrado para ${term}?\n\nLa obligación volverá al estado 'Pendiente', se eliminará el recibo PDF generado y la transferencia bancaria asociada volverá a estar disponible para su conciliación.`;
    
    if (!confirm(confirmMsg)) return;
    
    try {
        const res = await fetch('/api/undo-payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, type })
        });
        
        if (res.ok) {
            showToast("Pago eliminado/deshecho con éxito.");
            loadAllData();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al deshacer el pago.", "error");
        }
    } catch (err) {
        console.error("Error undoing payment:", err);
        showToast("Error de comunicación con el servidor.", "error");
    }
}

function renderInitialDebtsTable() {
    console.log("renderInitialDebtsTable: Start");
    const tbody = document.getElementById('table-initial-debts-body');
    if (!tbody) {
        console.warn("renderInitialDebtsTable: tbody element not found in DOM");
        return;
    }
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    if (!additionalChargesData) {
        console.warn("renderInitialDebtsTable: additionalChargesData is null/undefined");
        return;
    }

    console.log("renderInitialDebtsTable: all charges:", additionalChargesData);
    const initialDebts = additionalChargesData.filter(c => c.type === 'Deuda Inicial');
    console.log("renderInitialDebtsTable: filtered initial debts:", initialDebts);

    if (initialDebts.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="color:var(--text-muted); padding:10px;">No hay deudas iniciales registradas.</td></tr>`;
        return;
    }

    initialDebts.forEach(c => {
        const row = document.createElement('tr');
        
        let statusClass = "pending";
        let statusText = "Pendiente";
        if (c.status === 'Pagado') {
            statusClass = "paid";
            statusText = "Pagado";
        } else if (c.status === 'Validación Manual') {
            statusClass = "manual";
            statusText = "Val. Manual";
        }
        
        const amt = Number(c.amount) || 0;
        const hasAbonos = c.abonos && Array.isArray(c.abonos) && c.abonos.length > 0;
        const abonosBtn = hasAbonos ? `<button type="button" class="btn btn-secondary-sm" onclick="showAbonosHistory('${c.id}')" title="Ver Historial de Abonos" style="padding: 2px 6px; font-size: 11px; margin-top: 3px; display: inline-flex; align-items: center; gap: 3px; color: #0369a1; background: #e0f2fe; border: 1px solid #bae6fd; border-radius: 4px; cursor: pointer;"><i data-lucide="history" style="width:11px;height:11px;"></i> ${c.abonos.length} abono${c.abonos.length > 1 ? 's' : ''}</button>` : '';

        let amtDisplay = `<strong>${currency}${amt.toFixed(2)}</strong>`;
        if (c.status === 'Pagado') {
            const totalPaid = c.paid_amount || c.initial_amount || amt;
            amtDisplay = `<strong>${currency}${totalPaid.toFixed(2)}</strong><br/><small style="color:#10b981;font-size:11px;font-weight:600;">(Pagado)</small>`;
        } else if (c.paid_amount && c.paid_amount > 0) {
            amtDisplay = `<strong>Saldo: ${currency}${amt.toFixed(2)}</strong><br/><small style="color:#10b981;font-size:11px;">Abonado: ${currency}${c.paid_amount.toFixed(2)}</small>`;
        }
        if (hasAbonos) {
            amtDisplay += `<br/>${abonosBtn}`;
        }

        row.innerHTML = `
            <td><b>Depto ${c.unit}</b></td>
            <td>${amtDisplay}</td>
            <td>${c.description}</td>
            <td><span class="status-badge ${statusClass}">${statusText}</span></td>
            <td>
                <div style="display:flex; gap:6px;">
                    <button class="btn btn-secondary-sm" onclick="editInitialDebt('${c.id}')" style="padding:4px 8px; font-size:0.75rem;"><i data-lucide="edit" style="width:12px;height:12px;"></i></button>
                    <button class="btn btn-secondary-sm" onclick="deleteInitialDebt('${c.id}')" style="padding:4px 8px; font-size:0.75rem; background:#ef4444; border-color:#ef4444; color:white;"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

function editInitialDebt(id) {
    const c = additionalChargesData.find(x => String(x.id) === String(id));
    if (!c) return;
    
    document.getElementById('edit-charge-id').value = c.id;
    document.getElementById('edit-charge-unit').value = `Depto ${c.unit}`;
    const targetAmt = (c.initial_amount && c.initial_amount > 0) ? c.initial_amount : (c.amount + (c.paid_amount || 0));
    document.getElementById('edit-charge-amount').value = targetAmt;
    document.getElementById('edit-charge-description').value = c.description;
    document.getElementById('edit-charge-reference').value = c.reference || '';
    
    openModal('modal-edit-charge');
}

async function showAbonosHistory(chargeId) {
    if (!additionalChargesData || additionalChargesData.length === 0) {
        try {
            const res = await fetch('/api/additional-charges');
            if (res.ok) {
                additionalChargesData = await res.json();
            }
        } catch (e) {
            console.error("Error fetching additional charges:", e);
        }
    }
    
    const cleanId = String(chargeId || '').trim();
    let c = (additionalChargesData || []).find(x => String(x.id) === cleanId);
    if (!c) {
        c = (additionalChargesData || []).find(x => String(x.id).replace('AC-', '') === cleanId.replace('AC-', ''));
    }
    if (!c) {
        c = (additionalChargesData || []).find(x => String(x.unit) === cleanId && x.abonos && x.abonos.length > 0);
    }
    if (!c) {
        c = (additionalChargesData || []).find(x => String(x.unit) === cleanId);
    }

    if (!c) {
        showToast("No se encontró el registro de la deuda.", "error");
        return;
    }
    window.currentAbonosHistoryCharge = c;
    const currency = settingsData.currency || '$';
    const abonos = c.abonos || [];
    const headerBox = document.getElementById('abonos-history-header');
    const tbody = document.getElementById('table-abonos-history-body');

    const initAmt = Number(c.initial_amount || (c.amount + (c.paid_amount || 0))).toFixed(2);
    const paidAmt = Number(c.paid_amount || 0).toFixed(2);
    const remainingAmt = Number(c.amount || 0).toFixed(2);

    if (headerBox) {
        headerBox.innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px;">
                <div><small style="color: var(--text-muted); display: block; font-size: 11px;">Unidad / Propietario</small><strong style="font-size: 13px;">Depto ${c.unit}</strong><div style="font-size: 11px; color: var(--text-muted);">${c.owner || '-'}</div></div>
                <div><small style="color: var(--text-muted); display: block; font-size: 11px;">Concepto</small><strong style="font-size: 13px;">${c.type}: ${c.description}</strong></div>
                <div><small style="color: var(--text-muted); display: block; font-size: 11px;">Deuda Inicial</small><strong style="color: #94a3b8; font-size: 13px;">${currency}${initAmt}</strong></div>
                <div><small style="color: var(--text-muted); display: block; font-size: 11px;">Total Abonado</small><strong style="color: #10b981; font-size: 13px;">${currency}${paidAmt}</strong></div>
                <div><small style="color: var(--text-muted); display: block; font-size: 11px;">Saldo Pendiente</small><strong style="${Number(remainingAmt) > 0 ? 'color: #ef4444;' : 'color: #10b981;'}; font-size: 13px;">${currency}${remainingAmt}</strong></div>
            </div>
        `;
    }

    if (tbody) {
        tbody.innerHTML = "";
        if (abonos.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="color: var(--text-muted); padding: 14px;">No hay abonos registrados para esta deuda.</td></tr>`;
        } else {
            abonos.forEach((ab, idx) => {
                const tr = document.createElement('tr');
                const badgeClass = (ab.status || '').toLowerCase().includes('total') ? 'paid' : 'pending';
                tr.innerHTML = `
                    <td><strong>#${idx + 1}</strong></td>
                    <td>${ab.date || '-'}</td>
                    <td><code>${ab.reference || '-'}</code></td>
                    <td><strong style="color: #10b981;">${currency}${Number(ab.amount || 0).toFixed(2)}</strong></td>
                    <td><span class="status-badge ${badgeClass}">${ab.status || 'Abono Parcial'}</span></td>
                `;
                tbody.appendChild(tr);
            });
        }
    }

    openModal('modal-abonos-history');
    if (window.lucide && lucide.createIcons) {
        lucide.createIcons();
    }
}

function printAbonosHistory() {
    const c = window.currentAbonosHistoryCharge;
    if (!c) {
        showToast("No hay historial de abonos cargado para imprimir.", "error");
        return;
    }
    const currency = settingsData.currency || '$';
    const condoName = settingsData.condo_name || 'CondoManager';
    const abonos = c.abonos || [];
    const initAmt = Number(c.initial_amount || (c.amount + (c.paid_amount || 0))).toFixed(2);
    const paidAmt = Number(c.paid_amount || 0).toFixed(2);
    const remainingAmt = Number(c.amount || 0).toFixed(2);

    const rowsHtml = abonos.length === 0
        ? '<tr><td colspan="5" style="text-align:center; padding:12px;">No hay abonos registrados.</td></tr>'
        : abonos.map((ab, idx) => `
            <tr>
                <td>#${idx + 1}</td>
                <td>${escapeHtml(ab.date || '-')}</td>
                <td><code>${escapeHtml(ab.reference || '-')}</code></td>
                <td style="text-align:right; font-weight:600;">${currency}${Number(ab.amount || 0).toFixed(2)}</td>
                <td>${escapeHtml(ab.status || 'Abono Parcial')}</td>
            </tr>
        `).join('');

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <title>Historial de Abonos - Depto ${escapeHtml(String(c.unit))}</title>
    <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; margin: 28px; font-size: 13px; }
        h1 { font-size: 18px; margin: 0 0 4px 0; }
        .sub { color: #64748b; font-size: 12px; margin-bottom: 18px; }
        .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 18px; }
        .summary div small { display: block; color: #64748b; font-size: 11px; }
        .summary div strong { font-size: 13px; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; }
        th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
        th { background: #f1f5f9; font-size: 11.5px; text-transform: uppercase; color: #475569; }
        .footer { margin-top: 24px; font-size: 11px; color: #64748b; text-align: right; }
        @media print { body { margin: 15px; } }
    </style>
</head>
<body>
    <h1>${escapeHtml(condoName)} — Historial de Abonos a la Deuda</h1>
    <div class="sub">Fecha de emisión: ${new Date().toLocaleString()}</div>
    <div class="summary">
        <div><small>Unidad / Propietario</small><strong>Depto ${escapeHtml(String(c.unit))} — ${escapeHtml(c.owner || '-')}</strong></div>
        <div><small>Concepto</small><strong>${escapeHtml(c.type || '')}: ${escapeHtml(c.description || '')}</strong></div>
        <div><small>Deuda Inicial</small><strong>${currency}${initAmt}</strong></div>
        <div><small>Total Abonado</small><strong style="color:#059669;">${currency}${paidAmt}</strong></div>
        <div><small>Saldo Pendiente</small><strong style="color:${Number(remainingAmt) > 0 ? '#dc2626' : '#059669'};">${currency}${remainingAmt}</strong></div>
        <div><small>Estado Actual</small><strong>${escapeHtml(c.status || 'Pendiente')}</strong></div>
    </div>
    <table>
        <thead>
            <tr>
                <th>#</th>
                <th>Fecha</th>
                <th>Referencia</th>
                <th style="text-align:right;">Monto Abonado</th>
                <th>Estado</th>
            </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
    </table>
    <div class="footer">Documento generado por CondoManager</div>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=850,height=650');
    if (!printWin) {
        showToast("Por favor permite las ventanas emergentes para imprimir.", "warning");
        return;
    }
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => { printWin.print(); }, 250);
}
window.printAbonosHistory = printAbonosHistory;
window.showAbonosHistory = showAbonosHistory;

async function deleteInitialDebt(id) {
    if (!confirm("¿Está seguro de que desea eliminar este cobro/deuda?")) return;
    
    try {
        const res = await fetch(`/api/additional-charges/${id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            showToast("Cobro eliminado correctamente.");
            loadAllData();
        } else {
            showToast("Error al eliminar el cobro.", "error");
        }
    } catch (err) {
        showToast("Error de conexión.", "error");
    }
}

async function handleEditChargeSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('edit-charge-id').value;
    const amount = parseFloat(document.getElementById('edit-charge-amount').value);
    const description = document.getElementById('edit-charge-description').value;
    const reference = document.getElementById('edit-charge-reference').value.trim();
    
    if (isNaN(amount) || amount <= 0) {
        showToast("Por favor ingresa un monto válido.", "error");
        return;
    }

    try {
        const res = await fetch(`/api/additional-charges/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                amount, 
                description, 
                reference: reference || null,
                auto_reconcile: true 
            })
        });
        
        const data = await res.json();
        if (res.ok) {
            if (data.reconciled) {
                showToast(data.message || "Cargo conciliado automáticamente con el estado de cuenta.", "success");
                closeModal('modal-edit-charge');
                loadAllData();
                promptSendReceiptAfterReconcile(id, 'charge', data.charge && data.charge.unit, data.receipt_url);
                return;
            } else {
                showToast(data.message || "Cargo actualizado correctamente.");
            }
            closeModal('modal-edit-charge');
            loadAllData();
        } else {
            showToast(data.detail || "Error al actualizar el cargo.", "error");
        }
    } catch (err) {
        showToast("Error de conexión.", "error");
    }
}

async function handleSaveDatabaseSettings(e) {
    e.preventDefault();
    const db_type = document.getElementById('config-db-type').value;
    const db_host = document.getElementById('config-db-host').value;
    const db_port = parseInt(document.getElementById('config-db-port').value) || 5432;
    const db_user = document.getElementById('config-db-user').value;
    const db_password = document.getElementById('config-db-password').value;
    const db_name = document.getElementById('config-db-name').value;
    const db_custom_url = document.getElementById('config-db-custom-url').value;
    
    showToast("Guardando y conectando base de datos...", "warning");
    
    const res = await saveSettings({ db_type, db_host, db_port, db_user, db_password, db_name, db_custom_url });
    if (res && res.ok) {
        showToast("Configuración de base de datos aplicada correctamente.");
        loadAllData();
    } else if (res) {
        let errorMsg = "Error al guardar o conectar con la base de datos.";
        try {
            const err = await res.json();
            if (err && err.detail) errorMsg = err.detail;
        } catch (_) {}
        showToast(errorMsg, "error");
    } else {
        showToast("Error de conexión con el servidor.", "error");
    }
}

function toggleDatabaseSettingsVisibility() {
    const type = document.getElementById('config-db-type').value;
    const postgresGroup = document.getElementById('settings-group-postgres');
    if (postgresGroup) {
        postgresGroup.style.display = type === 'postgres' ? 'block' : 'none';
    }
}

function openEditAliquotModal(id, unit, period, amount, reference, paymentDate) {
    const a = aliquotsData.find(x => String(x.id) === String(id));
    document.getElementById('edit-aliquot-id').value = id;
    document.getElementById('edit-aliquot-unit').value = `Depto ${unit || (a ? a.unit : '')}`;
    document.getElementById('edit-aliquot-period').value = period || (a ? `${a.month} ${a.year}` : '');
    const baseAmount = (a && a.paid_amount > 0 && a.status !== 'Pagado') ? (Number(a.amount || 0) + Number(a.paid_amount || 0)) : (amount !== undefined ? amount : (a ? a.amount : 0));
    document.getElementById('edit-aliquot-amount').value = parseFloat(baseAmount).toFixed(2);
    document.getElementById('edit-aliquot-late-fee').value = parseFloat(a && a.late_fee !== undefined ? a.late_fee : 0).toFixed(2);
    document.getElementById('edit-aliquot-reference').value = (reference !== undefined ? reference : (a && a.reference ? a.reference : '')) || '';
    document.getElementById('edit-aliquot-payment-date').value = (paymentDate !== undefined ? paymentDate : (a && a.payment_date ? a.payment_date : '')) || '';
    openModal('modal-edit-aliquot');
}

async function handleEditAliquotSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('edit-aliquot-id').value;
    const amount = parseFloat(document.getElementById('edit-aliquot-amount').value);
    const reference = document.getElementById('edit-aliquot-reference').value.trim();
    const payment_date = document.getElementById('edit-aliquot-payment-date').value;
    const late_fee_input = document.getElementById('edit-aliquot-late-fee');
    const late_fee = (late_fee_input && late_fee_input.value !== '' && !isNaN(parseFloat(late_fee_input.value))) ? parseFloat(late_fee_input.value) : null;

    if (isNaN(amount) || amount < 0) {
        showToast("Por favor ingresa un monto válido.", "error");
        return;
    }
    try {
        const res = await fetch(`/api/aliquots/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                amount,
                reference: reference || null,
                payment_date: payment_date || null,
                late_fee: late_fee,
                auto_reconcile: true
            })
        });
        const data = await res.json();
        if (res.ok) {
            if (data.reconciled) {
                showToast(data.message || "Referencia guardada y alícuota conciliada automáticamente.", "success");
                closeModal('modal-edit-aliquot');
                loadAllData();
                promptSendReceiptAfterReconcile(id, 'aliquot', data.aliquot && data.aliquot.unit, data.receipt_url);
                return;
            } else {
                showToast(data.message || "Alícuota actualizada correctamente.");
            }
            closeModal('modal-edit-aliquot');
            loadAllData();
        } else {
            showToast(data.detail || "Error al actualizar la alícuota.", "error");
        }
    } catch (err) {
        showToast("Error de conexión.", "error");
    }
}

function openEditBankTransactionModal(reference, date, amount, detail) {
    document.getElementById('edit-bank-old-reference').value = reference;
    document.getElementById('edit-bank-reference').value = reference;
    document.getElementById('edit-bank-date').value = date || '';
    document.getElementById('edit-bank-amount').value = parseFloat(amount || 0).toFixed(2);
    document.getElementById('edit-bank-detail').value = detail || '';
    openModal('modal-edit-bank-transaction');
}

async function handleEditBankTransactionSubmit(e) {
    e.preventDefault();
    const oldReference = document.getElementById('edit-bank-old-reference').value;
    const newReference = document.getElementById('edit-bank-reference').value.trim();
    const date = document.getElementById('edit-bank-date').value;
    const amount = parseFloat(document.getElementById('edit-bank-amount').value);
    const detail = document.getElementById('edit-bank-detail').value.trim();

    if (!newReference) {
        showToast("Por favor ingresa un número de referencia válido.", "error");
        return;
    }
    if (isNaN(amount) || amount <= 0) {
        showToast("Por favor ingresa un monto válido.", "error");
        return;
    }

    try {
        const res = await fetch(`/api/bank-statement/${encodeURIComponent(oldReference)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                reference: newReference,
                date,
                amount,
                detail
            })
        });

        const data = await res.json();
        if (res.ok) {
            if (data.reconciled) {
                showToast(data.message || "Transacción guardada y conciliada automáticamente.", "success");
            } else {
                showToast(data.message || "Transacción bancaria actualizada correctamente.");
            }
            closeModal('modal-edit-bank-transaction');
            loadAllData();
        } else {
            showToast(data.detail || "Error al actualizar la transacción bancaria.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación con el servidor.", "error");
    }
}

// ==========================================================================
// REPORTES FINANCIEROS MODULE
// ==========================================================================
let currentReportSubtype = 'payments'; // 'payments' | 'debtors' | 'unreconciled'
let currentReportData = null;

function initReportesTab() {
    // Set default dates if empty: first day of current year to today
    const now = new Date();
    const firstDayOfYear = new Date(now.getFullYear(), 0, 1).toISOString().split('T')[0];
    const todayStr = now.toISOString().split('T')[0];
    
    const startEl = document.getElementById('rep-filter-start-date');
    const endEl = document.getElementById('rep-filter-end-date');
    if (startEl && !startEl.value) startEl.value = firstDayOfYear;
    if (endEl && !endEl.value) endEl.value = todayStr;
    
    // Ensure correct controls are visible
    updateReportFilterControls();
    loadReportPreview();
}

function switchReportSubtype(type) {
    currentReportSubtype = type;
    
    // Update button active state
    ['payments', 'debtors', 'unreconciled'].forEach(t => {
        const btn = document.getElementById(`btn-tab-rep-${t}`);
        if (btn) {
            if (t === type) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        }
    });

    updateReportFilterControls();
    loadReportPreview();
}

function updateReportFilterControls() {
    const startDateGroup = document.getElementById('filter-group-start-date');
    const endDateGroup = document.getElementById('filter-group-end-date');
    const unitGroup = document.getElementById('filter-group-unit');
    const residentGroup = document.getElementById('filter-group-resident');
    const dynamicGroup = document.getElementById('filter-group-dynamic');
    const dynamicLabel = document.getElementById('rep-filter-dynamic-label');
    const dynamicSelect = document.getElementById('rep-filter-dynamic');
    const titleEl = document.getElementById('report-table-title');
    const subtitleEl = document.getElementById('report-table-subtitle');

    if (residentGroup) residentGroup.style.display = 'flex';

    if (currentReportSubtype === 'payments') {
        if (startDateGroup) startDateGroup.style.display = 'flex';
        if (endDateGroup) endDateGroup.style.display = 'flex';
        if (unitGroup) unitGroup.style.display = 'flex';
        if (dynamicGroup) dynamicGroup.style.display = 'flex';
        if (dynamicLabel) dynamicLabel.innerText = 'Categoría';
        if (dynamicSelect) {
            dynamicSelect.innerHTML = `
                <option value="">Todas las categorías</option>
                <option value="Alicuota">Alícuota</option>
                <option value="Abono">Abono</option>
                <option value="Multa / Cargo">Multa / Cargo</option>
                <option value="Otro Ingreso">Otro Ingreso</option>
            `;
        }
        if (titleEl) titleEl.innerText = 'Reporte de Pagos y Recaudación';
        if (subtitleEl) subtitleEl.innerText = 'Desglose detallado de todos los ingresos percibidos en el período.';
    } else if (currentReportSubtype === 'debtors') {
        if (startDateGroup) startDateGroup.style.display = 'none';
        if (endDateGroup) endDateGroup.style.display = 'none';
        if (unitGroup) unitGroup.style.display = 'flex';
        if (dynamicGroup) dynamicGroup.style.display = 'flex';
        if (dynamicLabel) dynamicLabel.innerText = 'Estado de Cartera';
        if (dynamicSelect) {
            dynamicSelect.innerHTML = `
                <option value="debtors_only">Solo con Deuda (> $0.00)</option>
                <option value="all">Todos los Departamentos</option>
                <option value="up_to_date">Al Día ($0.00)</option>
            `;
        }
        if (titleEl) titleEl.innerText = 'Reporte de Deudores y Cartera Vencida';
        if (subtitleEl) subtitleEl.innerText = 'Consolidado de obligaciones pendientes, recargos por mora y niveles de morosidad.';
    } else if (currentReportSubtype === 'unreconciled') {
        if (startDateGroup) startDateGroup.style.display = 'flex';
        if (endDateGroup) endDateGroup.style.display = 'flex';
        if (unitGroup) unitGroup.style.display = 'none';
        if (dynamicGroup) dynamicGroup.style.display = 'flex';
        if (dynamicLabel) dynamicLabel.innerText = 'Tipo de Registro';
        if (dynamicSelect) {
            dynamicSelect.innerHTML = `
                <option value="">Todos los Pendientes</option>
                <option value="Comprobante Residente">Comprobantes de Residentes (Validación Manual)</option>
                <option value="Movimiento Bancario">Movimientos Bancarios Sin Conciliar</option>
            `;
        }
        if (titleEl) titleEl.innerText = 'Reporte de Comprobantes y Movimientos Sin Conciliar';
        if (subtitleEl) subtitleEl.innerText = 'Comprobantes pendientes de validación administrativa y transacciones bancarias huérfanas.';
    }
}

function getReportFilterParams() {
    const params = new URLSearchParams();
    params.set('report_type', currentReportSubtype);

    const startDate = document.getElementById('rep-filter-start-date')?.value;
    const endDate = document.getElementById('rep-filter-end-date')?.value;
    const unit = document.getElementById('rep-filter-unit')?.value;
    const residentVal = (document.getElementById('rep-filter-resident')?.value || '').trim();
    const dynamicVal = document.getElementById('rep-filter-dynamic')?.value;

    if (residentVal) {
        params.set('search', residentVal);
    }

    if (currentReportSubtype === 'payments') {
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        if (unit) params.set('unit', unit);
        if (dynamicVal) params.set('category', dynamicVal);
    } else if (currentReportSubtype === 'debtors') {
        if (unit) params.set('unit', unit);
        if (dynamicVal) params.set('status_filter', dynamicVal);
    } else if (currentReportSubtype === 'unreconciled') {
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        if (dynamicVal) params.set('record_type', dynamicVal);
    }
    return params;
}

async function loadReportPreview() {
    const tbody = document.getElementById('report-tbody');
    const recordsCount = document.getElementById('report-records-count');
    
    if (tbody) {
        tbody.innerHTML = getTableSkeletonHtml(8, 5);
    }

    try {
        const params = getReportFilterParams();
        const res = await fetch(`/api/reports/preview?${params.toString()}`);
        if (!res.ok) {
            throw new Error(`Error ${res.status}: ${res.statusText}`);
        }
        const data = await res.json();
        currentReportData = data;
        
        // Render KPIs
        renderReportKPIs(data.kpis, currentReportSubtype);
        
        // Render Table
        renderReportTable(data, currentReportSubtype);
    } catch (err) {
        console.error("Error loading report preview:", err);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="8" class="text-center text-red" style="padding: 30px;">Error al cargar datos del reporte: ${err.message}</td></tr>`;
        }
    }
}

function renderReportKPIs(kpis, type) {
    const container = document.getElementById('report-kpis-grid');
    if (!container || !kpis) return;

    if (type === 'payments') {
        const totalGlobal = parseFloat(kpis.total_global || kpis.total_collected || kpis.total_amount || 0);
        const totalConciliado = parseFloat(kpis.total_reconciled || 0);
        const totalNoConciliado = parseFloat(kpis.total_unreconciled || 0);
        const countConciliados = kpis.count_reconciled || 0;
        const countNoConciliados = kpis.count_unreconciled || 0;
        const totalCount = kpis.count_payments || kpis.total_count || 0;

        container.innerHTML = `
            <div class="kpi-card gradient-blue">
                <div class="kpi-icon"><i data-lucide="dollar-sign"></i></div>
                <div class="kpi-content">
                    <h3>Total Global</h3>
                    <p class="kpi-value">$${totalGlobal.toFixed(2)}</p>
                    <span class="kpi-label">${totalCount} movimiento(s) en total</span>
                </div>
            </div>
            <div class="kpi-card gradient-emerald">
                <div class="kpi-icon"><i data-lucide="check-circle"></i></div>
                <div class="kpi-content">
                    <h3>Total Conciliado</h3>
                    <p class="kpi-value">$${totalConciliado.toFixed(2)}</p>
                    <span class="kpi-label">${countConciliados} pago(s) confirmados</span>
                </div>
            </div>
            <div class="kpi-card gradient-orange">
                <div class="kpi-icon"><i data-lucide="alert-circle"></i></div>
                <div class="kpi-content">
                    <h3>No Conciliados (Banco)</h3>
                    <p class="kpi-value text-orange">$${totalNoConciliado.toFixed(2)}</p>
                    <span class="kpi-label">${countNoConciliados} depósito(s) en estado de cuenta</span>
                </div>
            </div>
            <div class="kpi-card gradient-purple">
                <div class="kpi-icon"><i data-lucide="wallet"></i></div>
                <div class="kpi-content">
                    <h3>Alícuotas / Otros</h3>
                    <p class="kpi-value">$${(parseFloat(kpis.total_aliquots || 0) + parseFloat(kpis.total_charges || 0) + parseFloat(kpis.total_other_incomes || 0)).toFixed(2)}</p>
                    <span class="kpi-label">Alíc: $${parseFloat(kpis.total_aliquots || 0).toFixed(2)} | Multas: $${parseFloat(kpis.total_charges || 0).toFixed(2)}</span>
                </div>
            </div>
        `;
    } else if (type === 'debtors') {
        container.innerHTML = `
            <div class="kpi-card gradient-red">
                <div class="kpi-icon"><i data-lucide="alert-triangle"></i></div>
                <div class="kpi-content">
                    <h3>Cartera Vencida Total</h3>
                    <p class="kpi-value text-red">$${parseFloat(kpis.total_debt || 0).toFixed(2)}</p>
                    <span class="kpi-label">${kpis.total_debtors_count || 0} depto(s) en mora</span>
                </div>
            </div>
            <div class="kpi-card gradient-purple">
                <div class="kpi-icon"><i data-lucide="calendar"></i></div>
                <div class="kpi-content">
                    <h3>Alícuotas Impagas</h3>
                    <p class="kpi-value">$${parseFloat(kpis.total_unpaid_aliquots || 0).toFixed(2)}</p>
                    <span class="kpi-label">Capital pendiente</span>
                </div>
            </div>
            <div class="kpi-card gradient-orange">
                <div class="kpi-icon"><i data-lucide="percent"></i></div>
                <div class="kpi-content">
                    <h3>Recargos por Mora</h3>
                    <p class="kpi-value text-orange">$${parseFloat(kpis.total_late_fees || 0).toFixed(2)}</p>
                    <span class="kpi-label">Multas automáticas</span>
                </div>
            </div>
            <div class="kpi-card gradient-blue">
                <div class="kpi-icon"><i data-lucide="plus-circle"></i></div>
                <div class="kpi-content">
                    <h3>Cargos / Saldos Ant.</h3>
                    <p class="kpi-value">$${parseFloat((kpis.total_charges || 0) + (kpis.total_initial_debt || 0)).toFixed(2)}</p>
                    <span class="kpi-label">Cargos: $${parseFloat(kpis.total_charges || 0).toFixed(2)} | Inicial: $${parseFloat(kpis.total_initial_debt || 0).toFixed(2)}</span>
                </div>
            </div>
        `;
    } else if (type === 'unreconciled') {
        container.innerHTML = `
            <div class="kpi-card gradient-orange">
                <div class="kpi-icon"><i data-lucide="help-circle"></i></div>
                <div class="kpi-content">
                    <h3>Total No Conciliado</h3>
                    <p class="kpi-value text-orange">$${parseFloat(kpis.total_unreconciled_amount || 0).toFixed(2)}</p>
                    <span class="kpi-label">${kpis.total_pending_count || 0} registros pendientes</span>
                </div>
            </div>
            <div class="kpi-card gradient-blue">
                <div class="kpi-icon"><i data-lucide="receipt"></i></div>
                <div class="kpi-content">
                    <h3>Comprobantes Residentes</h3>
                    <p class="kpi-value">$${parseFloat(kpis.resident_receipts_amount || 0).toFixed(2)}</p>
                    <span class="kpi-label">${kpis.resident_receipts_count || 0} pendientes de validación</span>
                </div>
            </div>
            <div class="kpi-card gradient-red">
                <div class="kpi-icon"><i data-lucide="wallet-cards"></i></div>
                <div class="kpi-content">
                    <h3>Movimientos Banco</h3>
                    <p class="kpi-value">$${parseFloat(kpis.bank_tx_amount || 0).toFixed(2)}</p>
                    <span class="kpi-label">${kpis.bank_tx_count || 0} depósitos sin conciliar</span>
                </div>
            </div>
        `;
    }
    lucide.createIcons();
}

function renderReportTable(data, type) {
    const thead = document.getElementById('report-thead');
    const tbody = document.getElementById('report-tbody');
    const tfoot = document.getElementById('report-tfoot');
    const recordsCount = document.getElementById('report-records-count');
    const searchInput = document.getElementById('report-quick-search');
    if (searchInput) searchInput.value = '';

    const records = data.records || [];
    if (recordsCount) recordsCount.innerText = `${records.length} registro(s)`;

    if (type === 'payments') {
        if (thead) {
            thead.innerHTML = `
                <tr>
                    <th>Fecha</th>
                    <th>Depto</th>
                    <th>Pagador / Detalle</th>
                    <th>Concepto</th>
                    <th>Categoría</th>
                    <th>Referencia</th>
                    <th>Estado</th>
                    <th style="text-align: right;">Monto</th>
                </tr>
            `;
        }

        if (records.length === 0) {
            if (tbody) {
                tbody.innerHTML = getTableEmptyStateHtml(8, 'receipt', 'No se encontraron pagos registrados.', 'Intenta ajustar el rango de fechas o los filtros.');
                lucide.createIcons();
            }
            if (tfoot) tfoot.innerHTML = '';
            return;
        }

        let totalRecaudado = 0;
        let totalConciliado = 0;
        let totalNoConciliado = 0;
        let countConciliados = 0;
        let countNoConciliados = 0;

        let html = '';
        records.forEach(r => {
            const amt = parseFloat(r.amount || 0);
            totalRecaudado += amt;
            const isUnreconciled = (r.is_reconciled === false) || (r.status === 'No Conciliado') || (r.category && r.category.toLowerCase().includes('no conciliado'));

            if (isUnreconciled) {
                totalNoConciliado += amt;
                countNoConciliados++;
            } else {
                totalConciliado += amt;
                countConciliados++;
            }

            let catBadge = 'background: rgba(99, 102, 241, 0.15); color: #818cf8;';
            const catLower = (r.category || '').toLowerCase();
            if (catLower.includes('alícuota') || catLower.includes('alicuota')) catBadge = 'background: rgba(16, 185, 129, 0.15); color: #34d399;';
            else if (catLower.includes('abono')) catBadge = 'background: rgba(59, 130, 246, 0.15); color: #60a5fa;';
            else if (catLower.includes('multa') || catLower.includes('cargo') || catLower.includes('extra') || catLower.includes('deuda')) catBadge = 'background: rgba(245, 158, 11, 0.15); color: #fbbf24;';
            else if (catLower.includes('otro')) catBadge = 'background: rgba(168, 85, 247, 0.15); color: #c084fc;';
            else if (isUnreconciled) catBadge = 'background: rgba(245, 158, 11, 0.2); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4);';

            let statusBadge = `<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399;">${r.status || 'Pagado'}</span>`;
            if (isUnreconciled) {
                statusBadge = `<span class="badge" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; font-weight: 600;"><i data-lucide="help-circle" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:3px;"></i> No Conciliado</span>`;
            } else if (r.status === 'Abono Parcial') {
                statusBadge = `<span class="badge" style="background: rgba(59, 130, 246, 0.15); color: #60a5fa;">Abono Parcial</span>`;
            }

            const unitDisplay = (r.unit && r.unit !== 'N/A' && r.unit !== '- / Banco') ? `<strong>Depto ${r.unit}</strong>` : (r.unit === '- / Banco' ? '<span style="color: #fbbf24; font-size: 0.85rem;"><i data-lucide="building" style="width:12px;height:12px;display:inline-block;vertical-align:middle;"></i> Banco / S/C</span>' : 'General');

            html += `
                <tr class="report-row" style="${isUnreconciled ? 'background: rgba(245, 158, 11, 0.03);' : ''}">
                    <td>${r.date || '-'}</td>
                    <td>${unitDisplay}</td>
                    <td>${r.payer || '-'}</td>
                    <td>${r.concept || '-'}</td>
                    <td><span class="badge" style="${catBadge}">${r.category || '-'}</span></td>
                    <td><code>${r.reference || '-'}</code></td>
                    <td>${statusBadge}</td>
                    <td style="text-align: right; font-weight: 600; color: ${isUnreconciled ? '#fbbf24' : '#34d399'};">$${amt.toFixed(2)}</td>
                </tr>
            `;
        });
        if (tbody) tbody.innerHTML = html;

        if (tfoot) {
            tfoot.innerHTML = `
                <tr class="report-table-footer-subtotals" style="border-top: 2px solid var(--border-color, #334155); background: rgba(15, 23, 42, 0.4);">
                    <td colspan="7" style="text-align: right; font-weight: 600; color: var(--text-muted, #94a3b8);">Subtotal Conciliados (${countConciliados} registros):</td>
                    <td style="text-align: right; font-weight: 600; color: #34d399;">$${totalConciliado.toFixed(2)}</td>
                </tr>
                <tr class="report-table-footer-subtotals" style="background: rgba(245, 158, 11, 0.08);">
                    <td colspan="7" style="text-align: right; font-weight: 600; color: #fbbf24;">Subtotal No Conciliados en Banco (${countNoConciliados} registros):</td>
                    <td style="text-align: right; font-weight: 600; color: #fbbf24;">$${totalNoConciliado.toFixed(2)}</td>
                </tr>
                <tr class="report-table-footer-totals" style="background: rgba(30, 41, 59, 0.7); border-top: 1px solid var(--border-color, #475569);">
                    <td colspan="7" style="text-align: right; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #ffffff;">Gran Total Global:</td>
                    <td style="text-align: right; font-weight: 700; font-size: 1.1rem; color: #38bdf8;">$${totalRecaudado.toFixed(2)}</td>
                </tr>
            `;
        }
    } else if (type === 'debtors') {
        if (thead) {
            thead.innerHTML = `
                <tr>
                    <th>Depto</th>
                    <th>Propietario</th>
                    <th>Inquilino</th>
                    <th>Meses / Períodos Pendientes</th>
                    <th style="text-align: right;">Alícuotas</th>
                    <th style="text-align: right;">Multas</th>
                    <th style="text-align: right;">Cargos Extras</th>
                    <th>Detalle Cargos Extras</th>
                    <th style="text-align: right;">Total Deuda</th>
                    <th style="text-align: center;">Nivel de Mora</th>
                </tr>
            `;
        }

        if (records.length === 0) {
            if (tbody) {
                tbody.innerHTML = getTableEmptyStateHtml(10, 'check-circle-2', '¡Sin cartera vencida!', 'Todos los departamentos se encuentran al día en sus obligaciones.');
                lucide.createIcons();
            }
            if (tfoot) tfoot.innerHTML = '';
            return;
        }

        let totAlicuotas = 0;
        let totMultas = 0;
        let totExtras = 0;
        let totDeuda = 0;
        let html = '';
        window.lastDebtorsReportRecords = records;

        records.forEach((r, idx) => {
            const alic = parseFloat(r.aliquots_debt || 0);
            const multas = parseFloat(r.late_fees || 0);
            const extras = parseFloat(r.charges_debt || 0);
            const total = parseFloat(r.total_debt || (alic + multas + extras));

            totAlicuotas += alic;
            totMultas += multas;
            totExtras += extras;
            totDeuda += total;

            let morosityBadge = '';
            const months = r.unpaid_aliquots_count || 0;
            if (total <= 0.01) {
                morosityBadge = '<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #059669;">Al Día</span>';
            } else if (months <= 1 && extras === 0) {
                morosityBadge = '<span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #d97706;">Mora Leve (1 mes)</span>';
            } else if (months <= 3) {
                morosityBadge = `<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #dc2626;">Mora Media (${months} meses)</span>`;
            } else {
                morosityBadge = `<span class="badge" style="background: rgba(239, 68, 68, 0.25); color: #b91c1c;">Mora Crítica (${months} meses)</span>`;
            }

            // Compact summary + "Ver detalle" button for Meses/Períodos
            const periodsArr = Array.isArray(r.unpaid_periods) ? r.unpaid_periods : [];
            let periodsSummaryHtml = '<span class="text-muted">-</span>';
            if (periodsArr.length > 0) {
                const firstP = escapeHtml(String(periodsArr[0]));
                const extraCount = periodsArr.length - 1;
                const summaryLabel = extraCount > 0 ? `${firstP} <span style="color:var(--text-muted);">(+${extraCount} más)</span>` : firstP;
                periodsSummaryHtml = `
                    <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                        <span style="font-size:0.78rem;">${summaryLabel}</span>
                        <button type="button" class="btn btn-secondary-sm" onclick="openDebtorDetailModal(${idx}, 'periods')" style="padding:2px 8px; font-size:0.7rem;">
                            <i data-lucide="eye" style="width:11px;height:11px;"></i> Ver detalle
                        </button>
                    </div>`;
            } else if (r.periods_str && r.periods_str !== '-') {
                periodsSummaryHtml = `
                    <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                        <span style="font-size:0.78rem; max-width:190px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(r.periods_str)}</span>
                        <button type="button" class="btn btn-secondary-sm" onclick="openDebtorDetailModal(${idx}, 'periods')" style="padding:2px 8px; font-size:0.7rem;">
                            <i data-lucide="eye" style="width:11px;height:11px;"></i> Ver detalle
                        </button>
                    </div>`;
            }

            // Compact summary + "Ver detalle" button for Detalle Cargos Extras
            const chargesArr = Array.isArray(r.unpaid_charges) ? r.unpaid_charges : [];
            let chargesDetailHtml = '<span class="text-muted">-</span>';
            if (chargesArr.length > 0) {
                const firstC = escapeHtml(String(chargesArr[0]));
                const extraC = chargesArr.length - 1;
                const summaryC = extraC > 0 ? `${firstC} <span style="color:var(--text-muted);">(+${extraC} más)</span>` : firstC;
                chargesDetailHtml = `
                    <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                        <span class="badge" style="background: rgba(245, 158, 11, 0.14); color: #b45309; border: 1px solid rgba(245, 158, 11, 0.3); font-size: 0.72rem; text-align:left; white-space:normal;">${summaryC}</span>
                        <button type="button" class="btn btn-secondary-sm" onclick="openDebtorDetailModal(${idx}, 'charges')" style="padding:2px 8px; font-size:0.7rem;">
                            <i data-lucide="eye" style="width:11px;height:11px;"></i> Ver detalle
                        </button>
                    </div>`;
            } else if (r.charges_str && r.charges_str !== '-') {
                chargesDetailHtml = `
                    <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-start;">
                        <span style="color: #b45309; font-size: 0.78rem; max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(r.charges_str)}</span>
                        <button type="button" class="btn btn-secondary-sm" onclick="openDebtorDetailModal(${idx}, 'charges')" style="padding:2px 8px; font-size:0.7rem;">
                            <i data-lucide="eye" style="width:11px;height:11px;"></i> Ver detalle
                        </button>
                    </div>`;
            }

            html += `
                <tr class="report-row">
                    <td><strong>Depto ${r.unit}</strong></td>
                    <td><b>${r.owner || '-'}</b></td>
                    <td>${r.tenant ? '<span style="color: var(--text-secondary);">' + r.tenant + '</span>' : '<span class="text-muted">-</span>'}</td>
                    <td style="max-width: 220px;">${periodsSummaryHtml}</td>
                    <td style="text-align: right;">$${alic.toFixed(2)}</td>
                    <td style="text-align: right;">$${multas.toFixed(2)}</td>
                    <td style="text-align: right;">$${extras.toFixed(2)}</td>
                    <td style="max-width: 240px;">${chargesDetailHtml}</td>
                    <td style="text-align: right; font-weight: 700; color: ${total > 0.01 ? '#dc2626' : '#059669'};">$${total.toFixed(2)}</td>
                    <td style="text-align: center;">${morosityBadge}</td>
                </tr>
            `;
        });
        if (tbody) tbody.innerHTML = html;

        if (tfoot) {
            tfoot.innerHTML = `
                <tr class="report-table-footer-totals">
                    <td colspan="4" style="text-align: right; font-weight: 700; text-transform: uppercase;">Totales Generales:</td>
                    <td style="text-align: right; font-weight: 700;">$${totAlicuotas.toFixed(2)}</td>
                    <td style="text-align: right; font-weight: 700;">$${totMultas.toFixed(2)}</td>
                    <td style="text-align: right; font-weight: 700;">$${totExtras.toFixed(2)}</td>
                    <td></td>
                    <td style="text-align: right; font-weight: 700; font-size: 1.05rem; color: #fb7185;">$${totDeuda.toFixed(2)}</td>
                    <td></td>
                </tr>
            `;
        }
    } else if (type === 'unreconciled') {
        if (thead) {
            thead.innerHTML = `
                <tr>
                    <th>Origen / Tipo</th>
                    <th>Fecha</th>
                    <th>Depto / Contacto</th>
                    <th>Detalle / Concepto</th>
                    <th>Referencia</th>
                    <th>Banco / Método</th>
                    <th style="text-align: right;">Monto</th>
                    <th>Estado</th>
                </tr>
            `;
        }

        if (records.length === 0) {
            if (tbody) {
                tbody.innerHTML = getTableEmptyStateHtml(8, 'check-circle-2', '¡Conciliación bancaria al día!', 'No hay comprobantes ni movimientos bancarios pendientes de conciliación.');
                lucide.createIcons();
            }
            if (tfoot) tfoot.innerHTML = '';
            return;
        }

        let totPendiente = 0;
        let html = '';

        records.forEach(r => {
            const amt = parseFloat(r.amount || 0);
            totPendiente += amt;

            const isResident = r.record_type === 'Comprobante Residente';
            const originBadge = isResident ? 
                '<span class="badge" style="background: rgba(99, 102, 241, 0.2); color: #a5b4fc;"><i data-lucide="file-text" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px;"></i> Comprobante Residente</span>' :
                '<span class="badge" style="background: rgba(244, 63, 94, 0.2); color: #fda4af;"><i data-lucide="wallet-cards" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px;"></i> Movimiento Bancario</span>';

            html += `
                <tr class="report-row">
                    <td>${originBadge}</td>
                    <td>${r.date || '-'}</td>
                    <td>${r.unit ? '<strong>Depto ' + r.unit + '</strong>' : (r.person_name || 'Sin asignar')}</td>
                    <td>${r.description || r.concept || '-'}</td>
                    <td><code>${r.reference || '-'}</code></td>
                    <td>${r.bank_or_method || '-'}</td>
                    <td style="text-align: right; font-weight: 600; color: #fbbf24;">$${amt.toFixed(2)}</td>
                    <td><span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #fbbf24;">${r.status || 'Pendiente'}</span></td>
                </tr>
            `;
        });
        if (tbody) tbody.innerHTML = html;

        if (tfoot) {
            tfoot.innerHTML = `
                <tr class="report-table-footer-totals">
                    <td colspan="6" style="text-align: right; font-weight: 700; text-transform: uppercase;">Total Pendiente de Conciliar:</td>
                    <td style="text-align: right; font-weight: 700; font-size: 1.05rem; color: #fbbf24;">$${totPendiente.toFixed(2)}</td>
                    <td></td>
                </tr>
            `;
        }
        lucide.createIcons();
    }
}

function filterReportTableClientSide() {
    const query = (document.getElementById('report-quick-search')?.value || '').toLowerCase();
    const rows = document.querySelectorAll('#report-tbody tr.report-row');
    let visibleCount = 0;
    rows.forEach(row => {
        const text = row.innerText.toLowerCase();
        if (text.includes(query)) {
            row.style.display = '';
            visibleCount++;
        } else {
            row.style.display = 'none';
        }
    });
    const recordsCount = document.getElementById('report-records-count');
    if (recordsCount) {
        recordsCount.innerText = `${visibleCount} de ${rows.length} registro(s)`;
    }
}

function exportCurrentReportPDF() {
    const params = getReportFilterParams();
    showToast("Generando reporte PDF...", "success");
    window.location.href = getAuthUrl(`/api/reports/export/pdf?${params.toString()}`);
}

function exportCurrentReportExcel() {
    const params = getReportFilterParams();
    showToast("Generando reporte Excel (.xlsx)...", "success");
    window.location.href = getAuthUrl(`/api/reports/export/excel?${params.toString()}`);
}

// ==========================================
// EDIFICIOS Y TORRES (BUILDINGS) LOGIC
// ==========================================

async function fetchBuildings() {
    try {
        const res = await fetch('/api/buildings');
        if (res.ok) {
            buildingsData = await res.json();
            renderBuildingsTable();
            populateBuildingFilterDropdowns();
        }
    } catch (e) {
        console.error("Error al obtener edificios:", e);
    }
}

function getBuildingName(bId) {
    if (!bId) return 'Torre Principal';
    const b = (buildingsData || []).find(x => x.id === bId);
    return b ? b.name : bId;
}

function onGlobalBuildingChange(val) {
    selectedBuildingFilter = val;
    renderUnitsTable();
    renderAliquotsTable();
    renderDebtorsTable();
}

function populateBuildingFilterDropdowns() {
    // 1. Global building filter in top nav
    const globalFilter = document.getElementById('global-building-filter');
    if (globalFilter) {
        const cur = globalFilter.value || selectedBuildingFilter;
        let html = '<option value="">🏢 Todas las Torres / Edificios</option>';
        (buildingsData || []).forEach(b => {
            html += `<option value="${b.id}" ${cur === b.id ? 'selected' : ''}>🏢 ${b.name} (${b.id})</option>`;
        });
        globalFilter.innerHTML = html;
        globalFilter.value = cur;
    }

    // 2. Unit modal building selector
    const unitBuilding = document.getElementById('unit-building-id');
    if (unitBuilding) {
        const cur = unitBuilding.value;
        let html = '';
        (buildingsData || []).forEach(b => {
            html += `<option value="${b.id}">🏢 ${b.name}</option>`;
        });
        unitBuilding.innerHTML = html;
        if (cur) unitBuilding.value = cur;
    }

    // 3. Bulk modal building selector
    const bulkBuilding = document.getElementById('bulk-building-id');
    if (bulkBuilding) {
        let html = '';
        (buildingsData || []).forEach(b => {
            html += `<option value="${b.id}">🏢 ${b.name} (${b.id})</option>`;
        });
        bulkBuilding.innerHTML = html;
    }

    // 4. Common area modal building selector
    const areaBuilding = document.getElementById('area-building-id');
    if (areaBuilding) {
        let html = '<option value="">🏢 Todo el Condominio (Común)</option>';
        (buildingsData || []).forEach(b => {
            html += `<option value="${b.id}">🏢 ${b.name}</option>`;
        });
        areaBuilding.innerHTML = html;
    }

    // 5. Reservation area filter & reservation modal area selector
    const resAreaFilter = document.getElementById('filter-reservation-area');
    if (resAreaFilter) {
        const cur = resAreaFilter.value;
        let html = '<option value="">Todas las Áreas</option>';
        (commonAreasData || []).forEach(a => {
            html += `<option value="${a.id}" ${cur === a.id ? 'selected' : ''}>${a.name}</option>`;
        });
        resAreaFilter.innerHTML = html;
    }

    const resAreaSelect = document.getElementById('res-area-id');
    if (resAreaSelect) {
        const cur = resAreaSelect.value;
        let html = '<option value="">Seleccionar espacio...</option>';
        (commonAreasData || []).filter(a => a.is_active).forEach(a => {
            const feeTxt = a.rental_fee > 0 ? ` ($${parseFloat(a.rental_fee).toFixed(2)})` : ' (Gratuito)';
            html += `<option value="${a.id}">${a.name}${feeTxt}</option>`;
        });
        resAreaSelect.innerHTML = html;
        if (cur) resAreaSelect.value = cur;
    }
}

function renderBuildingsTable() {
    const table = document.getElementById('table-buildings');
    if (!table) return;
    const tbody = table.querySelector('tbody');
    if (!tbody) return;
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    if (!buildingsData || buildingsData.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(8, 'building', 'No hay edificios registrados.', 'Crea un edificio o torre para comenzar a organizar el condominio.');
        lucide.createIcons();
        return;
    }

    buildingsData.forEach(b => {
        const row = document.createElement('tr');
        const debt = parseFloat(b.total_debt || 0);
        const debtColor = debt > 0 ? '#ef4444' : '#10b981';
        
        row.innerHTML = `
            <td><code>${b.id}</code></td>
            <td>
                <strong>${b.name}</strong>
                ${b.bank_account ? `<div style="font-size:0.75rem; color:var(--text-muted);"><i data-lucide="credit-card" style="width:11px;height:11px;display:inline-block;vertical-align:middle;"></i> ${b.bank_account}</div>` : ''}
            </td>
            <td><span style="font-size:0.85rem; color:var(--text-muted);">${b.address || 'Principal'}</span></td>
            <td><span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-main);">${b.floors || 1} pisos</span></td>
            <td><strong>${currency}${parseFloat(b.default_aliquot || 0).toFixed(2)}</strong></td>
            <td><span class="badge" style="background: rgba(99, 102, 241, 0.15); color: #a5b4fc; font-weight:600;"><i data-lucide="home" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:3px;"></i> ${b.units_count || 0} deptos</span></td>
            <td style="color: ${debtColor}; font-weight: 600;">${currency}${debt.toFixed(2)}</td>
            <td>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button class="btn btn-secondary-sm" onclick="openBulkUnitsForBuilding('${b.id}')" title="Generar departamentos por pisos" style="display:flex; align-items:center; gap:4px; padding:5px 9px; border-color: rgba(168, 85, 247, 0.4); color: #d8b4fe;">
                        <i data-lucide="layers" style="width:12px;height:12px;"></i> Deptos
                    </button>
                    <button class="btn btn-secondary-sm" onclick="openEditBuildingModal('${b.id}')" title="Editar edificio" style="display:flex; align-items:center; gap:4px; padding:5px 9px;">
                        <i data-lucide="edit-3" style="width:12px;height:12px;"></i> Editar
                    </button>
                    <button class="btn btn-secondary-sm" onclick="deleteBuilding('${b.id}')" title="Eliminar edificio" style="display:flex; align-items:center; gap:4px; padding:5px 9px; background: rgba(239, 68, 68, 0.15); border-color: rgba(239, 68, 68, 0.4); color:#fca5a5;">
                        <i data-lucide="trash-2" style="width:12px;height:12px;"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

function openEditBuildingModal(id) {
    const b = (buildingsData || []).find(x => x.id === id);
    if (!b) return;

    editingBuildingId = id;
    const idInput = document.getElementById('building-id');
    if (idInput) {
        idInput.value = b.id;
        idInput.readOnly = true;
    }
    const nameInput = document.getElementById('building-name');
    if (nameInput) nameInput.value = b.name;
    const floorsInput = document.getElementById('building-floors');
    if (floorsInput) floorsInput.value = b.floors || 1;
    const aliquotInput = document.getElementById('building-default-aliquot');
    if (aliquotInput) aliquotInput.value = b.default_aliquot || 0;
    const addrInput = document.getElementById('building-address');
    if (addrInput) addrInput.value = b.address || '';
    const bankInput = document.getElementById('building-bank-account');
    if (bankInput) bankInput.value = b.bank_account || '';
    const notesInput = document.getElementById('building-notes');
    if (notesInput) notesInput.value = b.notes || '';

    const title = document.getElementById('modal-building-title');
    if (title) title.innerHTML = `<i data-lucide="edit"></i> Editar Edificio / Torre`;
    const btn = document.getElementById('btn-submit-building');
    if (btn) btn.innerText = 'Actualizar Edificio';
    lucide.createIcons();

    openModal('modal-add-building');
}

function resetBuildingModal() {
    editingBuildingId = null;
    const form = document.getElementById('form-add-building');
    if (form) form.reset();
    const idInput = document.getElementById('building-id');
    if (idInput) idInput.readOnly = false;
    const title = document.getElementById('modal-building-title');
    if (title) title.innerHTML = `<i data-lucide="building"></i> Registrar Nuevo Edificio / Torre`;
    const btn = document.getElementById('btn-submit-building');
    if (btn) btn.innerText = 'Guardar Edificio';
    lucide.createIcons();
}

async function handleBuildingSubmit(e) {
    e.preventDefault();
    const id = (document.getElementById('building-id')?.value || '').trim();
    const name = (document.getElementById('building-name')?.value || '').trim();
    const floors = parseInt(document.getElementById('building-floors')?.value || '1', 10);
    const default_aliquot = parseFloat(document.getElementById('building-default-aliquot')?.value || '0');
    const address = document.getElementById('building-address')?.value || '';
    const bank_account = document.getElementById('building-bank-account')?.value || '';
    const notes = document.getElementById('building-notes')?.value || '';

    if (!id || !name) {
        showToast("Por favor complete el ID y el nombre del edificio.", "error");
        return;
    }

    try {
        let res;
        if (editingBuildingId) {
            res = await fetch(`/api/buildings/${editingBuildingId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, floors, default_aliquot, address, bank_account, notes })
            });
        } else {
            res = await fetch('/api/buildings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, name, floors, default_aliquot, address, bank_account, notes })
            });
        }

        if (res.ok) {
            showToast(editingBuildingId ? "Edificio actualizado con éxito." : "Edificio creado exitosamente.", "success");
            closeModal('modal-add-building');
            resetBuildingModal();
            await fetchBuildings();
            populateBuildingFilterDropdowns();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al guardar el edificio.", "error");
        }
    } catch (err) {
        showToast("Error de conexión al procesar el edificio.", "error");
    }
}

async function deleteBuilding(id) {
    if (!confirm(`¿Estás seguro de que deseas eliminar el edificio "${id}"? Solo se puede eliminar si no tiene departamentos asociados.`)) {
        return;
    }

    try {
        const res = await fetch(`/api/buildings/${id}`, {
            method: 'DELETE'
        });

        if (res.ok) {
            showToast(`Edificio ${id} eliminado con éxito.`, "success");
            await fetchBuildings();
            populateBuildingFilterDropdowns();
        } else {
            const err = await res.json();
            showToast(err.detail || "No se pudo eliminar el edificio.", "error");
        }
    } catch (e) {
        showToast("Error de red al intentar eliminar el edificio.", "error");
    }
}

function openBulkUnitsForBuilding(bId) {
    const sel = document.getElementById('bulk-building-id');
    if (sel && bId) {
        sel.value = bId;
    }
    openModal('modal-bulk-units');
}

async function handleBulkUnitsSubmit(e) {
    e.preventDefault();
    const building_id = document.getElementById('bulk-building-id')?.value;
    const floors = parseInt(document.getElementById('bulk-floors')?.value || '5', 10);
    const units_per_floor = parseInt(document.getElementById('bulk-units-per-floor')?.value || '4', 10);
    const start_floor = parseInt(document.getElementById('bulk-start-floor')?.value || '1', 10);
    const prefix = document.getElementById('bulk-prefix')?.value || '';
    const aliquotRaw = document.getElementById('bulk-aliquot-base')?.value;
    const default_aliquot = (aliquotRaw !== '' && aliquotRaw !== undefined && aliquotRaw !== null) ? parseFloat(aliquotRaw) : null;

    if (!building_id) {
        showToast("Selecciona un edificio de destino.", "error");
        return;
    }

    try {
        const res = await fetch(`/api/buildings/${building_id}/bulk-units`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ floors, units_per_floor, start_floor, prefix, default_aliquot })
        });

        if (res.ok) {
            const data = await res.json();
            showToast(data.message || `Generación completada: ${data.created_count} departamentos creados.`, "success");
            closeModal('modal-bulk-units');
            document.getElementById('form-bulk-units')?.reset();
            await fetchBuildings();
            await fetchUnits();
            populateUnitDropdowns();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error en la generación masiva.", "error");
        }
    } catch (err) {
        showToast("Error de red en la generación de unidades.", "error");
    }
}

// ==========================================
// ÁREAS COMUNALES (COMMON AREAS) LOGIC
// ==========================================

async function fetchCommonAreas() {
    try {
        const res = await fetch('/api/common-areas');
        if (res.ok) {
            commonAreasData = await res.json();
            renderCommonAreasGrid();
            populateBuildingFilterDropdowns();
        }
    } catch (e) {
        console.error("Error al obtener áreas comunales:", e);
    }
}

function renderCommonAreasGrid() {
    const grid = document.getElementById('common-areas-grid');
    if (!grid) return;
    grid.innerHTML = "";
    const currency = settingsData.currency || '$';

    if (!commonAreasData || commonAreasData.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1 / -1; padding: 40px 20px; text-align: center; color: var(--text-muted); background: rgba(255,255,255,0.02); border-radius: 12px; border: 1px dashed var(--border-glass);">
            <i data-lucide="calendar-off" style="width:36px;height:36px;color:var(--text-muted);margin-bottom:8px;"></i>
            <div style="font-weight:600;font-size:1.05rem;color:var(--text-main);">No hay áreas comunales registradas</div>
            <div style="font-size:0.85rem;margin-top:4px;">Crea áreas como Salón Comunal, BBQ, Canchas o Piscina para que los residentes puedan reservarlas.</div>
        </div>`;
        lucide.createIcons();
        return;
    }

    const isAdmin = currentUser && (currentUser.role === 'admin' || currentUser.role === 'superadmin' || !currentUser.role);

    commonAreasData.forEach(a => {
        const fee = parseFloat(a.rental_fee || 0);
        const deposit = parseFloat(a.deposit || 0);
        const bName = a.building_id ? getBuildingName(a.building_id) : 'Todo el Condominio';

        const card = document.createElement('div');
        card.className = 'glass-card';
        card.style.padding = '18px';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.justifyContent = 'space-between';
        card.style.gap = '14px';

        card.innerHTML = `
            <div>
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                    <div>
                        <span class="badge" style="background: rgba(99, 102, 241, 0.15); color: #a5b4fc; font-size: 0.72rem; margin-bottom: 6px; display:inline-block;">
                            <i data-lucide="building" style="width:11px;height:11px;display:inline-block;vertical-align:middle;"></i> ${bName}
                        </span>
                        <h4 style="margin: 0; font-size: 1.15rem; font-weight: 700; color: white;">${a.name}</h4>
                    </div>
                    <span class="badge" style="background: ${a.is_active ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'}; color: ${a.is_active ? '#34d399' : '#f87171'};">
                        ${a.is_active ? 'Disponible' : 'Inactivo'}
                    </span>
                </div>
                
                <p style="font-size: 0.85rem; color: var(--text-muted); margin: 0 0 12px 0; line-height: 1.4;">
                    ${a.description || 'Espacio común acondicionado para eventos y recreación de la comunidad.'}
                </p>

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 0.82rem; margin-bottom: 12px; background: rgba(0,0,0,0.2); padding: 10px; border-radius: 8px; border: 1px solid var(--border-glass);">
                    <div>
                        <span style="color: var(--text-muted); display:block; font-size: 0.75rem;">Capacidad / Aforo</span>
                        <strong><i data-lucide="users" style="width:12px;height:12px;display:inline-block;vertical-align:middle;"></i> Máx. ${a.capacity || 0} pers.</strong>
                    </div>
                    <div>
                        <span style="color: var(--text-muted); display:block; font-size: 0.75rem;">Horario Disponible</span>
                        <strong><i data-lucide="clock" style="width:12px;height:12px;display:inline-block;vertical-align:middle;"></i> ${a.opening_time || '08:00'} - ${a.closing_time || '22:00'}</strong>
                    </div>
                    <div>
                        <span style="color: var(--text-muted); display:block; font-size: 0.75rem;">Tarifa de Uso</span>
                        <strong class="${fee > 0 ? 'text-green' : ''}">${fee > 0 ? currency + fee.toFixed(2) : 'Gratuito'}</strong>
                    </div>
                    <div>
                        <span style="color: var(--text-muted); display:block; font-size: 0.75rem;">Garantía / Depósito</span>
                        <strong>${deposit > 0 ? currency + deposit.toFixed(2) : 'Sin garantía'}</strong>
                    </div>
                </div>

                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                    ${!a.allow_debtors ? `<span class="badge" style="background: rgba(239, 68, 68, 0.12); color: #fca5a5; font-size: 0.72rem;"><i data-lucide="shield-alert" style="width:11px;height:11px;display:inline-block;vertical-align:middle;"></i> Bloqueo deudor</span>` : `<span class="badge" style="background: rgba(16, 185, 129, 0.12); color: #6ee7b7; font-size: 0.72rem;">Sin bloqueo de mora</span>`}
                    ${a.requires_approval ? `<span class="badge" style="background: rgba(245, 158, 11, 0.12); color: #fde68a; font-size: 0.72rem;"><i data-lucide="check-square" style="width:11px;height:11px;display:inline-block;vertical-align:middle;"></i> Req. Aprobación</span>` : ''}
                </div>
            </div>

            <div style="display: flex; gap: 8px; align-items: center; justify-content: space-between; border-top: 1px solid var(--border-glass); padding-top: 12px;">
                <button class="btn btn-secondary-sm" onclick="showCommonAreaRules('${a.id}')" title="Ver reglamento de uso" style="display:flex; align-items:center; gap:4px;">
                    <i data-lucide="book-open" style="width:12px;height:12px;"></i> Normas
                </button>
                <div style="display:flex; gap:6px;">
                    ${isAdmin ? `
                        <button class="btn btn-secondary-sm" onclick="openEditCommonAreaModal('${a.id}')" title="Editar área" style="padding: 6px 8px;">
                            <i data-lucide="edit-3" style="width:12px;height:12px;"></i>
                        </button>
                        <button class="btn btn-secondary-sm" onclick="deleteCommonArea('${a.id}')" title="Eliminar área" style="padding: 6px 8px; color: #fca5a5;">
                            <i data-lucide="trash-2" style="width:12px;height:12px;"></i>
                        </button>
                    ` : ''}
                    <button class="btn btn-primary" onclick="openReservationModal('${a.id}')" style="padding: 6px 12px; font-size: 0.85rem; display:flex; align-items:center; gap:5px;">
                        <i data-lucide="calendar-plus" style="width:13px;height:13px;"></i> Reservar
                    </button>
                </div>
            </div>
        `;
        grid.appendChild(card);
    });
    lucide.createIcons();
}

function showCommonAreaRules(areaId) {
    const area = (commonAreasData || []).find(x => x.id === areaId);
    if (!area) return;

    const title = document.getElementById('rules-modal-title');
    if (title) title.innerText = `Normas de Uso: ${area.name}`;
    const desc = document.getElementById('rules-modal-desc');
    if (desc) desc.innerText = area.description || 'Reglamento para el cuidado de instalaciones y convivencia armónica.';
    const content = document.getElementById('rules-modal-content');
    if (content) {
        content.innerText = area.rules || '1. Se debe entregar el espacio limpio y con la basura recogida.\n2. No exceder el aforo máximo permitido.\n3. Respetar los horarios de silencio y no usar equipos de sonido a volumen excesivo.\n4. El residente que reserva se hace responsable de cualquier daño o desperfecto ocasionado.';
    }
    openModal('modal-rules-common-area');
}

function openEditCommonAreaModal(id) {
    const a = (commonAreasData || []).find(x => x.id === id);
    if (!a) return;

    editingCommonAreaId = id;
    const idInput = document.getElementById('area-id');
    if (idInput) {
        idInput.value = a.id;
        idInput.readOnly = true;
    }
    const bSelect = document.getElementById('area-building-id');
    if (bSelect) bSelect.value = a.building_id || '';
    const nameInput = document.getElementById('area-name');
    if (nameInput) nameInput.value = a.name;
    const descInput = document.getElementById('area-description');
    if (descInput) descInput.value = a.description || '';
    const capInput = document.getElementById('area-capacity');
    if (capInput) capInput.value = a.capacity || 30;
    const feeInput = document.getElementById('area-rental-fee');
    if (feeInput) feeInput.value = a.rental_fee || 0;
    const depInput = document.getElementById('area-deposit');
    if (depInput) depInput.value = a.deposit || 0;
    const opInput = document.getElementById('area-opening');
    if (opInput) opInput.value = a.opening_time || '08:00';
    const clInput = document.getElementById('area-closing');
    if (clInput) clInput.value = a.closing_time || '22:00';
    const appCheck = document.getElementById('area-requires-approval');
    if (appCheck) appCheck.checked = !!a.requires_approval;
    const debtCheck = document.getElementById('area-allow-debtors');
    if (debtCheck) debtCheck.checked = !!a.allow_debtors;
    const rulesInput = document.getElementById('area-rules');
    if (rulesInput) rulesInput.value = a.rules || '';

    const title = document.getElementById('modal-common-area-title');
    if (title) title.innerHTML = `<i data-lucide="edit"></i> Editar Área Comunal`;
    lucide.createIcons();

    openModal('modal-add-common-area');
}

function resetCommonAreaModal() {
    editingCommonAreaId = null;
    const form = document.getElementById('form-add-common-area');
    if (form) form.reset();
    const idInput = document.getElementById('area-id');
    if (idInput) idInput.readOnly = false;
    const title = document.getElementById('modal-common-area-title');
    if (title) title.innerHTML = `<i data-lucide="calendar-days"></i> Configurar Área Comunal`;
    lucide.createIcons();
}

async function handleCommonAreaSubmit(e) {
    e.preventDefault();
    const id = (document.getElementById('area-id')?.value || '').trim();
    const building_id = document.getElementById('area-building-id')?.value || null;
    const name = (document.getElementById('area-name')?.value || '').trim();
    const description = document.getElementById('area-description')?.value || '';
    const capacity = parseInt(document.getElementById('area-capacity')?.value || '30', 10);
    const rental_fee = parseFloat(document.getElementById('area-rental-fee')?.value || '0');
    const deposit = parseFloat(document.getElementById('area-deposit')?.value || '0');
    const opening_time = document.getElementById('area-opening')?.value || '08:00';
    const closing_time = document.getElementById('area-closing')?.value || '22:00';
    const requires_approval = document.getElementById('area-requires-approval')?.checked ?? true;
    const allow_debtors = document.getElementById('area-allow-debtors')?.checked ?? false;
    const rules = document.getElementById('area-rules')?.value || '';

    if (!id || !name) {
        showToast("Complete el código y nombre del área comunal.", "error");
        return;
    }

    try {
        let res;
        if (editingCommonAreaId) {
            res = await fetch(`/api/common-areas/${editingCommonAreaId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    building_id, name, description, capacity,
                    rental_fee, deposit, opening_time, closing_time,
                    requires_approval, allow_debtors, rules, is_active: true
                })
            });
        } else {
            res = await fetch('/api/common-areas', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id, building_id, name, description, capacity,
                    rental_fee, deposit, opening_time, closing_time,
                    requires_approval, allow_debtors, rules, is_active: true
                })
            });
        }

        if (res.ok) {
            showToast(editingCommonAreaId ? "Área comunal actualizada exitosamente." : "Área comunal creada exitosamente.", "success");
            closeModal('modal-add-common-area');
            resetCommonAreaModal();
            await fetchCommonAreas();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al procesar el área comunal.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación al procesar el área.", "error");
    }
}

async function deleteCommonArea(id) {
    if (!confirm(`¿Estás seguro de que deseas eliminar el área comunal "${id}"? Solo se puede eliminar si no tiene reservas activas.`)) {
        return;
    }

    try {
        const res = await fetch(`/api/common-areas/${id}`, {
            method: 'DELETE'
        });

        if (res.ok) {
            showToast(`Área comunal ${id} eliminada.`, "success");
            await fetchCommonAreas();
        } else {
            const err = await res.json();
            showToast(err.detail || "No se pudo eliminar el área comunal.", "error");
        }
    } catch (e) {
        showToast("Error de conexión al eliminar el área.", "error");
    }
}

// ==========================================
// RESERVAS DE ÁREAS COMUNALES LOGIC
// ==========================================

async function fetchReservations() {
    try {
        const res = await fetch('/api/common-areas/reservations/list');
        if (res.ok) {
            reservationsData = await res.json();
            renderReservationsTable();
        }
    } catch (e) {
        console.error("Error al obtener reservas:", e);
    }
}

function renderReservationsTable() {
    const table = document.getElementById('table-reservations');
    if (!table) return;
    const tbody = table.querySelector('tbody');
    if (!tbody) return;
    tbody.innerHTML = "";
    const currency = settingsData.currency || '$';

    const areaFilter = document.getElementById('filter-reservation-area')?.value || '';
    const statusFilter = document.getElementById('filter-reservation-status')?.value || '';

    let filtered = reservationsData || [];
    if (areaFilter) {
        filtered = filtered.filter(r => r.common_area_id === areaFilter);
    }
    if (statusFilter) {
        filtered = filtered.filter(r => r.status === statusFilter);
    }

    if (filtered.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(8, 'calendar-check-2', 'No se encontraron reservas.', 'Las solicitudes de reserva de áreas comunales aparecerán en este registro.');
        lucide.createIcons();
        return;
    }

    const isAdmin = currentUser && (currentUser.role === 'admin' || currentUser.role === 'superadmin' || !currentUser.role);
    const isResident = currentUser && (currentUser.role === 'owner' || currentUser.role === 'tenant');
    const userUnit = currentUser?.unit || '';

    filtered.forEach(r => {
        const row = document.createElement('tr');
        
        let statusBadge = '';
        if (r.status === 'Aprobada') {
            statusBadge = '<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399;"><i data-lucide="check-circle" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:3px;"></i> Confirmada</span>';
        } else if (r.status === 'Pendiente') {
            statusBadge = '<span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #fbbf24;"><i data-lucide="clock" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:3px;"></i> Pendiente</span>';
        } else if (r.status === 'Rechazada') {
            statusBadge = '<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #f87171;"><i data-lucide="x-circle" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:3px;"></i> Rechazada</span>';
        } else if (r.status === 'Cancelada') {
            statusBadge = '<span class="badge" style="background: rgba(148, 163, 184, 0.15); color: #94a3b8;"><i data-lucide="slash" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:3px;"></i> Cancelada</span>';
        } else {
            statusBadge = `<span class="badge" style="background: rgba(99, 102, 241, 0.15); color: #a5b4fc;">${r.status}</span>`;
        }

        const fee = parseFloat(r.rental_fee_charged || 0);
        const dep = parseFloat(r.deposit_charged || 0);
        const feeStr = fee > 0 ? `${currency}${fee.toFixed(2)}` : 'Gratis';
        const depStr = dep > 0 ? ` (Garantía: ${currency}${dep.toFixed(2)})` : '';

        // Determine actions
        let actionsHtml = '';
        if (isAdmin) {
            if (r.status === 'Pendiente') {
                actionsHtml += `
                    <button class="btn btn-secondary-sm" onclick="updateReservationStatus('${r.id}', 'Aprobada')" title="Aprobar reserva" style="display:flex; align-items:center; gap:3px; padding:5px 8px; color:#34d399; border-color: rgba(16, 185, 129, 0.4);">
                        <i data-lucide="check" style="width:12px;height:12px;"></i> Aprobar
                    </button>
                    <button class="btn btn-secondary-sm" onclick="updateReservationStatus('${r.id}', 'Rechazada')" title="Rechazar reserva" style="display:flex; align-items:center; gap:3px; padding:5px 8px; color:#f87171; border-color: rgba(239, 68, 68, 0.4);">
                        <i data-lucide="x" style="width:12px;height:12px;"></i> Rechazar
                    </button>
                `;
            } else if (r.status === 'Aprobada') {
                actionsHtml += `
                    <button class="btn btn-secondary-sm" onclick="cancelReservation('${r.id}')" title="Cancelar reserva" style="display:flex; align-items:center; gap:3px; padding:5px 8px; color:#94a3b8;">
                        <i data-lucide="slash" style="width:12px;height:12px;"></i> Cancelar
                    </button>
                `;
            }
        } else if (isResident && String(r.unit_id) === String(userUnit) && (r.status === 'Pendiente' || r.status === 'Aprobada')) {
            actionsHtml += `
                <button class="btn btn-secondary-sm" onclick="cancelReservation('${r.id}')" title="Cancelar mi solicitud" style="display:flex; align-items:center; gap:3px; padding:5px 8px; color:#f87171;">
                    <i data-lucide="trash-2" style="width:12px;height:12px;"></i> Cancelar
                </button>
            `;
        }

        if (!actionsHtml) {
            actionsHtml = '<span style="font-size:0.8rem; color:var(--text-muted);">-</span>';
        }

        row.innerHTML = `
            <td>
                <strong>${r.area_name || r.common_area_id}</strong>
                <div style="font-size:0.75rem; color:var(--text-muted);">Ref: ${r.id}</div>
            </td>
            <td>
                <div><b>Depto ${r.unit_id}</b></div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${r.resident_name || ''}</div>
            </td>
            <td><code>${r.date}</code></td>
            <td><strong>${r.start_time} - ${r.end_time}</strong></td>
            <td>
                <div>${r.event_type || 'Reunión'}</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${r.guest_count || 1} personas</div>
            </td>
            <td>
                <div><strong>${feeStr}</strong></div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${depStr}</div>
            </td>
            <td>${statusBadge}</td>
            <td>
                <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    ${actionsHtml}
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
    lucide.createIcons();
}

function openReservationModal(areaId) {
    const areaSelect = document.getElementById('res-area-id');
    if (areaSelect && areaId) {
        areaSelect.value = areaId;
    }

    // Set default date to tomorrow
    const dateInput = document.getElementById('res-date');
    if (dateInput && !dateInput.value) {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        dateInput.value = tomorrow.toISOString().split('T')[0];
    }

    // If resident logged in, pre-select their unit
    const unitSelect = document.getElementById('res-unit-id');
    if (unitSelect && currentUser && (currentUser.role === 'owner' || currentUser.role === 'tenant') && currentUser.unit) {
        unitSelect.value = currentUser.unit;
    }

    onReservationAreaChange();
    openModal('modal-add-reservation');
}

function onReservationAreaChange() {
    const areaId = document.getElementById('res-area-id')?.value;
    const feeLabel = document.getElementById('res-fee-label');
    const depLabel = document.getElementById('res-deposit-label');
    const currency = settingsData.currency || '$';

    if (!areaId) {
        if (feeLabel) feeLabel.innerText = `${currency}0.00`;
        if (depLabel) depLabel.innerText = `${currency}0.00`;
        checkReservationUnitDebt();
        return;
    }

    const area = (commonAreasData || []).find(x => x.id === areaId);
    if (area) {
        const fee = parseFloat(area.rental_fee || 0);
        const dep = parseFloat(area.deposit || 0);
        if (feeLabel) feeLabel.innerText = fee > 0 ? `${currency}${fee.toFixed(2)}` : 'Gratuito';
        if (depLabel) depLabel.innerText = dep > 0 ? `${currency}${dep.toFixed(2)}` : 'Sin garantía';
    }

    checkReservationUnitDebt();
}

function checkReservationUnitDebt() {
    const areaId = document.getElementById('res-area-id')?.value;
    const unitId = document.getElementById('res-unit-id')?.value;
    const warning = document.getElementById('res-debtor-warning');
    const warningText = document.getElementById('res-debtor-text');
    const submitBtn = document.getElementById('btn-submit-reservation');

    if (!areaId || !unitId) {
        if (warning) warning.style.display = 'none';
        if (submitBtn) submitBtn.disabled = false;
        return;
    }

    const area = (commonAreasData || []).find(x => x.id === areaId);
    if (area && area.allow_debtors) {
        // Area permits debtors
        if (warning) warning.style.display = 'none';
        if (submitBtn) submitBtn.disabled = false;
        return;
    }

    // Check if unit owes debt
    const debtor = (debtorsData || []).find(d => String(d.unit) === String(unitId));
    const debt = debtor ? parseFloat(debtor.total_debt || 0) : 0;

    if (debt > 0) {
        if (warning) warning.style.display = 'block';
        if (warningText) {
            warningText.innerText = `El departamento ${unitId} registra una deuda pendiente de $${debt.toFixed(2)}. Las normas de este espacio restringen el uso a residentes con valores pendientes.`;
        }
        if (submitBtn) submitBtn.disabled = true;
    } else {
        if (warning) warning.style.display = 'none';
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function handleReservationSubmit(e) {
    e.preventDefault();
    const common_area_id = document.getElementById('res-area-id')?.value;
    const unit_id = document.getElementById('res-unit-id')?.value;
    const date = document.getElementById('res-date')?.value;
    const start_time = document.getElementById('res-start-time')?.value;
    const end_time = document.getElementById('res-end-time')?.value;
    const guest_count = parseInt(document.getElementById('res-guest-count')?.value || '1', 10);
    const event_type = document.getElementById('res-event-type')?.value || 'Reunión';
    const notes = document.getElementById('res-notes')?.value || '';

    if (!common_area_id || !unit_id || !date || !start_time || !end_time) {
        showToast("Por favor complete todos los campos obligatorios.", "error");
        return;
    }

    try {
        const res = await fetch('/api/common-areas/reservations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                common_area_id, unit_id, date, start_time, end_time,
                guest_count, event_type, notes
            })
        });

        if (res.ok) {
            const data = await res.json();
            showToast("Solicitud de reserva registrada con éxito.", "success");
            closeModal('modal-add-reservation');
            document.getElementById('form-add-reservation')?.reset();
            await fetchReservations();
            await fetchAdditionalCharges();
            await fetchDebtors();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al solicitar la reserva.", "error");
        }
    } catch (err) {
        showToast("Error de conexión al solicitar reserva.", "error");
    }
}

async function updateReservationStatus(resId, status) {
    try {
        const res = await fetch(`/api/common-areas/reservations/${resId}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
        });

        if (res.ok) {
            showToast(`Reserva actualizada a "${status}".`, "success");
            await fetchReservations();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al cambiar estado de reserva.", "error");
        }
    } catch (e) {
        showToast("Error de red al actualizar reserva.", "error");
    }
}

async function cancelReservation(resId) {
    if (!confirm("¿Deseas cancelar esta reserva? Si se generó un cargo por tarifa no pagado, será exonerado automáticamente.")) {
        return;
    }

    try {
        const res = await fetch(`/api/common-areas/reservations/${resId}`, {
            method: 'DELETE'
        });

        if (res.ok) {
            showToast("Reserva cancelada exitosamente.", "success");
            await fetchReservations();
            await fetchAdditionalCharges();
            await fetchDebtors();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al cancelar reserva.", "error");
        }
    } catch (e) {
        showToast("Error de conexión al cancelar reserva.", "error");
    }
}

// ==========================================
// PHASE 3: PROGRESSIVE WEB APP (PWA) SUPPORT
// ==========================================

let deferredInstallPrompt = null;

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/static/sw.js')
            .then(reg => {
                console.log('[PWA] Service Worker registrado con éxito:', reg.scope);
                reg.update();
            })
            .catch(err => console.warn('[PWA] Error al registrar Service Worker:', err));
    });
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btnInstall = document.getElementById('btn-pwa-install');
    if (btnInstall) {
        btnInstall.style.display = 'inline-flex';
        lucide.createIcons();
    }
});

async function triggerPwaInstall() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    console.log('[PWA] Respuesta del usuario a la instalación:', outcome);
    deferredInstallPrompt = null;
    const btnInstall = document.getElementById('btn-pwa-install');
    if (btnInstall) {
        btnInstall.style.display = 'none';
    }
}

// ==========================================
// PHASE 3: AUTOMATED PAYMENT REMINDERS
// ==========================================

let currentReminderType = 'preventive';
let remindersPreviewList = [];

async function openPreviewRemindersModal(type) {
    currentReminderType = type;
    const modalTitle = document.getElementById('reminders-modal-title');
    const modalDesc = document.getElementById('reminders-modal-desc');
    const badgeCount = document.getElementById('reminders-count-badge');
    const tbody = document.getElementById('reminders-preview-body');

    if (modalTitle) {
        modalTitle.innerText = type === 'preventive' 
            ? 'Avisos Preventivos de Pago (Alícuotas del Mes)' 
            : 'Avisos Urgentes de Mora y Recargo (Copropietarios con Deuda)';
    }
    if (modalDesc) {
        modalDesc.innerText = type === 'preventive'
            ? 'Se notificará a todos los departamentos con alícuotas del mes en estado pendiente antes del día de corte sin recargo.'
            : 'Se notificará a los departamentos morosos con recargo por mora aplicado y solicitud de regularización inmediata.';
    }

    if (tbody) tbody.innerHTML = getTableSkeletonHtml(6, 4);
    openModal('modal-reminders-preview');

    try {
        const res = await fetch(`/api/notifications/reminders/preview?reminder_type=${type}`);
        if (res.ok) {
            const data = await res.json();
            remindersPreviewList = data.previews || [];
            if (badgeCount) badgeCount.innerText = `${remindersPreviewList.length} destinatarios`;
            renderRemindersPreviewTable();
        } else {
            showToast("Error al cargar previsualización de recordatorios.", "error");
        }
    } catch (err) {
        showToast("Error de comunicación.", "error");
    }
}

function renderRemindersPreviewTable() {
    const tbody = document.getElementById('reminders-preview-body');
    const currency = settingsData.currency || '$';
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!remindersPreviewList || remindersPreviewList.length === 0) {
        tbody.innerHTML = getTableEmptyStateHtml(6, 'bell-off', 'Sin destinatarios pendientes', 'Todos los condóminos están al día con sus cuotas.');
        if (window.lucide) lucide.createIcons();
        return;
    }

    remindersPreviewList.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>Depto ${escapeHtml(item.unit)}</strong></td>
            <td>${escapeHtml(item.recipient)}</td>
            <td>${escapeHtml(item.email || '-')}</td>
            <td>${escapeHtml(item.phone || '-')}</td>
            <td class="amount-cell text-success">${formatMoney(item.amount, currency)}</td>
            <td style="max-width:250px; font-size:0.78rem; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(item.message_text)}">
                ${escapeHtml(item.subject)}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function executeSendReminders() {
    const btn = document.getElementById('btn-send-reminders-confirmed');
    if (btn) {
        btn.disabled = true;
        btn.innerText = "Enviando notificaciones...";
    }

    try {
        const res = await fetch('/api/notifications/reminders/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                reminder_type: currentReminderType,
                channels: ["Email", "WhatsApp"]
            })
        });

        if (res.ok) {
            const data = await res.json();
            showToast(`Recordatorios enviados exitosamente a ${data.sent_count} destinatarios.`, "success");
            closeModal('modal-reminders-preview');
            await loadNotificationLogs();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al enviar recordatorios.", "error");
        }
    } catch (err) {
        showToast("Error de conexión al enviar recordatorios.", "error");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="send"></i> Confirmar y Enviar Notificaciones';
            lucide.createIcons();
        }
    }
}

// ==============================================================================
// PHASE 4: AUDIT TRAIL, GOVERNANCE & BACKUPS
// ==============================================================================

let currentAuditLogsCache = [];

async function loadAuditStats() {
    try {
        const res = await fetch('/api/audit-logs/stats');
        if (res.ok) {
            const data = await res.json();
            const totalEl = document.getElementById('audit-metric-total');
            if (totalEl) totalEl.innerText = data.total_events || 0;

            const actions = data.actions_breakdown || {};
            const creates = (actions['CREATE'] || 0) + (actions['EMIT'] || 0);
            const updates = (actions['UPDATE'] || 0) + (actions['APPROVE'] || 0) + (actions['RECONCILE'] || 0);
            const deletes = (actions['DELETE'] || 0) + (actions['REJECT'] || 0) + (actions['CANCEL'] || 0);

            const cEl = document.getElementById('audit-metric-creates');
            if (cEl) cEl.innerText = creates;
            const uEl = document.getElementById('audit-metric-updates');
            if (uEl) uEl.innerText = updates;
            const dEl = document.getElementById('audit-metric-deletes');
            if (dEl) dEl.innerText = deletes;
        }
    } catch (e) {
        console.error("Error loading audit stats:", e);
    }
}

async function loadAuditLogs() {
    const tbody = document.querySelector('#table-audit-logs tbody');
    if (!tbody) return;

    const search = document.getElementById('audit-filter-search')?.value?.trim() || "";
    const action = document.getElementById('audit-filter-action')?.value?.trim() || "";
    const resource = document.getElementById('audit-filter-resource')?.value?.trim() || "";

    let url = `/api/audit-logs?limit=100`;
    if (search) url += `&search=${encodeURIComponent(search)}`;
    if (action) url += `&action=${encodeURIComponent(action)}`;
    if (resource) url += `&resource_type=${encodeURIComponent(resource)}`;

    tbody.innerHTML = getTableSkeletonHtml(7, 5);

    try {
        const res = await fetch(url);
        if (res.ok) {
            const data = await res.json();
            currentAuditLogsCache = data.logs || [];
            if (currentAuditLogsCache.length === 0) {
                tbody.innerHTML = getTableEmptyStateHtml(7, 'shield-check', 'Sin registros de auditoría', 'No se encontraron eventos coincidentes con los filtros seleccionados.');
                if (window.lucide) lucide.createIcons();
                return;
            }

            tbody.innerHTML = currentAuditLogsCache.map((l, idx) => {
                const act = String(l.action || "").toUpperCase();
                let badgeClass = "badge-blue";
                if (["CREATE", "EMIT", "APPROVE"].includes(act)) badgeClass = "badge-green";
                else if (["DELETE", "REJECT", "CANCEL"].includes(act)) badgeClass = "badge-red";
                else if (["BACKUP", "RECONCILE"].includes(act)) badgeClass = "badge-purple";

                const resType = l.resource_type || "general";
                const resId = l.resource_id ? `<code style="font-size:0.78rem;">${l.resource_id}</code>` : "";

                return `
                    <tr>
                        <td style="font-size: 0.82rem; white-space: nowrap;">${l.timestamp}</td>
                        <td><span class="badge ${badgeClass}">${act}</span></td>
                        <td><strong>${resType}</strong> ${resId}</td>
                        <td><span style="font-weight: 500;">${l.user_id}</span> <small style="color: var(--text-muted);">(${l.user_role})</small></td>
                        <td style="font-family: monospace; font-size: 0.8rem;">${l.ip_address || "127.0.0.1"}</td>
                        <td style="max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${l.details || ""}">${l.details || "-"}</td>
                        <td>
                            <button class="btn btn-secondary-sm" style="padding: 3px 8px; font-size: 0.78rem;" onclick="openAuditDetailModal(${idx})">
                                <i data-lucide="eye" style="width:13px;height:13px;"></i> Ver Diff
                            </button>
                        </td>
                    </tr>
                `;
            }).join('');
            if (window.lucide) lucide.createIcons();
        } else {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--danger); padding: 20px;">Error al cargar bitácora. Permisos insuficientes.</td></tr>`;
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--danger); padding: 20px;">Error de conexión con el servidor.</td></tr>`;
    }
}

function clearAuditFilters() {
    const s = document.getElementById('audit-filter-search');
    const a = document.getElementById('audit-filter-action');
    const r = document.getElementById('audit-filter-resource');
    if (s) s.value = "";
    if (a) a.value = "";
    if (r) r.value = "";
    loadAuditLogs();
}

function openAuditDetailModal(cacheIndex) {
    const log = currentAuditLogsCache[cacheIndex];
    if (!log) return;

    const modalTitle = document.getElementById('audit-modal-title');
    if (modalTitle) modalTitle.innerText = `Evento #${log.id || cacheIndex + 1}: ${log.action} en ${log.resource_type}`;

    const badge = document.getElementById('audit-modal-action-badge');
    if (badge) {
        badge.innerText = log.action;
        badge.className = `badge ${["DELETE", "REJECT", "CANCEL"].includes(log.action) ? 'badge-red' : (["CREATE", "APPROVE"].includes(log.action) ? 'badge-green' : 'badge-blue')}`;
    }

    const tEl = document.getElementById('audit-detail-timestamp');
    if (tEl) tEl.innerText = log.timestamp || "-";

    const rEl = document.getElementById('audit-detail-resource');
    if (rEl) rEl.innerHTML = `${log.resource_type} ${log.resource_id ? `(<code>${log.resource_id}</code>)` : ""}`;

    const uEl = document.getElementById('audit-detail-user');
    if (uEl) uEl.innerText = `${log.user_id} [${log.user_role}]`;

    const ipEl = document.getElementById('audit-detail-ip');
    if (ipEl) ipEl.innerText = log.ip_address || "127.0.0.1";

    const dEl = document.getElementById('audit-detail-desc');
    if (dEl) dEl.innerText = log.details || "Sin detalles específicos.";

    const formatDiff = (raw) => {
        if (!raw) return "(Sin datos registrados)";
        try {
            const parsed = JSON.parse(raw);
            return JSON.stringify(parsed, null, 2);
        } catch {
            return raw;
        }
    };

    const bPre = document.getElementById('audit-detail-before');
    if (bPre) bPre.innerText = formatDiff(log.before_state);

    const aPre = document.getElementById('audit-detail-after');
    if (aPre) aPre.innerText = formatDiff(log.after_state);

    openModal('modal-audit-diff');
    if (window.lucide) lucide.createIcons();
}

// Backups Management UI
async function loadBackupsList() {
    const tbody = document.querySelector('#table-backups-list tbody');
    if (!tbody) return;

    tbody.innerHTML = getTableSkeletonHtml(5, 3);

    try {
        const res = await fetch('/api/settings/backups');
        if (res.ok) {
            const data = await res.json();
            const backups = data.backups || [];
            if (backups.length === 0) {
                tbody.innerHTML = getTableEmptyStateHtml(5, 'database', 'Sin respaldos generados aún', 'Haz clic en "Generar Respaldo Ahora" para crear tu primera copia de seguridad.');
                if (window.lucide) lucide.createIcons();
                return;
            }

            tbody.innerHTML = backups.map(b => `
                <tr>
                    <td><code>${b.filename}</code></td>
                    <td><span class="badge ${b.type === 'SQLite DB' ? 'badge-blue' : (b.type === 'JSON Snapshot' ? 'badge-green' : 'badge-purple')}">${b.type}</span></td>
                    <td>${b.size_kb} KB</td>
                    <td style="font-size: 0.82rem;">${b.created_at}</td>
                    <td>
                        <a href="/api/settings/backups/download/${encodeURIComponent(b.filename)}" class="btn btn-secondary-sm" download style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; font-size: 0.8rem;">
                            <i data-lucide="download" style="width:13px;height:13px;"></i> Descargar
                        </a>
                    </td>
                </tr>
            `).join('');
            if (window.lucide) lucide.createIcons();
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--danger); padding: 15px;">Error al cargar respaldos.</td></tr>`;
    }
}

async function triggerImmediateBackup() {
    showToast("Generando copia de seguridad de la base de datos y snapshot JSON...", "info");
    try {
        const res = await fetch('/api/settings/backups/create', { method: 'POST' });
        if (res.ok) {
            const data = await res.json();
            showToast(`Respaldo generado con éxito: ${data.db_backup || data.json_snapshot}`, "success");
            await loadBackupsList();
            await loadAuditStats();
        } else {
            const err = await res.json();
            showToast(err.detail || "Error al generar respaldo.", "error");
        }
    } catch (e) {
        showToast("Error de conexión al generar respaldo.", "error");
    }
}

function openDebtorDetailModal(recordIdx, focusSection = 'all') {
    const records = window.lastDebtorsReportRecords || [];
    const r = records[recordIdx];
    if (!r) {
        showToast("No se encontró el detalle del deudor.", "warning");
        return;
    }

    const currency = (typeof settingsData !== 'undefined' && settingsData && settingsData.currency) ? settingsData.currency : '$';
    const titleEl = document.getElementById('modal-debtor-detail-title');
    const summaryEl = document.getElementById('modal-debtor-detail-summary');
    const bodyEl = document.getElementById('modal-debtor-detail-body');

    if (titleEl) {
        titleEl.textContent = `Detalle de Deuda — Unidad ${r.unit}`;
    }

    const alic = parseFloat(r.aliquots_debt || 0);
    const multas = parseFloat(r.late_fees || 0);
    const extras = parseFloat(r.charges_debt || 0);
    const total = parseFloat(r.total_debt || (alic + multas + extras));

    if (summaryEl) {
        summaryEl.innerHTML = `
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.75rem;">
                <div><strong>Propietario:</strong><br>${escapeHtml(r.owner || '-')}</div>
                <div><strong>Alícuotas:</strong><br>${currency}${alic.toFixed(2)}</div>
                <div><strong>Multas:</strong><br>${currency}${multas.toFixed(2)}</div>
                <div><strong>Cargos Extras:</strong><br>${currency}${extras.toFixed(2)}</div>
                <div><strong>Total Deuda:</strong><br><span style="color:var(--danger); font-weight:700;">${currency}${total.toFixed(2)}</span></div>
            </div>
        `;
    }

    const periods = Array.isArray(r.unpaid_periods) ? r.unpaid_periods : [];
    const charges = Array.isArray(r.unpaid_charges) ? r.unpaid_charges : [];

    const renderList = (items, emptyText) => {
        if (!items.length) {
            return `<p class="text-muted" style="margin:0.25rem 0 0;">${emptyText}</p>`;
        }
        return `<ul style="margin:0.5rem 0 0; padding-left:1.25rem; display:flex; flex-direction:column; gap:0.35rem;">
            ${items.map(item => `<li>${escapeHtml(String(item))}</li>`).join('')}
        </ul>`;
    };

    const periodsSection = `
        <div style="margin-bottom:1rem; padding:0.75rem; border:1px solid var(--border); border-radius:var(--radius-md); ${focusSection === 'periods' ? 'background:rgba(59,130,246,0.05); border-color:var(--primary);' : ''}">
            <h4 style="margin:0; font-size:0.9rem;">Meses / Períodos Pendientes (${periods.length})</h4>
            ${renderList(periods, 'Sin alícuotas pendientes.')}
        </div>
    `;

    const chargesSection = `
        <div style="padding:0.75rem; border:1px solid var(--border); border-radius:var(--radius-md); ${focusSection === 'charges' ? 'background:rgba(59,130,246,0.05); border-color:var(--primary);' : ''}">
            <h4 style="margin:0; font-size:0.9rem;">Cargos Extras y Multas (${charges.length})</h4>
            ${renderList(charges, 'Sin cargos adicionales ni multas pendientes.')}
        </div>
    `;

    if (bodyEl) {
        bodyEl.innerHTML = focusSection === 'charges'
            ? chargesSection + periodsSection
            : periodsSection + chargesSection;
    }

    openModal('modal-debtor-detail');
}

function openReceiptDeliveryModal(aliquotId) {
    const a = (typeof aliquotsData !== 'undefined' && Array.isArray(aliquotsData))
        ? aliquotsData.find(item => String(item.id) === String(aliquotId))
        : null;

    if (!a) {
        showToast("No se encontró el registro de la alícuota.", "warning");
        return;
    }

    const titleEl = document.getElementById('modal-delivery-status-title');
    const summaryEl = document.getElementById('modal-delivery-status-summary');
    const tbody = document.querySelector('#table-delivery-status-logs tbody');
    const resendBtn = document.getElementById('btn-delivery-modal-resend');

    if (titleEl) {
        titleEl.textContent = `Estado de Envío — Unidad ${a.unit} (${a.month} ${a.year})`;
    }

    const logs = Array.isArray(a.receipt_delivery_logs) ? a.receipt_delivery_logs : [];
    const sentCount = logs.filter(l => String(l.status || '').toLowerCase() === 'enviado').length;

    if (summaryEl) {
        const statusBadge = a.receipt_sent
            ? `<span class="badge badge-paid">Enviado (${sentCount})</span>`
            : `<span class="badge" style="background: rgba(148,163,184,0.18); color: var(--text-muted);">No enviado</span>`;
        summaryEl.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                <div><strong>Propietario:</strong> ${escapeHtml(a.owner || '-')} | <strong>Estado Alícuota:</strong> ${escapeHtml(a.status || '-')}</div>
                <div><strong>Envío de Recibo:</strong> ${statusBadge}</div>
            </div>
        `;
    }

    if (tbody) {
        if (!logs.length) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding:1rem;">No hay registros de envío de recibo para esta alícuota.</td></tr>`;
        } else {
            tbody.innerHTML = logs.map(log => {
                const isOk = String(log.status || '').toLowerCase() === 'enviado';
                const badgeClass = isOk ? 'badge-paid' : 'badge-pending';
                return `
                    <tr>
                        <td>${escapeHtml(log.timestamp || '-')}</td>
                        <td>${escapeHtml(log.channel || '-')}</td>
                        <td>${escapeHtml(log.destination || log.recipient || '-')}</td>
                        <td><span class="badge ${badgeClass}">${escapeHtml(log.status || '-')}</span></td>
                        <td style="font-size:0.78rem;">${escapeHtml(log.details || '-')}</td>
                    </tr>
                `;
            }).join('');
        }
    }

    if (resendBtn) {
        resendBtn.style.display = a.status === 'Pagado' ? 'inline-flex' : 'none';
        resendBtn.onclick = async () => {
            closeModal('modal-receipt-delivery-status');
            await resendReceipt(a.id, 'aliquot');
        };
    }

    openModal('modal-receipt-delivery-status');
}

window.openDebtorDetailModal = openDebtorDetailModal;
window.openReceiptDeliveryModal = openReceiptDeliveryModal;




