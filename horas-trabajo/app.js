// ══════════════════════════════════════════════
//  CONSTANTS
// ══════════════════════════════════════════════

const HOUR_PRESETS = [0, 4, 6, 8, 9, 10, 11, 12];
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_CAP = MONTHS.map(m => m.charAt(0).toUpperCase() + m.slice(1));

// Tipos de horas no trabajadas (mismas columnas que el Excel de control de jornada)
const INCID = [
  { key: 'permiso', label: 'Permiso', col: 'Permiso (h)', icon: '🏥' },
  { key: 'vac', label: 'Vacaciones', col: 'Vacaciones (h)', icon: '🏖️' },
  { key: 'falta', label: 'Fin obra / falta', col: 'Fin obra / falta (h)', icon: '🚧' },
  { key: 'lluvia', label: 'Lluvia', col: 'Lluvia (h)', icon: '🌧️' },
];

// Festivos nacionales y de la Comunidad de Madrid 2026 (convenio del metal, Comunidad de Madrid).
// No incluye los locales de Madrid capital (San Isidro, Almudena).
const FESTIVOS = {
  '2026-01-01': 'Año Nuevo',
  '2026-01-06': 'Reyes',
  '2026-04-02': 'Jueves Santo',
  '2026-04-03': 'Viernes Santo',
  '2026-05-01': 'Fiesta del Trabajo',
  '2026-05-02': 'Fiesta de la Comunidad de Madrid',
  '2026-08-15': 'Asunción',
  '2026-10-12': 'Fiesta Nacional',
  '2026-11-02': 'Todos los Santos (traslado)',
  '2026-12-07': 'Constitución (traslado)',
  '2026-12-08': 'Inmaculada',
  '2026-12-25': 'Navidad',
};

const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';

// ══════════════════════════════════════════════
//  DATE / NUMBER HELPERS (all local time, no UTC drift)
// ══════════════════════════════════════════════

function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fromISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function todayISO() {
  return toISODate(new Date());
}

function isoToES(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function getMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function daysInMonth(y, m) { // m = 1..12
  return new Date(y, m, 0).getDate();
}

function fmt(n) {
  if (n === null || n === undefined || n === '') return '';
  const r = Math.round(n * 100) / 100;
  return String(r).replace('.', ',');
}

function num(v) {
  const n = parseFloat(String(v).replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

// ══════════════════════════════════════════════
//  STATE / STORAGE
// ══════════════════════════════════════════════

const STORAGE_KEY = 'horasTrabajoData';

function loadData() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch (e) {
    return {};
  }
}

function saveData(d) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
  } catch (e) {
    alert('No se ha podido guardar.\n\nEs probable que tu navegador esté bloqueando el almacenamiento de esta página. En iPhone: Ajustes → Safari → Privacidad y seguridad → desactiva "Bloquear todas las cookies", y en modo incógnito/privado desactívalo también para este sitio.');
    throw e;
  }
}

function getData() {
  const d = loadData();
  if (!d.entries) d.entries = {};
  if (!d.target) d.target = 8;
  if (!d.exportFrom) d.exportFrom = '2026-09';
  return d;
}

// Horas previstas por defecto: objetivo diario de lunes a viernes, 0 en fin de semana y festivos
function defaultPrev(iso, target) {
  const wd = fromISODate(iso).getDay();
  if (wd === 0 || wd === 6) return 0;
  if (FESTIVOS[iso]) return 0;
  return target;
}

// Normaliza un registro (los antiguos solo tenían {hours, note})
function norm(iso, e, target) {
  const base = { prev: defaultPrev(iso, target), hours: null, permiso: 0, vac: 0, falta: 0, lluvia: 0, note: '', prueba: '' };
  if (!e) return base;
  return {
    prev: (e.prev === undefined || e.prev === null) ? base.prev : e.prev,
    hours: (e.hours === undefined || e.hours === null || e.hours === '') ? null : e.hours,
    permiso: e.permiso || 0,
    vac: e.vac || 0,
    falta: e.falta || 0,
    lluvia: e.lluvia || 0,
    note: e.note || '',
    prueba: e.prueba || '',
  };
}

function exceso(n) {
  if (n.hours === null) return 0;
  return Math.max(0, n.hours - n.prev);
}

function incidTotal(n) {
  return INCID.reduce((s, t) => s + (n[t.key] || 0), 0);
}

let state = {
  currentScreen: 'hoy',
  editingDate: null,
};

// ══════════════════════════════════════════════
//  NAVIGATION
// ══════════════════════════════════════════════

function navigate(screen) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(screen + '-screen').classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const btn = document.querySelector(`[data-nav="${screen}"]`);
  if (btn) btn.classList.add('active');
  state.currentScreen = screen;
  if (screen === 'hoy') renderHoy();
  if (screen === 'historial') renderHistorial();
  if (screen === 'resumen') renderResumen();
  window.scrollTo(0, 0);
}

// ══════════════════════════════════════════════
//  HOY (entry form)
// ══════════════════════════════════════════════

function renderHoy() {
  const dateInput = document.getElementById('input-date');
  if (!dateInput.value) dateInput.value = todayISO();

  document.getElementById('preset-chips').innerHTML = HOUR_PRESETS.map(h =>
    `<button type="button" class="chip" onclick="setHours(${h})">${h}h</button>`
  ).join('');

  document.getElementById('incid-grid').innerHTML = INCID.map(t => `
    <div class="incid-cell">
      <div class="incid-lbl">${t.icon} ${t.label}</div>
      <input type="number" id="input-${t.key}" class="input incid-input" step="0.5" min="0" max="24" placeholder="0" inputmode="decimal" oninput="updateCalc()">
    </div>`).join('');

  document.getElementById('rest-chips').innerHTML = INCID.map(t =>
    `<button type="button" class="chip chip-small" onclick="fillRest('${t.key}')">${t.icon} ${t.label}</button>`
  ).join('');

  loadFormForDate(dateInput.value);
  renderTodayStatus();
}

function loadFormForDate(iso) {
  const d = getData();
  const raw = d.entries[iso];
  const n = norm(iso, raw, d.target);
  document.getElementById('input-prev').value = n.prev;
  document.getElementById('input-hours').value = raw && n.hours !== null ? n.hours : '';
  INCID.forEach(t => {
    document.getElementById('input-' + t.key).value = n[t.key] ? n[t.key] : '';
  });
  document.getElementById('input-note').value = n.note;
  document.getElementById('input-prueba').value = n.prueba;

  const fest = FESTIVOS[iso];
  const wd = fromISODate(iso).getDay();
  document.getElementById('prev-hint').textContent = fest ? `Festivo: ${fest}` : (wd === 0 || wd === 6 ? 'Fin de semana' : '');
  updateCalc();
}

function readForm() {
  const hoursRaw = document.getElementById('input-hours').value;
  const out = {
    prev: num(document.getElementById('input-prev').value),
    hours: hoursRaw === '' ? null : num(hoursRaw),
    note: document.getElementById('input-note').value.trim(),
    prueba: document.getElementById('input-prueba').value.trim(),
  };
  INCID.forEach(t => { out[t.key] = num(document.getElementById('input-' + t.key).value); });
  return out;
}

function updateCalc() {
  const f = readForm();
  const box = document.getElementById('calc-box');
  const restRow = document.getElementById('rest-row');
  const worked = f.hours === null ? 0 : f.hours;
  const ex = f.hours === null ? 0 : Math.max(0, f.hours - f.prev);
  const inc = incidTotal(f);
  const falta = Math.max(0, f.prev - worked - inc);

  let html = `<span class="badge">Exceso: ${fmt(ex)}h</span>`;
  if (inc > 0) html += ` <span class="badge yellow">No trabajadas: ${fmt(inc)}h</span>`;
  if (f.hours !== null && falta > 0) html += ` <span class="badge red">Sin justificar: ${fmt(falta)}h</span>`;
  box.innerHTML = html;
  restRow.style.display = (f.hours !== null && falta > 0) ? 'block' : 'none';
  document.getElementById('rest-label').textContent = `Faltan ${fmt(falta)}h hasta las ${fmt(f.prev)}h previstas. Asígnalas a:`;
}

function fillRest(key) {
  const f = readForm();
  const worked = f.hours === null ? 0 : f.hours;
  const others = INCID.filter(t => t.key !== key).reduce((s, t) => s + f[t.key], 0);
  const rest = Math.max(0, f.prev - worked - others);
  document.getElementById('input-' + key).value = rest || '';
  updateCalc();
}

function renderTodayStatus() {
  const d = getData();
  const iso = todayISO();
  const raw = d.entries[iso];
  const box = document.getElementById('today-status');
  const dateObj = new Date();
  const label = `${WEEKDAYS_LONG[dateObj.getDay()]}, ${dateObj.getDate()} de ${MONTHS[dateObj.getMonth()]}`;

  if (raw) {
    const n = norm(iso, raw, d.target);
    box.innerHTML = `
      <div class="status-row">
        <div class="status-icon">✅</div>
        <div style="flex:1">
          <div style="font-weight:600;text-transform:capitalize">${label}</div>
          <div style="color:var(--text2);font-size:13px">Ya registraste hoy${exceso(n) ? ` · +${fmt(exceso(n))}h de exceso` : ''}</div>
        </div>
        <div class="status-hours">${n.hours === null ? '—' : fmt(n.hours) + 'h'}</div>
      </div>`;
  } else {
    box.innerHTML = `
      <div class="status-row">
        <div class="status-icon">⏳</div>
        <div style="flex:1">
          <div style="font-weight:600;text-transform:capitalize">${label}</div>
          <div style="color:var(--text2);font-size:13px">Aún no has registrado hoy</div>
        </div>
      </div>`;
  }
}

function stepHours(delta) {
  const input = document.getElementById('input-hours');
  let v = num(input.value);
  v = Math.min(24, Math.max(0, v + delta));
  input.value = v;
  document.activeElement.blur();
  updateCalc();
}

function setHours(h) {
  document.getElementById('input-hours').value = h;
  document.activeElement.blur();
  updateCalc();
}

function setPrueba(txt) {
  document.getElementById('input-prueba').value = txt;
}

function saveEntry() {
  const iso = document.getElementById('input-date').value;
  if (!iso) { alert('Elige una fecha.'); return; }
  const f = readForm();

  if (f.hours !== null && (f.hours < 0 || f.hours > 24)) { alert('Introduce un número de horas válido (0-24).'); return; }
  if (f.prev < 0 || f.prev > 24) { alert('Las horas previstas deben estar entre 0 y 24.'); return; }
  if (f.hours === null && incidTotal(f) === 0 && !f.note) {
    alert('Pon las horas trabajadas (aunque sea 0), alguna hora no trabajada o una nota.');
    return;
  }

  const d = getData();
  d.entries[iso] = f;
  saveData(d);

  state.editingDate = null;
  document.getElementById('cancel-edit-btn').style.display = 'none';
  toast('Día guardado');
  renderHoy();
}

function resetForm() {
  state.editingDate = null;
  document.getElementById('input-date').value = todayISO();
  document.getElementById('cancel-edit-btn').style.display = 'none';
  renderHoy();
}

function editEntry(iso) {
  navigate('hoy');
  document.getElementById('input-date').value = iso;
  loadFormForDate(iso);
  state.editingDate = iso;
  document.getElementById('cancel-edit-btn').style.display = 'block';
}

function deleteEntry(iso) {
  if (!confirm('¿Borrar el registro de este día?')) return;
  const d = getData();
  delete d.entries[iso];
  saveData(d);
  renderHistorial();
  if (state.currentScreen === 'hoy') renderHoy();
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 1800);
}

// ══════════════════════════════════════════════
//  HISTORIAL
// ══════════════════════════════════════════════

function renderHistorial() {
  const d = getData();
  const dates = Object.keys(d.entries).sort((a, b) => b.localeCompare(a));
  const body = document.getElementById('historial-body');

  if (dates.length === 0) {
    body.innerHTML = `
      <div class="empty-state">
        <div class="icon">🗂️</div>
        <div>Todavía no has registrado ningún día.</div>
      </div>`;
    return;
  }

  const groups = {};
  dates.forEach(iso => {
    const key = iso.slice(0, 7); // YYYY-MM
    if (!groups[key]) groups[key] = [];
    groups[key].push(iso);
  });

  body.innerHTML = Object.keys(groups).sort((a, b) => b.localeCompare(a)).map(key => {
    const [y, m] = key.split('-').map(Number);
    let monthTotal = 0, monthEx = 0;
    const rows = groups[key].map(iso => {
      const n = norm(iso, d.entries[iso], d.target);
      monthTotal += n.hours || 0;
      monthEx += exceso(n);
      const dateObj = fromISODate(iso);
      const tags = [];
      if (exceso(n)) tags.push(`<span class="tag green">+${fmt(exceso(n))}h</span>`);
      INCID.forEach(t => { if (n[t.key]) tags.push(`<span class="tag yellow">${t.icon} ${fmt(n[t.key])}h</span>`); });
      if (n.prueba) tags.push(`<span class="tag">📎</span>`);
      const sub = n.note ? escapeHtml(n.note) : '&nbsp;';
      return `
        <div class="day-item fade-in" onclick="editEntry('${iso}')">
          <div class="day-date">
            <div class="day-weekday">${WEEKDAYS[dateObj.getDay()]}</div>
            <div class="day-num">${dateObj.getDate()}</div>
          </div>
          <div class="day-info">
            ${tags.length ? `<div class="tag-row">${tags.join('')}</div>` : ''}
            <div class="day-note">${sub}</div>
          </div>
          <div class="day-hours">${n.hours === null ? '—' : fmt(n.hours) + 'h'}</div>
          <button class="day-del" onclick="event.stopPropagation();deleteEntry('${iso}')">🗑️</button>
        </div>`;
    }).join('');

    return `
      <div class="month-group">
        <div class="month-title"><span style="text-transform:capitalize">${MONTHS[m - 1]} ${y}</span><span>${fmt(monthTotal)}h · exceso ${fmt(monthEx)}h</span></div>
        ${rows}
      </div>`;
  }).join('');
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

// ══════════════════════════════════════════════
//  CÁLCULO MENSUAL (igual que el Excel)
// ══════════════════════════════════════════════

function monthRows(d, y, m) {
  const rows = [];
  for (let day = 1; day <= daysInMonth(y, m); day++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const raw = d.entries[iso];
    rows.push({ iso, raw, n: norm(iso, raw, d.target) });
  }
  return rows;
}

function monthTotals(d, y, m) {
  const rows = monthRows(d, y, m);
  const t = { prev: 0, hours: 0, ex: 0, permiso: 0, vac: 0, falta: 0, lluvia: 0, days: 0 };
  rows.forEach(r => {
    t.prev += r.n.prev;
    if (r.n.hours !== null) { t.hours += r.n.hours; t.days++; }
    t.ex += exceso(r.n);
    INCID.forEach(k => { t[k.key] += r.n[k.key]; });
  });
  return t;
}

// Lista de meses desde "YYYY-MM" hasta el mes actual (o el último mes con datos, si es posterior)
function monthRange(from) {
  const d = getData();
  let [y, m] = from.split('-').map(Number);
  const lastData = Object.keys(d.entries).sort().pop();
  let end = todayISO().slice(0, 7);
  if (lastData && lastData.slice(0, 7) > end) end = lastData.slice(0, 7);
  const out = [];
  while (`${y}-${String(m).padStart(2, '0')}` <= end && out.length < 36) {
    out.push([y, m]);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

// ══════════════════════════════════════════════
//  RESUMEN
// ══════════════════════════════════════════════

function renderResumen() {
  const d = getData();
  const entries = d.entries;

  const now = new Date();
  const monday = getMonday(now);
  let weekTotal = 0, weekEx = 0;
  const last7 = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    const iso = toISODate(day);
    const n = norm(iso, entries[iso], d.target);
    const h = n.hours || 0;
    weekTotal += h;
    weekEx += exceso(n);
    last7.push({ iso, day, hours: h, prev: n.prev });
  }

  const months = monthRange(d.exportFrom);
  const totals = months.map(([y, m]) => ({ y, m, t: monthTotals(d, y, m) }));
  const sum = totals.reduce((s, x) => {
    Object.keys(x.t).forEach(k => { s[k] = (s[k] || 0) + x.t[k]; });
    return s;
  }, {});
  const cur = monthTotals(d, now.getFullYear(), now.getMonth() + 1);

  const maxBar = Math.max(...last7.map(x => x.hours), d.target, 1);

  const fromOptions = [];
  for (let mm = 1; mm <= 12; mm++) {
    const key = `2026-${String(mm).padStart(2, '0')}`;
    fromOptions.push(`<option value="${key}" ${key === d.exportFrom ? 'selected' : ''}>${MONTHS_CAP[mm - 1]} 2026</option>`);
  }

  document.getElementById('resumen-body').innerHTML = `
    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-val">${fmt(weekTotal)}h</div>
        <div class="stat-lbl">Esta semana</div>
      </div>
      <div class="stat-card">
        <div class="stat-val green">+${fmt(weekEx)}h</div>
        <div class="stat-lbl">Exceso semana</div>
      </div>
      <div class="stat-card">
        <div class="stat-val">${fmt(cur.hours)}h</div>
        <div class="stat-lbl">Este mes</div>
      </div>
      <div class="stat-card">
        <div class="stat-val green">+${fmt(cur.ex)}h</div>
        <div class="stat-lbl">Exceso este mes</div>
      </div>
    </div>

    <div class="card">
      <div style="font-weight:600;margin-bottom:8px">Esta semana</div>
      <div class="bar-chart">
        ${last7.map(x => `
          <div class="bar-col">
            <div class="bar-val">${x.hours ? fmt(x.hours) : ''}</div>
            <div class="bar-fill ${x.prev && x.hours > x.prev ? 'over' : ''}" style="height:${(x.hours / maxBar) * 100}%"></div>
            <div class="bar-lbl">${WEEKDAYS[x.day.getDay()]}</div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="card">
      <div class="field-label">Control de jornada desde</div>
      <select id="from-select" class="input" onchange="saveFrom(this.value)">${fromOptions.join('')}</select>
      <div class="table-wrap">
        <table class="sum-table">
          <thead><tr><th>Mes</th><th>Prev.</th><th>Trab.</th><th>Exceso</th><th>🏥</th><th>🏖️</th><th>🚧</th><th>🌧️</th></tr></thead>
          <tbody>
            ${totals.map(x => `
              <tr>
                <td>${MONTHS_CAP[x.m - 1].slice(0, 3)}${x.y !== 2026 ? ' ' + x.y : ''}</td>
                <td>${x.t.days ? fmt(x.t.prev) : ''}</td>
                <td>${x.t.days ? fmt(x.t.hours) : ''}</td>
                <td class="green">${x.t.days ? fmt(x.t.ex) : ''}</td>
                <td>${x.t.permiso ? fmt(x.t.permiso) : ''}</td>
                <td>${x.t.vac ? fmt(x.t.vac) : ''}</td>
                <td>${x.t.falta ? fmt(x.t.falta) : ''}</td>
                <td>${x.t.lluvia ? fmt(x.t.lluvia) : ''}</td>
              </tr>`).join('')}
            <tr class="total-row">
              <td>Total</td>
              <td>${fmt(totals.filter(x => x.t.days).reduce((s, x) => s + x.t.prev, 0))}</td>
              <td>${fmt(sum.hours || 0)}</td>
              <td class="green">${fmt(sum.ex || 0)}</td>
              <td>${fmt(sum.permiso || 0)}</td>
              <td>${fmt(sum.vac || 0)}</td>
              <td>${fmt(sum.falta || 0)}</td>
              <td>${fmt(sum.lluvia || 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="hint">Los meses sin ningún día registrado salen vacíos, como en el Excel.</div>
      <button class="btn btn-green" style="margin-top:14px" onclick="exportXLSX()">📊 Exportar Excel de control de jornada</button>
    </div>

    <div class="card">
      <div class="field-label">Horas previstas por día (lunes a viernes)</div>
      <div class="hours-row">
        <input type="number" id="target-input" class="input hours-input" step="0.5" min="0" max="24" value="${d.target}">
        <button class="btn btn-primary" style="width:auto;padding:12px 18px" onclick="saveTarget()">Guardar</button>
      </div>
      <div class="hint">Sábados, domingos y festivos cuentan 0 h previstas. Puedes cambiarlo en cada día.</div>
    </div>

    <div class="card">
      <div class="field-label">Importar desde tu Excel</div>
      <div class="hint" style="margin-top:0">Lee las hojas de meses (Enero…Diciembre) de tu Excel de control de jornada. Solo rellena los días que aún no tienes en la app.</div>
      <label class="btn btn-primary" style="margin-top:12px">📥 Importar Excel
        <input type="file" accept=".xlsx,.xls,.numbers,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none" onchange="importXLSX(this)">
      </label>
    </div>

    <button class="btn btn-secondary" onclick="exportCSV()">⬇️ Exportar CSV</button>
    <button class="btn btn-secondary" style="margin-top:10px" onclick="resetAll()">Borrar todos los datos</button>
  `;
}

function saveFrom(v) {
  const d = getData();
  d.exportFrom = v;
  saveData(d);
  renderResumen();
}

function saveTarget() {
  const v = num(document.getElementById('target-input').value);
  if (v < 0 || v > 24) return;
  const d = getData();
  d.target = v;
  saveData(d);
  renderResumen();
}

function resetAll() {
  if (!confirm('¿Borrar TODOS los registros de horas? Esta acción no se puede deshacer.')) return;
  localStorage.removeItem(STORAGE_KEY);
  renderResumen();
  renderHoy();
}

// ══════════════════════════════════════════════
//  EXPORTAR
// ══════════════════════════════════════════════

async function shareOrDownload(blob, filename) {
  try {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function exportCSV() {
  const d = getData();
  const dates = Object.keys(d.entries).sort();
  if (dates.length === 0) { alert('No hay datos para exportar.'); return; }
  const head = ['Fecha', 'Previstas (h)', 'Trabajadas (h)', 'Exceso diario (h)', ...INCID.map(t => t.col), 'Motivo / observación', 'Prueba'];
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  let csv = head.map(q).join(';') + '\n';
  dates.forEach(iso => {
    const n = norm(iso, d.entries[iso], d.target);
    csv += [isoToES(iso), fmt(n.prev), n.hours === null ? '' : fmt(n.hours), n.hours === null ? '' : fmt(exceso(n)),
      ...INCID.map(t => n[t.key] ? fmt(n[t.key]) : ''), q(n.note), q(n.prueba)].join(';') + '\n';
  });
  shareOrDownload(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }), 'horas-trabajo.csv');
}

function loadXLSXLib() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = XLSX_URL;
    s.onload = () => resolve(window.XLSX);
    s.onerror = () => reject(new Error('No se pudo cargar el generador de Excel. Revisa la conexión.'));
    document.head.appendChild(s);
  });
}

async function importXLSX(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  let XLSX;
  try { XLSX = await loadXLSXLib(); } catch (e) { alert(e.message); return; }
  let wb;
  try {
    wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  } catch (e) {
    alert('No he podido leer ese archivo. Si es de Numbers, expórtalo antes como Excel (.xlsx).');
    return;
  }
  const d = getData();
  let added = 0, skipped = 0;
  wb.SheetNames.forEach(name => {
    if (MONTHS.indexOf(name.trim().toLowerCase().split(' ')[0]) === -1) return;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    rows.slice(1).forEach(r => {
      let iso = null;
      const a = r[0];
      if (typeof a === 'string') {
        const mt = a.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (mt) iso = `${mt[3]}-${mt[2].padStart(2, '0')}-${mt[1].padStart(2, '0')}`;
      } else if (typeof a === 'number' && a > 20000) {
        iso = toISODate(new Date(Math.round((a - 25569) * 864e5) + new Date().getTimezoneOffset() * 6e4));
      }
      if (!iso) return;
      const val = i => (r[i] === null || r[i] === '' || isNaN(parseFloat(r[i]))) ? null : parseFloat(r[i]);
      const e = {
        prev: val(1),
        hours: val(2),
        permiso: val(4) || 0, vac: val(5) || 0, falta: val(6) || 0, lluvia: val(7) || 0,
        note: r[8] ? String(r[8]).trim() : '',
        prueba: r[9] ? String(r[9]).trim() : '',
      };
      const hasSomething = e.hours !== null || incidTotal(e) > 0 || e.note || e.prueba;
      if (!hasSomething) return;
      if (e.prev === null) e.prev = defaultPrev(iso, d.target);
      if (d.entries[iso]) { skipped++; return; }
      d.entries[iso] = e;
      added++;
    });
  });
  saveData(d);
  alert(`Importados ${added} días.` + (skipped ? ` ${skipped} ya estaban en la app y no se han tocado.` : ''));
  renderResumen();
}

async function exportXLSX() {
  let XLSX;
  try {
    toast('Preparando Excel…');
    XLSX = await loadXLSXLib();
  } catch (e) {
    alert(e.message);
    return;
  }
  const d = getData();
  const months = monthRange(d.exportFrom);
  if (!months.length) { alert('No hay meses para exportar.'); return; }

  const wb = XLSX.utils.book_new();
  const HEAD = ['Fecha', 'Previstas (h)', 'Trabajadas (h)', 'Exceso diario (h)', ...INCID.map(t => t.col), 'Motivo / observación', 'Prueba'];
  const SUM_COLS = ['B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const summary = []; // {name, totalRow, lastRow, totals}

  months.forEach(([y, m]) => {
    const name = MONTHS_CAP[m - 1] + (y !== 2026 ? ' ' + y : '');
    const rows = monthRows(d, y, m);
    const ws = {};
    const set = (addr, cell) => { ws[addr] = cell; };
    HEAD.forEach((h, i) => set(XLSX.utils.encode_cell({ r: 0, c: i }), { t: 's', v: h }));

    rows.forEach((r, i) => {
      const R = i + 2; // fila Excel
      const n = r.n;
      const has = !!r.raw;
      set('A' + R, { t: 's', v: isoToES(r.iso) });
      set('B' + R, { t: 'n', v: n.prev });
      if (has && n.hours !== null) set('C' + R, { t: 'n', v: n.hours });
      const ex = (has && n.hours !== null) ? exceso(n) : '';
      set('D' + R, ex === '' ? { t: 's', v: '', f: `IF(OR(B${R}="",C${R}=""),"",MAX(0,C${R}-B${R}))` }
        : { t: 'n', v: ex, f: `IF(OR(B${R}="",C${R}=""),"",MAX(0,C${R}-B${R}))` });
      INCID.forEach((t, k) => {
        if (has && n[t.key]) set(String.fromCharCode(69 + k) + R, { t: 'n', v: n[t.key] });
      });
      let note = has ? n.note : '';
      if (!note && FESTIVOS[r.iso]) note = 'Festivo: ' + FESTIVOS[r.iso];
      if (note) set('I' + R, { t: 's', v: note });
      if (has && n.prueba) set('J' + R, { t: 's', v: n.prueba });
    });

    const lastRow = rows.length + 1;
    const totalRow = lastRow + 1;
    const t = monthTotals(d, y, m);
    const tv = { B: t.prev, C: t.hours, D: t.ex, E: t.permiso, F: t.vac, G: t.falta, H: t.lluvia };
    set('A' + totalRow, { t: 's', v: 'TOTAL' });
    SUM_COLS.forEach(c => set(c + totalRow, { t: 'n', v: tv[c], f: `SUM(${c}2:${c}${lastRow})` }));

    ws['!ref'] = `A1:J${totalRow}`;
    ws['!cols'] = [{ wch: 12 }, { wch: 13 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 11 }, { wch: 38 }, { wch: 14 }];
    ws['!freeze'] = { xSplit: 0, ySplit: 1 };
    summary.push({ name, lastRow, totalRow, t });
    wb._months = wb._months || [];
    wb._months.push([name, ws]);
  });

  // Hoja Resumen (va primera)
  const rs = {};
  const RH = ['Mes', 'Previstas (h)', 'Trabajadas (h)', 'Exceso diario (h)', 'Permisos (h)', 'Vacaciones (h)', 'Fin obra / falta (h)', 'Lluvia (h)'];
  RH.forEach((h, i) => { rs[XLSX.utils.encode_cell({ r: 0, c: i })] = { t: 's', v: h }; });
  summary.forEach((s, i) => {
    const R = i + 2;
    const sh = `'${s.name}'`;
    const empty = s.t.days === 0;
    const tv = { B: s.t.prev, C: s.t.hours, D: s.t.ex, E: s.t.permiso, F: s.t.vac, G: s.t.falta, H: s.t.lluvia };
    rs['A' + R] = { t: 's', v: s.name };
    SUM_COLS.forEach(c => {
      const f = `IF(COUNT(${sh}!C2:C${s.lastRow})=0,"",${sh}!${c}${s.totalRow})`;
      rs[c + R] = empty ? { t: 's', v: '', f } : { t: 'n', v: tv[c], f };
    });
  });
  const totR = summary.length + 2;
  const lastR = summary.length + 1;
  rs['A' + totR] = { t: 's', v: 'TOTAL REGISTRADO' };
  SUM_COLS.forEach(c => {
    const v = summary.reduce((acc, s) => acc + (s.t.days ? ({ B: s.t.prev, C: s.t.hours, D: s.t.ex, E: s.t.permiso, F: s.t.vac, G: s.t.falta, H: s.t.lluvia })[c] : 0), 0);
    rs[c + totR] = { t: 'n', v, f: `SUM(${c}2:${c}${lastR})` };
  });
  const notes = [
    'Guía: horas decimales (8,5 = 8 h 30 min).',
    `Previstas: ${fmt(d.target)} h de lunes a viernes; 0 h en fines de semana y festivos (calendario del metal, Comunidad de Madrid).`,
    'Exceso diario no equivale automáticamente a horas extraordinarias legales.',
    'Permisos, vacaciones y horas no trabajadas se registran aparte del trabajo efectivo.',
    `Generado con la app Control de Horas el ${isoToES(todayISO())}.`,
  ];
  notes.forEach((t, i) => { rs['A' + (totR + 3 + i)] = { t: 's', v: t }; });
  rs['!ref'] = `A1:H${totR + 3 + notes.length - 1}`;
  rs['!cols'] = [{ wch: 18 }, { wch: 13 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 11 }];

  XLSX.utils.book_append_sheet(wb, rs, 'Resumen');
  wb._months.forEach(([name, ws]) => XLSX.utils.book_append_sheet(wb, ws, name));
  delete wb._months;

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const [fy, fm] = d.exportFrom.split('-').map(Number);
  await shareOrDownload(blob, `Control_jornada_${fy}_desde_${MONTHS[fm - 1]}.xlsx`);
}

// ══════════════════════════════════════════════
//  INIT
// ══════════════════════════════════════════════

window.addEventListener('load', () => {
  document.getElementById('input-date').value = todayISO();
  document.getElementById('input-date').addEventListener('change', (e) => loadFormForDate(e.target.value));
  ['input-hours', 'input-prev'].forEach(id => document.getElementById(id).addEventListener('input', updateCalc));
  navigate('hoy');
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
});

// Expose to HTML
window.navigate = navigate;
window.stepHours = stepHours;
window.setHours = setHours;
window.setPrueba = setPrueba;
window.fillRest = fillRest;
window.updateCalc = updateCalc;
window.saveEntry = saveEntry;
window.resetForm = resetForm;
window.editEntry = editEntry;
window.deleteEntry = deleteEntry;
window.saveTarget = saveTarget;
window.saveFrom = saveFrom;
window.resetAll = resetAll;
window.exportCSV = exportCSV;
window.exportXLSX = exportXLSX;
window.importXLSX = importXLSX;
