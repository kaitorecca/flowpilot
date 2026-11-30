// Acme ERP — a deliberately "busy" fictional enterprise app used to demo FlowPilot.
// UI built with Blueprint.js CSS classes (no React needed). All data is fictional.
// No real customer systems or processes are reproduced.

const MENU = [
  { label: 'Dashboard', route: 'dashboard', icon: 'dashboard' },
  { label: 'Sales', icon: 'shop', children: [
    { label: 'Quotes', route: 'sales/quotes' },
    { label: 'Sales orders', route: 'sales/orders' },
    { label: 'Customers', route: 'sales/customers' },
    { label: 'Price lists', route: 'sales/pricelists' },
  ]},
  { label: 'Fleet & Travel', icon: 'drive-time', children: [
    { label: 'Vehicles', route: 'fleet/vehicles' },
    { label: 'Bookings', children: [
      { label: 'New car booking', route: 'fleet/bookings/new' },
      { label: 'Booking history', route: 'fleet/bookings/history' },
    ]},
    { label: 'Drivers', route: 'fleet/drivers' },
    { label: 'Fuel cards', route: 'fleet/fuel' },
  ]},
  { label: 'Finance', icon: 'bank-account', children: [
    { label: 'General Ledger', children: [
      { label: 'New journal entry', route: 'finance/gl/journal/new' },
      { label: 'Journal entries', route: 'finance/gl/journal' },
      { label: 'Chart of accounts', route: 'finance/gl/coa' },
      { label: 'Period closing', route: 'finance/gl/closing' },
    ]},
    { label: 'Accounts Receivable', children: [
      { label: 'Invoices', route: 'finance/ar/invoices' },
      { label: 'Receipts', route: 'finance/ar/receipts' },
    ]},
    { label: 'Accounts Payable', children: [
      { label: 'New vendor bill', route: 'finance/ap/bills/new' },
      { label: 'Vendor bills', route: 'finance/ap/bills' },
      { label: 'Payment runs', route: 'finance/ap/payments' },
    ]},
    { label: 'Reports', children: [
      { label: 'Trial balance', route: 'finance/reports/tb' },
      { label: 'Cash flow', route: 'finance/reports/cashflow' },
    ]},
  ]},
  { label: 'Human Resources', icon: 'people', children: [
    { label: 'Employees', route: 'hr/employees' },
    { label: 'Leave', children: [
      { label: 'New leave request', route: 'hr/leave/new' },
      { label: 'Leave balance', route: 'hr/leave/balance' },
    ]},
    { label: 'Payroll', route: 'hr/payroll' },
  ]},
  { label: 'Inventory', icon: 'box', children: [
    { label: 'Items', route: 'inventory/items' },
    { label: 'New stock transfer', route: 'inventory/transfers/new' },
    { label: 'Stock transfers', route: 'inventory/transfers' },
    { label: 'Warehouses', route: 'inventory/warehouses' },
  ]},
  { label: 'Settings', icon: 'cog', children: [
    { label: 'My profile', route: 'settings/profile' },
    { label: 'Change password', route: 'settings/password' },
    { label: 'Users & roles', route: 'settings/users' },
    { label: 'FlowPilot admin', route: 'settings/flowpilot' },
  ]},
];

export const CHART_OF_ACCOUNTS = [
  ['1000', 'Cash on hand'],
  ['1010', 'Cash at bank – operating'],
  ['1200', 'Accounts receivable'],
  ['2000', 'Accounts payable'],
  ['2200', 'Sales tax payable'],
  ['4000', 'Service revenue'],
  ['6100', 'Cost of services – contractors'],
  ['6200', 'Selling expenses – outsourced services'],
  ['6300', 'G&A expenses – outsourced services'],
];

const COST_CENTERS = ['SALES', 'ENG', 'HR', 'FIN', 'OPS'];
const WAREHOUSES = [['SEA-01', 'Seattle, WA – Main'], ['CHI-01', 'Chicago, IL – Midwest'], ['DAL-01', 'Dallas, TX – South']];

// ---------- Blueprint form helpers ----------
const icon = (name, extra = '') => `<span class="bp6-icon bp6-icon-standard bp6-icon-${name} ${extra}" aria-hidden="true"></span>`;
const opt = (pairs, placeholder = 'Select…') =>
  `<option value="">${placeholder}</option>` + pairs.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
const group = (id, label, control, { full, hint } = {}) => `
  <div class="bp6-form-group${full ? ' full' : ''}">
    <label class="bp6-label" for="${id}">${label}${hint ? ` <span class="bp6-text-muted">${hint}</span>` : ''}</label>
    <div class="bp6-form-content">${control}</div>
  </div>`;
const input = (id, name, label, { type = 'text', attrs = '', ...o } = {}) =>
  group(id, label, `<input class="bp6-input bp6-fill" id="${id}" name="${name}" type="${type}" ${attrs} />`, o);
const select = (id, name, label, pairs, o = {}) =>
  group(id, label, `<div class="bp6-html-select bp6-fill"><select id="${id}" name="${name}">${opt(pairs)}</select>${icon('double-caret-vertical')}</div>`, o);
const area = (id, name, label, o = {}) =>
  group(id, label, `<textarea class="bp6-input bp6-fill" id="${id}" name="${name}" rows="3"></textarea>`, { full: true, ...o });
const money = 'min="0" step="0.01" placeholder="0.00"';

const FORMS = {
  'fleet/bookings/new': {
    title: 'New car booking', icon: 'drive-time',
    html: [
      input('bk-passenger', 'passenger', 'Passenger (lead)'),
      input('bk-pax', 'pax', 'Number of passengers', { type: 'number', attrs: 'min="1"' }),
      input('bk-from', 'from', 'Pickup location'),
      input('bk-to', 'to', 'Destination'),
      input('bk-date', 'date', 'Date', { type: 'date' }),
      input('bk-time', 'time', 'Pickup time', { type: 'time' }),
      select('bk-vehicle', 'vehicle', 'Vehicle class', [['SEDAN4', 'Sedan (4 seats)'], ['SUV7', 'SUV (7 seats)'], ['VAN16', 'Van (16 seats)']]),
      select('bk-cc', 'costCenter', 'Cost center', COST_CENTERS.map((c) => [c, c])),
      input('bk-flight', 'flight', 'Flight number', { hint: '(airport trips)' }),
      area('bk-purpose', 'purpose', 'Purpose'),
    ].join(''),
    validate: (d) => {
      const e = [];
      if (!d.passenger) e.push('Passenger is required');
      if (!(+d.pax > 0)) e.push('Passengers must be ≥ 1');
      if (!d.to) e.push('Destination is required');
      if (!d.date || !d.time) e.push('Date and time are required');
      if (!d.vehicle) e.push('Vehicle class is required');
      if (!d.costCenter) e.push('Cost center is required');
      return e;
    },
    done: 'Booking submitted — awaiting fleet dispatcher confirmation.',
  },
  'finance/gl/journal/new': {
    title: 'New journal entry', icon: 'manual',
    html: [
      input('je-date', 'date', 'Posting date', { type: 'date' }),
      select('je-type', 'type', 'Entry type', [['FEE_INCOME', 'Service fee income'], ['EXPENSE', 'Operating expense'], ['TRANSFER', 'Internal transfer']]),
      input('je-party', 'party', 'Customer / vendor'),
      input('je-amount', 'amount', 'Amount (USD)', { type: 'number', attrs: money }),
      select('je-debit', 'debit', 'Debit account', CHART_OF_ACCOUNTS.map(([c, n]) => [c, `${c} · ${n}`])),
      select('je-credit', 'credit', 'Credit account', CHART_OF_ACCOUNTS.map(([c, n]) => [c, `${c} · ${n}`])),
      input('je-ref', 'ref', 'Reference / document no.'),
      area('je-desc', 'description', 'Description'),
    ].join(''),
    validate: (d) => {
      const e = [];
      if (!d.date) e.push('Posting date is required');
      if (!(+d.amount > 0)) e.push('Amount must be > 0');
      if (!d.debit || !d.credit) e.push('Debit and credit accounts are required');
      if (d.debit && d.debit === d.credit) e.push('Debit and credit accounts must differ');
      return e;
    },
    done: 'Journal entry saved as DRAFT — sent to checker for approval (maker-checker).',
  },
  'hr/leave/new': {
    title: 'New leave request', icon: 'calendar',
    html: [
      select('lv-type', 'type', 'Leave type', [['ANNUAL', 'Paid time off (PTO)'], ['SICK', 'Sick leave'], ['UNPAID', 'Unpaid leave']]),
      input('lv-approver', 'approver', 'Approver'),
      input('lv-from', 'from', 'From', { type: 'date' }),
      input('lv-to', 'to', 'To', { type: 'date' }),
      area('lv-reason', 'reason', 'Reason'),
    ].join(''),
    validate: (d) => (!d.type || !d.from || !d.to ? ['Type and dates are required'] : []),
    done: 'Leave request submitted to approver.',
  },
  'finance/ap/bills/new': {
    title: 'New vendor bill', icon: 'document',
    html: [
      input('vb-vendor', 'vendor', 'Vendor'),
      input('vb-invoice', 'invoiceNo', 'Vendor invoice no.'),
      input('vb-date', 'invoiceDate', 'Invoice date', { type: 'date' }),
      input('vb-due', 'dueDate', 'Due date', { type: 'date' }),
      input('vb-net', 'net', 'Subtotal before tax (USD)', { type: 'number', attrs: money }),
      select('vb-tax', 'tax', 'Sales tax rate', [['0', '0% (exempt)'], ['6.25', '6.25%'], ['8.25', '8.25%'], ['10.25', '10.25%']]),
      select('vb-cc', 'costCenter', 'Cost center', COST_CENTERS.map((c) => [c, c])),
      select('vb-account', 'account', 'Expense account', CHART_OF_ACCOUNTS.filter(([c]) => /^6/.test(c)).map(([c, n]) => [c, `${c} · ${n}`])),
      area('vb-desc', 'description', 'Description'),
    ].join(''),
    validate: (d) => {
      const e = [];
      if (!d.vendor || !d.invoiceNo) e.push('Vendor and invoice number are required');
      if (!d.invoiceDate) e.push('Invoice date is required');
      if (!(+d.net > 0)) e.push('Amount must be > 0');
      if (!d.tax || !d.account || !d.costCenter) e.push('Sales tax, cost center and expense account are required');
      return e;
    },
    done: 'Vendor bill saved as DRAFT — routed for approval.',
  },
  'inventory/transfers/new': {
    title: 'New stock transfer', icon: 'swap-horizontal',
    html: [
      select('st-from', 'from', 'From warehouse', WAREHOUSES),
      select('st-to', 'to', 'To warehouse', WAREHOUSES),
      input('st-item', 'item', 'Item code', { attrs: 'placeholder="e.g. LAP-14-I7"' }),
      input('st-qty', 'qty', 'Quantity', { type: 'number', attrs: 'min="1"' }),
      input('st-date', 'date', 'Transfer date', { type: 'date' }),
      area('st-reason', 'reason', 'Reason'),
    ].join(''),
    validate: (d) => {
      const e = [];
      if (!d.from || !d.to) e.push('Both warehouses are required');
      if (d.from && d.from === d.to) e.push('Warehouses must differ');
      if (!d.item || !(+d.qty > 0)) e.push('Item and quantity are required');
      return e;
    },
    done: 'Stock transfer created — waiting for warehouse confirmation.',
  },
  'settings/password': {
    title: 'Change password', icon: 'lock',
    html: `
      ${group('pw-old', 'Current password', '<input class="bp6-input bp6-fill" id="pw-old" type="password" autocomplete="current-password" data-fp-sensitive />', { full: true })}
      ${group('pw-new', 'New password', '<input class="bp6-input bp6-fill" id="pw-new" type="password" autocomplete="new-password" data-fp-sensitive />')}
      ${group('pw-new2', 'Confirm new password', '<input class="bp6-input bp6-fill" id="pw-new2" type="password" autocomplete="new-password" data-fp-sensitive />')}`,
    validate: () => [],
    done: 'Password updated.',
  },
};

// ---------- fake tables for the many non-form screens ----------
const tag = (text, intent) => `<span class="bp6-tag bp6-minimal bp6-intent-${intent}">${text}</span>`;
const FAKE_TABLES = {
  'fleet/bookings/history': [['Booking', 'Date', 'Route', 'Vehicle', 'Status'],
    ['BK-1042', '2026-11-20', 'Acme HQ → SEA airport', 'SUV7', tag('Completed', 'success')],
    ['BK-1043', '2026-11-25', 'Acme HQ → Client site, Bellevue', 'SEDAN4', tag('Completed', 'success')],
    ['BK-1044', '2026-12-02', 'Acme HQ → Portland office', 'VAN16', tag('Scheduled', 'primary')]],
  'finance/gl/journal': [['Entry', 'Date', 'Description', 'Dr / Cr', 'Amount (USD)', 'Status'],
    ['JE-88120', '2026-11-27', 'Service fee income – Pinecrest Labs', '1010 / 4000', '2,500.00', tag('Approved', 'success')],
    ['JE-88121', '2026-11-28', 'Outsourced dev services', '6300 / 2000', '3,200.00', tag('Draft', 'warning')]],
  'finance/ap/bills': [['Bill', 'Vendor', 'Invoice date', 'Due', 'Amount (USD)', 'Status'],
    ['AP-5310', 'Summit Staffing LLC', '2026-11-03', '2026-12-03', '4,750.00', tag('Approved', 'success')],
    ['AP-5311', 'Redwood Data Services', '2026-11-18', '2026-12-18', '980.00', tag('Awaiting checker', 'warning')]],
  'inventory/warehouses': [['Code', 'Warehouse', 'City', 'Manager'],
    ...WAREHOUSES.map(([c, n]) => [c, n.split(' – ')[1], n.split(' – ')[0], ['Morgan Lee', 'Taylor Brooks', 'Casey Rivera'][WAREHOUSES.findIndex((w) => w[0] === c)]])],
  'hr/employees': [['Employee', 'Department', 'Location', 'Status'],
    ['Jordan Miller', 'Sales', 'Seattle, WA', tag('Active', 'success')],
    ['Avery Johnson', 'Finance', 'Seattle, WA', tag('Active', 'success')],
    ['Riley Chen', 'Engineering', 'Austin, TX', tag('On leave', 'warning')]],
};

// ---------- render ----------
const sidebar = document.getElementById('sidebar');
const main = document.getElementById('main');

function renderMenu(items, depth = 0) {
  return items.map((it) => {
    const ic = depth === 0 ? icon(it.icon || 'folder-close', 'fp-menu-icon') : '';
    return it.children
      ? `<details data-menu="${it.label}"><summary>${icon('chevron-right', 'caret')}${ic}<span>${it.label}</span></summary>${renderMenu(it.children, depth + 1)}</details>`
      : `<a href="#/${it.route}" data-route="${it.route}">${ic}<span>${it.label}</span></a>`;
  }).join('');
}
sidebar.innerHTML = renderMenu(MENU);

function findPath(items, route, trail = []) {
  for (const it of items) {
    const t = [...trail, it.label];
    if (it.route === route) return t;
    if (it.children) { const r = findPath(it.children, route, t); if (r) return r; }
  }
  return null;
}

export function toast(msg) {
  const t = document.getElementById('toast');
  t.innerHTML = `<div class="bp6-toast bp6-intent-success bp6-overlay-content">${icon('tick')}<span class="bp6-toast-message">${msg}</span></div>`;
  t.classList.add('show');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.remove('show'), 3500);
}

const breadcrumbs = (path) => `<ul class="bp6-breadcrumbs">${path.map((p, i) =>
  `<li><span class="bp6-breadcrumb${i === path.length - 1 ? ' bp6-breadcrumb-current' : ''}">${p}</span></li>`).join('')}</ul>`;
const table = ([head, ...rows]) => `<div class="bp6-card bp6-elevation-1 erp-table-card"><table class="bp6-html-table bp6-html-table-striped bp6-interactive bp6-compact">
  <thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

function dashboard() {
  const kpi = (ic, label, value, sub, intent) => `<div class="bp6-card bp6-elevation-1 erp-kpi">
    <div class="erp-kpi-head">${icon(ic)}<span class="bp6-text-muted">${label}</span></div>
    <div class="erp-kpi-value">${value}</div>${tag(sub, intent)}</div>`;
  return `
    <div class="bp6-callout bp6-intent-primary erp-welcome">
      ${icon('info-sign', 'bp6-callout-icon')}
      <div><h5 class="bp6-heading">Welcome back, Jordan</h5>
      Acme ERP has <b>40+ screens</b> across Sales, Fleet, Finance, HR and Inventory. Not sure where something is or which account to use?
      Click <b>FlowPilot</b> (bottom-right) and just type what you need.</div>
    </div>
    <div class="erp-kpis">
      ${kpi('drive-time', 'Car bookings this week', '12', '3 airport trips', 'primary')}
      ${kpi('document', 'Vendor bills awaiting approval', '5', '$18,430.00', 'warning')}
      ${kpi('calendar', 'PTO requests pending', '2', 'Due today', 'danger')}
      ${kpi('box', 'Open stock transfers', '4', 'SEA-01 → CHI-01', 'success')}
    </div>
    <h4 class="bp6-heading erp-section-title">Recent activity</h4>
    ${table([['When', 'Who', 'What', 'Status'],
      ['09:12', 'Avery Johnson', 'Vendor bill AP-5311 · Redwood Data Services', tag('Awaiting checker', 'warning')],
      ['08:47', 'Jordan Miller', 'Car booking BK-1044 · Portland office', tag('Scheduled', 'primary')],
      ['Yesterday', 'Riley Chen', 'Stock transfer ST-2207 · DAL-01 → SEA-01', tag('Received', 'success')]])}`;
}

function render() {
  const route = location.hash.replace(/^#\//, '') || 'dashboard';
  const path = findPath(MENU, route) || ['Dashboard'];
  sidebar.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
  // open ancestors of active link
  const active = sidebar.querySelector(`a[data-route="${CSS.escape(route)}"]`);
  if (active) sidebar.querySelectorAll('details').forEach((d) => { d.open = d.contains(active); }); // accordion: keep only the active branch open

  const crumbs = breadcrumbs(['Acme ERP', ...path]);
  const form = FORMS[route];
  if (form) {
    main.innerHTML = `${crumbs}<h2 class="bp6-heading erp-title">${icon(form.icon, 'bp6-intent-primary')} ${form.title}</h2>
      <form class="bp6-card bp6-elevation-1 erp-form" id="erp-form" data-route="${route}" novalidate>
        <div class="grid">${form.html}</div>
        <div class="bp6-callout bp6-intent-danger erp-err" id="erp-err" hidden></div>
        <div class="erp-actions">
          <button type="reset" class="bp6-button bp6-outlined">${icon('eraser')}<span class="bp6-button-text">Clear</span></button>
          <button type="submit" class="bp6-button bp6-intent-primary" id="erp-submit">${icon('send-message')}<span class="bp6-button-text">Submit</span></button>
        </div>
      </form>`;
    const f = document.getElementById('erp-form');
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const data = Object.fromEntries(new FormData(f).entries());
      const errs = form.validate(data);
      const box = document.getElementById('erp-err');
      box.textContent = errs.join(' · '); box.hidden = !errs.length;
      if (errs.length) return;
      const log = JSON.parse(localStorage.getItem('acme.submissions') || '[]');
      log.push({ route, data, at: new Date().toISOString() });
      localStorage.setItem('acme.submissions', JSON.stringify(log.slice(-50)));
      toast(form.done); f.reset();
    });
  } else if (route === 'settings/flowpilot') {
    const consoleUrl = window.FlowPilot?.consoleUrl || '/admin.html?tenant=acme-demo';
    main.innerHTML = `${crumbs}<h2 class="bp6-heading erp-title">${icon('predictive-analysis', 'bp6-intent-primary')} FlowPilot</h2>
      <div class="bp6-card bp6-elevation-1 erp-form">
        <p>FlowPilot is managed in its own console — policy, company documents, teaching workflows (site scan, live teaching, record + interview), the Flow Card library, usage and audit.</p>
        <a class="bp6-button bp6-intent-primary" href="${consoleUrl}" target="flowpilot-console">${icon('share')}<span class="bp6-button-text">Open the FlowPilot console</span></a>
      </div>`;
  } else if (route === 'dashboard') {
    main.innerHTML = `${crumbs}<h2 class="bp6-heading erp-title">Dashboard</h2>${dashboard()}`;
  } else {
    const data = FAKE_TABLES[route];
    main.innerHTML = `${crumbs}<h2 class="bp6-heading erp-title">${path.at(-1)}</h2>${data ? table(data)
      : `<div class="bp6-card bp6-elevation-1"><div class="bp6-non-ideal-state">
          <div class="bp6-non-ideal-state-visual">${icon('inbox').replace('bp6-icon-standard', 'bp6-icon-large')}</div>
          <div class="bp6-non-ideal-state-text"><h4 class="bp6-heading">No records yet</h4><div>Records you create will appear here.</div></div></div></div>`}`;
  }
  window.dispatchEvent(new CustomEvent('erp:navigated', { detail: { route } }));
}

window.addEventListener('hashchange', render);
render();
