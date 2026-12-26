/* Mis Finanzas — interfaz y reglas de negocio. Los datos los guarda js/db.js en el iPhone. */
window.onerror = function (msg, url, line) {
  var b = document.getElementById('cloudBadge');
  if (b) {
    b.className = 'badge-err';
    b.textContent = 'Error: ' + msg + ' (' + String(url).split('/').pop() + ':' + line + ')';
  }
};

/* =========================================================
   APPLICATION STATE & LOGIC
   ========================================================= */
var MAX_HISTORY = 20;
var CASH_FLOOR = 800.00;

var showQuickAddPanel = false;
var showNewMonthPanel = false;
var showAllMonthsPanel = false;
var showNewCardPanel = false;
var editingCash = false;
var editingCut0Bal = false;
var editingCutItemKey = null;
var calSel = { mes: null, day: 1 };   /* día seleccionado en el calendario */
var editingMonthlyItemKey = null;
var editingRecItemKey = null;
var activeCardAction = null;
var confirmingDeleteCardId = null;
var confirmingDeleteMonthId = null;
var confirmingRestoreId = null;

var cutSearchQuery = '';
var cutStatusFilter = 'all';
var simExcludedIds = {};

/* ícono SVG del juego de la página (símbolos #i-…, trazo 1.75 en currentColor) */
function ico(name, cls) {
  var sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
  sv.setAttribute('aria-hidden', 'true');
  var u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-' + name);
  sv.appendChild(u);
  return sv;
}
/* ayuda plegable: un botón ⓘ de 44 px muestra un texto largo que no hace falta leer siempre */
function helpTip(label, text, cls) {
  return el('details', { className: 'help-tip' + (cls ? ' ' + cls : '') }, [
    el('summary', { 'aria-label': label }, [ico('info'), el('span', { text: label })]),
    el('p', { text: text })
  ]);
}
function cap1(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1); }
function el(tag, attrs, children) {
  var node = document.createElement(tag);
  /* Montos: campo de texto con teclado decimal (acepta «36,5» y «36.5»); se leen con parseNum. */
  if (tag === 'input' && attrs && attrs.type === 'number') {
    attrs = Object.assign({}, attrs, { type: 'text', inputmode: attrs.step === '1' ? 'numeric' : 'decimal', autocomplete: 'off' });
    delete attrs.step; delete attrs.min; delete attrs.max;
    /* un número JS con punto se muestra con coma: «1.125» se leería como mil ciento veinticinco */
    if (typeof attrs.value === 'number') attrs.value = String(attrs.value).replace('.', ',');
  }
  if (attrs) {
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined) return;
      if (k === 'className') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'style') node.setAttribute('style', v);
      else if (k === 'checked') node.checked = Boolean(v);
      else if (k === 'disabled') node.disabled = Boolean(v);
      else if (k === 'value') node.value = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, String(v));
      }
    });
  }
  if (children !== null && children !== undefined) {
    var list = Array.isArray(children) ? children : [children];
    list.forEach(function (ch) {
      if (ch === null || ch === undefined || ch === false) return;
      if (typeof ch === 'string' || typeof ch === 'number') {
        node.appendChild(document.createTextNode(String(ch)));
      } else {
        node.appendChild(ch);
      }
    });
  }
  return node;
}

/* Número escrito por el usuario → número, o NaN si está vacío o no es un número.
 * «36,5», «36.5», «1.234,56», «1,234.56», «$ 12» valen. */
function parseNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  var s = String(v == null ? '' : v).trim();
  if (!s || !/\d/.test(s) || /[^\d.,\-\s$()]/.test(s)) return NaN;
  return FinDB.parseNumber(s);
}
/* Ids nuevos: prefijo + marca de tiempo estrictamente creciente (dos altas en el mismo milisegundo no chocan). */
var lastUid = 0;
function uid(prefix) { var t = Date.now(); if (t <= lastUid) t = lastUid + 1; lastUid = t; return prefix + t; }
/* Evita el doble envío (doble toque o Enter + clic): la misma acción con el mismo contenido en < 1,5 s se ignora. */
var dupSeen = {};
function dupGuard(key) {
  var now = Date.now();
  if (dupSeen[key] && now - dupSeen[key] < 1500) return false;
  dupSeen[key] = now;
  return true;
}

/* Borradores de campos: lo escrito sobrevive a los re-render (al terminar un guardado, al volver el foco…). */
var fieldDrafts = {};
function draftInput(key, attrs) {
  if (Object.prototype.hasOwnProperty.call(fieldDrafts, key)) attrs = Object.assign({}, attrs, { value: fieldDrafts[key] });
  var i = el(attrs && attrs.tag || 'input', Object.assign({}, attrs, { tag: null }));
  i.setAttribute('data-draft', key);
  i.addEventListener('input', function () { fieldDrafts[key] = i.value; });
  i.addEventListener('change', function () { fieldDrafts[key] = i.value; });
  return i;
}
function clearDrafts(prefix) { Object.keys(fieldDrafts).forEach(function (k) { if (k.indexOf(prefix) === 0) delete fieldDrafts[k]; }); }

function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/* La app se desplaza dentro de #appScroll (el documento queda fijo) */
function scroller() { return document.getElementById('appScroll') || document.scrollingElement || document.documentElement; }
function scrollY0() { return scroller().scrollTop || 0; }
function scrollToY(y, smooth) {
  var s = scroller();
  if (smooth && s.scrollTo) s.scrollTo({ top: y, behavior: 'smooth' }); else s.scrollTop = y;
}
/* como scrollIntoView, pero solo mueve el contenedor interno (nunca el documento) */
function scrollIntoScroller(n, block) {
  var s = scroller(), r = n.getBoundingClientRect(), sr = s.getBoundingClientRect();
  var y = s.scrollTop + r.top - sr.top - (block === 'center' ? Math.max(0, (s.clientHeight - r.height) / 2) : 12);
  scrollToY(Math.max(0, y), !reduceMotion);
}
function preserveScroll(fn) {
  var y = scrollY0();
  fn();
  scrollToY(y);
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(function () { scrollToY(y); });
  }
}

function showToast(message, allowUndo, opts) {
  opts = opts || {};
  var box = document.getElementById('toastContainer');
  if (!box) return;
  var children = [el('span', { text: message })];
  if (opts.sticky) children.push(el('button', { type: 'button', className: 'sm', 'aria-label': 'Cerrar aviso', text: '✕', onclick: function () { if (toastEl.parentNode) toastEl.parentNode.removeChild(toastEl); } }));
  var undoEntries = allowUndo ? lastActionHist.filter(function (h) { return h && h.puedeDeshacer; }) : [];
  if (allowUndo && undoEntries.length > 0) {
    children.push(el('button', {
      type: 'button',
      className: 'sm violet-btn',
      text: 'Deshacer',
      onclick: function () {
        if (undoEntries.length > 0) {
          undoHistEntries(undoEntries, 'Acción revertida');
          undoEntries = [];
          if (toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
        }
      }
    }));
  }
  var toastEl = el('div', { className: 'toast' + (opts.sticky ? ' toast-err' : ''), role: opts.sticky ? 'alert' : 'status' }, children);
  box.appendChild(toastEl);
  setTimeout(function () {
    if (toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
  }, opts.sticky ? 15000 : 4200);
}

function fmt(num) {
  return '$' + Number(num || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function setCloudBadge(status, text) {
  var b = document.getElementById('cloudBadge');
  if (!b) return;
  b.className = 'cloud-badge ' + (status === 'ok' ? 'badge-live' : (status === 'err' ? 'badge-err' : 'badge-warn'));
  b.textContent = text;
  b.title = text;
  dotsIsLoading = (status === 'warn');
  document.body.classList.toggle('syncing', status === 'warn');
}

function formatNowDateTime() {
  var now = new Date();
  var dd = String(now.getDate()).padStart(2, '0');
  var mm = String(now.getMonth() + 1).padStart(2, '0');
  var yyyy = now.getFullYear();
  var hh = String(now.getHours()).padStart(2, '0');
  var min = String(now.getMinutes()).padStart(2, '0');
  return {
    day: dd + '/' + mm + '/' + yyyy,
    full: dd + '/' + mm + '/' + yyyy + ' ' + hh + ':' + min
  };
}

function ensureDateTimeFormat(val) {
  if (!val) return '23/11/2026 00:00';
  var s = String(val).trim();
  if (/^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(s)) return s;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s + ' 00:00';
  return s;
}


function currentMonthData() {
  return appState.months[appState.activeMonth];
}

/* =========================================================
   BASE LOCAL (FinDB) ⇄ appState
   ========================================================= */
var appState = null;
var changeHistory = [];
var lastActionHist = [];
var fdReady = false;
var pendingOps = 0;
var opChain = Promise.resolve();
var lastLoadAt = 0;
var histSearchQuery = '';

var GRUPO_MAP = {
  'ingreso fijo': 'fixedInc',
  'ingreso variable': 'varInc',
  'gasto mensual': 'monthExp',
  'deuda fija': 'fixedDebts'
};
var DEFAULT_CUT_TITLES = ['Corte 1 · Hasta el 15 del Mes', 'Corte 2 · Del 16 a Fin de Mes'];

function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function mesNum(m) { return FinDB.mesSeq(m); }
function pad2(m) { return FinDB.pad2(m); }
/* Consumos.tipo: «puntual» o «recurrente» (vacío/otro = recurrente, como las filas viejas) */
function consTipo(v) { return /^punt/i.test(String(v == null ? '' : v).trim()) ? 'puntual' : 'recurrente'; }
/* Todos los cargos fijos (recurrentes) del mes, de cualquier tarjeta */
function recAll(m) {
  var out = [];
  if (m && m.recCons) Object.keys(m.recCons).forEach(function (k) { out = out.concat(m.recCons[k]); });
  return out;
}

function buildAppState(st) {
  var months = {};
  var order = [];
  (st.meses || []).forEach(function (r) {
    var id = pad2(r.mes);
    if (!id || months[id]) return;
    order.push(id);
    months[id] = {
      name: String(r.nombre || '').trim() || (FinDB.MESES[mesNum(id) - 1] || monthLabel(id)),
      currentCash: r2(r.caja_actual),
      lastCuadreDate: ensureDateTimeFormat(r.ultimo_cuadre),
      prevCuadreDate: ensureDateTimeFormat(r.cuadre_anterior),
      cuts: [0, 1].map(function (i) {
        return { id: 'c' + (i + 1), title: DEFAULT_CUT_TITLES[i], initialBalance: 0, incomes: [], expenses: [] };
      }),
      fixedInc: [], varInc: [], monthExp: [], fixedDebts: [], recCons: {}, cardCons: {}
    };
  });
  order.sort(function (a, b) { return mesNum(a) - mesNum(b); });

  (st.cortes || []).forEach(function (r) {
    var m = months[pad2(r.mes)];
    var c = parseInt(r.corte, 10);
    if (!m || (c !== 1 && c !== 2)) return;
    var cut = m.cuts[c - 1];
    if (String(r.titulo || '').trim()) cut.title = String(r.titulo).trim();
    cut.initialBalance = r2(r.saldo_inicial);
    if (FinDB.parseBool(r.inicio_manual)) cut.manualStart = true;
  });

  var movs = (st.movimientos || []).slice().sort(function (a, b) {
    return (FinDB.parseNumber(a.orden) - FinDB.parseNumber(b.orden)) || ((a._fila || 0) - (b._fila || 0));
  });
  movs.forEach(function (r) {
    var m = months[pad2(r.mes)];
    var c = parseInt(r.corte, 10);
    if (!m || (c !== 1 && c !== 2)) return;
    var item = { id: r.id, desc: String(r.descripcion || ''), amount: r2(r.monto), done: Boolean(r.hecho), orden: FinDB.parseNumber(r.orden),
      fecha: validFecha(r.fecha) ? String(r.fecha) : '', mes: pad2(r.mes), corte: c, tipo: /^ing/i.test(String(r.tipo || '').trim()) ? 'Ingreso' : 'Gasto' };
    if (/^ing/i.test(String(r.tipo || '').trim())) m.cuts[c - 1].incomes.push(item);
    else m.cuts[c - 1].expenses.push(item);
  });

  (st.plan || []).forEach(function (r) {
    var m = months[pad2(r.mes)];
    var key = GRUPO_MAP[String(r.grupo || '').trim().toLowerCase()];
    if (!m || !key) return;
    if (key === 'fixedDebts') {
      m.fixedDebts.push({ id: r.id, name: String(r.nombre || ''), amount: r2(r.monto), paid: Boolean(r.hecho), refBalance: r.saldo_ref === '' ? 0 : FinDB.parseNumber(r.saldo_ref) });
    } else {
      m[key].push({ id: r.id, name: String(r.nombre || ''), amount: r2(r.monto), done: Boolean(r.hecho) });
    }
  });

  (st.consumos || []).forEach(function (r) {
    var m = months[pad2(r.mes)];
    if (!m) return;
    var tid = String(r.tarjeta_id || '').trim();
    var tipo = consTipo(r.tipo);
    var item = { id: r.id, name: String(r.descripcion || ''), amount: r2(r.monto), tid: tid, tipo: tipo, mes: pad2(r.mes) };
    /* recurrente (vacío = recurrente: filas viejas) → cargos fijos de la tarjeta, se clonan al mes nuevo;
       puntual → «+ Consumo» manual: ya subió el saldo de la tarjeta, no se clona ni cuenta como fijo */
    var bucket = tipo === 'puntual' ? m.cardCons : m.recCons;
    (bucket[tid] = bucket[tid] || []).push(item);
  });

  var cards = (st.tarjetas || []).filter(function (t) { return t.activa !== false; }).map(function (t) {
    return {
      id: t.id,
      name: String(t.nombre || ''),
      balance: r2(t.saldo),
      limit: r2(t.cupo),
      rule: String(t.uso == null ? '' : t.uso),
      monthlyPay: r2(t.pago_mensual),
      paidThisMonth: Boolean(t.pagado_mes),
      group: String(t.grupo_cupo == null ? '' : t.grupo_cupo).trim(),
      diaCorte: Number(t.dia_corte) >= 1 && Number(t.dia_corte) <= 30 ? Number(t.dia_corte) : 0,   /* 0 = fin de mes (31 o vacío) */
        budget: Number(t.presupuesto_mensual) > 0 ? r2(t.presupuesto_mensual) : 0   /* presupuesto mensual de gasto; 0 = sin presupuesto */
    };
  });

  var active = pad2((st.config || {}).mes_activo || '');
  if (!months[active]) active = order[order.length - 1] || '';

  var amort = {};
  (st.amortizacion || []).forEach(function (r) {
    var id = String(r.prestamo_id || '').trim(), no = Number(r.no) || 0;
    if (!id || no < 1) return;
    (amort[id] = amort[id] || []).push({ no: no, venc: validFecha(r.vencimiento) ? r.vencimiento : '', capital: r2(r.capital), interes: r2(r.interes), seguro: r2(r.seguro), total: r2(r.total) });
  });
  Object.keys(amort).forEach(function (id) {
    var l = amort[id].sort(function (a, b) { return a.no - b.no; });
    /* solo se usa si es una tabla completa y correlativa 1..N */
    if (!l.every(function (x, i) { return x.no === i + 1; })) delete amort[id];
  });
  var loans = (st.prestamos || []).filter(function (r) { return String(r.id || '').trim(); }).map(loanFromRow);
  loans.forEach(function (L) {
    var O = amort[L.id];
    L.official = O && O.length ? O : null;
    /* sin fecha_inicio, la 1.ª cuota sale del vencimiento oficial (no se guarda) */
    if (L.official && !validFecha(L.fechaInicio) && validFecha(L.official[0].venc)) L.fechaInicio = L.official[0].venc;
  });
  var abonos = (st.abonos || []).filter(function (r) { return String(r.id || '').trim(); }).map(function (r) {
    return { id: r.id, prestamoId: String(r.prestamo_id || '').trim(), fecha: validFecha(r.fecha) ? r.fecha : '', monto: r2(r.monto), notas: String(r.notas || '') };
  });

  var cuentas = (st.cuentas || []).filter(function (r) { return String(r.id || '').trim(); }).map(function (r) {
    return { id: r.id, nombre: String(r.nombre || '').trim() || 'Cuenta', banco: String(r.banco || '').trim(), tipo: String(r.tipo || '').trim() || 'Otra',
      saldoInicial: r2(r.saldo_inicial), activa: String(r.activa).trim() === '' ? true : Boolean(r.activa), orden: Number(r.orden) || 0 };
  });
  var txs = (st.transacciones || []).filter(function (r) { return String(r.id || '').trim(); }).map(function (r) {
    return { id: r.id, fecha: validFecha(r.fecha) ? r.fecha : '', cuentaId: String(r.cuenta_id || '').trim(), tipo: normTxTipo(r.tipo), desc: String(r.descripcion || ''),
      monto: Math.abs(r2(r.monto)), destinoId: String(r.cuenta_destino_id || '').trim(), categoria: String(r.categoria || ''), notas: String(r.notas || '') };
  });

  var categorias = (st.categorias || []).filter(function (r) { return String(r.id || '').trim() && String(r.nombre || '').trim(); }).map(function (r) {
    var p = r.presupuesto, pn = typeof p === 'number' ? p : FinDB.parseNumber(p);
    return { id: r.id, nombre: String(r.nombre).trim(), tipo: /^ing/i.test(String(r.tipo || '').trim()) ? 'Ingreso' : 'Gasto',
      padreId: String(r.padre_id || '').trim(), icono: String(r.icono || '').trim(),
      presupuesto: isFinite(pn) && String(p).trim() !== '' ? r2(pn) : null, activa: String(r.activa).trim() === '' ? true : Boolean(r.activa), orden: Number(r.orden) || 0 };
  });

  /* subcategoría válida: su padre existe, es principal y del mismo tipo; si no, se trata como principal */
  var catIdx = {};
  categorias.forEach(function (c) { catIdx[c.id] = c; });
  categorias.forEach(function (c) {
    var p = c.padreId && catIdx[c.padreId];
    if (c.padreId && (!p || p.padreId || p.tipo !== c.tipo || p.id === c.id)) c.padreId = '';
  });

  return { monthOrder: order, months: months, cards: cards, activeMonth: active, loans: loans, abonos: abonos, cuentas: cuentas, txs: txs, categorias: categorias };
}

function refreshFromFinDB() {
  var st = FinDB.getState();
  var prevActive = appState ? appState.activeMonth : null;
  appState = buildAppState(st);
  if (prevActive && prevActive !== appState.activeMonth && !appState.months[prevActive]) simExcludedIds = {};
  changeHistory = (st.historial || []).slice(0, MAX_HISTORY);
  cargarConsumos(st);
  if (!appState.monthOrder.length) {
    setCloudBadge('err', 'No hay ningún mes guardado');
    return false;
  }
  return true;
}

function nextOrden(cut) {
  var all = cut.incomes.concat(cut.expenses);
  return all.reduce(function (mx, x) { return Math.max(mx, Number(x.orden) || 0); }, 0) + 1;
}

/* =========================================================
   CALENDARIO DE MOVIMIENTOS · fechas (Movimientos.fecha "YYYY-MM-DD")
   mes "01".."12" = 2026-01..2026-12; desde 2027 el id lleva el año: "2027-01", "2027-02"… (un "13" antiguo = "2027-01").
   ========================================================= */
var DOW_LABELS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
function p2(n) { return String(n).padStart(2, '0'); }
function validFecha(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v == null ? '' : v)); }
function mesToYM(id) { var n = mesNum(id); return { y: 2026 + Math.floor((n - 1) / 12), m: ((n - 1) % 12) + 1 }; }
function ymToMes(y, m) { var n = (y - 2026) * 12 + m; return n >= 1 ? pad2(n) : null; }
function mesPrefix(id) { var ym = mesToYM(id); return ym.y + '-' + p2(ym.m); }
function monthLabel(id) { var ym = mesToYM(id); return FinDB.MESES[ym.m - 1] + ' ' + ym.y; }
function todayISO() { var d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
/* Fecha por defecto de un movimiento: hoy si hoy cae en su mes; si no, el primer día de su corte (1 o 16). */
function defaultFecha(mesId, corte) {
  var pre = mesPrefix(mesId), t = todayISO();
  if (t.slice(0, 7) === pre) return t;
  return pre + (Number(corte) === 2 ? '-16' : '-01');
}
function findMovItem(id) {
  var found = null;
  appState.monthOrder.forEach(function (mid) {
    appState.months[mid].cuts.forEach(function (cut, ci) {
      ['incomes', 'expenses'].forEach(function (k) {
        cut[k].forEach(function (it) { if (it.id === id) found = { item: it, mes: mid, cutIdx: ci, listKey: k }; });
      });
    });
  });
  return found;
}
/* Cambio de fecha de un movimiento → {ok, patch, error, texto, mes, corte}. La fecha también fija corte (≤15 → 1) y mes. */
function movDatePatch(item, newFecha) {
  newFecha = String(newFecha || '').trim();
  var cur = item.fecha || '';
  var res = { ok: true, patch: {}, texto: '', mes: item.mes, corte: item.corte };
  if (newFecha === cur) return res;
  if (!newFecha) { res.patch.fecha = ''; res.texto = ' · sin fecha'; return res; }
  if (!validFecha(newFecha)) return { ok: false, error: 'Fecha no válida.' };
  var y = Number(newFecha.slice(0, 4)), m = Number(newFecha.slice(5, 7)), d = Number(newFecha.slice(8, 10));
  var mesId = ymToMes(y, m);
  if (!mesId || !appState.months[mesId]) {
    return { ok: false, error: 'No se cambió la fecha: el mes ' + FinDB.MESES[m - 1] + ' ' + y + ' no existe. Créalo primero con «Nuevo mes».' };
  }
  var corte = d <= 15 ? 1 : 2;
  res.patch.fecha = newFecha;
  res.mes = mesId; res.corte = corte;
  if (mesId !== item.mes) res.patch.mes = mesId;
  if (corte !== item.corte) res.patch.corte = corte;
  if (res.patch.mes || res.patch.corte) {
    res.patch.orden = nextOrden(appState.months[mesId].cuts[corte - 1]);
    res.texto = ' · fecha ' + newFecha + ' → ' + monthLabel(mesId) + ' Corte ' + corte;
  } else res.texto = ' · fecha ' + newFecha;
  return res;
}
/* Aplica en la vista (optimista) un cambio de fecha ya validado: mueve el ítem de mes/corte si hace falta. */
function applyMovLocal(item, dp) {
  if ('fecha' in dp.patch) item.fecha = dp.patch.fecha;
  if (!dp.patch.mes && !dp.patch.corte) return;
  var loc = findMovItem(item.id);
  if (loc) {
    var from = appState.months[loc.mes].cuts[loc.cutIdx];
    from[loc.listKey] = from[loc.listKey].filter(function (x) { return x.id !== item.id; });
  }
  item.mes = dp.mes; item.corte = dp.corte; item.orden = dp.patch.orden;
  var to = appState.months[dp.mes].cuts[dp.corte - 1];
  (item.tipo === 'Ingreso' ? to.incomes : to.expenses).push(item);
  if (editingCutItemKey && editingCutItemKey.indexOf(':' + item.id) > -1) editingCutItemKey = null;
}
/* Tachar / destachar un movimiento (cortes y calendario). Al tachar sin fecha, se le pone la fecha por defecto. */
/* Tachar / destachar fija el valor DESEADO (no lo invierte): si ya estaba tachado, no se
 * destacha ni se vuelve a sumar la cuota. La cuota del préstamo se calcula con la fila del préstamo recién leída. */
function toggleMovDone(item) {
  var want = !item.done;
  item.done = want;
  var f = '';
  if (want && !validFecha(item.fecha)) { f = defaultFecha(item.mes, item.corte); item.fecha = f; }
  /* Cuota de préstamo (id pr-<préstamo>-<mes>): tacharla también registra (o anula) la cuota en el préstamo. */
  var L = loanIdFromMov(item.id) ? findLoan(loanIdFromMov(item.id)) : null;
  var lp = L ? loanPagoPatch(L, want ? 1 : -1) : null;
  if (lp) applyLoanPatchLocal(L, lp);
  var tMov = (want ? 'Cobrado/Pagado: ' : 'Pendiente: ') + item.desc + ' (' + fmt(item.amount) + ')' + (f ? ' · fecha ' + f : '');
  saveChange(tMov + (lp ? ' · ' + L.nombre + ': ' + lp.cuotas_pagadas + ' cuotas pagadas' : ''), function () {
    return pasos(function () {
      return FinDB.setHecho('Movimientos', item.id, want, f ? { fechaSiVacia: f } : undefined);
    }, function (row) {
      if (!L || row._sinCambio) return;
      return loanPagoWrite(L, want ? 1 : -1, want ? 'Cuota pagada desde el flujo: ' : 'Cuota anulada desde el flujo: ');
    }, function (row) {
      if (!row._sinCambio) return FinDB.setHecho('Movimientos', item.id, !want);
    }, [tMov, 'cuotas pagadas de ' + (L ? L.nombre : '')]);
  });
}
function fmtCompact(n) {
  n = Number(n) || 0;
  var dec = Math.round(Math.abs(n) * 100) % 100 ? 2 : 0;
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

/* =========================================================
   MI BILLETERA · Cuentas + Transacciones (lo real). El calendario muestra solo Transacciones.
   Transferencia: sale de cuenta_id y entra en cuenta_destino_id; no cuenta como ingreso ni egreso
   y no cambia el total de la billetera.
   ========================================================= */
var TX_TIPOS = ['Ingreso', 'Egreso', 'Transferencia'];
var CTA_TIPOS = ['Ahorros', 'Corriente', 'Efectivo', 'Otra'];
var walletOpenId = null;           /* cuenta abierta (expandida) */
var walletNewAcc = false;          /* formulario de nueva cuenta abierto */
var editingCuentaId = null;
var confirmDelCuentaId = null;
var editingTxId = null;
var txFormOpen = {};               /* cuentaId | 'cal' → formulario de nueva transacción abierto */

function normTxTipo(v) {
  var s = String(v || '').trim().toLowerCase();
  if (/^ing/.test(s)) return 'Ingreso';
  if (/^trans/.test(s)) return 'Transferencia';
  return 'Egreso';
}
function findCuenta(id) { return (appState.cuentas || []).filter(function (c) { return c.id === id; })[0] || null; }
function cuentaNombre(id) { var c = findCuenta(id); return c ? c.nombre : '(cuenta eliminada)'; }
/* Efecto de una transacción en una cuenta: + entra, − sale, 0 no la toca. */
function txEfecto(t, ctaId) {
  if (t.tipo === 'Transferencia') return t.cuentaId === ctaId ? -t.monto : (t.destinoId === ctaId ? t.monto : 0);
  if (t.cuentaId !== ctaId) return 0;
  return t.tipo === 'Ingreso' ? t.monto : -t.monto;
}
function cuentaTxs(ctaId) {
  return (appState.txs || []).filter(function (t) { return t.cuentaId === ctaId || (t.tipo === 'Transferencia' && t.destinoId === ctaId); });
}
function cuentaSaldo(c) {
  return r2(cuentaTxs(c.id).reduce(function (s, t) { return s + txEfecto(t, c.id); }, c.saldoInicial || 0));
}
/* Totales de ingresos/egresos (las transferencias no cuentan). prefix "YYYY-MM" opcional. */
function walletFlujo(list, prefix) {
  var inc = 0, exp = 0;
  list.forEach(function (t) {
    if (prefix && String(t.fecha).indexOf(prefix) !== 0) return;
    if (t.tipo === 'Ingreso') inc += t.monto; else if (t.tipo === 'Egreso') exp += t.monto;
  });
  return { inc: r2(inc), exp: r2(exp), net: r2(inc - exp) };
}
/* Efectivo disponible de la billetera: Σ saldos de cuentas activas; null si no hay cuentas activas. */
function walletEfectivo() {
  var act = (appState && appState.cuentas || []).filter(function (c) { return c.activa; });
  if (!act.length) return null;
  return r2(act.reduce(function (s, c) { return s + cuentaSaldo(c); }, 0));
}
function sortTxDesc(a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (a.id < b.id ? 1 : a.id > b.id ? -1 : 0); }
function txIdNuevo() { return uid('tx'); }

/* ---- escritura ---- */
function saveCuenta(c, v) {
  var nombre = String(v.nombre || '').trim();
  if (!nombre) { showToast('Indica el nombre de la cuenta.', false); return false; }
  var saldo = r2(parseNum(v.saldo_inicial) || 0);
  var row = { nombre: nombre, banco: String(v.banco || '').trim(), tipo: CTA_TIPOS.indexOf(v.tipo) !== -1 ? v.tipo : 'Otra', saldo_inicial: saldo };
  if (!c) {
    var id = uid('cta');
    var orden = (appState.cuentas || []).reduce(function (m, x) { return Math.max(m, x.orden || 0); }, 0) + 1;
    appState.cuentas.push({ id: id, nombre: row.nombre, banco: row.banco, tipo: row.tipo, saldoInicial: saldo, activa: true, orden: orden });
    walletNewAcc = false;
    var t = 'Cuenta agregada a la billetera: ' + nombre + ' (saldo inicial ' + fmt(saldo) + ')';
    saveChange(t, function () { return FinDB.addRow('Cuentas', Object.assign({ id: id, activa: true, orden: orden }, row), { texto: t }); });
  } else {
    c.nombre = row.nombre; c.banco = row.banco; c.tipo = row.tipo; c.saldoInicial = saldo; editingCuentaId = null;
    var t2 = 'Cuenta editada: ' + nombre + ' (' + (row.banco || 'sin banco') + ', ' + row.tipo + ', saldo inicial ' + fmt(saldo) + ')';
    saveChange(t2, function () { return FinDB.updateRow('Cuentas', c.id, row, { texto: t2 }); });
  }
  return true;
}
function setCuentaActiva(c, activa) {
  c.activa = activa; confirmDelCuentaId = null;
  var t = (activa ? 'Cuenta reactivada: ' : 'Cuenta desactivada: ') + c.nombre;
  saveChange(t, function () { return FinDB.updateRow('Cuentas', c.id, { activa: activa }, { texto: t }); });
}
function deleteCuenta(c) {
  if (cuentaTxs(c.id).length) { showToast('«' + c.nombre + '» tiene transacciones: no se puede eliminar. Puedes desactivarla.', false); return; }
  appState.cuentas = appState.cuentas.filter(function (x) { return x.id !== c.id; });
  confirmDelCuentaId = null; if (walletOpenId === c.id) walletOpenId = null;
  var t = 'Cuenta eliminada: ' + c.nombre;
  saveChange(t, function () { return FinDB.deleteRow('Cuentas', c.id, { texto: t }); });
}
/* v: {tipo, descripcion, monto, fecha, cuenta_id, cuenta_destino_id, categoria, notas} → valida y guarda (t = existente o null). */
function saveTx(t, v) {
  var tipo = normTxTipo(v.tipo), monto = r2(parseNum(v.monto)), fecha = String(v.fecha || '').trim();
  var desc = String(v.descripcion || '').trim(), cta = String(v.cuenta_id || ''), dest = tipo === 'Transferencia' ? String(v.cuenta_destino_id || '') : '';
  if (!findCuenta(cta)) { showToast('Elige la cuenta.', false); return false; }
  if (!(monto > 0)) { showToast('Indica un monto mayor que 0.', false); return false; }
  if (!validFecha(fecha)) { showToast('Indica la fecha.', false); return false; }
  if (tipo === 'Transferencia' && (!findCuenta(dest) || dest === cta)) { showToast('Elige una cuenta de destino distinta.', false); return false; }
  if (!desc) desc = tipo === 'Transferencia' ? 'Transferencia a ' + cuentaNombre(dest) : tipo;
  var row = { fecha: fecha, cuenta_id: cta, tipo: tipo, descripcion: desc, monto: monto, cuenta_destino_id: dest, categoria: tipo === 'Transferencia' ? '' : String(v.categoria || '').trim(), notas: String(v.notas || '').trim() };
  var txt = tipo + ' ' + fmt(monto) + ' · ' + desc + ' · ' + cuentaNombre(cta) + (dest ? ' → ' + cuentaNombre(dest) : '') + ' · ' + fecha;
  var loc = { fecha: fecha, cuentaId: cta, tipo: tipo, desc: desc, monto: monto, destinoId: dest, categoria: row.categoria, notas: row.notas };
  if (!t) {
    var id = txIdNuevo();
    appState.txs.push(Object.assign({ id: id }, loc));
    var tA = 'Transacción agregada: ' + txt;
    saveChange(tA, function () { return FinDB.addRow('Transacciones', Object.assign({ id: id }, row), { texto: tA }); });
  } else {
    Object.assign(t, loc); editingTxId = null;
    var tE = 'Transacción editada: ' + txt;
    saveChange(tE, function () { return FinDB.updateRow('Transacciones', t.id, row, { texto: tE }); });
  }
  return true;
}
function deleteTx(t) {
  appState.txs = appState.txs.filter(function (x) { return x.id !== t.id; });
  var tD = 'Transacción eliminada: ' + t.tipo + ' ' + fmt(t.monto) + ' · ' + t.desc + ' · ' + t.fecha;
  saveChange(tD, function () { return FinDB.deleteRow('Transacciones', t.id, { texto: tD }); });
}

/* ---- formularios ---- */
function cuentaOptions(selected, exclude) {
  return (appState.cuentas || []).filter(function (c) { return (c.activa || c.id === selected) && c.id !== exclude; }).map(function (c) {
    var o = el('option', { value: c.id, text: c.nombre + (c.banco ? ' · ' + c.banco : '') });
    if (c.id === selected) o.selected = true;
    return o;
  });
}
/* Formulario de transacción. opts: {t (editar), cuentaId (fija la cuenta), fecha, key}.
   Lo escrito vive en txDrafts para sobrevivir a los re-render (p. ej. al elegir o crear una categoría en el selector). */
var txDrafts = {};
function buildTxForm(opts) {
  var t = opts.t || null;
  var dkey = t ? 'e:' + t.id : (opts.key || 'nueva');
  var d = txDrafts[dkey] || (txDrafts[dkey] = {
    tipo: t ? t.tipo : (TX_TIPOS.indexOf(opts.tipo) !== -1 ? opts.tipo : 'Egreso'), cuenta: t ? t.cuentaId : (opts.cuentaId || ''), desc: t ? t.desc : '', monto: t ? String(t.monto) : '',
    fecha: t ? t.fecha : (opts.fecha || todayISO()), dest: t ? t.destinoId : '', cat: t ? t.categoria : ''
  });
  var tipo = el('select', { 'aria-label': 'Tipo', className: 'seg-native', tabindex: '-1' }, TX_TIPOS.map(function (x) { return el('option', { value: x, text: x }); }));
  tipo.value = d.tipo;
  /* el tipo se elige con un control segmentado; el select queda como valor del formulario */
  var segBtns = TX_TIPOS.map(function (x) {
    return el('button', { type: 'button', className: 'seg-btn', 'data-seg-tipo': x, 'aria-pressed': x === d.tipo ? 'true' : 'false', text: x, onclick: function () {
      if (tipo.value === x) return;
      tipo.value = x; tipo.dispatchEvent(new Event('change'));
    } });
  });
  var seg = el('div', { className: 'seg-toggle seg-3', role: 'group', 'aria-label': 'Tipo de movimiento' }, segBtns.concat([tipo]));
  function paintSeg() { segBtns.forEach(function (b) { var on = b.getAttribute('data-seg-tipo') === tipo.value; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }); }
  paintSeg();
  var desc = el('input', { type: 'text', placeholder: 'Descripción', value: d.desc });
  var monto = el('input', { type: 'number', step: '0.01', min: '0', placeholder: 'Monto', value: d.monto });
  var fecha = el('input', { type: 'date', value: d.fecha });
  var ctaSel = el('select', { 'aria-label': 'Cuenta' }, cuentaOptions(d.cuenta || (t ? t.cuentaId : opts.cuentaId)));
  if (!d.cuenta) d.cuenta = ctaSel.value;
  var dest = el('select', { 'aria-label': 'Cuenta destino' });
  var catBtn = el('button', { type: 'button', className: 'cat-pick-btn', 'data-cat-btn': dkey, onclick: function () { openCatPicker(dkey); } });
  var catClr = el('button', { type: 'button', className: 'sm cat-clear', title: 'Quitar categoría', 'aria-label': 'Quitar categoría', text: '✕', onclick: function () { d.cat = ''; paintCat(); } });
  function paintCat() {
    clearNode(catBtn);
    var c = resolveCat(d.cat, catTipoDeTx({ tipo: d.tipo }));
    if (c) {
      var p = c.padreId ? catById(c.padreId) : null;
      catBtn.appendChild(el('span', { className: 'cat-pick-ic', text: catIcon(c) }));
      catBtn.appendChild(el('span', { className: 'cat-pick-txt' }, [el('span', { className: 'cat-pick-name', text: c.nombre }), p ? el('span', { className: 'cat-pick-parent', text: p.nombre }) : null]));
    } else if (d.cat) {
      catBtn.appendChild(el('span', { className: 'cat-pick-ic', text: '🏷️' }));
      catBtn.appendChild(el('span', { className: 'cat-pick-txt' }, [el('span', { className: 'cat-pick-name', text: d.cat }), el('span', { className: 'cat-pick-parent', text: 'sin categoría' })]));
    } else {
      catBtn.appendChild(el('span', { className: 'cat-pick-ic', text: '＋' }));
      catBtn.appendChild(el('span', { className: 'cat-pick-txt' }, [el('span', { className: 'cat-pick-name muted', text: 'Elegir categoría' })]));
    }
    catClr.hidden = !d.cat;
  }
  function fillDest() {
    clearNode(dest);
    dest.appendChild(el('option', { value: '', text: 'Cuenta destino…' }));
    cuentaOptions(d.dest, ctaSel.value).forEach(function (o) { dest.appendChild(o); });
    dest.value = d.dest && d.dest !== ctaSel.value ? d.dest : '';
    d.dest = dest.value;
  }
  fillDest(); paintCat();
  var destWrap = el('div', { className: 'tx-field' }, [el('label', { text: 'Destino' }), dest]);
  var catWrap = el('div', { className: 'tx-field tx-cat' }, [el('label', { text: 'Categoría' }), el('div', { className: 'cat-pick-row' }, [catBtn, catClr])]);
  function sync() {
    var tr = tipo.value === 'Transferencia';
    destWrap.hidden = !tr; catWrap.hidden = tr;  /* las transferencias no llevan categoría */
  }
  tipo.addEventListener('change', function () {
    var antes = resolveCat(d.cat, catTipoDeTx({ tipo: d.tipo }));
    d.tipo = tipo.value;
    if (antes && antes.tipo !== catTipoDeTx({ tipo: d.tipo })) d.cat = '';
    paintCat(); sync(); paintSeg();
  });
  ctaSel.addEventListener('change', function () { d.cuenta = ctaSel.value; fillDest(); });
  dest.addEventListener('change', function () { d.dest = dest.value; });
  desc.addEventListener('input', function () { d.desc = desc.value; });
  monto.addEventListener('input', function () { d.monto = monto.value; });
  fecha.addEventListener('input', function () { d.fecha = fecha.value; });
  fecha.addEventListener('change', function () { d.fecha = fecha.value; });
  sync();
  function fld(l, i, cls) { return el('div', { className: 'tx-field' + (cls ? ' ' + cls : '') }, [el('label', { text: l }), i]); }
  var fields = [el('div', { className: 'tx-field full tx-seg' }, [el('label', { className: 'sr-only', text: 'Tipo' }), seg]), fld('Monto', monto), fld('Fecha', fecha), fld('Descripción', desc, 'full')];
  if (!opts.cuentaId || t) fields.splice(1, 0, fld('Cuenta', ctaSel, 'full'));
  fields.push(destWrap, catWrap);
  function guardar() {
    var c = resolveCat(d.cat, catTipoDeTx({ tipo: tipo.value }));
    /* se guarda el id; un texto viejo que no es categoría se conserva tal cual */
    var ok = saveTx(t, { tipo: tipo.value, descripcion: desc.value, monto: monto.value, fecha: fecha.value, cuenta_id: (!opts.cuentaId || t) ? ctaSel.value : opts.cuentaId, cuenta_destino_id: dest.value, categoria: c ? c.id : d.cat, notas: t ? t.notas : '' });
    if (ok) { delete txDrafts[dkey]; if (!t) delete txFormOpen[opts.key]; }
  }
  [desc, monto].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') guardar(); }); });
  return el('div', { className: 'tx-form', 'data-tx-form': opts.key || (t ? t.id : '') }, [
    el('div', { className: 'tx-fields' }, fields),
    el('div', { className: 'form-actions' }, [
      el('button', { type: 'button', className: 'primary btn-block', text: t ? 'Guardar' : 'Agregar transacción', onclick: guardar }),
      el('button', { type: 'button', className: 'btn-text', text: 'Cancelar', onclick: function () { delete txDrafts[dkey]; if (t) editingTxId = null; else delete txFormOpen[opts.key]; renderAll(); } })
    ])
  ]);
}
function buildCuentaForm(c) {
  var n = el('input', { type: 'text', placeholder: 'Nombre (p. ej. Ahorros Pichincha)', value: c ? c.nombre : '' });
  var b = el('input', { type: 'text', placeholder: 'Banco', value: c ? c.banco : '' });
  var tp = el('select', null, CTA_TIPOS.map(function (x) { return el('option', { value: x, text: x }); }));
  tp.value = c ? c.tipo : 'Ahorros';
  var s0 = el('input', { type: 'number', step: '0.01', placeholder: '0.00', value: c ? c.saldoInicial : '' });
  function fld(l, i) { return el('div', { className: 'tx-field' }, [el('label', { text: l }), i]); }
  function guardar() { saveCuenta(c, { nombre: n.value, banco: b.value, tipo: tp.value, saldo_inicial: s0.value }); }
  return el('div', { className: 'tx-form', 'data-cuenta-form': c ? c.id : 'nueva' }, [
    el('div', { className: 'tx-fields' }, [fld('Nombre', n), fld('Banco', b), fld('Tipo', tp), fld('Saldo inicial ($)', s0)]),
    el('div', { style: 'display:flex; gap:6px;' }, [
      el('button', { type: 'button', className: 'sm primary', text: c ? 'Guardar' : 'Crear cuenta', onclick: guardar }),
      el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { if (c) editingCuentaId = null; else walletNewAcc = false; renderAll(); } })
    ])
  ]);
}

/* ---- filas ---- */
/* Fila de transacción (cuenta o calendario): al tocarla se abre el formulario para editar o eliminar. */
function txRow(t, ctaId) {
  var tr = t.tipo === 'Transferencia';
  var ef = ctaId ? txEfecto(t, ctaId) : (t.tipo === 'Ingreso' ? t.monto : t.tipo === 'Egreso' ? -t.monto : t.monto);
  var cls = tr ? 'tx-tr' : (ef >= 0 ? 'pos' : 'neg');
  var amt = tr ? '⇄ ' + fmt(t.monto) : (ef >= 0 ? '+' : '−') + fmt(Math.abs(ef));
  var sub;
  if (tr) sub = ctaId ? (t.cuentaId === ctaId ? '⇄ a ' + cuentaNombre(t.destinoId) : '⇄ desde ' + cuentaNombre(t.cuentaId)) : '⇄ ' + cuentaNombre(t.cuentaId) + ' → ' + cuentaNombre(t.destinoId);
  else {
    var tc = txCat(t);
    sub = ctaId ? (tc ? catLabel(tc) : t.tipo) : cuentaNombre(t.cuentaId) + ' · ' + (tc ? catLabel(tc) : t.tipo);
  }
  function abrir() { openTxSheet({ t: t }); }
  return el('div', { className: 'item-row tx-row' + (tr ? ' is-transfer' : '') + enterCls(t.id), 'data-tx': t.id, role: 'button', tabindex: '0', title: 'Tocar para editar o eliminar', 'aria-label': t.desc + ', ' + amt + '. Editar o eliminar',
    onclick: abrir, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } } }, [
    el('div', { className: 'item-left' }, [
      el('div', { className: 'tx-text' }, [
        el('span', { className: 'item-name', title: t.desc, text: t.desc }),
        el('span', { className: 'tx-sub', text: sub })
      ])
    ]),
    el('div', { className: 'item-right' }, [
      el('strong', { className: cls + ' num', text: amt }),
      el('span', { className: 'tx-chev', 'aria-hidden': 'true' }, [ico('chev')])
    ])
  ]);
}
var WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
function fechaLarga(iso, conAnio) {
  if (!validFecha(iso)) return 'Sin fecha';
  var d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return WEEKDAYS[d.getDay()] + ' ' + d.getDate() + ' de ' + FinDB.MESES[d.getMonth()].toLowerCase() + (conAnio ? ' de ' + d.getFullYear() : '');
}
/* Lista agrupada por fecha (más reciente primero). ctaId: efecto en esa cuenta; hlDay: fecha resaltada. */
function txGroupedList(list, ctaId, hlDay) {
  var box = el('div', { className: 'tx-list tx-groups' });
  var groups = {}, order = [];
  list.slice().sort(sortTxDesc).forEach(function (t) { var k = t.fecha || ''; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(t); });
  var hoy = todayISO();
  order.forEach(function (f) {
    var items = groups[f];
    var net = items.reduce(function (s, t) { return s + (ctaId ? txEfecto(t, ctaId) : (t.tipo === 'Ingreso' ? t.monto : t.tipo === 'Egreso' ? -t.monto : 0)); }, 0);
    net = r2(net);
    var g = el('div', { className: 'tx-group' + (hlDay && f === hlDay ? ' hl' : ''), 'data-fecha': f }, [
      el('div', { className: 'tx-group-head' }, [
        el('span', { text: f === hoy ? 'Hoy · ' + fechaLarga(f, false) : cap1(fechaLarga(f, f.slice(0, 4) !== hoy.slice(0, 4))) }),
        el('span', { className: 'num ' + (net > 0 ? 'pos' : net < 0 ? 'neg' : ''), text: net ? (net > 0 ? '+' : '−') + fmt(Math.abs(net)) : '' })
      ])
    ]);
    items.forEach(function (t) { g.appendChild(txRow(t, ctaId)); });
    box.appendChild(g);
  });
  return box;
}
function cuentaIcono(c) { return c.tipo === 'Efectivo' ? '💵' : c.tipo === 'Corriente' ? '🏛️' : c.tipo === 'Ahorros' ? '🏦' : '💼'; }

/* ---- página Billetera: total y lista de cuentas (tocar una abre su página) ---- */
function renderWallet() {
  var box = document.getElementById('walletPanel');
  if (!box || !appState) return;
  clearNode(box);
  var st = FinDB.getState();
  var cuentas = (appState.cuentas || []).slice().sort(function (a, b) { return (b.activa - a.activa) || (a.orden - b.orden) || (a.nombre < b.nombre ? -1 : 1); });
  var activas = cuentas.filter(function (c) { return c.activa; });
  var total = r2(activas.reduce(function (s, c) { return s + cuentaSaldo(c); }, 0));
  var mes = appState.activeMonth, pre = mesPrefix(mes);
  var fm = walletFlujo(appState.txs || [], pre);
  box.appendChild(el('div', { className: 'page-head wallet-head' }, [
    el('div', { className: 'page-head-txt' }, [el('h2', { text: 'Billetera' }), el('span', { className: 'page-sub', text: monthLabel(mes) })]),
    el('button', { type: 'button', className: 'sm primary', id: 'btnAddCuenta', text: walletNewAcc ? 'Cerrar' : '+ Cuenta', onclick: function () { walletNewAcc = !walletNewAcc; renderAll(); } })
  ]));
  box.appendChild(el('div', { className: 'wallet-summary' }, [
    el('div', { className: 'wallet-total' }, [
      el('span', { className: 'wallet-lbl', text: 'Efectivo disponible' }),
      el('strong', { className: 'num', id: 'walletTotal', text: fmt(total) }),
      el('span', { className: 'wallet-lbl2', text: activas.length + ' cuenta' + (activas.length === 1 ? '' : 's') + ' activa' + (activas.length === 1 ? '' : 's') })
    ]),
    el('div', { className: 'wallet-month' }, [
      el('span', { className: 'pos num', id: 'walletMesInc', text: 'Ingresos ' + fmt(fm.inc) }),
      el('span', { className: 'neg num', id: 'walletMesExp', text: 'Egresos ' + fmt(fm.exp) }),
      el('span', { className: 'wallet-lbl2', text: 'en ' + monthLabel(mes) + ' · las transferencias no cuentan' })
    ])
  ]));
  if (walletNewAcc) box.appendChild(buildCuentaForm(null));
  if (!cuentas.length && !walletNewAcc) box.appendChild(el('div', { className: 'cal-empty', text: 'Aún no hay cuentas. Usa «+ Cuenta» para agregar tu primera cuenta bancaria o efectivo.' }));
  var grid = el('div', { className: 'wallet-grid' });
  cuentas.forEach(function (c) {
    var saldo = cuentaSaldo(c), fmM = { inc: 0, exp: 0 };
    cuentaTxs(c.id).forEach(function (t) { if (t.tipo === 'Transferencia' || String(t.fecha).indexOf(pre) !== 0) return; if (t.tipo === 'Ingreso') fmM.inc += t.monto; else fmM.exp += t.monto; });
    grid.appendChild(el('button', { type: 'button', className: 'acc-card wallet-acc' + (c.activa ? '' : ' inactive') + enterCls(c.id), 'data-cuenta': c.id, 'aria-label': c.nombre + ', saldo ' + fmt(saldo) + '. Abrir cuenta', onclick: function () { navigate('cuenta', c.id); } }, [
      el('span', { className: 'acc-ic', 'aria-hidden': 'true', text: cuentaIcono(c) }),
      el('div', { className: 'wallet-acc-id' }, [
        el('span', { className: 'wallet-acc-name', text: c.nombre }),
        el('span', { className: 'wallet-acc-bank', text: [c.banco, c.tipo].filter(Boolean).join(' · ') + (c.activa ? '' : ' · inactiva') })
      ]),
      el('div', { className: 'wallet-acc-bal' }, [
        el('strong', { className: 'num' + (saldo < 0 ? ' neg' : ''), text: fmt(saldo) }),
        el('span', { className: 'wallet-acc-move num' }, [el('span', { className: 'pos', text: '+' + fmtCompact(r2(fmM.inc)) }), el('span', { text: ' / ' }), el('span', { className: 'neg', text: '−' + fmtCompact(r2(fmM.exp)) })])
      ]),
      el('span', { className: 'acc-chev', 'aria-hidden': 'true' }, [ico('chev')])
    ]));
  });
  box.appendChild(grid);
}

/* ---- página de una cuenta ---- */
var cuentaMes = {};          /* cuentaId → 'YYYY-MM' | 'todos' */
var cuentaMenuOpen = false;
function mesCorto(pre) { var m = Number(pre.slice(5, 7)); return FinDB.MESES[m - 1].slice(0, 3) + ' ' + pre.slice(0, 4); }
function renderCuentaPage() {
  var box = document.getElementById('cuentaPage');
  if (!box || !appState) return;
  if (route.page !== 'cuenta') { clearNode(box); return; }
  clearNode(box);
  var c = findCuenta(route.param);
  var back = el('button', { type: 'button', className: 'back-btn', id: 'cuentaBack', 'aria-label': 'Volver', onclick: function () { goBack('billetera'); } }, [ico('back'), el('span', { text: 'Atrás' })]);
  if (!c) {
    box.appendChild(el('div', { className: 'cuenta-top' }, [back]));
    box.appendChild(el('div', { className: 'cal-empty', text: 'Esta cuenta ya no existe.' }));
    return;
  }
  var saldo = cuentaSaldo(c), txs = cuentaTxs(c.id);
  var sel = cuentaMes[c.id] || mesPrefix(appState.activeMonth);
  var menu = el('div', { className: 'pop-menu', id: 'cuentaMenu', role: 'menu' }, [
    el('button', { type: 'button', role: 'menuitem', text: '✎ Editar cuenta', onclick: function () { cuentaMenuOpen = false; editingCuentaId = c.id; confirmDelCuentaId = null; renderAll(); } }),
    c.activa ? el('button', { type: 'button', role: 'menuitem', text: '⏸ Desactivar', onclick: function () { cuentaMenuOpen = false; setCuentaActiva(c, false); } })
      : el('button', { type: 'button', role: 'menuitem', text: '▶ Reactivar', onclick: function () { cuentaMenuOpen = false; setCuentaActiva(c, true); } }),
    el('button', { type: 'button', role: 'menuitem', className: 'danger', text: '🗑 Eliminar cuenta', onclick: function () { cuentaMenuOpen = false; confirmDelCuentaId = c.id; editingCuentaId = null; renderAll(); } })
  ]);
  menu.hidden = !cuentaMenuOpen;
  box.appendChild(el('div', { className: 'cuenta-top' }, [
    back,
    el('div', { className: 'menu-wrap' }, [
      el('button', { type: 'button', className: 'icon-btn', id: 'cuentaMenuBtn', 'aria-label': 'Opciones de la cuenta', 'aria-haspopup': 'menu', 'aria-expanded': cuentaMenuOpen ? 'true' : 'false', onclick: function (e) { e.stopPropagation(); cuentaMenuOpen = !cuentaMenuOpen; menu.hidden = !cuentaMenuOpen; this.setAttribute('aria-expanded', cuentaMenuOpen ? 'true' : 'false'); } }, [ico('more')]),
      menu
    ])
  ]));
  var fmS = { inc: 0, exp: 0 };
  txs.forEach(function (t) { if (t.tipo === 'Transferencia' || (sel !== 'todos' && String(t.fecha).indexOf(sel) !== 0)) return; if (t.cuentaId !== c.id) return; if (t.tipo === 'Ingreso') fmS.inc += t.monto; else fmS.exp += t.monto; });
  box.appendChild(el('div', { className: 'cuenta-hero' + (c.activa ? '' : ' inactive') }, [
    el('span', { className: 'wallet-lbl', text: cuentaIcono(c) + ' ' + [c.banco, c.tipo].filter(Boolean).join(' · ') + (c.activa ? '' : ' · inactiva') }),
    el('strong', { className: 'wallet-acc-name', style: 'font-size:1.15rem;', id: 'cuentaNombre', text: c.nombre }),
    el('strong', { className: 'big num' + (saldo < 0 ? ' neg' : ''), id: 'cuentaSaldo', text: fmt(saldo) }),
    el('div', { className: 'wallet-month' }, [
      el('span', { className: 'pos num', text: '+' + fmt(r2(fmS.inc)) }),
      el('span', { className: 'neg num', text: '−' + fmt(r2(fmS.exp)) }),
      el('span', { className: 'wallet-lbl2', text: (sel === 'todos' ? 'en total' : 'en ' + mesCorto(sel)) + ' · saldo inicial ' + fmt(c.saldoInicial || 0) })
    ])
  ]));
  if (editingCuentaId === c.id) box.appendChild(buildCuentaForm(c));
  if (confirmDelCuentaId === c.id) {
    var n = txs.length;
    box.appendChild(el('div', { className: 'card-inline-form', id: 'cuentaConfirm' }, [
      el('div', { style: 'font-size:0.82rem; font-weight:700;', text: n ? '«' + c.nombre + '» tiene ' + n + ' transacción(es): no se puede eliminar. ¿Desactivarla? (deja de sumar al total y no aparece en los formularios)' : '¿Eliminar la cuenta «' + c.nombre + '»?' }),
      el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [
        n ? el('button', { type: 'button', className: 'sm primary', text: 'Desactivar', onclick: function () { setCuentaActiva(c, false); } })
          : el('button', { type: 'button', className: 'sm danger', text: 'Sí, eliminar', onclick: function () { deleteCuenta(c); replaceRoute('billetera'); } }),
        el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { confirmDelCuentaId = null; renderAll(); } })
      ])
    ]));
  }
  /* tira de meses deslizable */
  var meses = {};
  txs.forEach(function (t) { if (validFecha(t.fecha)) meses[t.fecha.slice(0, 7)] = 1; });
  meses[mesPrefix(appState.activeMonth)] = 1; meses[todayISO().slice(0, 7)] = 1;
  var lista = Object.keys(meses).sort().reverse();
  if (sel !== 'todos' && !meses[sel]) sel = lista[0];
  var strip = el('div', { className: 'month-strip', id: 'cuentaMeses', role: 'tablist', 'aria-label': 'Mes' });
  strip.appendChild(el('button', { type: 'button', role: 'tab', className: 'chip' + (sel === 'todos' ? ' active' : ''), 'data-mes': 'todos', 'aria-selected': sel === 'todos' ? 'true' : 'false', text: 'Todos (' + txs.length + ')', onclick: function () { cuentaMes[c.id] = 'todos'; renderCuentaPage(); } }));
  lista.forEach(function (pre) {
    strip.appendChild(el('button', { type: 'button', role: 'tab', className: 'chip' + (sel === pre ? ' active' : ''), 'data-mes': pre, 'aria-selected': sel === pre ? 'true' : 'false', text: mesCorto(pre), onclick: function () { cuentaMes[c.id] = pre; renderCuentaPage(); } }));
  });
  box.appendChild(strip);
  var shown = txs.filter(function (t) { return sel === 'todos' || String(t.fecha).indexOf(sel) === 0; });
  if (!shown.length) box.appendChild(el('div', { className: 'cal-empty', text: sel === 'todos' ? 'Sin movimientos en esta cuenta' : 'Sin movimientos en ' + mesCorto(sel) }));
  else box.appendChild(txGroupedList(shown, c.id));
  /* deja el mes elegido a la vista en la tira */
  var act = strip.querySelector('.chip.active');
  if (act && act.scrollIntoView) setTimeout(function () { var r = act.getBoundingClientRect(), s = strip.getBoundingClientRect(); if (r.left < s.left || r.right > s.right) strip.scrollLeft += r.left - s.left - 8; }, 0);
}

/* ---- hoja inferior para crear / editar transacciones ---- */
var txSheet = null;          /* {key, opts} nueva · {t} edición */
function openTxSheet(opts) {
  if (!appState) return;
  if (opts.t) { editingTxId = opts.t.id; delete txDrafts['e:' + opts.t.id]; txSheet = { t: opts.t, opts: opts, confirmDel: false }; }
  else {
    if (!(appState.cuentas || []).some(function (c) { return c.activa; })) { showToast('Primero agrega una cuenta en la Billetera.', false); navigate('billetera'); return; }
    delete txDrafts[opts.key]; txFormOpen[opts.key] = true; txSheet = { key: opts.key, opts: opts };
  }
  renderTxSheet();
}
function txSheetVisible() {
  if (!txSheet || !appState) return false;
  if (txSheet.t) return editingTxId === txSheet.t.id && (appState.txs || []).some(function (x) { return x.id === txSheet.t.id; });
  return !!txFormOpen[txSheet.key];
}
function closeTxSheet() {
  if (!txSheet) return;
  if (txSheet.t) { if (editingTxId === txSheet.t.id) editingTxId = null; delete txDrafts['e:' + txSheet.t.id]; }
  else { delete txFormOpen[txSheet.key]; delete txDrafts[txSheet.key]; }
  renderTxSheet();
}
function renderTxSheet() {
  var ov = document.getElementById('txSheet');
  if (!ov) return;
  if (!txSheetVisible()) {
    txSheet = null;
    document.body.classList.remove('sheet-open');
    if (!ov.hidden && !ov.classList.contains('closing')) {
      ov.classList.add('closing');
      setTimeout(function () { if (!txSheetVisible()) { ov.hidden = true; ov.classList.remove('closing'); clearNode(ov); } }, 200);
    }
    return;
  }
  var S = txSheet, t = S.t;
  var reopen = !ov.hidden && !ov.classList.contains('closing');
  ov.classList.remove('closing');
  clearNode(ov);
  var title = t ? 'Editar movimiento' : (S.opts.cuentaId ? 'Nuevo movimiento · ' + cuentaNombre(S.opts.cuentaId) : S.opts.fecha ? 'Nuevo movimiento · ' + fmtDate(S.opts.fecha) : 'Nuevo movimiento');
  var kids = [
    el('div', { className: 'sheet-grip', 'aria-hidden': 'true' }),
    el('div', { className: 'sheet-head' }, [el('strong', { text: title }), el('button', { type: 'button', className: 'icon-btn', id: 'txSheetClose', 'aria-label': 'Cerrar', title: 'Cerrar', onclick: closeTxSheet }, [ico('x')])]),
    buildTxForm(t ? { t: t } : S.opts)
  ];
  if (t) {
    kids.push(S.confirmDel
      ? el('div', { className: 'card-inline-form', id: 'txDelConfirm' }, [
        el('div', { style: 'font-size:0.82rem; font-weight:700;', text: '¿Eliminar «' + t.desc + '» (' + fmt(t.monto) + ')?' }),
        el('div', { style: 'display:flex; gap:6px;' }, [
          el('button', { type: 'button', className: 'sm danger', id: 'txDelYes', text: 'Sí, eliminar', onclick: function () {
            editingTxId = null; renderTxSheet();
            var rows = [].slice.call(document.querySelectorAll('[data-tx="' + t.id + '"]'));
            animateOut(rows, function () { deleteTx(t); });
          } }),
          el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { S.confirmDel = false; renderTxSheet(); } })
        ])
      ])
      : el('button', { type: 'button', className: 'sm danger', id: 'txDelBtn', style: 'align-self:flex-start;', text: '🗑 Eliminar movimiento', onclick: function () { S.confirmDel = true; renderTxSheet(); } }));
  }
  var sheet = el('div', { className: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, kids);
  if (reopen) sheet.style.animation = 'none';
  ov.appendChild(sheet);
  if (ov.hidden) {
    ov.hidden = false;
    setTimeout(function () { var f = sheet.querySelector('input[placeholder="Monto"]'); if (f && !t && window.innerWidth > 768) f.focus({ preventScroll: true }); }, 60);
  }
  document.body.classList.add('sheet-open');
}

/* =========================================================
   PRESUPUESTO · categorías y subcategorías (pestaña Categorias; padre_id vacío = principal).
   Transacciones.categoria guarda el id (cat-…). Un texto viejo se mapea por nombre (sin mayúsculas
   ni acentos); si no coincide va a «Sin categoría». Lo real = transacciones del mes visible:
   Egreso → Gasto, Ingreso → Ingreso; las transferencias no cuentan. Principal = directas + Σ subcategorías.
   ========================================================= */
var EMOJI_SUG = ['🏠', '💡', '🛒', '🍔', '🚗', '🩺', '🛡️', '💳', '🏦', '🌳', '📚', '🧹', '👕', '🎬', '🔁', '🎁',
  '💼', '📦', '🤝', '🚀', '🛍️', '💰', '✈️', '☕', '⛽', '🐶', '🎮', '💊', '📱', '🏷️'];
var presNew = false, presNewSub = null, presEditId = null, presConfirmDel = null, presOpen = {}, presShowInactive = {};
var catPicker = null;   /* {dkey, tipo: 'Gasto'|'Ingreso', parentId, nuevo: null|'main'|'sub', nombre, icono} */

function catTipoDeTx(t) { return t.tipo === 'Ingreso' ? 'Ingreso' : (t.tipo === 'Egreso' ? 'Gasto' : null); }
function catById(id) { return (appState.categorias || []).filter(function (c) { return c.id === id; })[0] || null; }
function catOrden(a, b) { return (a.orden - b.orden) || (a.nombre < b.nombre ? -1 : 1); }
function catMains(tipo) { return (appState.categorias || []).filter(function (c) { return c.tipo === tipo && !c.padreId; }).sort(catOrden); }
function catSubs(pid) { return (appState.categorias || []).filter(function (c) { return c.padreId === pid; }).sort(catOrden); }
function catIcon(c) { if (c.icono) return c.icono; var p = c.padreId ? catById(c.padreId) : null; return (p && p.icono) || '🏷️'; }
function catLabel(c) { return catIcon(c) + ' ' + c.nombre; }
/* id conocido (del tipo) → esa categoría; texto viejo → por nombre (principal primero, activa primero); si no, null. */
function resolveCat(val, tipo) {
  val = String(val == null ? '' : val).trim();
  if (!val || !tipo) return null;
  var c = catById(val);
  if (c) return c.tipo === tipo ? c : null;
  var n = normTxt(val);
  var cand = (appState.categorias || []).filter(function (x) { return x.tipo === tipo && normTxt(x.nombre) === n; });
  cand.sort(function (a, b) { return (!!a.padreId - !!b.padreId) || (b.activa - a.activa) || catOrden(a, b); });
  return cand[0] || null;
}
function txCat(t) { var ct = catTipoDeTx(t); return ct ? resolveCat(t.categoria, ct) : null; }
function catTxs(c) { return (appState.txs || []).filter(function (t) { return txCat(t) === c; }); }
function findCatDup(nombre, tipo, padreId, exceptId) {
  var n = normTxt(nombre);
  return (appState.categorias || []).filter(function (c) { return c.id !== exceptId && c.tipo === tipo && (c.padreId || '') === (padreId || '') && normTxt(c.nombre) === n; })[0] || null;
}
/* Real del mes: directo por categoría, total de la principal (directo + subcategorías) y «Sin categoría». */
function presResumen(mesId) {
  var pre = mesPrefix(mesId) + '-', directo = {}, total = {}, sin = { Gasto: { monto: 0, n: 0 }, Ingreso: { monto: 0, n: 0 } };
  (appState.categorias || []).forEach(function (c) { directo[c.id] = 0; total[c.id] = 0; });
  (appState.txs || []).forEach(function (t) {
    var ct = catTipoDeTx(t);
    if (!ct || String(t.fecha).indexOf(pre) !== 0) return;
    var c = resolveCat(t.categoria, ct);
    if (c) { directo[c.id] += t.monto; total[c.id] += t.monto; if (c.padreId && c.padreId in total) total[c.padreId] += t.monto; }
    else { sin[ct].monto += t.monto; sin[ct].n++; }
  });
  Object.keys(directo).forEach(function (k) { directo[k] = r2(directo[k]); total[k] = r2(total[k]); });
  sin.Gasto.monto = r2(sin.Gasto.monto); sin.Ingreso.monto = r2(sin.Ingreso.monto);
  return { directo: directo, total: total, sin: sin };
}
/* Presupuesto que se usa para la principal: el suyo o, si no tiene, Σ presupuestos de sus subcategorías activas. */
function presEfectivo(c) {
  if (c.presupuesto > 0) return c.presupuesto;
  if (c.padreId) return 0;
  return r2(catSubs(c.id).reduce(function (s, x) { return s + (x.activa && x.presupuesto > 0 ? x.presupuesto : 0); }, 0));
}
/* Color de la barra: verde; ámbar desde 80 %; rojo al pasarse (solo gastos). */
function presBarClase(tipo, real, presu) {
  if (!(presu > 0)) return '';
  var pct = real / presu * 100;
  if (tipo === 'Gasto' && pct > 100) return 'crimson';
  return pct >= 80 && !(tipo === 'Ingreso' && pct >= 100) ? 'amber' : '';
}
function parsePresu(v) {
  var s = String(v == null ? '' : v).trim();
  if (s === '') return null;
  var n = parseNum(s);
  return isFinite(n) && n >= 0 ? r2(n) : NaN;
}

/* ---- escritura ---- */
function nuevaCategoria(v) {
  var id = uid('cat-');
  var orden = (appState.categorias || []).reduce(function (m, x) { return Math.max(m, x.orden || 0); }, 0) + 1;
  var c = { id: id, nombre: v.nombre, tipo: v.tipo, padreId: v.padreId || '', icono: v.icono || '', presupuesto: v.presupuesto == null ? null : v.presupuesto, activa: true, orden: orden };
  appState.categorias.push(c);
  var p = c.padreId ? catById(c.padreId) : null;
  var t = (p ? 'Subcategoría agregada: ' + p.nombre + ' › ' : 'Categoría agregada: ') + (c.icono ? c.icono + ' ' : '') + c.nombre + ' (' + c.tipo + (c.presupuesto != null ? ', presupuesto ' + fmt(c.presupuesto) : '') + ')';
  saveChange(t, function () {
    return FinDB.addRow('Categorias', { id: id, nombre: c.nombre, tipo: c.tipo, padre_id: c.padreId, icono: c.icono, presupuesto: c.presupuesto == null ? '' : c.presupuesto, activa: true, orden: orden }, { texto: t });
  });
  return c;
}
function valCat(c, v) {
  var nombre = String(v.nombre || '').trim().replace(/\s+/g, ' ');
  var padre = v.padreId ? catById(v.padreId) : null;
  var tipo = padre ? padre.tipo : (v.tipo === 'Ingreso' ? 'Ingreso' : 'Gasto');
  var presu = parsePresu(v.presupuesto);
  if (!nombre) return { err: 'Indica el nombre de la categoría.' };
  if (presu !== presu) return { err: 'El presupuesto debe ser un número (o vacío).' };
  if (v.padreId && (!padre || padre.padreId || (c && padre.id === c.id))) return { err: 'Elige una categoría principal válida.' };
  if (findCatDup(nombre, tipo, padre ? padre.id : '', c ? c.id : null)) return { err: 'Ya existe «' + nombre + '» ahí.' };
  return { nombre: nombre, tipo: tipo, padreId: padre ? padre.id : '', icono: String(v.icono || '').trim(), presupuesto: presu };
}
function saveCategoria(c, v) {
  var r = valCat(c, v);
  if (r.err) { showToast(r.err, false); return false; }
  if (!c) { nuevaCategoria(r); presNew = false; presNewSub = null; if (r.padreId) presOpen[r.padreId] = true; return true; }
  var hijos = catSubs(c.id);
  if (r.padreId && hijos.length) { showToast('«' + c.nombre + '» tiene subcategorías: no puede ser subcategoría.', false); return false; }
  if (r.tipo !== c.tipo && (catTxs(c).length || hijos.length)) { showToast('«' + c.nombre + '» tiene transacciones o subcategorías: no se puede cambiar de tipo.', false); return false; }
  c.nombre = r.nombre; c.tipo = r.tipo; c.padreId = r.padreId; c.icono = r.icono; c.presupuesto = r.presupuesto; presEditId = null;
  var tx = 'Categoría editada: ' + (r.icono ? r.icono + ' ' : '') + r.nombre + ' (' + r.tipo + (r.padreId ? ', en ' + catById(r.padreId).nombre : '') + ', ' + (r.presupuesto != null ? 'presupuesto ' + fmt(r.presupuesto) : 'sin presupuesto') + ')';
  saveChange(tx, function () {
    return FinDB.updateRow('Categorias', c.id, { nombre: r.nombre, tipo: r.tipo, padre_id: r.padreId, icono: r.icono, presupuesto: r.presupuesto == null ? '' : r.presupuesto }, { texto: tx });
  });
  return true;
}
function setPresupuesto(c, val) {
  var presu = parsePresu(val);
  if (presu !== presu) { showToast('El presupuesto debe ser un número (o vacío).', false); renderAll(); return; }
  if (presu === c.presupuesto) return;
  c.presupuesto = presu;
  var t = 'Presupuesto de ' + c.nombre + ': ' + (presu != null ? fmt(presu) : 'sin presupuesto');
  saveChange(t, function () { return FinDB.updateRow('Categorias', c.id, { presupuesto: presu == null ? '' : presu }, { texto: t }); });
}
function setCategoriaActiva(c, activa) {
  c.activa = activa; presConfirmDel = null;
  var t = (activa ? 'Categoría reactivada: ' : 'Categoría desactivada: ') + c.nombre;
  saveChange(t, function () { return FinDB.updateRow('Categorias', c.id, { activa: activa }, { texto: t }); });
}
function deleteCategoria(c) {
  if (catTxs(c).length || catSubs(c.id).length) { showToast('«' + c.nombre + '» tiene transacciones o subcategorías: no se puede eliminar. Puedes desactivarla.', false); return; }
  appState.categorias = appState.categorias.filter(function (x) { return x.id !== c.id; });
  presConfirmDel = null;
  var t = 'Categoría eliminada: ' + c.nombre;
  saveChange(t, function () { return FinDB.deleteRow('Categorias', c.id, { texto: t }); });
}

/* ---- ícono: input + paleta de sugerencias ---- */
function buildIconField(initial, onSet) {
  var inp = el('input', { type: 'text', className: 'icon-input', maxlength: '8', placeholder: '🏷️', 'aria-label': 'Ícono', value: initial || '' });
  inp.addEventListener('input', function () { if (onSet) onSet(inp.value); });
  var pal = el('div', { className: 'emoji-pal' }, EMOJI_SUG.map(function (e) {
    return el('button', { type: 'button', className: 'emoji-opt', text: e, title: e, onclick: function () { inp.value = e; if (onSet) onSet(e); } });
  }));
  return { node: el('div', { className: 'icon-field' }, [inp, pal]), input: inp };
}

/* ---- vista Presupuesto ---- */
function buildCatForm(c, padreFijo) {
  var esSub = c ? !!c.padreId : !!padreFijo;
  var n = el('input', { type: 'text', placeholder: esSub ? 'Nombre (p. ej. Netflix)' : 'Nombre (p. ej. Mascotas)', 'aria-label': 'Nombre de la categoría', value: c ? c.nombre : '' });
  var tp = el('select', { 'aria-label': 'Tipo de categoría' }, ['Gasto', 'Ingreso'].map(function (x) { return el('option', { value: x, text: x }); }));
  tp.value = c ? c.tipo : (padreFijo ? padreFijo.tipo : 'Gasto');
  var padreSel = el('select', { 'aria-label': 'Categoría principal' });
  function fillPadre() {
    clearNode(padreSel);
    padreSel.appendChild(el('option', { value: '', text: '— Principal —' }));
    catMains(tp.value).forEach(function (m) { if (!c || m.id !== c.id) padreSel.appendChild(el('option', { value: m.id, text: catLabel(m) })); });
    var want = c ? c.padreId : (padreFijo ? padreFijo.id : '');
    padreSel.value = want && catById(want) && catById(want).tipo === tp.value ? want : '';
  }
  fillPadre();
  tp.addEventListener('change', fillPadre);
  var ic = buildIconField(c ? c.icono : '');
  var pr = el('input', { type: 'number', step: '0.01', min: '0', placeholder: 'Opcional', 'aria-label': 'Presupuesto mensual', value: c && c.presupuesto != null ? c.presupuesto : '' });
  function fld(l, i, cls) { return el('div', { className: 'tx-field' + (cls ? ' ' + cls : '') }, [el('label', { text: l }), i]); }
  function guardar() { saveCategoria(c, { nombre: n.value, tipo: tp.value, padreId: padreSel.value, icono: ic.input.value, presupuesto: pr.value }); }
  [n, pr].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') guardar(); }); });
  var fields = [fld('Nombre', n, 'wide')];
  if (!padreFijo) fields.push(fld('Tipo', tp), fld('Dentro de', padreSel));
  fields.push(fld('Presupuesto mensual ($)', pr), fld('Ícono', ic.node, 'full'));
  return el('div', { className: 'tx-form', 'data-cat-form': c ? c.id : (padreFijo ? 'sub-' + padreFijo.id : 'nueva') }, [
    padreFijo ? el('div', { className: 'wallet-lbl2', text: 'Nueva subcategoría en ' + catLabel(padreFijo) }) : null,
    el('div', { className: 'tx-fields' }, fields),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [
      el('button', { type: 'button', className: 'sm primary', text: c ? 'Guardar' : (padreFijo ? 'Crear subcategoría' : 'Crear categoría'), onclick: guardar }),
      el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { if (c) presEditId = null; else { presNew = false; presNewSub = null; } renderAll(); } })
    ])
  ]);
}
function presBar(tipo, real, presu) {
  var pct = presu > 0 ? real / presu * 100 : 0;
  var resto = r2(presu - real);
  var txt = Math.round(pct) + ' %' + (tipo === 'Gasto'
    ? (resto >= 0 ? ' · quedan ' + fmt(resto) : ' · excedido ' + fmt(-resto))
    : (resto > 0 ? ' · faltan ' + fmt(resto) : ' · meta cumplida'));
  return el('div', { className: 'pres-bar' }, [
    el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill ' + presBarClase(tipo, real, presu), style: 'width:' + Math.min(100, Math.max(0, pct)) + '%' })]),
    el('span', { className: 'pres-pct num' + (tipo === 'Gasto' && pct > 100 ? ' neg' : ''), text: txt })
  ]);
}
function presRow(c, res) {
  var esSub = !!c.padreId;
  if (presEditId === c.id) return el('div', { className: 'pres-row editing' + (esSub ? ' pres-sub' : ''), 'data-cat': c.id }, [buildCatForm(c)]);
  var real = esSub ? res.directo[c.id] || 0 : res.total[c.id] || 0;
  var subs = esSub ? [] : catSubs(c.id);
  var open = !!presOpen[c.id];
  var efect = presEfectivo(c);
  var sumSubs = !esSub && !(c.presupuesto > 0) && efect > 0;
  var presInp = el('input', { type: 'number', step: '0.01', min: '0', className: 'pres-input', placeholder: sumSubs ? 'Σ ' + fmtCompact(efect) : 'Presupuesto', 'aria-label': 'Presupuesto de ' + c.nombre, 'data-pres': c.id, value: c.presupuesto != null ? c.presupuesto : '' });
  presInp.addEventListener('change', function () { setPresupuesto(c, presInp.value); });
  presInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') presInp.blur(); });
  var nameKids = [el('span', { className: 'pres-ic', text: catIcon(c) }), el('span', { className: 'pres-name', title: c.nombre, text: c.nombre })];
  if (subs.length) nameKids.push(el('span', { className: 'pres-nsubs', text: subs.length + ' sub' }));
  /* el nombre (con el número de subcategorías) muestra u oculta las subcategorías; el único chevrón, a la derecha, despliega presupuesto y acciones */
  var nameNode = subs.length
    ? el('button', { type: 'button', className: 'pres-name-btn', 'aria-expanded': open ? 'true' : 'false', 'aria-label': (open ? 'Ocultar' : 'Ver') + ' subcategorías de ' + c.nombre, 'data-cat-toggle': c.id, onclick: function () { presOpen[c.id] = !open; renderAll(); } }, nameKids)
    : el('div', { className: 'pres-name-wrap' }, nameKids);
  var headKids = [el('div', { className: 'pres-row-top' }, [
    nameNode,
    el('strong', { className: 'pres-real num ' + (real > 0 ? (c.tipo === 'Gasto' ? 'neg' : 'pos') : ''), text: fmt(real) })
  ])];
  var kids = [];
  kids.push(el('div', { className: 'pres-row-ctrl' }, [
    el('span', { className: 'pres-de', text: c.tipo === 'Gasto' ? 'presupuesto' : 'esperado' }),
    presInp,
    c.activa ? null : el('span', { className: 'wallet-lbl2', text: 'inactiva' }),
    el('div', { className: 'pres-actions' }, [
      !esSub && c.activa ? el('button', { type: 'button', className: 'sm', title: 'Nueva subcategoría', 'data-add-sub': c.id, text: '+ Sub', onclick: function () { presNewSub = c.id; presOpen[c.id] = true; presNew = false; renderAll(); } }) : null,
      el('button', { type: 'button', className: 'sm', title: 'Editar (nombre, ícono, presupuesto)', 'data-edit-cat': c.id, text: '✎', onclick: function () { presEditId = c.id; presConfirmDel = null; renderAll(); } }),
      c.activa ? el('button', { type: 'button', className: 'sm danger', title: 'Eliminar o desactivar', 'data-del-cat': c.id, text: '×', onclick: function () { presConfirmDel = c.id; renderAll(); } })
        : el('button', { type: 'button', className: 'sm', text: 'Reactivar', onclick: function () { setCategoriaActiva(c, true); } })
    ])
  ]));
  if (efect > 0) headKids.push(presBar(c.tipo, real, efect));
  if (!esSub && subs.length && (res.directo[c.id] || 0) > 0) kids.push(el('span', { className: 'wallet-lbl2', text: 'Directo en «' + c.nombre + '»: ' + fmt(res.directo[c.id]) }));
  kids.push(presTxBox(presTxsMes(c), monthLabel(appState.activeMonth)));
  if (presConfirmDel === c.id) {
    var n = catTxs(c).length, ns = subs.length;
    var bloqueo = n || ns;
    var msg = bloqueo ? '«' + c.nombre + '» tiene ' + [n ? n + ' transacción(es)' : '', ns ? ns + ' subcategoría(s)' : ''].filter(Boolean).join(' y ') + ': no se puede eliminar. ¿Desactivarla? (deja de aparecer al elegir categoría)' : '¿Eliminar «' + c.nombre + '»?';
    kids.push(el('div', { className: 'card-inline-form pres-confirm' }, [
      el('div', { style: 'font-size:0.82rem; font-weight:700;', text: msg }),
      el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [
        bloqueo ? el('button', { type: 'button', className: 'sm primary', text: 'Desactivar', onclick: function () { setCategoriaActiva(c, false); } })
          : el('button', { type: 'button', className: 'sm danger', text: 'Sí, eliminar', onclick: function () { deleteCategoria(c); } }),
        el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { presConfirmDel = null; renderAll(); } })
      ])
    ]));
  }
  /* fila compacta: nombre, real y barra; al tocarla se despliegan presupuesto y acciones */
  if (presConfirmDel === c.id) cxOpen['pres:' + c.id] = true;
  var row = cx('pres:' + c.id, { className: 'pres-row' + (esSub ? ' pres-sub' : '') + (c.activa ? '' : ' inactive') + enterCls(c.id), headClass: 'pres-head', attrs: { 'data-cat': c.id },
    label: c.nombre + ', ' + fmt(real), head: [el('div', { className: 'pres-head-main' }, headKids)], body: kids });
  if (esSub) return row;
  var grupo = el('div', { className: 'pres-group' + (open ? ' open' : ''), 'data-cat-group': c.id }, [row]);
  if (open) {
    var lista = el('div', { className: 'pres-subs' });
    subs.forEach(function (sc) { lista.appendChild(presRow(sc, res)); });
    if (presNewSub === c.id) lista.appendChild(buildCatForm(null, c));
    grupo.appendChild(lista);
  } else if (presNewSub === c.id) grupo.appendChild(buildCatForm(null, c));
  return grupo;
}
/* Transacciones del mes visible de una categoría (la principal incluye las de sus subcategorías);
   con c = null, las de ese tipo sin categoría (o con una que no existe). */
function presTxsMes(c, tipo) {
  var pre = mesPrefix(appState.activeMonth) + '-';
  return (appState.txs || []).filter(function (t) {
    var ct = catTipoDeTx(t);
    if (!ct || String(t.fecha).indexOf(pre) !== 0) return false;
    var tc = txCat(t);
    if (!c) return ct === tipo && !tc;
    return tc === c || (!c.padreId && !!tc && tc.padreId === c.id);
  });
}
function presTxBox(list, mesTxt) {
  return el('div', { className: 'pres-txs' }, [
    el('span', { className: 'wallet-lbl2', text: list.length ? list.length + (list.length === 1 ? ' transacción' : ' transacciones') + ' en ' + mesTxt + ' · toca una para editarla o cambiar su categoría' : 'Sin transacciones en ' + mesTxt }),
    list.length ? txGroupedList(list, null) : null
  ]);
}
function presColumna(tipo, res) {
  var mains = catMains(tipo), act = mains.filter(function (c) { return c.activa; }), inact = mains.filter(function (c) { return !c.activa; });
  var col = el('div', { className: 'pres-col', 'data-pres-col': tipo });
  col.appendChild(el('div', { className: 'pres-col-title' }, [
    el('span', { text: tipo === 'Gasto' ? 'Gastos' : 'Ingresos' }),
    el('span', { className: 'wallet-lbl2', text: act.length + ' categoría' + (act.length === 1 ? '' : 's') })
  ]));
  var titleNode = col.firstChild;
  col = el('div', { className: 'list-card pres-list' });
  var colWrap = el('div', { className: 'pres-col', 'data-pres-col': tipo }, [titleNode, col]);
  if (!act.length) col.appendChild(el('div', { className: 'cal-empty', text: 'Sin categorías activas' }));
  act.forEach(function (c) { col.appendChild(presRow(c, res)); });
  var sin = res.sin[tipo];
  if (sin.n) {
    /* tocarla despliega las transacciones sin categoría del mes */
    col.appendChild(cx('pres:sin-' + tipo, { className: 'pres-row pres-sin', headClass: 'pres-head', attrs: { 'data-cat': 'sin-' + tipo }, label: 'Sin categoría, ' + fmt(sin.monto),
      head: [el('div', { className: 'pres-head-main' }, [
        el('div', { className: 'pres-row-top' }, [
          el('div', { className: 'pres-name-wrap' }, [el('span', { className: 'pres-ic', text: '🏷️' }), el('span', { className: 'pres-name', text: 'Sin categoría' })]),
          el('strong', { className: 'pres-real num ' + (tipo === 'Gasto' ? 'neg' : 'pos'), text: fmt(sin.monto) })
        ]),
        el('span', { className: 'wallet-lbl2', text: sin.n + (sin.n === 1 ? ' transacción' : ' transacciones') + ' sin categoría o con una que no existe' })
      ])],
      body: [presTxBox(presTxsMes(null, tipo), monthLabel(appState.activeMonth))] }));
  }
  if (inact.length) {
    var open = !!presShowInactive[tipo];
    col.appendChild(el('button', { type: 'button', className: 'sm pres-toggle', text: (open ? 'Ocultar' : 'Ver') + ' inactivas (' + inact.length + ')', onclick: function () { presShowInactive[tipo] = !open; renderAll(); } }));
    if (open) inact.forEach(function (c) { col.appendChild(presRow(c, res)); });
  }
  return colWrap;
}
function renderPresupuesto() {
  var box = document.getElementById('presPanel');
  if (!box || !appState) return;
  clearNode(box);
  var mes = appState.activeMonth, res = presResumen(mes);
  function tot(tipo) {
    var real = res.sin[tipo].monto, presu = 0;
    catMains(tipo).forEach(function (c) { real += res.total[c.id] || 0; if (c.activa) presu += presEfectivo(c); });
    return { real: r2(real), presu: r2(presu) };
  }
  box.appendChild(el('div', { className: 'page-head' }, [
    el('div', { className: 'page-head-txt' }, [el('h2', { text: 'Presupuesto' }), el('span', { className: 'page-sub', id: 'presMes', text: monthLabel(mes) })]),
    el('button', { type: 'button', className: 'sm primary', id: 'btnAddCat', text: '+ Categoría', onclick: function () { presNew = !presNew; presNewSub = null; renderAll(); } })
  ]));
  function totBox(tipo, o) {
    var gasto = tipo === 'Gasto';
    return el('div', { className: 'pres-total', id: gasto ? 'presTotGasto' : 'presTotIngreso' }, [
      el('span', { className: 'wallet-lbl', text: gasto ? 'Gastado vs presupuestado' : 'Ingresado vs esperado' }),
      el('div', { className: 'pres-total-vals' }, [
        el('strong', { className: 'num ' + (gasto ? 'neg' : 'pos'), text: fmt(o.real) }),
        el('span', { className: 'wallet-lbl2 num', text: o.presu > 0 ? 'de ' + fmt(o.presu) : 'sin presupuesto' })
      ]),
      o.presu > 0 ? presBar(tipo, o.real, o.presu) : null
    ]);
  }
  box.appendChild(el('div', { className: 'pres-totals' }, [totBox('Gasto', tot('Gasto')), totBox('Ingreso', tot('Ingreso'))]));
  box.appendChild(helpTip('Cómo se calcula', 'Lo real sale de las transacciones de tu billetera en ' + monthLabel(mes) + ' (las transferencias no cuentan). Toca el nombre de una categoría para ver sus subcategorías y la flecha para su presupuesto, acciones y transacciones del mes.'));
  if (presNew) box.appendChild(buildCatForm(null));
  box.appendChild(el('div', { className: 'pres-cols' }, [presColumna('Gasto', res), presColumna('Ingreso', res)]));
}

/* ---- selector de categoría (modal) para el formulario de transacción ---- */
function openCatPicker(dkey) {
  var d = txDrafts[dkey];
  if (!d) return;
  var tipo = catTipoDeTx({ tipo: d.tipo }) || 'Gasto';
  var cur = resolveCat(d.cat, tipo);
  catPicker = { dkey: dkey, tipo: tipo, parentId: cur ? (cur.padreId || cur.id) : null, nuevo: null, nombre: '', icono: '' };
  renderCatPicker();
}
function closeCatPicker() { catPicker = null; renderCatPicker(); }
function pickCat(c) {
  var d = catPicker && txDrafts[catPicker.dkey];
  catPicker = null;
  if (d) { d.cat = c.id; d.tipo = c.tipo === 'Ingreso' ? 'Ingreso' : 'Egreso'; }
  renderAll();
  renderCatPicker();
}
function pickerSetTipo(tipo) {
  if (!catPicker || catPicker.tipo === tipo) return;
  catPicker.tipo = tipo; catPicker.parentId = null; catPicker.nuevo = null;
  var d = txDrafts[catPicker.dkey];
  if (d) {
    var antes = resolveCat(d.cat, catTipoDeTx({ tipo: d.tipo }));
    d.tipo = tipo === 'Ingreso' ? 'Ingreso' : 'Egreso';
    if (antes && antes.tipo !== tipo) d.cat = '';
  }
  renderAll();
  renderCatPicker();
}
function pickerCrear() {
  var P = catPicker;
  var padre = P.nuevo === 'sub' ? catById(P.parentId) : null;
  var r = valCat(null, { nombre: P.nombre, tipo: P.tipo, padreId: padre ? padre.id : '', icono: P.icono, presupuesto: '' });
  if (r.err) { showToast(r.err, false); return; }
  pickCat(nuevaCategoria(r));
}
function renderCatPicker() {
  var ov = document.getElementById('catPicker');
  if (!ov) {
    ov = el('div', { id: 'catPicker', className: 'cat-picker-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Elegir categoría' });
    ov.addEventListener('click', function (e) { if (e.target === ov) closeCatPicker(); });
    document.body.appendChild(ov);
  }
  var prevSheet = ov.querySelector('.cat-picker'), prevTop = prevSheet ? prevSheet.scrollTop : 0;
  clearNode(ov);
  var P = catPicker;
  if (!P || !appState || !txDrafts[P.dkey]) { catPicker = null; ov.hidden = true; document.body.classList.remove('picker-open'); return; }
  ov.hidden = false; document.body.classList.add('picker-open');
  var d = txDrafts[P.dkey];
  var cur = resolveCat(d.cat, P.tipo);
  function tile(c, onclick, extra) {
    return el('button', { type: 'button', className: 'cat-tile' + (extra || '') + (cur && cur.id === c.id ? ' chosen' : ''), 'data-pick': c.id, onclick: onclick }, [
      el('span', { className: 'cat-tile-ic', text: catIcon(c) }), el('span', { className: 'cat-tile-name', text: c.nombre })
    ]);
  }
  function nuevoTile(modo) {
    return el('button', { type: 'button', className: 'cat-tile cat-tile-new' + (P.nuevo === modo ? ' active' : ''), 'data-pick-new': modo, onclick: function () { P.nuevo = P.nuevo === modo ? null : modo; P.nombre = ''; P.icono = ''; renderCatPicker(); } }, [
      el('span', { className: 'cat-tile-ic', text: '＋' }), el('span', { className: 'cat-tile-name', text: 'Nueva' })
    ]);
  }
  function nuevoForm(modo) {
    if (P.nuevo !== modo) return null;
    var n = el('input', { type: 'text', placeholder: modo === 'sub' ? 'Nombre de la subcategoría' : 'Nombre de la categoría', 'aria-label': 'Nombre nueva categoría', value: P.nombre });
    n.addEventListener('input', function () { P.nombre = n.value; });
    n.addEventListener('keydown', function (e) { if (e.key === 'Enter') pickerCrear(); });
    var ic = buildIconField(P.icono, function (v) { P.icono = v; });
    setTimeout(function () { n.focus({ preventScroll: true }); }, 20);
    return el('div', { className: 'tx-form cat-new-form', 'data-picker-form': modo }, [
      el('div', { className: 'wallet-lbl2', text: modo === 'sub' ? 'Nueva subcategoría en ' + catLabel(catById(P.parentId)) : 'Nueva categoría de ' + (P.tipo === 'Gasto' ? 'egresos' : 'ingresos') }),
      n, ic.node,
      el('div', { style: 'display:flex; gap:6px;' }, [
        el('button', { type: 'button', className: 'sm primary', text: 'Crear y elegir', 'data-picker-create': modo, onclick: pickerCrear }),
        el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { P.nuevo = null; renderCatPicker(); } })
      ])
    ]);
  }
  var mains = catMains(P.tipo).filter(function (c) { return c.activa; });
  var grid = el('div', { className: 'cat-grid', 'data-picker-grid': 'main' });
  mains.forEach(function (c) {
    var subs = catSubs(c.id).filter(function (x) { return x.activa; });
    grid.appendChild(tile(c, function () {
      if (!subs.length) { pickCat(c); return; }
      P.parentId = P.parentId === c.id ? null : c.id; P.scrollSub = !!P.parentId; if (P.nuevo === 'sub') P.nuevo = null; renderCatPicker();
    }, P.parentId === c.id ? ' open' : ''));
  });
  grid.appendChild(nuevoTile('main'));
  var kids = [
    el('div', { className: 'cat-picker-head' }, [
      el('strong', { text: 'Elegir categoría' }),
      el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Cerrar', title: 'Cerrar', id: 'catPickerClose', onclick: closeCatPicker }, [ico('x')])
    ]),
    el('div', { className: 'seg-toggle', role: 'tablist' }, [['Gasto', 'Egresos'], ['Ingreso', 'Ingresos']].map(function (x) {
      return el('button', { type: 'button', role: 'tab', className: 'seg-btn' + (P.tipo === x[0] ? ' active' : ''), 'aria-selected': P.tipo === x[0] ? 'true' : 'false', 'data-picker-tipo': x[0], text: x[1], onclick: function () { pickerSetTipo(x[0]); } });
    })),
    grid,
    nuevoForm('main')
  ];
  var parent = P.parentId ? catById(P.parentId) : null;
  if (parent && parent.tipo === P.tipo) {
    var subs = catSubs(parent.id).filter(function (x) { return x.activa; });
    var sg = el('div', { className: 'cat-grid cat-grid-sub', 'data-picker-grid': 'sub' });
    if (!subs.length) sg.appendChild(tile(parent, function () { pickCat(parent); }, ' cat-tile-self'));
    subs.forEach(function (sc) { sg.appendChild(tile(sc, function () { pickCat(sc); })); });
    sg.appendChild(nuevoTile('sub'));
    var subTitle = el('div', { className: 'cat-sub-title', id: 'catPickerSub', text: catLabel(parent) + ' ›' });
    kids.push(subTitle, sg, nuevoForm('sub'));
  }
  if (!mains.length) kids.splice(3, 0, el('div', { className: 'cal-empty', text: 'Aún no hay categorías activas de este tipo.' }));
  var sheet = el('div', { className: 'cat-picker' }, kids);
  ov.appendChild(sheet);
  sheet.scrollTop = prevTop;  /* re-render sin saltar arriba */
  if (P.scrollSub) {
    /* las subcategorías quedan debajo de la cuadrícula: llevarlas a la vista */
    P.scrollSub = false;
    var st = document.getElementById('catPickerSub');
    if (st && st.scrollIntoView) st.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}

/* ---- calendario: solo ingresos y egresos de la billetera (sin cortes, préstamos, tarjetas ni transferencias) ---- */

/* =========================================================
   NAVEGACIÓN POR PÁGINAS (hash: #/billetera, #/cuenta/<id>, …) · el botón Atrás del navegador funciona
   ========================================================= */
var ROUTES = ['inicio', 'billetera', 'cuenta', 'calendario', 'cortes', 'ingresos', 'presupuesto', 'tarjetas', 'deudas', 'historial', 'buscar', 'importar', 'mas'];
var ROUTE_HASH = { cortes: 'flujo' };
var HASH_ROUTE = { flujo: 'cortes' };
var DOCK_OF = { cuenta: 'billetera', calendario: 'mas', presupuesto: 'mas', ingresos: 'mas', deudas: 'mas', historial: 'inicio', buscar: 'inicio', importar: 'inicio' };
var ROUTE_DEPTH = { inicio: 0, cuenta: 2, historial: 2, calendario: 2, buscar: 2, importar: 2 };
var ROUTE_SHAPE = { inicio: 0, billetera: 1, cuenta: 1, calendario: 2, cortes: 0, ingresos: 1, presupuesto: 2, tarjetas: 3, deudas: 4, historial: 5, buscar: 2, importar: 1, mas: 3 };
var ROUTE_TITLE = { inicio: 'Inicio', billetera: 'Billetera', cuenta: 'Cuenta', calendario: 'Calendario', cortes: 'Flujo por cortes', ingresos: 'Ingresos y egresos', presupuesto: 'Presupuesto', tarjetas: 'Tarjetas', deudas: 'Deudas y préstamos', historial: 'Historial', buscar: 'Buscar', importar: 'Importar', mas: 'Más' };
var route = { page: '', param: '' };
var routeStack = [];
var routeScroll = {};
var fallbackHash = '';   /* si el marco no deja cambiar location.hash, la ruta vive aquí */

function currentHash() { return fallbackHash || location.hash || ''; }
function parseHash(h) {
  h = String(h == null ? currentHash() : h).replace(/^#\/?/, '');
  var parts = h.split('/');
  var page = HASH_ROUTE[parts[0]] || parts[0];
  if (ROUTES.indexOf(page) === -1) page = 'inicio';
  var param = '';
  try { param = decodeURIComponent(parts.slice(1).join('/') || ''); } catch (e) { param = ''; }
  return { page: page, param: page === 'cuenta' ? param : '' };
}
function routeHash(page, param) { return '#/' + (ROUTE_HASH[page] || page) + (param ? '/' + encodeURIComponent(param) : ''); }
function setHash(h, replace) {
  try {
    if (replace && history.replaceState) history.replaceState(null, '', h);
    else location.hash = h;
    fallbackHash = location.hash === h ? '' : h;
  } catch (e) { fallbackHash = h; }
}
function navigate(page, param) {
  var h = routeHash(page, param);
  if (currentHash() === h) { applyRoute(); return; }
  setHash(h, false);
  /* hashchange llama a applyRoute; si el marco no lo emite, se aplica aquí */
  setTimeout(function () { var r = parseHash(); if (r.page !== route.page || r.param !== route.param) applyRoute(); }, 0);
}
function replaceRoute(page, param) { setHash(routeHash(page, param), true); if (routeStack.length) routeStack[routeStack.length - 1] = routeHash(page, param); applyRoute(); }
function goBack(fallback) {
  if (routeStack.length > 1 && !fallbackHash) { history.back(); return; }
  routeStack = [];
  replaceRoute(fallback || 'inicio');
}
/* Gesto: deslizar el dedo de izquierda a derecha para volver a la página anterior */
function swipeBackTarget() {
  if (route.page === 'inicio') return null;
  if (routeStack.length > 1 && !fallbackHash) return 'history';
  if (route.page === 'cuenta') return 'billetera';
  return DOCK_OF[route.page] === 'mas' && route.page !== 'mas' ? 'mas' : 'inicio';
}
function swipeBlocked(t) {
  if (document.querySelector('.sheet-overlay:not([hidden]), .modal-overlay:not([hidden]), .cat-picker-overlay:not([hidden]), #bootLoader:not(.done)')) return true;
  for (var n = t; n && n !== document.body && n.nodeType === 1; n = n.parentNode) {
    if (n.tagName === 'INPUT' && (n.type === 'range' || n.type === 'text' || n.type === 'number' || n.type === 'search')) return true;
    if (n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || (n.hasAttribute && n.hasAttribute('data-no-swipe'))) return true;
    if (n.scrollWidth > n.clientWidth + 4) { var ox = getComputedStyle(n).overflowX; if (ox === 'auto' || ox === 'scroll') return true; }
  }
  return false;
}
function bindSwipeBack() {
  var st = null;
  function page() { return document.querySelector('#pages > .page.active'); }
  function reset(animated) {
    var p = st && st.page; st = null; if (!p) return;
    p.style.transition = animated ? 'transform .22s ease, opacity .22s ease' : '';
    p.style.transform = ''; p.style.opacity = '';
    setTimeout(function () { p.style.transition = ''; }, 240);
  }
  document.addEventListener('touchstart', function (e) {
    st = null;
    if (e.touches.length !== 1 || !swipeBackTarget() || swipeBlocked(e.target)) return;
    st = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), on: false, page: page(), dx: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!st) return;
    var dx = e.touches[0].clientX - st.x, dy = e.touches[0].clientY - st.y;
    if (!st.on) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }   /* es un desplazamiento vertical */
      if (dx > 16 && Math.abs(dx) > Math.abs(dy) * 1.6) { st.on = true; if (st.page) st.page.style.transition = 'none'; }
      else return;
    }
    st.dx = Math.max(0, dx);
    if (st.page) { st.page.style.transform = 'translateX(' + Math.round(st.dx * 0.55) + 'px)'; st.page.style.opacity = String(Math.max(0.45, 1 - st.dx / 520)); }
  }, { passive: true });
  document.addEventListener('touchend', function () {
    if (!st) return;
    if (!st.on) { st = null; return; }
    var fast = (Date.now() - st.t) < 320 && st.dx > 70, far = st.dx > Math.min(120, window.innerWidth * 0.3);
    var target = (fast || far) ? swipeBackTarget() : null;
    reset(!target);
    if (target === 'history') goBack('inicio'); else if (target) { routeStack = []; replaceRoute(target); }
  }, { passive: true });
  document.addEventListener('touchcancel', function () { if (st) reset(true); }, { passive: true });
}

function applyRoute() {
  var r = parseHash();
  if (r.page === 'cuenta' && appState && !findCuenta(r.param)) { replaceRoute('billetera'); return; }
  var prev = route, same = prev.page === r.page && prev.param === r.param;
  var h = routeHash(r.page, r.param), back = false;
  if (!same) {
    if (prev.page) routeScroll[prev.page + '/' + prev.param] = scrollY0();
    if (routeStack.length > 1 && routeStack[routeStack.length - 2] === h) { routeStack.pop(); back = true; }
    else routeStack.push(h);
    if (routeStack.length > 50) routeStack.shift();
  }
  route = r;
  var dPrev = ROUTE_DEPTH[prev.page] != null ? ROUTE_DEPTH[prev.page] : 1, dNew = ROUTE_DEPTH[r.page] != null ? ROUTE_DEPTH[r.page] : 1;
  document.querySelectorAll('#pages > .page').forEach(function (p) {
    var on = p.id === 'view-' + r.page;
    p.classList.toggle('active', on);
    p.setAttribute('aria-hidden', on ? 'false' : 'true');
    if (on && !same) {
      p.classList.remove('from-right', 'from-left');
      void p.offsetWidth;   /* reinicia la animación de entrada */
      p.classList.add(back || dNew < dPrev ? 'from-left' : 'from-right');
    }
  });
  var dockKey = DOCK_OF[r.page] || r.page;
  document.querySelectorAll('#dock .dock-item').forEach(function (b) {
    var on = b.getAttribute('data-route') === dockKey;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (ROUTE_SHAPE[r.page] != null) dotsShapeIndex = ROUTE_SHAPE[r.page];
  cuentaMenuOpen = false;
  if (dashMenuOpen) setDashMenu(false);
  var dmw = document.getElementById('dashMenuWrap');
  if (dmw) dmw.hidden = r.page !== 'inicio';   /* el menú ⋯ del encabezado es el del Dashboard */
  if (r.page !== 'inicio') dashEdit = null;
  document.title = 'Mis Finanzas · ' + ROUTE_TITLE[r.page];
  if (appState) preserveScroll(function () { renderPage(r.page); });
  if (!same) {
    var y = back ? (routeScroll[r.page + '/' + r.param] || 0) : 0;
    scrollToY(y);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { scrollToY(y); });
  }
}
/* «+» central del dock: hoja de nuevo movimiento (Egreso por defecto); en una cuenta la preselecciona, en el calendario usa el día elegido */
function addAction() {
  if (route.page === 'cuenta') openTxSheet({ key: 'cta:' + route.param, cuentaId: findCuenta(route.param) && findCuenta(route.param).activa ? route.param : '' });
  else if (route.page === 'calendario') openTxSheet({ key: 'cal', fecha: calSelFecha() });
  else openTxSheet({ key: 'wallet' });
}

/* Pinta solo la página visible (las demás se pintan al abrirlas): menos trabajo y no se pierde lo escrito en otras. */
function renderPage(page) {
  if (!appState) return;
  var cutsMap = computeAllMonthsCuts();
  var m = currentMonthData();
  switch (page) {
    case 'inicio': renderDashboard(cutsMap); renderDashEditor(); break;
    case 'billetera': renderWallet(); break;
    case 'cuenta': renderCuentaPage(); break;
    case 'calendario': renderCalendar(); break;
    case 'cortes':
      document.getElementById('cortesMonthName').textContent = m.name;
      renderCuts(cutsMap[appState.activeMonth]); break;
    case 'ingresos': renderKpis(cutsMap); renderIngresosEgresos(); break;
    case 'presupuesto': renderPresupuesto(); break;
    case 'tarjetas': renderCards(); break;
    case 'deudas': renderDeudas(); break;
    case 'historial': renderHistory(); break;
    case 'buscar': renderBuscar(); break;
    case 'importar': renderImportar(); break;
    case 'mas': renderMas(); break;
  }
}
function renderMas() {
  var m = currentMonthData();
  document.getElementById('cuadreMeta').textContent = 'Mes: ' + m.name + ' · Último cuadre: ' + m.lastCuadreDate + ' · Penúltimo: ' + m.prevCuadreDate;
  var s3 = document.getElementById('toggle3DState');
  if (s3) s3.textContent = dots3DEnabled ? 'Activado' : 'Desactivado';
  pintarEstadoCopia();
}

/* ---- tarjetas desplegables (cx): el estado vive en cxOpen; abrir/cerrar no vuelve a pintar ---- */
var cxOpen = {};
function cxIsOpen(key, def) { return key in cxOpen ? cxOpen[key] : !!def; }
/* cx(key, {head: [nodos], body: [nodos], open, className, attrs, headClass, label}) → div.cx */
function cx(key, o) {
  var open = cxIsOpen(key, o.open);
  var head = el('div', Object.assign({ className: 'cx-head' + (o.headClass ? ' ' + o.headClass : ''), role: 'button', tabindex: '0', 'aria-expanded': open ? 'true' : 'false', 'aria-label': o.label || null }, o.headAttrs || {}),
    o.head.concat([el('span', { className: 'cx-chev', 'aria-hidden': 'true' }, [ico('down')])]));
  var body = el('div', { className: 'cx-body' }, [el('div', { className: 'cx-inner' }, o.body)]);
  return el('div', Object.assign({ className: 'cx' + (open ? ' open' : '') + (o.className ? ' ' + o.className : ''), 'data-cx': key }, o.attrs || {}), [head, body]);
}
function toggleCx(box) {
  var key = box.getAttribute('data-cx');
  var open = !box.classList.contains('open');
  cxOpen[key] = open;
  box.classList.toggle('open', open);
  var h = box.querySelector(':scope > .cx-head');
  if (h) h.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function cxClick(e) {
  var head = e.target.closest('.cx-head');
  if (!head) return;
  /* los controles dentro de la cabecera (casillas, botones) no despliegan */
  var ctl = e.target.closest('button, input, select, textarea, a, label, [data-no-cx]');
  if (ctl && ctl !== head && head.contains(ctl)) return;
  var box = head.parentElement;
  if (!box || !box.classList.contains('cx')) return;
  if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; if (e.target !== head) return; e.preventDefault(); }
  toggleCx(box);
}

/* ---- menú «⋯» de una fila: las acciones quedan ocultas hasta tocarlo ---- */
var rowMenuKey = null;
function rowMenu(key, actions) {
  return {
    btn: el('button', { type: 'button', className: 'row-more', 'data-row-more': key, 'aria-label': 'Opciones', 'aria-expanded': rowMenuKey === key ? 'true' : 'false' }, [ico('more')]),
    panel: el('div', { className: 'row-actions' }, [el('div', null, actions)])
  };
}
function itemRowWithMenu(key, cls, left, right, actions) {
  var mn = rowMenu(key, actions);
  return el('div', { className: 'item-row has-menu' + (cls ? ' ' + cls : '') + (rowMenuKey === key ? ' menu-open' : ''), 'data-row': key }, [
    el('div', { className: 'item-left' }, left),
    el('div', { className: 'item-right' }, right.concat([mn.btn])),
    mn.panel
  ]);
}
function rowMenuClick(e) {
  var b = e.target.closest('[data-row-more]');
  if (!b) return;
  var key = b.getAttribute('data-row-more');
  var row = b.closest('.item-row');
  document.querySelectorAll('.item-row.menu-open').forEach(function (r) { if (r !== row) { r.classList.remove('menu-open'); var x = r.querySelector('[data-row-more]'); if (x) x.setAttribute('aria-expanded', 'false'); } });
  var open = !row.classList.contains('menu-open');
  row.classList.toggle('menu-open', open);
  b.setAttribute('aria-expanded', open ? 'true' : 'false');
  rowMenuKey = open ? key : null;
}

/* ---- animaciones de entrada / salida ---- */
var newIds = {};
function markNew(id) { newIds[id] = Date.now(); }
function enterCls(id) { var t = newIds[id]; if (!t) return ''; if (Date.now() - t > 1200) { delete newIds[id]; return ''; } return ' item-enter'; }
var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* Colapsa los nodos y luego llama fn (que quita el dato y vuelve a pintar). */
function animateOut(nodes, fn) {
  nodes = (nodes || []).filter(Boolean);
  if (!nodes.length || reduceMotion) { fn(); return; }
  nodes.forEach(function (n) { n.style.height = n.offsetHeight + 'px'; void n.offsetHeight; n.classList.add('leaving'); });
  var done = false;
  setTimeout(function () { if (!done) { done = true; fn(); } }, 230);
}

/* =========================================================
   INICIO (dashboard)
   ========================================================= */
function renderDashboard(cutsMap) {
  var box = document.getElementById('dashboard');
  if (!box || !appState) return;
  clearNode(box);
  cutsMap = cutsMap || computeAllMonthsCuts();
  var mesId = appState.activeMonth, m = currentMonthData(), pre = mesPrefix(mesId);
  var hoy = todayISO();
  function card(id, route, cls, kids, label) {
    return el('button', { type: 'button', className: 'dash-card' + (cls ? ' ' + cls : ''), id: id, 'data-go': route, 'aria-label': label || null, onclick: function () { navigate(route); } }, kids);
  }
  function lbl(t) { return el('span', { className: 'dash-lbl' }, [el('span', { text: t }), el('span', { className: 'go', 'aria-hidden': 'true' }, [ico('chev')])]); }

  /* Efectivo disponible */
  var ef = walletEfectivo(), act = (appState.cuentas || []).filter(function (c) { return c.activa; });
  var fm = walletFlujo(appState.txs || [], pre);
  box.appendChild(card('dashEfectivo', 'billetera', 'dash-hero wide', [
    lbl('Efectivo disponible'),
    el('strong', { className: 'dash-big num' + (ef != null && ef < 0 ? ' neg' : ''), text: ef != null ? fmt(ef) : fmt(m.currentCash) }),
    el('span', { className: 'dash-sub', text: ef != null ? act.length + ' cuenta' + (act.length === 1 ? '' : 's') + ' · en el mes +' + fmtCompact(fm.inc) + ' / −' + fmtCompact(fm.exp) : 'Sin cuentas en la billetera · efectivo del mes' })
  ], 'Efectivo disponible ' + (ef != null ? fmt(ef) : fmt(m.currentCash)) + '. Abrir billetera'));

  /* Acciones rápidas */
  box.appendChild(el('div', { className: 'dash-actions wide' }, [
    el('button', { type: 'button', className: 'primary', id: 'dashAddGasto', text: '＋ Consumo', 'aria-label': 'Agregar consumo', onclick: function () { openTxSheet({ key: 'dash', tipo: 'Egreso' }); } }),
    el('button', { type: 'button', id: 'dashAddIngreso', text: '＋ Ingreso', onclick: function () { openTxSheet({ key: 'dash', tipo: 'Ingreso' }); } }),
    el('button', { type: 'button', id: 'dashAddTransfer', text: '⇄ Transferencia', onclick: function () { openTxSheet({ key: 'dash', tipo: 'Transferencia' }); } })
  ]));

  /* Hoy */
  var hoyList = (appState.txs || []).filter(function (t) { return t.fecha === hoy && t.tipo !== 'Transferencia'; }).sort(sortTxDesc);
  var hf = walletFlujo(hoyList);
  box.appendChild(card('dashHoy', 'calendario', '', [
    lbl('Hoy · ' + fechaLarga(hoy)),
    hoyList.length ? el('div', { className: 'dash-list' }, hoyList.slice(0, 4).map(function (t) {
      return el('div', { className: 'dash-mini' }, [el('span', { className: 'dash-cat-name', text: t.desc }), el('strong', { className: 'num ' + (t.tipo === 'Ingreso' ? 'pos' : 'neg'), text: (t.tipo === 'Ingreso' ? '+' : '−') + fmt(t.monto) })]);
    }).concat(hoyList.length > 4 ? [el('span', { className: 'dash-sub', text: '+' + (hoyList.length - 4) + ' más' })] : []))
      : el('span', { className: 'dash-sub', id: 'dashHoyEmpty', text: 'Sin movimientos hoy' }),
    hoyList.length ? el('span', { className: 'dash-sub num', text: 'Ingresos ' + fmt(hf.inc) + ' · Egresos ' + fmt(hf.exp) }) : null
  ], 'Movimientos de hoy. Abrir calendario'));

  /* Flujo por cortes: saldo del corte actual */
  var info = cutsMap[mesId];
  var dHoy = hoy.slice(0, 7) === pre ? Number(hoy.slice(8, 10)) : 0;
  var cAct = dHoy && dHoy > 15 ? 2 : 1;
  var cSaldo = cAct === 1 ? info.cut1Final : info.cut2Final;
  box.appendChild(card('dashFlujo', 'cortes', '', [
    lbl('Flujo · Corte ' + cAct),
    el('strong', { className: 'dash-mid num ' + (cSaldo >= 0 ? 'pos' : 'neg'), text: fmt(cSaldo) }),
    el('span', { className: 'dash-sub num', text: (info.walletStart === cAct ? 'Tus cuentas + lo pendiente del corte ' + cAct : 'Saldo final del corte ' + cAct) + ' · cierre del mes ' + fmt(info.cut2Final) })
  ], 'Saldo del corte ' + cAct + '. Abrir flujo por cortes'));

  /* Ingresos y egresos del plan mensual */
  var inc = sumAmt(m.fixedInc) + sumAmt(m.varInc), out = sumAmt(m.monthExp) + sumAmt(recAll(m)), net = r2(inc - out);
  box.appendChild(card('dashIngresos', 'ingresos', '', [
    lbl('Ingresos y egresos'),
    el('strong', { className: 'dash-mid num ' + (net >= 0 ? 'pos' : 'neg'), text: (net >= 0 ? '+' : '') + fmt(net) }),
    el('span', { className: 'dash-sub num', text: 'Ingresos ' + fmt(inc) + ' · Egresos ' + fmt(out) })
  ], 'Utilidad del mes. Abrir ingresos y egresos'));

  /* Consumos de mis tarjetas: el corte actual de cada una, la de mayor gasto primero */
  var cMesPre = todayISO().slice(0, 7);
  var dcd = dashConsData(consRows.filter(function (r) { return r.fecha.slice(0, 7) === cMesPre && /credit/.test(normTxt(r.tipo)); })
    .sort(function (a, b) { return a.key < b.key ? 1 : a.key > b.key ? -1 : 0; }));
  var consBody = [
    el('strong', { className: 'dash-mid num neg', id: 'dashConsTotal', text: fmt(dcd.tot) }),
    el('span', { className: 'dash-sub', text: dcd.n + ' consumo' + (dcd.n === 1 ? '' : 's') + ' en el corte actual de cada tarjeta' }),
    dcd.n ? dashConsGrupos(dcd) : el('span', { className: 'dash-sub', text: 'Anótalos en Tarjetas con «+ Consumo».' })
  ];
  box.appendChild(el('div', { className: 'dash-card wide dash-cons', id: 'dashConsumos' }, [
    el('span', { className: 'dash-lbl' }, [el('span', { text: 'Consumos de mis tarjetas' })])
  ].concat(consBody)));

  Array.prototype.slice.call(box.children).forEach(function (n, i) { if (DASH_KEYS[i]) n.setAttribute('data-dash-key', DASH_KEYS[i]); });
  applyDashLayout(box);
}

/* =========================================================
   RESUMEN: menú ⋯, cuadrícula configurable (Config.dashboard_layout), Buscar e Importar
   ========================================================= */
var dashMenuOpen = false;
var DASH_KEYS = ['efectivo', 'acciones', 'hoy', 'flujo', 'ingresos', 'consumos'];
var DASH_NAMES = { efectivo: 'Efectivo disponible', acciones: 'Acciones rápidas', hoy: 'Hoy', flujo: 'Flujo por cortes',
  ingresos: 'Ingresos y egresos', consumos: 'Consumos de mis tarjetas' };
var dashEdit = null;        /* borrador de la cuadrícula mientras se edita */
var dashLayoutLocal = null; /* lo recién guardado, hasta que se guarde */
function normDashLayout(o) {
  o = o && typeof o === 'object' ? o : {};
  var order = (Array.isArray(o.order) ? o.order : []).filter(function (k, i, a) { return DASH_KEYS.indexOf(k) !== -1 && a.indexOf(k) === i; });
  DASH_KEYS.forEach(function (k) { if (order.indexOf(k) === -1) order.push(k); });
  var hidden = (Array.isArray(o.hidden) ? o.hidden : []).filter(function (k, i, a) { return DASH_KEYS.indexOf(k) !== -1 && a.indexOf(k) === i; });
  return { cols: Number(o.cols) === 1 ? 1 : 2, compact: o.compact === true, order: order, hidden: hidden };
}
function dashLayoutSaved() {
  if (dashLayoutLocal) return dashLayoutLocal;
  var raw = ((FinDB.getState() || {}).config || {}).dashboard_layout;
  var o = null;
  try { o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  return normDashLayout(o);
}
function dashLayout() { return dashEdit || dashLayoutSaved(); }
function applyDashLayout(box) {
  var L = dashLayout();
  box.classList.toggle('cols-1', L.cols === 1);
  box.classList.toggle('compact', L.compact);
  box.classList.toggle('editing', !!dashEdit);
  var byKey = {};
  Array.prototype.slice.call(box.children).forEach(function (n) { var k = n.getAttribute('data-dash-key'); if (k) byKey[k] = n; });
  L.order.forEach(function (k) {
    var n = byKey[k];
    if (!n) return;
    var off = L.hidden.indexOf(k) !== -1;
    if (off && !dashEdit) { n.remove(); return; }
    n.classList.toggle('dash-off', off);
    box.appendChild(n);
  });
}
function renderDashEditor() {
  var ed = document.getElementById('dashLayoutEditor');
  if (!ed) return;
  clearNode(ed);
  ed.hidden = !dashEdit;
  if (!dashEdit) return;
  var L = dashEdit;
  function upd() { renderDashboard(); renderDashEditor(); }
  function seg(v, t) {
    return el('button', { type: 'button', className: 'chip' + (L.cols === v ? ' active' : ''), 'aria-pressed': L.cols === v ? 'true' : 'false', 'data-cols': String(v), text: t,
      onclick: function () { L.cols = v; upd(); } });
  }
  ed.appendChild(el('div', { className: 'panel dash-editor' }, [
    el('div', { className: 'panel-title' }, [el('span', { text: 'Cambiar cuadrícula' })]),
    el('div', { className: 'dash-ed-opts' }, [
      seg(1, '1 columna'), seg(2, '2 columnas'),
      el('label', { className: 'dash-ed-chk' }, [
        el('input', { type: 'checkbox', id: 'dashCompact', checked: L.compact, onchange: function (e) { L.compact = e.target.checked; upd(); } }),
        el('span', { text: 'Compacta' })
      ])
    ]),
    el('div', { className: 'dash-ed-list', role: 'list' }, L.order.map(function (k, i) {
      var off = L.hidden.indexOf(k) !== -1;
      return el('div', { className: 'dash-ed-row' + (off ? ' off' : ''), role: 'listitem', 'data-ed-key': k }, [
        el('label', { className: 'dash-ed-chk' }, [
          el('input', { type: 'checkbox', checked: !off, 'aria-label': 'Mostrar ' + DASH_NAMES[k], onchange: function (e) {
            L.hidden = L.hidden.filter(function (x) { return x !== k; });
            if (!e.target.checked) L.hidden.push(k);
            upd();
          } }),
          el('span', { text: DASH_NAMES[k] })
        ]),
        el('div', { className: 'dash-ed-mv' }, [
          el('button', { type: 'button', className: 'sm', 'aria-label': 'Subir ' + DASH_NAMES[k], text: '↑', disabled: i === 0, onclick: function () { L.order.splice(i - 1, 0, L.order.splice(i, 1)[0]); upd(); } }),
          el('button', { type: 'button', className: 'sm', 'aria-label': 'Bajar ' + DASH_NAMES[k], text: '↓', disabled: i === L.order.length - 1, onclick: function () { L.order.splice(i + 1, 0, L.order.splice(i, 1)[0]); upd(); } })
        ])
      ]);
    })),
    el('div', { className: 'dash-ed-btns' }, [
      el('button', { type: 'button', className: 'primary', id: 'dashLayoutSave', text: 'Guardar', onclick: saveDashLayout }),
      el('button', { type: 'button', id: 'dashLayoutCancel', text: 'Cancelar', onclick: function () { dashEdit = null; upd(); } }),
      el('button', { type: 'button', className: 'sm', id: 'dashLayoutReset', text: 'Restablecer', onclick: function () { dashEdit = normDashLayout(null); upd(); } })
    ])
  ]));
}
function startDashEdit() {
  var cur = dashLayoutSaved();
  dashEdit = normDashLayout(JSON.parse(JSON.stringify(cur)));
  if (route.page !== 'inicio') navigate('inicio');
  renderDashboard(); renderDashEditor();
  var ed = document.getElementById('dashLayoutEditor');
  if (ed) scrollIntoScroller(ed, 'start');
}
function saveDashLayout() {
  if (!dashEdit) return;
  var L = normDashLayout(dashEdit);
  var json = JSON.stringify(L);
  dashEdit = null;
  dashLayoutLocal = L;
  renderDashboard(); renderDashEditor();
  var existe = Object.prototype.hasOwnProperty.call(((FinDB.getState() || {}).config || {}), 'dashboard_layout');
  var t = 'Cuadrícula del resumen: ' + (L.cols === 1 ? '1 columna' : '2 columnas') + (L.compact ? ', compacta' : '') + (L.hidden.length ? ', ocultas: ' + L.hidden.map(function (k) { return DASH_NAMES[k]; }).join(', ') : '');
  saveChange(t, function () {
    return existe ? FinDB.updateRow('Config', 'dashboard_layout', { valor: json }, { texto: t })
      : FinDB.addRow('Config', { clave: 'dashboard_layout', valor: json }, { texto: t });
  }, { noUndo: true, onDone: function () { dashLayoutLocal = null; if (route.page === 'inicio') renderDashboard(); } });
}
function setDashMenu(open) {
  dashMenuOpen = open;
  var m = document.getElementById('dashMenu'), b = document.getElementById('dashMenuBtn');
  if (m) m.hidden = !open;
  if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open && m) { var f = m.querySelector('button'); if (f) f.focus({ preventScroll: true }); }
}
function dashMenuAction(act) {
  setDashMenu(false);
  var click = function (id) { var b = document.getElementById(id); if (b) b.click(); };
  if (act === 'historial') navigate('historial');
  else if (act === 'buscar') navigate('buscar');
  else if (act === 'importar') navigate('importar');
  else if (act === 'cuadricula') startDashEdit();
  else if (act === 'nuevomes') click('btnNewMonth');
  else if (act === 'respaldo') click('btnExport');
  else if (act === 'restaurar') click('btnImport');
}

/* ---- ir a un resultado: abre su sección, despliega su tarjeta y lo resalta ---- */
function flashTarget(sel, tries) {
  tries = tries == null ? 12 : tries;
  var n = document.querySelector(sel);
  if (!n || !n.offsetParent) { if (tries > 0) setTimeout(function () { flashTarget(sel, tries - 1); }, 80); return; }
  scrollIntoScroller(n, 'center');
  n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash');
  setTimeout(function () { n.classList.remove('flash'); }, 1800);
}
function irAMes(mes) { if (mes && appState.months[mes] && mes !== appState.activeMonth) changeMonth(mes); }

/* ---- BUSCAR ---- */
var buscarQ = '';
function buscarResultados(q) {
  var nq = normTxt(q), out = [];
  if (nq.length < 2) return out;
  var hit = function () { for (var i = 0; i < arguments.length; i++) if (normTxt(arguments[i]).indexOf(nq) !== -1) return true; return false; };
  var montoHit = function (n) { var s = String(r2(n)); return s.indexOf(nq.replace(',', '.')) === 0; };
  var g = { tx: [], mov: [], cons: [], cat: [], cta: [], loan: [] };
  (appState.txs || []).slice().sort(sortTxDesc).forEach(function (t) {
    var cat = catById(t.categoria);
    if (hit(t.desc, t.notas, cat ? cat.nombre : t.categoria, cuentaNombre(t.cuentaId), t.fecha) || montoHit(t.monto))
      g.tx.push({ t: t.desc || t.tipo, s: fechaLarga(t.fecha) + ' · ' + cuentaNombre(t.cuentaId) + (t.tipo === 'Transferencia' ? ' → ' + cuentaNombre(t.destinoId) : ''),
        v: (t.tipo === 'Ingreso' ? '+' : t.tipo === 'Egreso' ? '−' : '') + fmt(t.monto), cls: t.tipo === 'Ingreso' ? 'pos' : t.tipo === 'Egreso' ? 'neg' : '',
        go: function () { var c = findCuenta(t.cuentaId); if (c) navigate('cuenta', c.id); openTxSheet({ t: t }); } });
  });
  appState.monthOrder.slice().reverse().forEach(function (mes) {
    var m = appState.months[mes];
    m.cuts.forEach(function (cut, idx) {
      cut.incomes.concat(cut.expenses).forEach(function (it) {
        if (!hit(it.desc) && !montoHit(it.amount)) return;
        g.mov.push({ t: it.desc, s: m.name + ' · Corte ' + (idx + 1) + (it.done ? ' · hecho' : ''), v: (it.tipo === 'Ingreso' ? '+' : '−') + fmt(it.amount), cls: it.tipo === 'Ingreso' ? 'pos' : 'neg',
          go: function () { irAMes(mes); cxOpen['cut:' + mes + ':' + idx] = true; navigate('cortes'); flashTarget('[data-row="cut:' + it.id + '"]'); } });
      });
    });
    [['recCons', 'cargo fijo'], ['cardCons', 'consumo manual']].forEach(function (b) {
      Object.keys(m[b[0]] || {}).forEach(function (tid) {
        m[b[0]][tid].forEach(function (it) {
          var cn = cardNameOf(tid);
          if (!hit(it.name, cn.name) && !montoHit(it.amount)) return;
          g.cons.push({ t: it.name, s: cn.name + ' · ' + b[1] + ' · ' + m.name, v: fmt(it.amount), cls: 'vio',
            go: function () {
              irAMes(mes);
              if (it.tipo === 'puntual' && cn.active) { cxOpen['card:' + tid] = true; navigate('tarjetas'); flashTarget('[data-row="Consumos:' + it.id + '"]'); }
              else if (it.tipo !== 'puntual' && cn.active) { cxOpen['card:' + tid] = true; cxOpen['cardrec:' + tid] = true; navigate('tarjetas'); flashTarget('[data-card-rec="' + tid + '"] [data-row="Consumos:' + it.id + '"]'); }
              else { cxOpen['ie-rec'] = true; navigate('ingresos'); flashTarget('#recCardsBox [data-row="Consumos:' + it.id + '"]'); }
            } });
        });
      });
    });
  });
  (appState.categorias || []).forEach(function (c) {
    if (!hit(c.nombre)) return;
    var p = c.padreId ? catById(c.padreId) : null;
    g.cat.push({ t: (c.icono ? c.icono + ' ' : '') + c.nombre, s: c.tipo + (p ? ' · en ' + p.nombre : ' · principal') + (c.activa ? '' : ' · inactiva'), v: c.presupuesto != null ? fmt(c.presupuesto) : '',
      go: function () { if (p) cxOpen['pres:' + p.id] = true; cxOpen['pres:' + c.id] = true; navigate('presupuesto'); flashTarget('[data-cat="' + c.id + '"]'); } });
  });
  (appState.cuentas || []).forEach(function (c) {
    if (!hit(c.nombre, c.banco, c.tipo)) return;
    g.cta.push({ t: c.nombre, s: [c.banco, c.tipo].filter(Boolean).join(' · ') + (c.activa ? '' : ' · inactiva'), v: fmt(cuentaSaldo(c)), go: function () { navigate('cuenta', c.id); } });
  });
  (appState.loans || []).forEach(function (L) {
    if (!hit(L.nombre, L.entidad, L.notas)) return;
    var i = loanInfo(L);
    g.loan.push({ t: L.nombre, s: L.entidad || 'Préstamo', v: fmt(i.saldo), cls: 'vio', go: function () { cxOpen['loan:' + L.id] = true; navigate('deudas'); flashTarget('[data-loan="' + L.id + '"]'); } });
  });
  [['tx', 'Transacciones'], ['mov', 'Asientos de cortes'], ['cons', 'Consumos de tarjetas'], ['cat', 'Categorías'], ['cta', 'Cuentas'], ['loan', 'Préstamos']].forEach(function (k) {
    if (g[k[0]].length) out.push({ key: k[0], titulo: k[1], items: g[k[0]] });
  });
  return out;
}
function renderBuscarRes() {
  var box = document.getElementById('buscarRes');
  if (!box) return;
  clearNode(box);
  var q = buscarQ.trim();
  if (normTxt(q).length < 2) { box.appendChild(el('div', { className: 'cal-empty', text: 'Escribe al menos 2 letras: busca en transacciones, cortes, consumos, categorías, cuentas y préstamos.' })); return; }
  var res = buscarResultados(q);
  if (!res.length) { box.appendChild(el('div', { className: 'cal-empty', id: 'buscarVacio', text: 'Sin resultados para «' + q + '»' })); return; }
  res.forEach(function (gr) {
    var lim = 25;
    box.appendChild(el('div', { className: 'panel busq-grupo', 'data-grupo': gr.key }, [
      el('div', { className: 'panel-title' }, [el('span', { text: gr.titulo }), el('span', { className: 'page-sub', text: String(gr.items.length) })]),
      el('div', { className: 'busq-list' }, gr.items.slice(0, lim).map(function (it) {
        return el('button', { type: 'button', className: 'busq-item', onclick: it.go }, [
          el('span', { className: 'busq-txt' }, [el('strong', { text: it.t }), el('small', { text: it.s })]),
          it.v ? el('span', { className: 'num busq-v ' + (it.cls || ''), text: it.v }) : null,
          el('span', { className: 'acc-chev', 'aria-hidden': 'true' }, [ico('chev')])
        ]);
      }).concat(gr.items.length > lim ? [el('div', { className: 'dash-sub', text: 'y ' + (gr.items.length - lim) + ' más: afina la búsqueda' })] : []))
    ]));
  });
}
function renderBuscar() {
  var page = document.getElementById('buscarPage');
  if (!page) return;
  if (!document.getElementById('buscarInput')) {
    clearNode(page);
    var inp = el('input', { type: 'search', id: 'buscarInput', placeholder: 'Buscar… (texto o monto)', 'aria-label': 'Buscar', autocomplete: 'off', value: buscarQ });
    var tmr = null;
    inp.addEventListener('input', function () { buscarQ = inp.value; clearTimeout(tmr); tmr = setTimeout(renderBuscarRes, 120); });
    page.appendChild(el('div', { className: 'busq-bar' }, [inp]));
    page.appendChild(el('div', { id: 'buscarRes', 'aria-live': 'polite' }));
  }
  renderBuscarRes();
}

/* ---- IMPORTAR (CSV o texto pegado: fecha, descripción, monto, tipo opcional) ---- */
var imp = { rows: null, cta: '' };
function impSplit(line, d) {
  var out = [], cur = '', q = false;
  for (var i = 0; i < line.length; i++) {
    var ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
/* Monto: acepta coma o punto decimal, $ y espacios; (12,50) o -12,50 = negativo. → número (con signo) o NaN */
function impMonto(s) {
  s = String(s || '').trim();
  if (!s) return NaN;
  var neg = /^\(.*\)$/.test(s) || /-/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  var lc = s.lastIndexOf(','), lp = s.lastIndexOf('.');
  if (lc > -1 && lp > -1) { s = lc > lp ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); }
  else if (lc > -1) { s = /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(/,(?=.*,)/g, '').replace(',', '.'); }
  else if (lp > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  var n = Number(s);
  return isFinite(n) ? r2(neg ? -n : n) : NaN;
}
/* Fecha: DD/MM/AAAA (o DD-MM-AAAA, DD.MM.AA) o AAAA-MM-DD → "YYYY-MM-DD" o '' */
function impFecha(s) {
  s = String(s || '').trim();
  var m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/), y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})(?!\d)/))) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
  else return '';
  var dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
  return y + '-' + p2(mo) + '-' + p2(d);
}
function impTipo(s) {
  var n = normTxt(s);
  if (!n) return '';
  if (/^(ing|cred|abono|dep|entrada|\+)/.test(n)) return 'Ingreso';
  if (/^(egr|gas|deb|cargo|pago|retiro|salida|consumo|-)/.test(n)) return 'Egreso';
  return '';
}
function impDupKey(fecha, monto, desc) { return fecha + '|' + r2(Math.abs(monto)).toFixed(2) + '|' + normTxt(desc); }
/* texto → [{fecha, desc, monto, tipo, err, dup, sel}] */
function parseImport(text) {
  var lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });
  if (!lines.length) return [];
  var sample = lines.slice(0, 5).join('\n');
  var d = sample.indexOf('\t') !== -1 ? '\t' : sample.indexOf(';') !== -1 ? ';' : ',';
  var first = impSplit(lines[0], d).map(normTxt);
  var idx = { fecha: 0, desc: 1, monto: 2, tipo: 3 }, header = false;
  var find = function (re) { for (var i = 0; i < first.length; i++) if (re.test(first[i])) return i; return -1; };
  if (find(/fecha|date/) !== -1 && find(/monto|valor|importe|amount|cantidad/) !== -1) {
    header = true;
    idx = { fecha: find(/fecha|date/), desc: find(/desc|concepto|detalle|referencia|establec|nombre/), monto: find(/monto|valor|importe|amount|cantidad/), tipo: find(/tipo|type|movimiento/) };
    lines = lines.slice(1);
  }
  var ncols = header ? first.length : 0;
  var existing = {};
  (appState.txs || []).forEach(function (t) { if (t.tipo !== 'Transferencia') existing[impDupKey(t.fecha, t.monto, t.desc)] = true; });
  var seen = {};
  var rows = lines.map(function (line) {
    var c = impSplit(line, d);
    /* separador coma con decimales de coma sin comillas: «12,50» llega partido en dos celdas */
    if (d === ',' && idx.monto > -1 && c.length > (ncols || (idx.monto + 1)) && /^-?\$?\s?[\d.]+$/.test(c[idx.monto]) && /^\d{1,2}$/.test(c[idx.monto + 1] || '')) {
      var extra = c.length - (ncols || c.length);
      if (!ncols && (c.length === 4 || c.length === 5)) extra = 1;
      if (extra >= 1) c.splice(idx.monto, 2, c[idx.monto] + ',' + c[idx.monto + 1]);
    }
    var fecha = impFecha(c[idx.fecha]);
    var desc = idx.desc > -1 ? String(c[idx.desc] || '').trim() : '';
    var monto = impMonto(c[idx.monto]);
    var tipo = idx.tipo > -1 ? impTipo(c[idx.tipo]) : '';
    if (!tipo && isFinite(monto)) tipo = monto < 0 ? 'Egreso' : '';
    var err = !fecha ? 'Fecha no válida' : !(isFinite(monto) && monto !== 0) ? 'Monto no válido' : '';
    var r = { fecha: fecha, fechaTxt: c[idx.fecha] || '', desc: desc, monto: isFinite(monto) ? Math.abs(monto) : 0, signo: monto < 0 ? -1 : 1, tipo: tipo, err: err };
    if (!err) {
      var k = impDupKey(fecha, r.monto, desc);
      r.dup = existing[k] ? 'Ya está en la billetera' : seen[k] ? 'Repetida en el archivo' : '';
      seen[k] = true;
    }
    r.sel = !err && !r.dup;
    return r;
  });
  /* sin columna tipo: si hay negativos, positivos = ingreso; si todos son positivos, se asume egreso (se puede cambiar) */
  var hayNeg = rows.some(function (r) { return r.signo < 0; });
  rows.forEach(function (r) { if (!r.tipo) r.tipo = hayNeg && r.signo > 0 ? 'Ingreso' : 'Egreso'; });
  return rows;
}
function renderImportar() {
  var page = document.getElementById('importarPage');
  if (!page || !appState) return;
  clearNode(page);
  var act = cuentasActivas();
  if (!act.length) {
    page.appendChild(el('div', { className: 'panel' }, [
      el('p', { className: 'hint-txt', text: 'Para importar necesitas al menos una cuenta activa en la Billetera.' }),
      el('button', { type: 'button', className: 'primary', text: 'Ir a la Billetera', onclick: function () { navigate('billetera'); } })
    ]));
    return;
  }
  var ctaSel = draftSelect('imp:cta', [{ v: '', t: 'Elige la cuenta…' }].concat(act.map(function (c) { return { v: c.id, t: c.nombre }; })),
    act.length === 1 ? act[0].id : '', { id: 'impCuenta', 'aria-label': 'Cuenta de destino' });
  if (!imp.rows) {
    var ta = draftInput('imp:txt', { tag: 'textarea', id: 'impTexto', rows: '8', placeholder: 'fecha;descripción;monto;tipo\n05/12/2026;Supermercado;45,10;Egreso\n2026-12-06;Sueldo;1500\n…', 'aria-label': 'Datos a importar', spellcheck: 'false' });
    var file = el('input', { type: 'file', id: 'impFile', accept: '.csv,.txt,text/csv,text/plain', 'aria-label': 'Archivo CSV' });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { fieldDrafts['imp:txt'] = String(rd.result || ''); ta.value = fieldDrafts['imp:txt']; showToast('Archivo leído: ' + f.name, false); };
      rd.onerror = function () { showToast('No se pudo leer el archivo.', false); };
      rd.readAsText(f);
    });
    page.appendChild(el('div', { className: 'panel imp-panel' }, [
      el('p', { className: 'hint-txt', text: 'Pega filas o elige un CSV con columnas fecha, descripción, monto y (opcional) tipo Ingreso/Egreso. Acepta 12,50 o 12.50 y fechas DD/MM/AAAA o AAAA-MM-DD. Los montos negativos se toman como egresos. Antes de guardar verás una vista previa.' }),
      el('div', { className: 'field' }, [el('label', { 'for': 'impCuenta', text: 'Cuenta de destino' }), ctaSel]),
      el('div', { className: 'field' }, [el('label', { 'for': 'impFile', text: 'Archivo CSV (opcional)' }), file]),
      el('div', { className: 'field' }, [el('label', { 'for': 'impTexto', text: 'Datos' }), ta]),
      el('div', { className: 'imp-btns' }, [
        el('button', { type: 'button', className: 'primary', id: 'impPreview', text: 'Vista previa', onclick: function () {
          var rows = parseImport(ta.value);
          if (!rows.length) { showToast('No hay filas para importar.', false); return; }
          imp.rows = rows; renderImportar(); scrollToY(0);
        } })
      ])
    ]));
    return;
  }
  var rows = imp.rows;
  var selN = 0, inc = 0, exp = 0;
  rows.forEach(function (r) { if (r.sel && !r.err) { selN++; if (r.tipo === 'Ingreso') inc += r.monto; else exp += r.monto; } });
  var nDup = rows.filter(function (r) { return r.dup; }).length, nErr = rows.filter(function (r) { return r.err; }).length;
  page.appendChild(el('div', { className: 'panel imp-panel' }, [
    el('div', { className: 'field' }, [el('label', { 'for': 'impCuenta', text: 'Cuenta de destino' }), ctaSel]),
    el('div', { className: 'imp-sum num', id: 'impResumen', text: selN + ' de ' + rows.length + ' seleccionadas · ingresos ' + fmt(r2(inc)) + ' · egresos ' + fmt(r2(exp)) +
      (nDup ? ' · ' + nDup + ' posible' + (nDup === 1 ? '' : 's') + ' duplicado' + (nDup === 1 ? '' : 's') : '') + (nErr ? ' · ' + nErr + ' con error' : '') }),
    el('div', { className: 'imp-list', role: 'list' }, rows.map(function (r, i) {
      var tipoSel = el('select', { 'aria-label': 'Tipo de la fila ' + (i + 1), disabled: !!r.err }, ['Egreso', 'Ingreso'].map(function (x) { return el('option', { value: x, text: x }); }));
      tipoSel.value = r.tipo;
      tipoSel.addEventListener('change', function () { r.tipo = tipoSel.value; renderImportar(); });
      return el('div', { className: 'imp-row' + (r.err ? ' err' : '') + (r.dup ? ' dup' : '') + (r.sel ? '' : ' off'), role: 'listitem', 'data-imp': String(i) }, [
        el('input', { type: 'checkbox', checked: r.sel && !r.err, disabled: !!r.err, 'aria-label': 'Importar fila ' + (i + 1), onchange: function (e) { r.sel = e.target.checked; renderImportar(); } }),
        el('div', { className: 'imp-main' }, [
          el('strong', { text: r.desc || '(sin descripción)' }),
          el('small', { text: (r.fecha ? fechaLarga(r.fecha) : r.fechaTxt) + (r.err ? ' · ' + r.err : '') + (r.dup ? ' · ' + r.dup : '') })
        ]),
        el('div', { className: 'imp-right' }, [
          el('span', { className: 'num ' + (r.tipo === 'Ingreso' ? 'pos' : 'neg'), text: (r.tipo === 'Ingreso' ? '+' : '−') + fmt(r.monto) }),
          tipoSel
        ])
      ]);
    })),
    el('div', { className: 'imp-btns' }, [
      el('button', { type: 'button', className: 'primary', id: 'impSave', text: 'Importar ' + selN, disabled: !selN, onclick: function () { guardarImport(ctaSel.value); } }),
      el('button', { type: 'button', id: 'impBack', text: 'Volver a editar', onclick: function () { imp.rows = null; renderImportar(); } })
    ])
  ]));
}
function guardarImport(cta) {
  if (!findCuenta(cta)) { showToast('Elige la cuenta de destino.', false); var s = document.getElementById('impCuenta'); if (s) s.focus(); return; }
  var rows = (imp.rows || []).filter(function (r) { return r.sel && !r.err; });
  if (!rows.length) { showToast('No hay filas seleccionadas.', false); return; }
  if (!dupGuard('imp:' + cta + rows.length + rows[0].fecha + rows[0].monto)) return;
  var base = uid('tx');
  var objs = rows.map(function (r, i) {
    return { id: base + '_' + i, fecha: r.fecha, cuenta_id: cta, tipo: r.tipo, descripcion: r.desc || r.tipo, monto: r.monto, cuenta_destino_id: '', categoria: '', notas: 'Importado' };
  });
  objs.forEach(function (o) { appState.txs.push({ id: o.id, fecha: o.fecha, cuentaId: cta, tipo: o.tipo, desc: o.descripcion, monto: o.monto, destinoId: '', categoria: '', notas: o.notas }); });
  var nombre = cuentaNombre(cta);
  var t = 'Importadas ' + objs.length + ' transacciones en ' + nombre;
  imp.rows = null; clearDrafts('imp:');
  saveChange(t, function () {
    return FinDB.addRows('Transacciones', objs, { accion: 'importar', texto: function (o) { return 'Importado: ' + o.tipo + ' ' + fmt(o.monto) + ' · ' + o.descripcion + ' · ' + nombre + ' · ' + o.fecha; } });
  }, { noUndo: true });
  navigate('cuenta', cta);
}

/* =========================================================
   CALENDARIO (página): mes y año arriba, cuadrícula y lista completa del mes debajo
   ========================================================= */
var calView = null;   /* {y, m, src}: mes que muestra el calendario (sin escribir en Config); se sincroniza con el mes activo */
function calSelFecha() {
  if (!calView) return todayISO();
  var pre = calView.y + '-' + p2(calView.m);
  if (calSel.day) return pre + '-' + p2(calSel.day);
  return todayISO().slice(0, 7) === pre ? todayISO() : pre + '-01';
}
function calTxsDelMes(y, mo) {
  var pre = y + '-' + p2(mo) + '-';
  return (appState.txs || []).filter(function (t) { return t.tipo !== 'Transferencia' && String(t.fecha).indexOf(pre) === 0; });
}
function renderCalendar() {
  var box = document.getElementById('calendarPanel');
  if (!box || !appState) return;
  var hadFocus = document.activeElement && box.contains(document.activeElement) && document.activeElement.classList.contains('cal-day');
  if (!calView || calView.src !== appState.activeMonth) { var a = mesToYM(appState.activeMonth); calView = { y: a.y, m: a.m, src: appState.activeMonth }; calSel = { mes: null, day: 0 }; }
  clearNode(box);
  var y = calView.y, mo = calView.m, pre = y + '-' + p2(mo), nDays = new Date(y, mo, 0).getDate();
  var key = pre;
  if (calSel.mes !== key) calSel = { mes: key, day: 0 };
  if (calSel.day > nDays) calSel.day = 0;
  var all = calTxsDelMes(y, mo), byDay = {};
  all.forEach(function (t) { var d = Number(t.fecha.slice(8, 10)); (byDay[d] = byDay[d] || []).push(t); });
  var today = todayISO(), todayDay = today.slice(0, 7) === pre ? Number(today.slice(8, 10)) : 0;
  var label = FinDB.MESES[mo - 1] + ' ' + y;
  function go(ny, nm) { if (nm < 1) { nm = 12; ny--; } if (nm > 12) { nm = 1; ny++; } calView.y = ny; calView.m = nm; calSel = { mes: null, day: 0 }; renderCalendar(); }

  box.appendChild(el('div', { className: 'page-head' }, [el('h2', { text: 'Calendario' }), el('span', { className: 'page-sub cal-month-name', text: label })]));
  var selMes = el('select', { id: 'calMes', 'aria-label': 'Mes' }, FinDB.MESES.map(function (n, i) { return el('option', { value: String(i + 1), text: n }); }));
  selMes.value = String(mo);
  selMes.addEventListener('change', function () { go(y, Number(selMes.value)); });
  var years = {}; years[y] = 1; years[2026] = 1; years[Number(today.slice(0, 4))] = 1;
  (appState.txs || []).forEach(function (t) { if (validFecha(t.fecha)) years[Number(t.fecha.slice(0, 4))] = 1; });
  appState.monthOrder.forEach(function (id) { years[mesToYM(id).y] = 1; });
  var selAnio = el('select', { id: 'calAnio', 'aria-label': 'Año' }, Object.keys(years).map(Number).sort().map(function (yy) { return el('option', { value: String(yy), text: String(yy) }); }));
  selAnio.value = String(y);
  selAnio.addEventListener('change', function () { go(Number(selAnio.value), mo); });
  box.appendChild(el('div', { className: 'cal-selects' }, [
    el('button', { type: 'button', className: 'sm', id: 'calPrev', 'aria-label': 'Mes anterior', title: 'Mes anterior', onclick: function () { go(y, mo - 1); } }, [ico('back')]),
    selMes, selAnio,
    el('button', { type: 'button', className: 'sm', id: 'calNext', 'aria-label': 'Mes siguiente', title: 'Mes siguiente', onclick: function () { go(y, mo + 1); } }, [ico('chev')])
  ]));
  var tm = walletFlujo(all);
  box.appendChild(el('div', { className: 'cal-month-tot', id: 'calMonthTot' }, [
    el('span', { className: 'pos num', text: 'Ingresos ' + fmt(tm.inc) }),
    el('span', { className: 'neg num', text: 'Egresos ' + fmt(tm.exp) }),
    el('span', { className: (tm.net >= 0 ? 'pri' : 'neg') + ' num', text: 'Neto ' + (tm.net >= 0 ? '+' : '−') + fmt(Math.abs(tm.net)) })
  ]));

  box.appendChild(el('div', { className: 'cal-week', 'aria-hidden': 'true' }, DOW_LABELS.map(function (d) { return el('span', { text: d }); })));
  var grid = el('div', { className: 'cal-grid', role: 'grid', 'aria-label': 'Días de ' + label });
  var lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  for (var b = 0; b < lead; b++) grid.appendChild(el('div', { className: 'cal-blank', 'aria-hidden': 'true' }));
  for (var d = 1; d <= nDays; d++) {
    (function (day) {
      var list = byDay[day] || [];
      var t = walletFlujo(list);
      var hasInc = list.some(function (x) { return x.tipo === 'Ingreso'; }), hasExp = list.some(function (x) { return x.tipo === 'Egreso'; });
      var sel = day === calSel.day;
      var cls = 'cal-day' + (list.length ? ' has-movs' : '') + (day === todayDay ? ' today' : '') + (sel ? ' selected' : '');
      var lab = day + ' de ' + FinDB.MESES[mo - 1] + (list.length ? ': ' + list.length + ' transacci' + (list.length > 1 ? 'ones' : 'ón') + (hasInc ? ', ingresos ' + fmt(t.inc) : '') + (hasExp ? ', egresos ' + fmt(t.exp) : '') : ': sin transacciones') + (day === todayDay ? ' (hoy)' : '');
      grid.appendChild(el('button', { type: 'button', className: cls, 'data-day': day, 'aria-label': lab, 'aria-pressed': sel ? 'true' : 'false', title: lab,
        onclick: function () { calSel.day = calSel.day === day ? 0 : day; renderCalendar(); } }, [
        el('span', { className: 'cal-num', text: String(day) }),
        hasInc ? el('span', { className: 'cal-amt pos num', text: '+' + fmtCompact(t.inc) }) : null,
        hasExp ? el('span', { className: 'cal-amt neg num', text: '−' + fmtCompact(t.exp) }) : null,
        list.length ? el('span', { className: 'cal-dots', 'aria-hidden': 'true' }, [hasInc ? el('span', { className: 'cal-dot inc' }) : null, hasExp ? el('span', { className: 'cal-dot exp' }) : null]) : null
      ]));
    })(d);
  }
  var trail = (7 - ((lead + nDays) % 7)) % 7;
  for (var tb = 0; tb < trail; tb++) grid.appendChild(el('div', { className: 'cal-blank', 'aria-hidden': 'true' }));
  box.appendChild(grid);

  /* lista: con un día elegido, solo ese día; si no, todo el mes agrupado por día (más reciente primero) */
  var detail = el('div', { className: 'cal-detail cal-list', id: 'calDetail', 'aria-live': 'polite' });
  var shown = calSel.day ? (byDay[calSel.day] || []) : all;
  var tt = walletFlujo(shown);
  detail.appendChild(el('div', { className: 'cal-detail-head' }, [
    el('span', { className: 'cal-detail-title', text: calSel.day ? 'Movimientos del ' + calSel.day + ' de ' + FinDB.MESES[mo - 1] + (calSel.day === todayDay ? ' (hoy)' : '') : 'Todos los movimientos de ' + label }),
    el('div', { className: 'cal-totals' }, [
      calSel.day ? el('span', { className: 'pos num', text: 'Ingresos ' + fmt(tt.inc) }) : null,
      calSel.day ? el('span', { className: 'neg num', text: 'Egresos ' + fmt(tt.exp) }) : null,
      calSel.day ? el('button', { type: 'button', className: 'sm', id: 'calShowAll', text: 'Ver todo el mes', onclick: function () { calSel.day = 0; renderCalendar(); } }) : null,
      (appState.cuentas || []).some(function (c) { return c.activa; })
        ? el('button', { type: 'button', className: 'sm primary', id: 'calAddTx', text: '+ Transacción', onclick: function () { openTxSheet({ key: 'cal', fecha: calSelFecha() }); } }) : null
    ])
  ]));
  if (!shown.length) detail.appendChild(el('div', { className: 'cal-empty', text: calSel.day ? 'Sin movimientos este día' : 'Sin movimientos en ' + label }));
  else detail.appendChild(txGroupedList(shown, null, calSel.day ? pre + '-' + p2(calSel.day) : ''));
  box.appendChild(detail);
  if (hadFocus) {
    var btn = box.querySelector('button.cal-day[data-day="' + calSel.day + '"]');
    if (btn) btn.focus({ preventScroll: true });
  }
}

/* Error con mensaje para el usuario (lo muestra saveChange). */
function userErr(msg, cause) { var e = new Error(msg); e.mensaje = msg; e.code = (cause && cause.code) || 'app'; return e; }
/* Dos escrituras que van juntas: si la segunda falla se deshace la primera (undoFirst); si tampoco se puede,
 * el aviso dice exactamente qué quedó guardado. */
function pasos(first, second, undoFirst, nombres) {
  return Promise.resolve().then(first).then(function (r1) {
    return Promise.resolve().then(function () { return second(r1); }).catch(function (e) {
      var msg = errText(e);
      if (!undoFirst) throw userErr(msg + ' · Quedó guardado «' + nombres[0] + '» pero NO «' + nombres[1] + '». Revísalo en el Historial.', e);
      return Promise.resolve().then(function () { return undoFirst(r1); }).then(function () {
        throw userErr(msg + ' · No se guardó nada: se deshizo «' + nombres[0] + '».', e);
      }, function (e2) {
        if (e2 && e2.mensaje && /No se guardó nada/.test(e2.mensaje)) throw e2;
        throw userErr(msg + ' · Quedó guardado «' + nombres[0] + '» pero NO «' + nombres[1] + '». Revísalo en el Historial.', e);
      });
    });
  });
}
/* Saldo relativo sobre el valor guardado (no sobre lo que está en pantalla). */
function deltaSaldo(tab, id, campo, delta, texto) {
  return FinDB.updateRow(tab, id, function (b) {
    if (tab === 'Prestamos' && String(b[campo] == null ? '' : b[campo]).trim() === '') return null;   /* saldo de préstamo vacío: no se inventa */
    var o = {}; o[campo] = r2(FinDB.parseNumber(b[campo]) + delta); return o;
  }, { texto: texto });
}

function errText(e) {
  return (e && (e.mensaje || FinDB.errorMessage(e))) || 'Error desconocido';
}

function topHistFila() {
  var h = FinDB.getState().historial;
  return h.length ? (h[0]._fila || 0) : 0;
}

/* Encola una acción del usuario: (UI ya actualizada de forma optimista) → escritura en el iPhone → Guardado ✓ → toast */
function saveChange(detail, writer, opts) {
  opts = opts || {};
  if (!opts.noRender) renderAll();
  pendingOps++;
  setCloudBadge('warn', opts.busyText || 'Guardando...');
  var prevTop = 0;
  var p = opChain.then(function () {
    prevTop = topHistFila();
    return writer();
  });
  opChain = p.catch(function () {});
  p.then(function () {
    pendingOps--;
    lastActionHist = FinDB.getState().historial.filter(function (h) { return h._fila > prevTop; });
    if (pendingOps === 0) {
      refreshFromFinDB();
      renderAll();
      setCloudBadge('ok', 'Guardado ✓');
    }
    showToast(detail, !opts.noUndo);
    if (opts.onDone) opts.onDone(true);
  }, function (e) {
    pendingOps--;
    lastActionHist = [];
    var msg = errText(e);
    /* se quita de la pantalla lo que no llegó a guardarse y se relee la base */
    if (pendingOps === 0 && refreshFromFinDB()) renderAll();
    showToast('No se guardó: ' + msg, false, { sticky: true });
    setCloudBadge('err', msg);
    releerDatos({ keepBadge: true }).then(function () { setCloudBadge('err', msg); });
    if (opts.onDone) opts.onDone(false);
  });
  return p;
}

function undoHistEntries(entries, detail, onDone) {
  saveChange(detail, function () {
    var chain = Promise.resolve();
    entries.forEach(function (h) { chain = chain.then(function () { return FinDB.undo(h); }); });
    return chain;
  }, { noUndo: true, noRender: true, busyText: 'Deshaciendo...', onDone: onDone });
}

function releerDatos(opts) {
  opts = opts || {};
  if (!fdReady) return Promise.resolve();
  if (!opts.keepBadge) setCloudBadge('warn', opts.text || 'Leyendo...');
  var p = opChain.then(function () { return FinDB.loadAll(); });
  opChain = p.catch(function () {});
  return p.then(function () {
    lastLoadAt = Date.now();
    if (pendingOps > 0) return;
    if (refreshFromFinDB()) {
      renderAll();
      if (!opts.keepBadge) setCloudBadge('ok', 'Guardado ✓');
    }
  }, function (e) {
    setCloudBadge('err', errText(e));
  });
}

/* ---------- acciones de mes ---------- */
function changeMonth(id) {
  if (!appState || !appState.months[id] || id === appState.activeMonth) return;
  appState.activeMonth = id;
  simExcludedIds = {};
  editingCash = false; editingCut0Bal = false; editingCutItemKey = null; editingMonthlyItemKey = null; editingRecItemKey = null;
  activeCardAction = null; confirmingDeleteMonthId = null;
  var name = appState.months[id].name;
  saveChange('Mes activo: ' + name, function () {
    return FinDB.updateRow('Config', 'mes_activo', { valor: id }, { texto: 'Mes activo: ' + name });
  }, { noUndo: true });
}

var creatingMonth = false;   /* bloquea un segundo «Agregar Mes» mientras se crea el primero */
function createNewMonth(name) {
  name = String(name || '').trim();
  if (!name || !appState) return;
  if (creatingMonth) { showToast('Ya se está creando un mes; espera a que termine.', false); return; }
  var st = FinDB.getState();
  var lastId = appState.monthOrder[appState.monthOrder.length - 1];
  var newId = pad2(appState.monthOrder.reduce(function (mx, id) { return Math.max(mx, mesNum(id)); }, 0) + 1);
  var cutsMap = computeAllMonthsCuts();
  var prevMes = (st.meses || []).filter(function (r) { return pad2(r.mes) === lastId; })[0] || {};
  var prevCuts = appState.months[lastId].cuts;
  var ts = Date.now();
  var texto = 'Nuevo mes creado: ' + name;
  showNewMonthPanel = false;
  creatingMonth = true;
  saveChange(texto, function () {
    /* las cuotas de préstamos (pr-…) no se clonan */
    var movs = st.movimientos.filter(function (r) { return pad2(r.mes) === lastId && String(r.id || '').indexOf('pr-') !== 0; });
    var plan = st.plan.filter(function (r) { return pad2(r.mes) === lastId; });
    /* solo los cargos fijos (recurrentes); los consumos manuales (puntual) son de ese mes */
    var cons = st.consumos.filter(function (r) { return pad2(r.mes) === lastId && consTipo(r.tipo) === 'recurrente'; });
    return FinDB.crearMes(newId, {
      Meses: [{ nombre: name, caja_inicial: prevMes.caja_actual, caja_actual: prevMes.caja_actual, cuadre_a_fecha: '',
        ultimo_cuadre: prevMes.ultimo_cuadre, cuadre_anterior: prevMes.cuadre_anterior,
        saldo_mes_anterior: r2(cutsMap[lastId] ? cutsMap[lastId].cut2Final : 0) }],
      Cortes: [0, 1].map(function (i) { return { corte: i + 1, titulo: prevCuts[i].title, saldo_inicial: 0, encadenado: true, inicio_manual: false }; }),
      Movimientos: movs.map(function (r, i) { return Object.assign({}, r, { id: 'm' + ts + '_' + i, hecho: false, fecha: '' }); }),
      Plan: plan.map(function (r, i) { return Object.assign({}, r, { id: 'p' + ts + '_' + i, hecho: false }); }),
      Consumos: cons.map(function (r, i) { return Object.assign({}, r, { id: 'c' + ts + '_' + i, tipo: 'recurrente' }); })
    }, texto).then(function () { simExcludedIds = {}; });
  }, { noUndo: true, noRender: true, busyText: 'Creando mes...', onDone: function () { creatingMonth = false; renderTopPanels(); renderMonthSelector(); } });
  renderTopPanels();
}

function deleteMonth(id) {
  if (!appState || !appState.months[id] || appState.monthOrder.length <= 1) return;
  var name = appState.months[id].name;
  var texto = 'Mes eliminado: ' + name;
  var remaining = appState.monthOrder.filter(function (x) { return x !== id; });
  var newActive = appState.activeMonth === id ? remaining[remaining.length - 1] : null;
  confirmingDeleteMonthId = null;
  saveChange(texto, function () {
    return FinDB.borrarMes(id, newActive, texto).then(function () { if (newActive) simExcludedIds = {}; });
  }, { noUndo: true, noRender: true, busyText: 'Eliminando mes...' });
  renderTopPanels();
}

function saveEditCash() {
  var inp = document.getElementById('editCashInput');
  if (!inp) return;
  var val = parseNum(inp.value);
  if (isNaN(val)) return;
  var m = currentMonthData();
  var mesId = appState.activeMonth;
  m.prevCuadreDate = m.lastCuadreDate;
  m.lastCuadreDate = formatNowDateTime().full;
  m.currentCash = r2(val);
  editingCash = false;
  saveChange('Efectivo actual ajustado a ' + fmt(val), function () { return FinDB.registrarCuadre(mesId, val); });
}

function isSimActiveForMonth(id) {
  if (!appState || id !== appState.activeMonth) return false;
  return Object.keys(simExcludedIds).some(function (k) { return simExcludedIds[k]; });
}

/* Saldo inicial de los cortes (regla de la billetera):
 * - Con cuentas activas, el corte en curso según la fecha de hoy (mes + quincena) parte del efectivo de la billetera
 *   (Σ saldos de cuentas activas).
 * - Los cortes posteriores se encadenan: el Corte 2 parte del final del Corte 1 y el mes siguiente del final del Corte 2
 *   anterior (se ignora inicio_manual en los meses posteriores al actual).
 * - Los cortes pasados se muestran como hoy (heredado o saldo manual guardado), sin reescribir nada.
 * - Sin cuentas activas (o si el mes de hoy no existe en la app), todo sigue como antes. */
function computeAllMonthsCuts() {
  var map = {};
  var prev = null;
  var ef = walletEfectivo();
  var hoy = todayISO(), corteHoy = Number(hoy.slice(8, 10)) <= 15 ? 1 : 2;
  var curIdx = ef == null ? -1 : appState.monthOrder.map(mesPrefix).indexOf(hoy.slice(0, 7));
  appState.monthOrder.forEach(function (id, idx) {
    var m = appState.months[id];
    var excl = id === appState.activeMonth ? simExcludedIds : {};
    function sum(list, soloPend) {
      return r2(list.filter(function (x) { return !excl[x.id] && !(soloPend && x.done); }).reduce(function (s, x) { return s + Number(x.amount || 0); }, 0));
    }
    var c1 = m.cuts[0], c2 = m.cuts[1];
    var walletStart = idx === curIdx ? corteHoy : 0;
    /* corte en curso: lo tachado ya está en las cuentas, así que solo suma lo pendiente */
    var p1 = walletStart === 1, p2 = walletStart === 2;
    var chainForced = curIdx >= 0 && idx > curIdx;
    var isInherited = walletStart !== 1 && idx > 0 && (chainForced || !c1.manualStart);
    var cut1Start = walletStart === 1 ? ef : isInherited ? prev.cut2Final : r2(c1.initialBalance);
    var cut1In = sum(c1.incomes, p1), cut1Out = sum(c1.expenses, p1);
    var cut1InAll = sum(c1.incomes), cut1OutAll = sum(c1.expenses);
    var cut1Final = r2(cut1Start + cut1In - cut1Out);
    var cut2Start = walletStart === 2 ? ef : cut1Final;
    var cut2In = sum(c2.incomes, p2), cut2Out = sum(c2.expenses, p2);
    var cut2InAll = sum(c2.incomes), cut2OutAll = sum(c2.expenses);
    var cut2Final = r2(cut2Start + cut2In - cut2Out);
    var info = {
      idx: idx,
      isInherited: isInherited,
      walletStart: walletStart,     /* 1 o 2: ese corte parte del efectivo de la billetera; 0: no */
      chainForced: chainForced,     /* mes posterior al actual: encadenado siempre */
      /* cutXIn/Out: lo que entra en el saldo final (en el corte en curso, solo lo pendiente); *All: todo */
      cut1InAll: cut1InAll, cut1OutAll: cut1OutAll, cut2InAll: cut2InAll, cut2OutAll: cut2OutAll,
      prevMonthName: idx > 0 ? appState.months[appState.monthOrder[idx - 1]].name : '',
      cut1Start: cut1Start, cut1In: cut1In, cut1Out: cut1Out, cut1Final: cut1Final,
      cut2Start: cut2Start, cut2In: cut2In, cut2Out: cut2Out, cut2Final: cut2Final,
      monthCutsUtility: r2((cut1InAll - cut1OutAll) + (cut2InAll - cut2OutAll))
    };
    map[id] = info;
    prev = info;
  });
  return map;
}

function renderMonthSelector() {
  var sel = document.getElementById('monthSelect');
  if (!sel) return;
  clearNode(sel);
  appState.monthOrder.slice().reverse().forEach(function (id) {
    var opt = el('option', { value: id, text: appState.months[id].name });
    if (id === appState.activeMonth) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.appendChild(el('option', { value: '__sep', text: '──────────', disabled: true }));
  sel.appendChild(el('option', { value: '__new', text: '＋ Nuevo mes…', disabled: creatingMonth }));
  sel.appendChild(el('option', { value: '__all', text: '🗂 Administrar meses…' }));
  sel.value = appState.activeMonth;
}

function quickAddDestinations() {
  var list = [
    { v: 'in-0', t: 'Ingreso · Corte 1 (1–15)' },
    { v: 'in-1', t: 'Ingreso · Corte 2 (16–30)' },
    { v: 'ex-0', t: 'Gasto · Corte 1 (1–15)' },
    { v: 'ex-1', t: 'Gasto · Corte 2 (16–30)' },
    { v: 'varInc', t: 'Ingreso Variable Mensual' },
    { v: 'monthExp', t: 'Egreso Mensual' }
  ];
  appState.cards.forEach(function (c) { list.push({ v: 'card:' + c.id, t: 'Abono Tarjeta · ' + c.name }); });
  return list;
}

function saveQuickAdd(dest, desc, amt, ctaId) {
  var m = currentMonthData();
  var mesId = appState.activeMonth;
  var label = (quickAddDestinations().filter(function (d) { return d.v === dest; })[0] || {}).t || dest;
  var texto = 'Registro rápido: ' + desc + ' (' + fmt(amt) + ') → ' + label;
  if (dest.indexOf('card:') === 0 && cuentasActivas().length && !findCuenta(ctaId)) { showToast('Elige la cuenta desde la que pagas.', false); return false; }
  showQuickAddPanel = false;
  if (dest.indexOf('in-') === 0 || dest.indexOf('ex-') === 0) {
    var ci = Number(dest.slice(3));
    var cut = m.cuts[ci];
    var isInc = dest.indexOf('in-') === 0;
    var item = { id: uid('m'), desc: desc, amount: amt, done: true, orden: nextOrden(cut), fecha: defaultFecha(mesId, ci + 1), mes: mesId, corte: ci + 1, tipo: isInc ? 'Ingreso' : 'Gasto' };
    (isInc ? cut.incomes : cut.expenses).push(item);
    saveChange(texto, function () {
      return FinDB.addRow('Movimientos', { id: item.id, mes: mesId, corte: ci + 1, tipo: item.tipo, descripcion: desc, monto: amt, hecho: true, orden: item.orden, fecha: item.fecha }, { texto: texto });
    });
  } else if (dest === 'varInc' || dest === 'monthExp') {
    var pid = uid('p');
    m[dest].push({ id: pid, name: desc, amount: amt, done: true });
    saveChange(texto, function () {
      return FinDB.addRow('Plan', { id: pid, mes: mesId, grupo: dest === 'varInc' ? 'Ingreso variable' : 'Gasto mensual', nombre: desc, monto: amt, hecho: true, saldo_ref: '' }, { texto: texto });
    });
  } else if (dest.indexOf('card:') === 0) {
    var card = appState.cards.filter(function (c) { return c.id === dest.slice(5); })[0];
    if (!card) return false;
    return pagarTarjeta(card, amt, ctaId);
  }
  return true;
}
/* Categoría de un pago de tarjeta: la subcategoría de «Tarjetas de crédito» que coincide con el nombre de la
 * tarjeta; si no hay, la categoría principal; si tampoco existe, sin categoría. */
function catPagoTarjeta(card) {
  var cats = (appState && appState.categorias || []).filter(function (c) { return c.tipo === 'Gasto' && c.activa !== false; });
  var main = cats.filter(function (c) { return !c.padreId && /^tarjetas? de credito/.test(normTxt(c.nombre)); })[0];
  if (!main) return '';
  var cn = normTxt(card && card.name);
  var subs = cats.filter(function (c) { return c.padreId === main.id; });
  var sub = subs.filter(function (c) { return normTxt(c.nombre) === cn; })[0] ||
    subs.filter(function (c) { var n = normTxt(c.nombre); return n && cn && (cn.indexOf(n) !== -1 || n.indexOf(cn) !== -1); })[0];
  return (sub || main).id;
}
function cuentasActivas() { return (appState && appState.cuentas || []).filter(function (c) { return c.activa; }); }
var lastPagoCta = '';   /* última cuenta usada para pagar una tarjeta (se propone la próxima vez) */
function pagoCtaDefault() {
  var act = cuentasActivas();
  if (lastPagoCta && act.some(function (c) { return c.id === lastPagoCta; })) return lastPagoCta;
  return act.length === 1 ? act[0].id : '';
}
/* Select con borrador: la opción elegida sobrevive a los re-render. opts: [{v, t}] */
function draftSelect(key, opts, def, attrs) {
  var sel = el('select', Object.assign({}, attrs), opts.map(function (o) { return el('option', { value: o.v, text: o.t }); }));
  var v = Object.prototype.hasOwnProperty.call(fieldDrafts, key) ? fieldDrafts[key] : def;
  if (opts.some(function (o) { return o.v === v; })) sel.value = v;
  sel.setAttribute('data-draft', key);
  sel.addEventListener('change', function () { fieldDrafts[key] = sel.value; });
  return sel;
}
function pagoCtaSelect(key) {
  var act = cuentasActivas();
  if (!act.length) return null;
  return draftSelect(key, [{ v: '', t: 'Pagar desde…' }].concat(act.map(function (c) { return { v: c.id, t: c.nombre + ' · ' + fmt(cuentaSaldo(c)) }; })),
    pagoCtaDefault(), { 'aria-label': 'Cuenta desde la que pagas', className: 'pay-cta' });
}
/* Pago/abono a tarjeta.
 * Con billetera (ctaId): crea un Egreso «Pago <tarjeta>» en Transacciones (fecha hoy, categoría de la tarjeta) y baja
 *   el saldo de la tarjeta sobre el valor guardado; si lo segundo falla, se borra la transacción.
 * Sin cuentas activas (ctaId vacío): comportamiento anterior, baja el saldo y la caja del mes (Meses.caja_actual). */
function cardPagoWrite(card, mesId, amt, texto, ctaId) {
  if (ctaId) {
    var tx = { id: txIdNuevo(), fecha: todayISO(), cuenta_id: ctaId, tipo: 'Egreso', descripcion: 'Pago ' + card.name, monto: amt,
      cuenta_destino_id: '', categoria: catPagoTarjeta(card), notas: '' };
    return pasos(function () {
      return FinDB.addRow('Transacciones', tx, { texto: 'Pago de tarjeta: ' + card.name + ' ' + fmt(amt) + ' desde ' + cuentaNombre(ctaId) + ' · ' + tx.fecha });
    }, function () {
      return deltaSaldo('Tarjetas', card.id, 'saldo', -amt, texto);
    }, function () {
      return FinDB.deleteRow('Transacciones', tx.id, { texto: 'Se anula el pago a ' + card.name + ' (no se pudo bajar el saldo de la tarjeta)' });
    }, ['egreso en ' + cuentaNombre(ctaId), 'saldo de ' + card.name]);
  }
  return pasos(function () {
    return deltaSaldo('Tarjetas', card.id, 'saldo', -amt, texto);
  }, function () {
    return deltaSaldo('Meses', mesId, 'caja_actual', -amt, 'Efectivo tras pago a ' + card.name + ' (−' + fmt(amt) + ')');
  }, function () {
    return deltaSaldo('Tarjetas', card.id, 'saldo', amt, 'Se devuelve el pago a ' + card.name + ' (no se pudo actualizar el efectivo del mes)');
  }, [texto, 'efectivo del mes']);
}
/* Aplica el pago en el estado local (optimista) y lo guarda. Devuelve false si falta la cuenta. */
function pagarTarjeta(card, amt, ctaId) {
  var m = currentMonthData(), mesId = appState.activeMonth;
  var hayBilletera = cuentasActivas().length > 0;
  if (hayBilletera && !findCuenta(ctaId)) { showToast('Elige la cuenta desde la que pagas.', false); return false; }
  card.balance = r2(card.balance - amt);
  var texto = 'Pago a ' + card.name + ': ' + fmt(amt) + (hayBilletera ? ' desde ' + cuentaNombre(ctaId) : '') + ' (nuevo saldo ' + fmt(card.balance) + ')';
  if (hayBilletera) {
    lastPagoCta = ctaId;
    appState.txs.push({ id: 'tmp-pago-' + Date.now(), fecha: todayISO(), cuentaId: ctaId, tipo: 'Egreso', desc: 'Pago ' + card.name, monto: amt, destinoId: '', categoria: catPagoTarjeta(card), notas: '' });
  } else {
    m.currentCash = r2(m.currentCash - amt);
  }
  saveChange(texto, function () { return cardPagoWrite(card, mesId, amt, texto, hayBilletera ? ctaId : ''); });
  return true;
}

function renderTopPanels() {
  if (!appState) return;

  var qaEl = document.getElementById('quickAddInlinePanel');
  clearNode(qaEl);
  if (showQuickAddPanel) {
    var destSel = draftSelect('qa:dest', quickAddDestinations(), 'ex-' + (new Date().getDate() <= 15 ? 0 : 1), { 'aria-label': 'Destino' });
    var descInp = draftInput('qa:desc', { type: 'text', placeholder: 'Ej. Pago cliente, supermercado...' });
    var amtInp = draftInput('qa:amt', { type: 'number', step: '0.01', placeholder: '0,00' });
    var ctaSel = pagoCtaSelect('qa:cta');
    var ctaField = ctaSel ? el('div', { className: 'field', style: destSel.value.indexOf('card:') === 0 ? '' : 'display:none;' }, [el('label', { text: 'Pagar desde' }), ctaSel]) : null;
    destSel.addEventListener('change', function () { if (ctaField) ctaField.style.display = destSel.value.indexOf('card:') === 0 ? '' : 'none'; });
    function doSave() {
      var desc = descInp.value.trim();
      var amt = r2(parseNum(amtInp.value));
      if (!desc) { showToast('Indica el concepto.', false); return; }
      if (!(amt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
      if (!dupGuard('qa:' + destSel.value + desc + amt)) return;
      if (saveQuickAdd(destSel.value, desc, amt, ctaSel ? ctaSel.value : '') === false) return;
      clearDrafts('qa:');
    }
    descInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSave(); });
    amtInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSave(); });
    qaEl.style.display = 'block';
    qaEl.appendChild(el('div', { className: 'inline-banner' }, [
      el('div', { className: 'field' }, [el('label', { text: 'Destino' }), destSel]),
      ctaField,
      el('div', { className: 'field' }, [el('label', { text: 'Concepto / Cliente' }), descInp]),
      el('div', { className: 'field', style: 'max-width:150px;' }, [el('label', { text: 'Monto ($)' }), amtInp]),
      el('div', { style: 'display:flex; gap:6px;' }, [
        el('button', { type: 'button', className: 'primary', text: 'Guardar Movimiento', onclick: doSave }),
        el('button', { type: 'button', text: 'Cancelar', onclick: function () { showQuickAddPanel = false; clearDrafts('qa:'); renderTopPanels(); } })
      ])
    ]));
    setTimeout(function () { var a = document.activeElement; if (!(a && /^qa:/.test(a.getAttribute && a.getAttribute('data-draft') || ''))) descInp.focus({ preventScroll: true }); }, 20);
  } else {
    qaEl.style.display = 'none';
  }

  var nmEl = document.getElementById('newMonthInlinePanel');
  clearNode(nmEl);
  if (showNewMonthPanel) {
    var nameInp = draftInput('nm:name', { type: 'text', id: 'newMonthName', placeholder: 'Ej. Enero 2027' });
    function doNewMonth() { if (!nameInp.value.trim()) { showToast('Indica el nombre del mes.', false); return; } if (dupGuard('mes:' + nameInp.value.trim())) { createNewMonth(nameInp.value); clearDrafts('nm:'); } }
    nameInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doNewMonth(); });
    nmEl.style.display = 'block';
    nmEl.appendChild(el('div', { className: 'inline-banner' }, [
      el('div', { className: 'field' }, [el('label', { text: 'Nombre del Nuevo Mes (Hereda saldo final del Corte 2 anterior)' }), nameInp]),
      el('div', { style: 'display:flex; gap:6px;' }, [
        el('button', { type: 'button', className: 'primary', id: 'btnCrearMes', text: creatingMonth ? 'Creando…' : 'Agregar Mes', disabled: creatingMonth, onclick: doNewMonth }),
        el('button', { type: 'button', text: 'Cancelar', onclick: function () { showNewMonthPanel = false; renderTopPanels(); } })
      ])
    ]));
    setTimeout(function () { nameInp.focus({ preventScroll: true }); }, 20);
  } else {
    nmEl.style.display = 'none';
  }

  var allEl = document.getElementById('allMonthsInlinePanel');
  clearNode(allEl);
  if (showAllMonthsPanel) {
    var cutsMap = computeAllMonthsCuts();
    var tbody = el('tbody');

    appState.monthOrder.forEach(function (id, i) {
      var m = appState.months[id];
      var info = cutsMap[id];
      var isCurrent = id === appState.activeMonth;
      var isConfirmDel = confirmingDeleteMonthId === id;

      var actionCell = el('td', { style: 'text-align:right; white-space:nowrap;' });
      if (isCurrent) {
        actionCell.appendChild(el('span', { className: 'badge-live', text: 'Activo' }));
      } else {
        actionCell.appendChild(el('button', { type: 'button', className: 'sm primary', text: 'Abrir', onclick: function () { changeMonth(id); } }));
      }

      if (appState.monthOrder.length > 1) {
        actionCell.appendChild(document.createTextNode(' '));
        if (isConfirmDel) {
          actionCell.appendChild(el('button', { type: 'button', className: 'sm danger', text: 'Confirmar', onclick: function () { deleteMonth(id); } }));
          actionCell.appendChild(document.createTextNode(' '));
          actionCell.appendChild(el('button', { type: 'button', className: 'sm', text: '✕', onclick: function () { confirmingDeleteMonthId = null; renderTopPanels(); } }));
        } else {
          actionCell.appendChild(el('button', { type: 'button', className: 'sm danger', title: 'Eliminar mes', text: '×', onclick: function () { confirmingDeleteMonthId = id; renderTopPanels(); } }));
        }
      }

      tbody.appendChild(el('tr', null, [
        el('td', { className: 'num', text: String(i + 1) }),
        el('td', null, [el('strong', { text: m.name })]),
        el('td', { className: 'vio num', text: fmt(info.cut1Start) }),
        el('td', { className: (info.cut2Final >= 0 ? 'pos' : 'neg') + ' num' }, [el('strong', { text: fmt(info.cut2Final) })]),
        el('td', { style: 'color:var(--muted); font-size:0.78rem;', text: m.lastCuadreDate }),
        actionCell
      ]));
    });

    allEl.style.display = 'block';
    allEl.appendChild(el('div', { className: 'inline-banner column' }, [
      el('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;' }, [
        el('div', null, [
          el('strong', { style: 'font-size:0.95rem;', text: 'Meses guardados (' + appState.monthOrder.length + ')' }),
          el('p', { style: 'font-size:0.78rem; color:var(--muted);', text: 'En orden; cada mes parte del saldo final del anterior.' })
        ]),
        el('button', { type: 'button', className: 'sm', text: 'Cerrar', onclick: function () { showAllMonthsPanel = false; renderTopPanels(); } })
      ]),
      el('div', { style: 'overflow-x:auto;' }, [
        el('table', { className: 'months-table' }, [
          el('thead', null, [
            el('tr', null, [
              el('th', { text: '#' }), el('th', { text: 'Mes' }), el('th', { text: 'Saldo Inicial (Corte 1)' }),
              el('th', { text: 'Saldo Final (Corte 2)' }), el('th', { text: 'Último Cuadre' }), el('th', { style: 'text-align:right;', text: 'Acción' })
            ])
          ]),
          tbody
        ])
      ])
    ]));
  } else {
    allEl.style.display = 'none';
  }
}

/* Vuelve a pintar lo que se ve: cabecera, paneles globales, la página visible y el formulario/selector abiertos. */
function renderAll() {
  if (!appState) return;
  var ae = document.activeElement, fk = ae && ae.getAttribute && ae.getAttribute('data-draft'), selS = null, selE = null;
  if (fk) { try { selS = ae.selectionStart; selE = ae.selectionEnd; } catch (e) { selS = null; } }
  preserveScroll(function () {
    renderMonthSelector();
    renderTopPanels();
    var hc = document.getElementById('histCountBadge');
    if (hc) hc.textContent = String(changeHistory.length);
    renderPage(route.page || 'inicio');
    renderTxSheet();
    if (catPicker) renderCatPicker();
    if (fk) {
      var n = document.querySelector('[data-draft="' + fk.replace(/"/g, '\\"') + '"]');
      if (n && n !== document.activeElement) { n.focus({ preventScroll: true }); try { if (selS != null) n.setSelectionRange(selS, selE); } catch (e) { /* fecha/select */ } }
    }
  });
}

function renderKpis(cutsMap) {
  {
    var m = currentMonthData();
    var activeCutInfo = cutsMap[appState.activeMonth];

    var cashContainer = document.getElementById('kpiCashContainer');
    clearNode(cashContainer);
    /* Con cuentas activas en la billetera, el efectivo disponible es la suma de sus saldos (sin «Ajustar»). */
    var wEf = walletEfectivo();
    document.getElementById('btnEditCash').style.display = wEf != null ? 'none' : '';
    if (wEf != null) editingCash = false;
    if (wEf != null) {
      cashContainer.appendChild(el('div', { className: 'kpi-val num' + (wEf < 0 ? ' neg' : ''), id: 'kpiCash', text: fmt(wEf) }));
    } else if (editingCash) {
      var cashInp = el('input', { type: 'number', id: 'editCashInput', step: '0.01', value: m.currentCash, style: 'width:130px; padding:6px 9px;', onkeydown: function (e) { if (e.key === 'Enter') saveEditCash(); } });
      cashContainer.appendChild(el('div', { style: 'display:flex; gap:6px; align-items:center; margin:4px 0;' }, [
        cashInp,
        el('button', { type: 'button', className: 'sm primary', text: 'OK', onclick: saveEditCash }),
        el('button', { type: 'button', className: 'sm', text: '✕', onclick: function () { editingCash = false; renderAll(); } })
      ]));
      setTimeout(function () { cashInp.focus({ preventScroll: true }); cashInp.select(); }, 20);
    } else {
      cashContainer.appendChild(el('div', { className: 'kpi-val num', id: 'kpiCash', text: fmt(m.currentCash) }));
    }
    var cushion = m.currentCash - CASH_FLOOR;
    document.getElementById('kpiCashSub').textContent = wEf != null ? 'Suma de tus cuentas' : cushion >= 0 ? ('Sobre piso $800: +' + fmt(cushion)) : ('Bajo piso $800: ' + fmt(cushion));

    var totalFixedInc = m.fixedInc.reduce(function (s, x) { return s + Number(x.amount); }, 0);
    var totalVarInc = m.varInc.reduce(function (s, x) { return s + Number(x.amount); }, 0);
    var totalInc = totalFixedInc + totalVarInc;
    var totalMonthExp = m.monthExp.reduce(function (s, x) { return s + Number(x.amount); }, 0);
    var totalFixedTc = sumAmt(recAll(m));
    var totalOut = totalMonthExp + totalFixedTc;
    var netMonth = totalInc - totalOut;

    document.getElementById('kpiInc').textContent = fmt(totalInc);
    document.getElementById('kpiIncSub').textContent = 'Fijos: ' + fmt(totalFixedInc) + ' · Variables: ' + fmt(totalVarInc);
    document.getElementById('kpiExp').textContent = fmt(totalOut);
    document.getElementById('kpiExpSub').textContent = 'Egresos: ' + fmt(totalMonthExp) + ' · Fijos TC: ' + fmt(totalFixedTc);
    var netEl = document.getElementById('kpiNet');
    netEl.textContent = (netMonth >= 0 ? '+' : '') + fmt(netMonth);
    netEl.className = 'kpi-val num ' + (netMonth >= 0 ? 'pos' : 'neg');
    var netBadge = document.getElementById('kpiNetBadge');
    netBadge.textContent = netMonth >= 0 ? 'Superávit' : 'Déficit';
    netBadge.className = netMonth >= 0 ? 'badge-live' : 'badge-err';
    document.getElementById('kpiNetSub').textContent = 'Cierre Corte 2: ' + fmt(activeCutInfo.cut2Final);
  }
}

function renderCuts(cutInfo) {
  var m = currentMonthData();
  var bridge = document.getElementById('flowBridgeBar');
  clearNode(bridge);
  var c1NetChange = cutInfo.cut1In - cutInfo.cut1Out;
  var c2NetChange = cutInfo.cut2In - cutInfo.cut2Out;
  var sgn = function (n) { return (n >= 0 ? '+' : '−') + fmt(Math.abs(n)); };
  var w1 = cutInfo.walletStart === 1, w2 = cutInfo.walletStart === 2;
  /* puente compacto 2×2: rótulos cortos; la explicación va en la ayuda ⓘ */
  function step(label, cls, value) { return el('div', { className: 'bridge-step' }, [el('span', { className: 'bridge-lbl', text: label }), el('strong', { className: 'bridge-val num ' + cls, text: value })]); }
  bridge.appendChild(step(w1 ? 'Inicio · tus cuentas' : w2 ? 'Inicio · Corte 1' : 'Saldo inicial', '', fmt(cutInfo.cut1Start)));
  bridge.appendChild(step('Corte 1' + (w1 ? ' · pendiente' : ''), c1NetChange >= 0 ? 'pos' : 'neg', sgn(c1NetChange)));
  bridge.appendChild(step('Corte 2' + (w2 ? ' · pendiente' : ''), c2NetChange >= 0 ? 'pos' : 'neg', sgn(c2NetChange)));
  bridge.appendChild(step('Cierre del mes', cutInfo.cut2Final >= 0 ? '' : 'neg', fmt(cutInfo.cut2Final)));
  bridge.appendChild(helpTip('Cómo se calcula', (w1 ? 'El Corte 1 está en curso: parte del efectivo de tus cuentas y suma solo lo pendiente (lo tachado ya está en tus cuentas). '
    : w2 ? 'El Corte 2 está en curso: parte del efectivo de tus cuentas (' + fmt(cutInfo.cut2Start) + ') y suma solo lo pendiente. '
    : '') + 'Saldo final de cada corte = saldo inicial + ingresos − gastos. El final del Corte 1 pasa como inicio del Corte 2 y el final del Corte 2 como inicio del mes siguiente.', 'bridge-help'));

  var simBadge = document.getElementById('simStatusBadge');
  if (simBadge) simBadge.style.display = isSimActiveForMonth(appState.activeMonth) ? 'inline-flex' : 'none';

  var container = document.getElementById('cutsContainer');
  clearNode(container);
  var q = cutSearchQuery.toLowerCase();

  var monthId = appState.activeMonth;
  /* corte que se abre por defecto: el de hoy si el mes es el actual; si no, el 1 */
  var hoy = todayISO(), corteHoy = hoy.slice(0, 7) === mesPrefix(monthId) ? (Number(hoy.slice(8, 10)) <= 15 ? 0 : 1) : 0;
  m.cuts.forEach(function (cut, idx) {
    var startBal = idx === 0 ? cutInfo.cut1Start : cutInfo.cut2Start;
    var sumIn = idx === 0 ? cutInfo.cut1In : cutInfo.cut2In;
    var sumOut = idx === 0 ? cutInfo.cut1Out : cutInfo.cut2Out;
    var cutNet = idx === 0 ? cutInfo.cut1Final : cutInfo.cut2Final;
    var enCurso = cutInfo.walletStart === idx + 1;   /* solo suma lo pendiente */
    var allIn = idx === 0 ? cutInfo.cut1InAll : cutInfo.cut2InAll;
    var allOut = idx === 0 ? cutInfo.cut1OutAll : cutInfo.cut2OutAll;
    var realIn = cut.incomes.filter(function (i) { return i.done && !simExcludedIds[i.id]; }).reduce(function (s, i) { return s + Number(i.amount); }, 0);
    var doneInCount = cut.incomes.filter(function (i) { return i.done; }).length;
    var inPct = allIn > 0 ? Math.min(100, (realIn / allIn) * 100) : 0;
    var realOut = cut.expenses.filter(function (e) { return e.done && !simExcludedIds[e.id]; }).reduce(function (s, e) { return s + Number(e.amount); }, 0);
    var doneOutCount = cut.expenses.filter(function (e) { return e.done; }).length;
    var outPct = allOut > 0 ? Math.min(100, (realOut / allOut) * 100) : 0;

    if (idx === 1) {
      container.appendChild(el('div', { className: 'chain-connector', text: cutInfo.walletStart === 2
        ? '↓ El Corte 2 parte de tus cuentas: ' + fmt(startBal)
        : '↓ El final del Corte 1 pasa al Corte 2: ' + fmt(startBal) }));
    }
    var walletLbl = enCurso ? el('div', { className: 'cut-wallet-start' }, [
      el('span', { text: 'Saldo inicial · tus cuentas' }), el('strong', { className: 'num', text: fmt(startBal) }),
      helpTip('Por qué', 'Lo tachado ya está en tus cuentas: el saldo final suma solo lo pendiente.', 'cut-wallet-note')
    ]) : null;
    var pendTag = enCurso ? ' pendiente' : '';

    function matchesFilter(item) {
      if (cutStatusFilter === 'pending' && item.done) return false;
      if (cutStatusFilter === 'done' && !item.done) return false;
      if (q && String(item.desc || '').toLowerCase().indexOf(q) === -1) return false;
      return true;
    }

    function deleteCutItem(item, listKey, rowNode) {
      var lid = loanIdFromMov(item.id), L = lid ? findLoan(lid) : null;
      /* una cuota de préstamo tachada devuelve la cuota al préstamo al borrarla */
      var lp = L && item.done ? loanPagoPatch(L, -1) : null;
      var tDel = 'Eliminado de ' + cut.title + ': ' + item.desc + (lp ? ' · ' + L.nombre + ': ' + lp.cuotas_pagadas + ' cuotas pagadas' : '');
      var snap = { id: item.id, mes: item.mes, corte: item.corte, tipo: item.tipo, descripcion: item.desc, monto: item.amount, hecho: item.done, orden: item.orden, fecha: item.fecha };
      animateOut([rowNode], function () {
        cut[listKey] = cut[listKey].filter(function (x) { return x.id !== item.id; });
        if (editingCutItemKey && editingCutItemKey.indexOf(':' + item.id) > -1) editingCutItemKey = null;
        rowMenuKey = null;
        if (lp) applyLoanPatchLocal(L, lp);
        saveChange(tDel, function () {
          if (!lp) return FinDB.deleteRow('Movimientos', item.id, { texto: tDel });
          return pasos(function () { return FinDB.deleteRow('Movimientos', item.id, { texto: tDel }); },
            function () { return loanPagoWrite(L, -1, 'Cuota anulada al borrarla del flujo: '); },
            function () { return FinDB.addRow('Movimientos', snap, { texto: 'Se restaura ' + item.desc + ' (no se pudo devolver la cuota al préstamo)' }); },
            ['borrar ' + item.desc, 'cuotas pagadas de ' + L.nombre]);
        });
      });
    }

    function buildCutRow(item, listKey, colorClass) {
      var rowKey = cut.id + ':' + listKey + ':' + item.id;
      var isSimExcluded = Boolean(simExcludedIds[item.id]);
      if (editingCutItemKey === rowKey) {
        var dk = 'cutE:' + item.id + ':';
        var dInp = draftInput(dk + 'd', { type: 'text', value: item.desc, 'aria-label': 'Descripción' });
        var aInp = draftInput(dk + 'a', { type: 'number', step: '0.01', value: item.amount, 'aria-label': 'Monto' });
        var fInp = draftInput(dk + 'f', { type: 'date', value: item.fecha || '', title: 'Fecha del movimiento (mueve el ítem al corte de esa fecha)', 'aria-label': 'Fecha' });
        function commitEdit() {
          var newAmt = r2(parseNum(aInp.value));
          if (!(newAmt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
          var dp = movDatePatch(item, fInp.value);
          if (!dp.ok) { showToast(dp.error, false); return; }
          var newDesc = dInp.value.trim() || item.desc;
          var patch = Object.assign({}, dp.patch);
          if (newDesc !== item.desc) patch.descripcion = newDesc;
          if (newAmt !== r2(item.amount)) patch.monto = newAmt;
          editingCutItemKey = null; clearDrafts(dk);
          if (!Object.keys(patch).length) { renderAll(); return; }
          item.desc = newDesc; item.amount = newAmt;
          applyMovLocal(item, dp);
          var tEd = 'Editado en ' + cut.title + ': ' + item.desc + ' (' + fmt(item.amount) + ')' + dp.texto;
          saveChange(tEd, function () { return FinDB.updateRow('Movimientos', item.id, patch, { texto: tEd }); });
        }
        [dInp, aInp, fInp].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') commitEdit(); }); });
        return el('div', { className: 'item-row editing' }, [
          el('div', { className: 'inline-edit-group' }, [
            dInp, aInp, fInp,
            el('button', { type: 'button', className: 'sm primary', text: 'Guardar', onclick: commitEdit }),
            el('button', { type: 'button', className: 'sm', text: '✕', 'aria-label': 'Cancelar', onclick: function () { editingCutItemKey = null; clearDrafts(dk); renderAll(); } })
          ])
        ]);
      }
      var row = itemRowWithMenu('cut:' + item.id, (item.done ? 'done' : '') + (isSimExcluded ? ' sim-excluded' : '') + enterCls(item.id), [
        el('input', { type: 'checkbox', checked: item.done, 'aria-label': (item.done ? 'Desmarcar ' : 'Marcar ') + item.desc, onchange: function () { toggleMovDone(item); } }),
        el('span', { className: 'item-name', title: item.desc, text: item.desc })
      ], [
        el('strong', { className: colorClass + ' num', text: fmt(item.amount) })
      ], [
        el('button', { type: 'button', className: 'sm', title: isSimExcluded ? 'Incluir en cálculo' : 'Simular sin este ítem (Qué pasaría si...)', text: isSimExcluded ? '🚫 Incluir' : '👁️ Simular sin él', onclick: function () { simExcludedIds[item.id] = !isSimExcluded; rowMenuKey = null; renderAll(); } }),
        el('button', { type: 'button', className: 'sm', title: 'Editar', text: '✎ Editar', onclick: function () { editingCutItemKey = rowKey; rowMenuKey = null; renderAll(); } }),
        el('button', { type: 'button', className: 'sm danger', title: 'Eliminar', text: '× Eliminar', onclick: function () { deleteCutItem(item, listKey, row); } })
      ]);
      return row;
    }

    var rightHeaderControls = el('div', { className: 'cut-head-ctrl' });
    if (idx === 0 && (cutInfo.walletStart === 1 || cutInfo.chainForced)) {
      /* corte en curso (efectivo de la billetera) o posterior (encadenado): el saldo inicial no se edita a mano */
      if (cutInfo.chainForced) rightHeaderControls.appendChild(el('span', { className: 'muted-txt', text: 'Heredado de ' + cutInfo.prevMonthName }));
    } else if (idx === 0) {
      if (editingCut0Bal) {
        var bInp = draftInput('cut0bal:' + monthId, { type: 'number', step: '0.01', value: startBal, className: 'inp-amt', 'aria-label': 'Saldo inicial' });
        function saveBal0() {
          var v0 = r2(parseNum(bInp.value));
          if (isNaN(v0)) { showToast('Indica un número.', false); return; }
          cut.initialBalance = v0; cut.manualStart = true; editingCut0Bal = false; clearDrafts('cut0bal:');
          var tBal = 'Saldo inicial Corte 1 (' + m.name + ') actualizado a ' + fmt(v0);
          saveChange(tBal, function () { return FinDB.updateRow('Cortes', { mes: monthId, corte: 1 }, { saldo_inicial: v0, inicio_manual: 'TRUE' }, { texto: tBal }); });
        }
        bInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') saveBal0(); });
        rightHeaderControls.appendChild(bInp);
        rightHeaderControls.appendChild(el('button', { type: 'button', className: 'sm primary', text: 'Guardar', onclick: saveBal0 }));
        rightHeaderControls.appendChild(el('button', { type: 'button', className: 'sm', text: '✕', 'aria-label': 'Cancelar', onclick: function () { editingCut0Bal = false; clearDrafts('cut0bal:'); renderAll(); } }));
      } else {
        if (cutInfo.idx > 0) {
          if (cutInfo.isInherited) {
            rightHeaderControls.appendChild(el('span', { className: 'muted-txt', text: 'Heredado de ' + cutInfo.prevMonthName }));
          } else {
            rightHeaderControls.appendChild(el('span', { className: 'warn-txt', text: 'Saldo manual' }));
            rightHeaderControls.appendChild(el('button', { type: 'button', className: 'sm', text: 'Auto-heredar', onclick: function () {
              delete cut.manualStart;
              var tRe = 'Saldo inicial Corte 1 (' + m.name + ') re-enlazado';
              saveChange(tRe, function () { return FinDB.updateRow('Cortes', { mes: monthId, corte: 1 }, { inicio_manual: 'FALSE' }, { texto: tRe }); });
            } }));
          }
        }
        rightHeaderControls.appendChild(el('button', { type: 'button', className: 'sm primary', text: 'Editar Saldo Inicial', onclick: function () { editingCut0Bal = true; renderAll(); } }));
      }
    }

    var dkA = 'cutA:' + monthId + ':' + idx + ':';
    function addCutItem(tipo, descInp, amtInp) {
      var desc = descInp.value.trim(), amt = r2(parseNum(amtInp.value));
      if (!desc) { showToast('Indica la descripción.', false); return; }
      if (!(amt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
      if (!dupGuard('cut:' + monthId + idx + tipo + desc + amt)) return;
      var newItem = { id: uid('m'), desc: desc, amount: amt, done: false, orden: nextOrden(cut), fecha: '', mes: monthId, corte: idx + 1, tipo: tipo };
      (tipo === 'Ingreso' ? cut.incomes : cut.expenses).push(newItem);
      markNew(newItem.id);
      clearDrafts(dkA + (tipo === 'Ingreso' ? 'in' : 'ex'));
      var tAdd = (tipo === 'Ingreso' ? 'Ingreso' : 'Gasto') + ' agregado en ' + cut.title + ': ' + desc + ' (' + fmt(amt) + ')';
      saveChange(tAdd, function () {
        return FinDB.addRow('Movimientos', { id: newItem.id, mes: monthId, corte: idx + 1, tipo: tipo, descripcion: desc, monto: amt, hecho: false, orden: newItem.orden, fecha: '' }, { texto: tAdd });
      });
    }
    var inDescInp = draftInput(dkA + 'in-d', { type: 'text', placeholder: 'Descripción ingreso...', 'aria-label': 'Descripción del ingreso' });
    var inAmtInp = draftInput(dkA + 'in-a', { type: 'number', placeholder: 'Valor', step: '0.01', 'aria-label': 'Valor del ingreso' });
    function addIncCut() { addCutItem('Ingreso', inDescInp, inAmtInp); }
    inDescInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') addIncCut(); });
    inAmtInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') addIncCut(); });
    var exDescInp = draftInput(dkA + 'ex-d', { type: 'text', placeholder: 'Descripción gasto...', 'aria-label': 'Descripción del gasto' });
    var exAmtInp = draftInput(dkA + 'ex-a', { type: 'number', placeholder: 'Valor', step: '0.01', 'aria-label': 'Valor del gasto' });
    function addExpCut() { addCutItem('Gasto', exDescInp, exAmtInp); }
    exDescInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') addExpCut(); });
    exAmtInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') addExpCut(); });

    var incCol = el('div', { className: 'cut-col' }, [
      el('div', { className: 'cut-col-head' }, [el('span', { className: 'pos', text: enCurso ? 'Ingresos pendientes' : 'Ingresos del Corte' }), el('span', { className: 'pos num', title: enCurso ? 'Total del corte: ' + fmt(allIn) : null, text: fmt(sumIn) })]),
      el('div', { className: 'cut-col-sub' }, [el('span', { text: doneInCount + ' de ' + cut.incomes.length + ' cobrados' }), el('span', { className: 'num', text: 'Real: ' + fmt(realIn) + ' (' + Math.round(inPct) + '%)' })]),
      el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill', style: 'width:' + inPct + '%' })])
    ]);
    cut.incomes.filter(matchesFilter).forEach(function (item) { incCol.appendChild(buildCutRow(item, 'incomes', 'pos')); });
    incCol.appendChild(el('div', { className: 'inline-add' }, [inDescInp, inAmtInp, el('button', { type: 'button', className: 'sm primary', text: '+ Ingreso', onclick: addIncCut })]));

    var expCol = el('div', { className: 'cut-col' }, [
      el('div', { className: 'cut-col-head' }, [el('span', { className: 'neg', text: enCurso ? 'Gastos pendientes' : 'Gastos del Corte' }), el('span', { className: 'neg num', title: enCurso ? 'Total del corte: ' + fmt(allOut) : null, text: fmt(sumOut) })]),
      el('div', { className: 'cut-col-sub' }, [el('span', { text: doneOutCount + ' de ' + cut.expenses.length + ' pagados' }), el('span', { className: 'num', text: 'Pagado: ' + fmt(realOut) + ' (' + Math.round(outPct) + '%)' })]),
      el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill crimson', style: 'width:' + outPct + '%' })])
    ]);
    cut.expenses.filter(matchesFilter).forEach(function (item) { expCol.appendChild(buildCutRow(item, 'expenses', 'neg')); });
    expCol.appendChild(el('div', { className: 'inline-add' }, [exDescInp, exAmtInp, el('button', { type: 'button', className: 'sm primary', text: '+ Gasto', onclick: addExpCut })]));

    container.appendChild(cx('cut:' + monthId + ':' + idx, {
      className: 'cut-card' + (enCurso ? ' en-curso' : ''), open: idx === corteHoy || !!q || cutStatusFilter !== 'all', attrs: { 'data-cut': String(idx + 1) },
      label: cut.title + ', saldo final ' + fmt(cutNet),
      head: [
        el('div', { className: 'cut-title' }, [el('span', { text: cut.title }), el('span', { className: 'saldo-pill num' + (cutInfo.walletStart === idx + 1 ? ' wallet' : ''), title: cutInfo.walletStart === idx + 1 ? 'Saldo inicial: efectivo de tus cuentas' : null, text: (cutInfo.walletStart === idx + 1 ? '👛 ' : 'Inicial ') + fmt(startBal) })]),
        el('div', { className: 'cut-head-sum num' }, [
          el('span', { className: 'pos', text: '+' + fmt(r2(sumIn)) }),
          el('span', { className: 'neg', text: '−' + fmt(r2(sumOut)) }),
          el('strong', { className: cutNet >= 0 ? 'pos' : 'neg', text: '= ' + fmt(cutNet) }),
          enCurso ? el('span', { className: 'pend-tag', text: 'solo pendiente' }) : null
        ])
      ],
      body: [
        walletLbl,
        idx === 0 && rightHeaderControls.childNodes.length ? el('div', { className: 'cut-header' }, [rightHeaderControls]) : null,
        el('div', { className: 'cut-body' }, [incCol, expCol]),
        el('div', { className: 'cut-footer' }, [
          el('div', { className: 'cut-footer-row' }, [
            el('span', { className: 'muted-txt', text: 'Saldo final del corte' }),
            el('strong', { className: (cutNet >= 0 ? 'pos' : 'neg') + ' num', text: fmt(cutNet) })
          ]),
          helpTip('Fórmula', (enCurso ? 'Tus cuentas (' : 'Saldo inicial (') + fmt(startBal) + ') + Ingresos' + pendTag + ' (' + fmt(sumIn) + ') − Gastos' + pendTag + ' (' + fmt(sumOut) + ') = ' + fmt(cutNet))
        ])
      ].filter(Boolean)
    }));
  });

  var banner = document.getElementById('monthTotalBanner');
  clearNode(banner);
  banner.appendChild(el('span', { className: 'sec-lbl', text: 'Cierre de ' + m.name }));
  banner.appendChild(el('div', { className: 'banner-nums' }, [
    el('div', null, [
      el('span', { className: 'muted-txt', text: 'Variación del mes' }),
      el('strong', { className: (cutInfo.monthCutsUtility >= 0 ? 'pos' : 'neg') + ' num', text: fmt(cutInfo.monthCutsUtility) })
    ]),
    el('div', null, [
      el('span', { className: 'muted-txt', text: 'Saldo final (inicio del próximo mes)' }),
      el('strong', { className: 'big-num num' + (cutInfo.cut2Final >= 0 ? '' : ' neg'), text: fmt(cutInfo.cut2Final) })
    ])
  ]));
  banner.appendChild(helpTip('Cómo se calcula', 'El saldo final del Corte 2 pasa automáticamente al siguiente mes. La variación suma los ingresos y gastos de los dos cortes.' + (cutInfo.walletStart ? ' Corte ' + cutInfo.walletStart + ' en curso: parte de tus cuentas y suma solo lo pendiente (lo tachado ya está en tus cuentas).' : '')));
}

/* ---------- VIEW 2: INGRESOS Y EGRESOS ---------- */
var PLAN_GROUP_NAMES = { fixedInc: 'Ingreso fijo', varInc: 'Ingreso variable', monthExp: 'Gasto mensual' };

function sumAmt(arr) { return arr.reduce(function (s, x) { return s + Number(x.amount); }, 0); }

function renderIngresosEgresos() {
  var m = currentMonthData();
  document.getElementById('sumFixedInc').textContent = fmt(sumAmt(m.fixedInc));
  document.getElementById('sumVarInc').textContent = fmt(sumAmt(m.varInc));
  document.getElementById('sumMonthExp').textContent = fmt(sumAmt(m.monthExp));
  var recTot = sumAmt(recAll(m));
  document.getElementById('sumRecTc').textContent = fmt(recTot);
  populateMonthlyList('fixedIncList', m.fixedInc, 'fixedInc', 'pos');
  populateMonthlyList('varIncList', m.varInc, 'varInc', 'pos');
  populateMonthlyList('monthExpList', m.monthExp, 'monthExp', 'neg');
  renderRecCards(m);
}

/* Fila editable del plan mensual (Plan) o de cargos fijos en tarjetas (Consumos). */
function planRow(o) {
  var item = o.item, rowKey = o.key + ':' + item.id, dk = 'planE:' + item.id + ':';
  if (o.editing === rowKey) {
    var nInp = draftInput(dk + 'n', { type: 'text', value: item.name, 'aria-label': 'Nombre' });
    var aInp = draftInput(dk + 'a', { type: 'number', step: '0.01', value: item.amount, 'aria-label': 'Monto' });
    function commit() {
      var newAmt = r2(parseNum(aInp.value));
      if (!(newAmt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
      var newName = nInp.value.trim() || item.name;
      var patch = {};
      if (newName !== item.name) patch[o.nameCol] = newName;
      if (newAmt !== r2(item.amount)) patch.monto = newAmt;
      o.setEditing(null); clearDrafts(dk);
      if (!Object.keys(patch).length) { renderAll(); return; }
      item.name = newName; item.amount = newAmt;
      var t = 'Actualizado: ' + item.name + ' → ' + fmt(item.amount);
      saveChange(t, function () { return FinDB.updateRow(o.tab, item.id, patch, { texto: t }); });
    }
    nInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') commit(); });
    aInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') commit(); });
    return el('div', { className: 'item-row editing' }, [
      el('div', { className: 'inline-edit-group' }, [
        nInp, aInp,
        el('button', { type: 'button', className: 'sm primary', text: 'Guardar', onclick: commit }),
        el('button', { type: 'button', className: 'sm', text: '✕', 'aria-label': 'Cancelar', onclick: function () { o.setEditing(null); clearDrafts(dk); renderAll(); } })
      ])
    ]);
  }
  var row = itemRowWithMenu(o.tab + ':' + item.id, (o.check && item.done ? 'done' : '') + enterCls(item.id), [
    o.check ? el('input', { type: 'checkbox', checked: item.done, 'aria-label': (item.done ? 'Desmarcar ' : 'Marcar ') + item.name, onchange: function () {
      var want = !item.done;
      item.done = want;
      saveChange((want ? 'Completado: ' : 'Pendiente: ') + item.name + ' (' + fmt(item.amount) + ')', function () { return FinDB.setHecho('Plan', item.id, want); });
    } }) : null,
    el('span', { className: 'item-name', title: item.name, text: item.name })
  ], [el('strong', { className: o.color + ' num', text: fmt(item.amount) })], [
    el('button', { type: 'button', className: 'sm', title: 'Editar', text: '✎ Editar', onclick: function () { o.setEditing(rowKey); rowMenuKey = null; renderAll(); } }),
    el('button', { type: 'button', className: 'sm danger', title: 'Eliminar', text: '× Eliminar', onclick: function () {
      animateOut([row], function () {
        o.remove(item);
        rowMenuKey = null;
        var t = 'Eliminado: ' + item.name;
        saveChange(t, function () { return FinDB.deleteRow(o.tab, item.id, { texto: t }); });
      });
    } })
  ]);
  return row;
}
function populateMonthlyList(elId, arr, key, colorClass) {
  var box = document.getElementById(elId);
  if (!box) return;
  clearNode(box);
  var m = currentMonthData();
  arr.forEach(function (item) {
    box.appendChild(planRow({ item: item, key: key, tab: 'Plan', nameCol: 'nombre', color: colorClass, check: true, editing: editingMonthlyItemKey,
      setEditing: function (k) { editingMonthlyItemKey = k; }, remove: function (it) { m[key] = m[key].filter(function (x) { return x.id !== it.id; }); } }));
  });
}

/* Nombre de una tarjeta por id (también las inactivas, para que ninguna fila quede sin dueño visible). */
function cardNameOf(tid) {
  var c = (appState && appState.cards || []).filter(function (x) { return x.id === tid; })[0];
  if (c) return { name: c.name, active: true };
  var t = ((FinDB.getState() || {}).tarjetas || []).filter(function (x) { return String(x.id) === tid; })[0];
  if (t) return { name: String(t.nombre || tid), active: false };
  return { name: tid ? 'Tarjeta ' + tid : 'Sin tarjeta', active: false };
}
/* Grupos {tid, name, active, items} de un cubo de consumos (m.recCons / m.cardCons): tarjetas activas
   en su orden y después las que no están activas o no existen. */
function consGroups(bucket) {
  var tids = Object.keys(bucket || {}).filter(function (k) { return bucket[k] && bucket[k].length; });
  var order = (appState && appState.cards || []).map(function (c) { return c.id; });
  tids.sort(function (a, b) {
    var ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib) || (a < b ? -1 : a > b ? 1 : 0);
  });
  return tids.map(function (tid) { var n = cardNameOf(tid); return { tid: tid, name: n.name, active: n.active, items: bucket[tid] }; });
}
/* Lista de cargos fijos (Consumos recurrentes) de UNA tarjeta, editable. */
function recListFor(m, tid, items) {
  return items.map(function (item) {
    return planRow({ item: item, key: 'rec', tab: 'Consumos', nameCol: 'descripcion', color: 'vio', check: false, editing: editingRecItemKey,
      setEditing: function (k) { editingRecItemKey = k; },
      remove: function (it) { m.recCons[tid] = (m.recCons[tid] || []).filter(function (x) { return x.id !== it.id; }); } });
  });
}
function renderRecCards(m) {
  var box = document.getElementById('recCardsBox');
  if (!box) return;
  clearNode(box);
  var groups = consGroups(m.recCons);
  if (!groups.length) box.appendChild(el('div', { className: 'cal-empty', text: 'Sin cargos fijos en tarjetas este mes.' }));
  groups.forEach(function (g) {
    box.appendChild(el('div', { className: 'rec-group', 'data-rec-card': g.tid }, [
      el('div', { className: 'rec-group-h' + (g.active ? '' : ' warn') }, [
        el('span', { text: g.name + (g.active ? '' : ' (no activa)') }), el('strong', { className: 'vio num', text: fmt(sumAmt(g.items)) })
      ])
    ].concat(recListFor(m, g.tid, g.items))));
  });
  /* consumos manuales de tarjetas que ya no están activas: no se ven en ninguna tarjeta, así que se listan aquí */
  var huerf = consGroups(m.cardCons).filter(function (g) { return !g.active; });
  huerf.forEach(function (g) {
    box.appendChild(el('div', { className: 'rec-group', 'data-punt-card': g.tid }, [
      el('div', { className: 'rec-group-h warn' }, [
        el('span', { text: 'Consumos manuales · ' + g.name + ' (no activa)' }), el('strong', { className: 'num', text: fmt(sumAmt(g.items)) })
      ])
    ].concat(g.items.map(function (it) { return puntRow(m, null, it); }))));
  });
  var sel = document.getElementById('newRecCard');
  if (sel) {
    var prev = sel.value;
    clearNode(sel);
    (appState.cards || []).forEach(function (c) { sel.appendChild(el('option', { value: c.id, text: c.name })); });
    if (prev && (appState.cards || []).some(function (c) { return c.id === prev; })) sel.value = prev;
    sel.disabled = !(appState.cards || []).length;
  }
}

function addPlanItem(key, nameId, amtId) {
  var nInp = document.getElementById(nameId);
  var aInp = document.getElementById(amtId);
  var name = nInp.value.trim();
  var amt = r2(parseNum(aInp.value));
  if (!appState) return;
  if (!name) { showToast('Indica el nombre.', false); return; }
  if (!(amt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
  if (!dupGuard('plan:' + key + name + amt)) return;
  var m = currentMonthData();
  var mesId = appState.activeMonth;
  var pid = uid('p');
  m[key].push({ id: pid, name: name, amount: amt, done: false });
  markNew(pid);
  nInp.value = ''; aInp.value = '';
  var t = 'Agregado: ' + name + ' (' + fmt(amt) + ')';
  saveChange(t, function () {
    return FinDB.addRow('Plan', { id: pid, mes: mesId, grupo: PLAN_GROUP_NAMES[key], nombre: name, monto: amt, hecho: false, saldo_ref: '' }, { texto: t });
  });
}

/* Agrega un cargo fijo (Consumos tipo recurrente) a una tarjeta, en el mes activo. */
function addRecItem(cardId, nameId, amtId) {
  var nInp = document.getElementById(nameId);
  var aInp = document.getElementById(amtId);
  if (!appState || !nInp || !aInp) return;
  var name = nInp.value.trim();
  var amt = r2(parseNum(aInp.value));
  if (!cardId) { showToast('Elige la tarjeta.', false); return; }
  if (!name) { showToast('Indica el nombre.', false); return; }
  if (!(amt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
  if (!dupGuard('rec:' + cardId + name + amt)) return;
  var m = currentMonthData();
  var mesId = appState.activeMonth;
  var cid = uid('c');
  (m.recCons[cardId] = m.recCons[cardId] || []).push({ id: cid, name: name, amount: amt, tid: cardId, tipo: 'recurrente', mes: mesId });
  markNew(cid);
  nInp.value = ''; aInp.value = '';
  if (nInp.id) clearDrafts(nInp.id); if (aInp.id) clearDrafts(aInp.id);
  var t = 'Cargo fijo agregado en ' + cardNameOf(cardId).name + ': ' + name + ' (' + fmt(amt) + ')';
  saveChange(t, function () {
    return FinDB.addRow('Consumos', { id: cid, mes: mesId, tarjeta_id: cardId, descripcion: name, monto: amt, tipo: 'recurrente' }, { texto: t });
  });
}

/* ---------- VIEW 3: TARJETAS ---------- */
function getCardThemeClass(name) {
  var n = String(name || '').toLowerCase();
  if (n.indexOf('discover') !== -1) return 'cc-theme-discover';
  if (n.indexOf('pichincha') !== -1) return 'cc-theme-pichincha';
  if (n.indexOf('pacífico') !== -1 || n.indexOf('pacifico') !== -1) return 'cc-theme-pacifico';
  if (n.indexOf('diners') !== -1) return 'cc-theme-diners';
  if (n.indexOf('produ') !== -1) return 'cc-theme-produbanco';
  if (n.indexOf('guayaquil') !== -1) return 'cc-theme-guayaquil';
  return 'cc-theme-default';
}

function cardFormFields(c) {
  var dk = 'card:' + (c ? c.id : 'nueva') + ':';
  var f = {
    name: draftInput(dk + 'name', { type: 'text', placeholder: 'Nombre de la tarjeta', value: c ? c.name : '' }),
    balance: draftInput(dk + 'bal', { type: 'number', step: '0.01', placeholder: 'Saldo / Deuda', value: c ? c.balance : '' }),
    limit: draftInput(dk + 'lim', { type: 'number', step: '0.01', placeholder: 'Cupo', value: c ? c.limit : '' }),
    rule: draftInput(dk + 'rule', { type: 'text', placeholder: 'Regla de uso', value: c ? c.rule : '' }),
    pay: draftInput(dk + 'pay', { type: 'number', step: '0.01', placeholder: 'Cuota mensual', value: c ? c.monthlyPay : '' }),
    group: draftInput(dk + 'group', { type: 'text', placeholder: 'Opcional: mismo nombre = cupo compartido', value: c ? (c.group || '') : '' }),
    corte: draftInput(dk + 'corte', { type: 'number', step: '1', min: '1', max: '31', placeholder: '31 = fin de mes', value: c && c.diaCorte ? c.diaCorte : (c ? 31 : '') }),
      budget: draftInput(dk + 'budget', { type: 'number', step: '0.01', min: '0', placeholder: 'Vacío = sin presupuesto', value: c && c.budget ? c.budget : '' })
  };
  f.draftKey = dk;
  var lbl = 'font-size:0.72rem; font-weight:700; color:var(--muted);';
  function fld(t, inp, extra) { return el('div', { style: 'display:flex; flex-direction:column; gap:3px; flex:1; min-width:110px;' + (extra || '') }, [el('label', { style: lbl, text: t }), inp]); }
  f.rows = [
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Nombre', f.name), fld('Regla', f.rule)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Saldo ($)', f.balance), fld('Cupo ($)', f.limit), fld('Cuota ($)', f.pay)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Grupo de cupo', f.group), fld('Día de corte (31 = fin de mes)', f.corte)]),
      el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Presupuesto mensual de gasto ($)', f.budget)])
  ];
  f.readCorte = function () { var d = parseInt(f.corte.value, 10); return d >= 1 && d <= 30 ? d : 31; };
  return f;
}

/* Tarjetas con el mismo grupo_cupo comparten un solo cupo: cupo = máximo del grupo, usado = Σ saldos del grupo. */
function cardGroupMembers(c) {
  var g = String(c.group || '').trim().toLowerCase();
  if (!g) return [c];
  var list = appState.cards.filter(function (x) { return String(x.group || '').trim().toLowerCase() === g; });
  return list.length ? list : [c];
}
function cardCupoInfo(c) {
  var members = cardGroupMembers(c);
  if (members.length < 2) return { limit: r2(c.limit), used: r2(c.balance), shared: false, others: [] };
  return {
    limit: r2(members.reduce(function (mx, x) { return Math.max(mx, Number(x.limit) || 0); }, 0)),
    used: r2(members.reduce(function (s, x) { return s + Number(x.balance || 0); }, 0)),
    shared: true,
    others: members.filter(function (x) { return x !== c; })
  };
}

function renderNewCardPanel() {
  var box = document.getElementById('newCardInlinePanel');
  clearNode(box);
  if (!showNewCardPanel) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  var f = cardFormFields(null);
  function save() {
    var name = f.name.value.trim();
    if (!name) { showToast('Indica el nombre de la tarjeta.', false); return; }
    var nums = [f.balance, f.limit, f.pay].map(function (i) { return String(i.value).trim() === '' ? 0 : parseNum(i.value); });
    if (nums.some(function (n) { return isNaN(n) || n < 0; })) { showToast('Saldo, cupo y cuota deben ser números (0 o más).', false); return; }
    if (!dupGuard('card:' + name)) return;
    clearDrafts(f.draftKey);
    var card = {
      id: uid('tc_'), name: name, balance: r2(parseNum(f.balance.value) || 0), limit: r2(parseNum(f.limit.value) || 0),
      rule: f.rule.value.trim(), monthlyPay: r2(parseNum(f.pay.value) || 0), paidThisMonth: false,
      group: f.group.value.trim(), diaCorte: f.readCorte() === 31 ? 0 : f.readCorte()
    };
    appState.cards.push(card);
    showNewCardPanel = false;
    var t = 'Nueva tarjeta: ' + card.name + ' (' + fmt(card.balance) + ')';
    saveChange(t, function () {
      return FinDB.addRow('Tarjetas', { id: card.id, nombre: card.name, saldo: card.balance, cupo: card.limit, uso: card.rule, pago_mensual: card.monthlyPay, pagado_mes: false, activa: true, grupo_cupo: card.group, dia_corte: card.diaCorte || 31 }, { texto: t });
    });
  }
  box.appendChild(el('div', { className: 'card-inline-form' }, f.rows.concat([
    el('div', { style: 'display:flex; gap:6px;' }, [
      el('button', { type: 'button', className: 'sm primary', text: 'Guardar Tarjeta', onclick: save }),
      el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { showNewCardPanel = false; clearDrafts(f.draftKey); renderNewCardPanel(); } })
    ])
  ])));
  setTimeout(function () { f.name.focus({ preventScroll: true }); }, 20);
}

/* ---- Consumos con fecha de cada tarjeta, por ciclo de corte ---- */
var consRows = [];
var consOpen = {};                           /* cardId → lista desplegada */
function normTxt(v) { return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
function parseExtFecha(v) {
  var m = String(v || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  var d = m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
  return { fecha: d, hora: m[4] != null ? p2(m[4]) + ':' + m[5] : '', key: d + ' ' + (m[4] != null ? p2(m[4]) + ':' + m[5] : '00:00') };
}
/* Junta los avisos del banco que vinieron en la copia inicial y los «+ Consumo» anotados en la app (tienen tarjeta y fecha). */
function cargarConsumos(st) {
  consRows = [];
  (st.consumos_banco || []).forEach(function (r) {
    var f = parseExtFecha(r.fecha);
    if (!f) return;
    consRows.push({ fecha: f.fecha, hora: f.hora, key: f.key, cardId: '', banco: r.banco.trim(), digitos: r.digitos.trim(), lugar: r.lugar.trim() || '—', valor: r.valor, tipo: r.tipo.trim() });
  });
  (st.consumos || []).forEach(function (r) {
    if (consTipo(r.tipo) !== 'puntual' || !validFecha(r.fecha)) return;
    consRows.push({ fecha: r.fecha, hora: '', key: r.fecha + ' 99' + r.id, cardId: r.tarjeta_id, banco: '', digitos: '', lugar: r.descripcion || '—', valor: r.monto, tipo: 'Crédito' });
  });
}
function consumoCardId(r) { return r.cardId || cardIdForBanco(r.banco); }
/* Banco del aviso → id de tarjeta: el nombre normalizado de la tarjeta contiene el banco o al revés
 * (si varias coinciden, la de nombre más largo). Solo decide qué consumos van en cada tarjeta. */
function cardIdForBanco(banco) {
  var nb = normTxt(banco);
  if (!nb) return null;
  var best = null, bestLen = -1;
  (appState.cards || []).forEach(function (c) {
    var nc = normTxt(c.name);
    if (nc && (nc.indexOf(nb) !== -1 || nb.indexOf(nc) !== -1) && nc.length > bestLen) { best = c.id; bestLen = nc.length; }
  });
  return best;
}
/* Ciclo de corte actual (fechas ISO, inclusive) según el día de corte (0 = fin de mes) y la fecha de hoy real. */
function cardCiclo(c, hoyISO) {
  var h = hoyISO || todayISO(), y = Number(h.slice(0, 4)), m = Number(h.slice(5, 7));
  function isoD(dt) { return dt.getFullYear() + '-' + p2(dt.getMonth() + 1) + '-' + p2(dt.getDate()); }
  function last(yy, mm) { return new Date(yy, mm, 0).getDate(); }   /* mm 1-based, admite desbordes */
  function cut(yy, mm) { var dt = new Date(yy, mm - 1, 1); return new Date(dt.getFullYear(), dt.getMonth(), Math.min(D || 31, last(dt.getFullYear(), dt.getMonth() + 1))); }
  function next(dt) { return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1); }
  var D = c.diaCorte || 0;
  var cutThis = cut(y, m);
  if (h <= isoD(cutThis)) return { ini: isoD(next(cut(y, m - 1))), fin: isoD(cutThis) };
  return { ini: isoD(next(cutThis)), fin: isoD(cut(y, m + 1)) };
}
function cardConsumosCiclo(c, ciclo) {
  return consRows.filter(function (r) { return r.fecha >= ciclo.ini && r.fecha <= ciclo.fin && consumoCardId(r) === c.id; })
    .sort(function (a, b) { return a.key < b.key ? 1 : a.key > b.key ? -1 : 0; });
}
/* Presupuesto por tarjeta: gasto del ciclo de corte en curso contra c.budget. */
function noDebito(r) { return !/debit/.test(normTxt(r.tipo)); }
/* Gasto del ciclo de corte actual de la tarjeta (mismo ciclo que «Mostrar consumos»). */
function cardGastoMes(c) {
  return r2(cardConsumosCiclo(c, cardCiclo(c)).filter(noDebito).reduce(function (s, r) { return s + r.valor; }, 0));
}
function cardBudgetBar(c) {
  if (!(c.budget > 0)) return null;
  var g = cardGastoMes(c), pct = Math.min(100, g / c.budget * 100), rest = r2(c.budget - g);
  var txt = 'Presupuesto del corte: ' + fmt(g) + ' de ' + fmt(c.budget) + ' · ' + (rest >= 0 ? 'quedan ' + fmt(rest) : 'excedido ' + fmt(-rest));
  return el('div', { className: 'cc-budget', 'data-card-budget': c.id, style: 'display:flex; flex-direction:column; gap:3px; margin-top:5px; width:100%;' }, [
    el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill crimson', style: 'width:' + pct + '%' })]),
    el('span', { className: 'cc-row-sub num', style: 'font-size:0.72rem;', text: txt })
  ]);
}
/* Inicio: consumos del mes agrupados por tarjeta, la de mayor gasto primero; 5 por tarjeta y el resto en la pantalla Tarjetas. */
function abrirConsumosTarjeta(cid) {
  consOpen[cid] = true; cxOpen['card:' + cid] = true;
  navigate('tarjetas');
  setTimeout(function () {
    var n = document.querySelector('#cardsGrid [data-card="' + cid + '"]');
    if (n && n.scrollIntoView) n.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 350);
}
/* Grupos por tarjeta con los consumos de su ciclo de corte actual; bancos sin tarjeta en la app, por mes en curso. */
/* Coloca la barra roja de presupuesto debajo de la fila de la tarjeta (siempre visible, esté abierta o cerrada). */
function appendCardNode(c, grid, node) {
  var bb = cardBudgetBar(c);
  if (bb) {
    bb.style.padding = '8px 2px 2px';
    var cuerpo = null;
    for (var i = 0; i < node.children.length; i++) { if (/(^|\s)cx-body(\s|$)/.test(node.children[i].className)) { cuerpo = node.children[i]; break; } }
    if (cuerpo) node.insertBefore(bb, cuerpo); else node.appendChild(bb);
  }
  grid.appendChild(node);
}
function dashConsData(cList) {
  var groups = [];
  (appState.cards || []).forEach(function (c) {
    var ciclo = cardCiclo(c), rows = cardConsumosCiclo(c, ciclo).filter(noDebito);
    if (!rows.length) return;
    groups.push({ card: c, name: c.name, rows: rows, tot: r2(rows.reduce(function (s, r) { return s + r.valor; }, 0)), rango: 'corte ' + fmtDate(ciclo.ini).slice(0, 5) + ' – ' + fmtDate(ciclo.fin).slice(0, 5) });
  });
  var otros = {};
  cList.forEach(function (r) {
    if (consumoCardId(r)) return;
    var k = normTxt(r.banco) || 'otra';
    if (!otros[k]) { otros[k] = { card: null, name: r.banco || 'Otra tarjeta', rows: [], tot: 0, rango: 'mes en curso' }; groups.push(otros[k]); }
    otros[k].rows.push(r); otros[k].tot = r2(otros[k].tot + r.valor);
  });
  groups.sort(function (a, b) { return b.tot - a.tot; });
  var n = 0, tot = 0;
  groups.forEach(function (g) { n += g.rows.length; tot += g.tot; });
  return { groups: groups, n: n, tot: r2(tot) };
}
function dashConsGrupos(d) {
  var gs = d.groups;
  return el('div', { className: 'dash-list', id: 'dashConsGrupos' }, gs.map(function (g) {
    var b = g.card && g.card.budget > 0 ? g.card.budget : 0, rest = r2(b - g.tot);
    var kids = [
      el('div', { className: 'dash-mini' }, [
        el('strong', { className: 'dash-cat-name', text: g.name }),
        el('strong', { className: 'num neg', text: fmt(g.tot) + (b ? ' / ' + fmt(b) : '') })
      ]),
      b ? el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill crimson', style: 'width:' + Math.min(100, g.tot / b * 100) + '%' })]) : null,
      el('span', { className: 'dash-sub', text: g.rows.length + ' consumo' + (g.rows.length === 1 ? '' : 's') + ' · ' + g.rango + (b ? ' · ' + (rest >= 0 ? 'quedan ' + fmt(rest) : 'excedido ' + fmt(-rest)) : '') }),
      el('div', { className: 'cons-list', style: 'max-height:none' }, g.rows.slice(0, 5).map(function (r) {
        return el('div', { className: 'cons-row' }, [
          el('span', { className: 'cons-when num', text: fmtDate(r.fecha).slice(0, 5) }),
          el('span', { className: 'cons-place', title: r.lugar + (r.digitos ? ' · ****' + r.digitos : ''), text: r.lugar }),
          el('strong', { className: 'num cons-val', text: fmt(r.valor) })
        ]);
      })),
      g.card && g.rows.length > 5 ? el('span', { className: 'dash-sub', style: 'font-weight:700;', text: 'Ver los ' + g.rows.length + ' consumos ›' }) : null
    ];
    var attrs = { className: 'dash-cat dash-cons-grupo', 'data-card-budget': g.card ? g.card.id : '', style: 'display:flex; flex-direction:column; gap:4px; padding:8px 0;' };
    if (g.card) {
      attrs.role = 'button'; attrs.tabindex = '0'; attrs.style += ' cursor:pointer;';
      attrs['aria-label'] = 'Ver todos los consumos de ' + g.name;
      attrs.onclick = function () { abrirConsumosTarjeta(g.card.id); };
      attrs.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirConsumosTarjeta(g.card.id); } };
    }
    return el('div', attrs, kids);
  }));
}
function buildCardConsumos(c) {
  var open = !!consOpen[c.id];
  var btn = el('button', { type: 'button', className: 'sm cons-toggle', 'aria-expanded': open ? 'true' : 'false', text: open ? 'Ocultar consumos' : 'Mostrar consumos',
    onclick: function () { consOpen[c.id] = !open; renderAll(); } });
  var kids = [btn];
  if (open) {
    var ciclo = cardCiclo(c);
    var rango = fmtDate(ciclo.ini) + ' – ' + fmtDate(ciclo.fin);
    var box = el('div', { className: 'cons-box', 'data-cons': c.id });
    {
      var list = cardConsumosCiclo(c, ciclo);
      var tot = r2(list.reduce(function (s, r) { return s + r.valor; }, 0));
      box.appendChild(el('div', { className: 'cons-head' }, [
        el('span', { className: 'cons-range', text: 'Ciclo ' + rango + (c.diaCorte ? ' · corte día ' + c.diaCorte : ' · corte fin de mes') }),
        el('strong', { className: 'num', text: 'Total ' + fmt(tot) + ' · ' + list.length + ' consumo' + (list.length === 1 ? '' : 's') })
      ]));
      if (!list.length) box.appendChild(el('div', { className: 'cons-msg', text: 'Sin consumos en este corte' }));
      else box.appendChild(el('div', { className: 'cons-list', tabindex: '0', 'aria-label': 'Consumos del ciclo de ' + c.name }, list.map(function (r) {
        return el('div', { className: 'cons-row' }, [
          el('span', { className: 'cons-when num', text: fmtDate(r.fecha).slice(0, 5) + (r.hora ? ' ' + r.hora : '') }),
          el('span', { className: 'cons-place', title: r.lugar + (r.digitos ? ' · ****' + r.digitos : ''), text: r.lugar }),
          el('strong', { className: 'num cons-val', text: fmt(r.valor) })
        ]);
      })));
    }
    kids.push(box);
  }
  return el('div', { className: 'cons-wrap' }, kids);
}

/* Fila de un consumo manual (Consumos tipo puntual). Borrarlo devuelve el monto al saldo de la tarjeta;
 * si la tarjeta ya no existe, solo se borra la fila. */
function puntRow(m, c, item) {
  var tid = item.tid;
  var cardRow = ((FinDB.getState() || {}).tarjetas || []).filter(function (x) { return String(x.id) === tid; })[0];
  var nombre = c ? c.name : cardNameOf(tid).name;
  var row = itemRowWithMenu('Consumos:' + item.id, 'cons-punt' + enterCls(item.id), [
    el('span', { className: 'item-name', title: item.name, text: item.name })
  ], [el('strong', { className: 'num', text: fmt(item.amount) })], [
    el('button', { type: 'button', className: 'sm danger', title: 'Eliminar', text: '× Eliminar', onclick: function () {
      animateOut([row], function () {
        rowMenuKey = null;
        m.cardCons[tid] = (m.cardCons[tid] || []).filter(function (x) { return x.id !== item.id; });
        if (c && cardRow) c.balance = r2(c.balance - item.amount);
        var t = 'Consumo eliminado en ' + nombre + ': ' + item.name + ' (' + fmt(item.amount) + ')' + (cardRow ? ' · se devuelve al saldo' : '');
        var snap = { id: item.id, mes: item.mes, tarjeta_id: tid, descripcion: item.name, monto: item.amount, tipo: 'puntual' };
        saveChange(t, function () {
          if (!cardRow) return FinDB.deleteRow('Consumos', item.id, { texto: t });
          return pasos(function () {
            return FinDB.deleteRow('Consumos', item.id, { texto: t });
          }, function () {
            return deltaSaldo('Tarjetas', tid, 'saldo', -item.amount, 'Saldo de ' + nombre + ' sin el consumo «' + item.name + '» (−' + fmt(item.amount) + ')');
          }, function () {
            return FinDB.addRow('Consumos', snap, { texto: 'Se restaura el consumo «' + item.name + '» (no se pudo devolver al saldo de ' + nombre + ')' });
          }, ['consumo borrado', 'saldo de ' + nombre]);
        });
      });
    } })
  ]);
  return row;
}
/* Cargos fijos (recurrentes) de una tarjeta, dentro de la tarjeta: lista editable + agregar. */
function buildCardRec(m, c) {
  var items = (m.recCons && m.recCons[c.id]) || [];
  var dk = 'recA:' + c.id + ':';
  var nInp = draftInput(dk + 'n', { type: 'text', id: 'recN-' + c.id, placeholder: 'Nuevo cargo fijo...', 'aria-label': 'Nuevo cargo fijo de ' + c.name });
  var aInp = draftInput(dk + 'a', { type: 'number', step: '0.01', id: 'recA-' + c.id, placeholder: 'Monto', 'aria-label': 'Monto del cargo fijo' });
  function add() { addRecItem(c.id, nInp.id, aInp.id); clearDrafts(dk); }
  nInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') add(); });
  aInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') add(); });
  return cx('cardrec:' + c.id, {
    className: 'cc-rec', headClass: 'cc-rec-head', attrs: { 'data-card-rec': c.id },
    head: [el('span', { text: 'Cargos fijos cada mes (' + items.length + ')' }), el('strong', { className: 'vio num', text: fmt(sumAmt(items)) })],
    body: recListFor(m, c.id, items).concat([
      el('div', { className: 'inline-add' }, [nInp, aInp, el('button', { type: 'button', className: 'sm primary', text: '+ Agregar', onclick: add })])
    ])
  });
}

function renderCards() {
  var cards = appState.cards;
  var m = currentMonthData();
  var mesId = appState.activeMonth;
  var debt = cards.reduce(function (s, c) { return s + Number(c.balance); }, 0);
  var pay = cards.reduce(function (s, c) { return s + Number(c.monthlyPay); }, 0);
  document.getElementById('cardsPanelTitle').textContent = 'Tarjetas (' + cards.length + ')';
  var ht = document.getElementById('cardsHeaderTotal'); clearNode(ht); ht.appendChild(el('span', null, ['Deuda total ', el('strong', { className: 'neg num', text: fmt(debt) })])); ht.appendChild(el('span', null, [' · Pago mensual ', el('strong', { className: 'num', text: fmt(pay) })]));
  renderNewCardPanel();

  var grid = document.getElementById('cardsGrid');
  clearNode(grid);
  cards.forEach(function (c) {
    var cupo = cardCupoInfo(c);
    var usage = cupo.limit > 0 ? (cupo.used / cupo.limit) * 100 : 0;
    var months = c.monthlyPay > 0 ? Math.ceil(c.balance / c.monthlyPay) : null;

    /* fila compacta (siempre visible): franja de color, nombre, saldo y disponible; al abrirla aparece el plástico y el detalle */
    var theme = getCardThemeClass(c.name), disp = cupo.limit - cupo.used;
    var head = [
      el('span', { className: 'cc-stripe ' + theme, 'aria-hidden': 'true' }),
      el('div', { className: 'cc-row-main' }, [
        el('strong', { className: 'cc-name', text: c.name }),
        el('span', { className: 'cc-row-sub num' }, [el('span', { text: 'Disponible ' }), el('span', { className: 'cc-disp', text: fmt(disp) })])
      ]),
      el('div', { className: 'cc-row-right' }, [
        el('strong', { className: 'cc-row-bal num neg', text: fmt(c.balance) }),
        c.paidThisMonth ? el('span', { className: 'cc-paid', text: '✓ cuota' }) : el('span', { className: 'cc-row-sub', text: 'deuda' })
      ])
    ];
    var plastic = el('div', { className: 'cc-plastic ' + theme, 'aria-hidden': 'true' }, [
      el('div', { className: 'cc-head-row' }, [el('div', { className: 'cc-chip' }), el('span', { className: 'cc-pl-name', text: c.name })]),
      el('div', { className: 'cc-pl-nums' }, [
        el('div', null, [el('span', { className: 'cc-pl-lbl', text: 'Saldo / deuda actual' }), el('div', { className: 'cc-pl-big num', text: fmt(c.balance) })]),
        el('div', { className: 'cc-pl-right' }, [el('span', { className: 'cc-pl-lbl', text: 'Disponible' }), el('strong', { className: 'num', text: fmt(disp) })])
      ])
    ]);

    var payInp = draftInput('pay:' + c.id, { type: 'number', step: '0.01', placeholder: 'Monto del pago...', 'aria-label': 'Monto del pago a ' + c.name });
    var payCta = pagoCtaSelect('payCta:' + c.id);
    function doPay() {
      var amt = r2(parseNum(payInp.value));
      if (!(amt > 0)) { showToast('Indica un monto de pago mayor que 0.', false); return; }
      if (payCta && !payCta.value) { showToast('Elige la cuenta desde la que pagas.', false); payCta.focus(); return; }
      if (!dupGuard('pago:' + c.id + ':' + amt)) return;
      if (!pagarTarjeta(c, amt, payCta ? payCta.value : '')) return;
      delete fieldDrafts['pay:' + c.id]; delete fieldDrafts['payCta:' + c.id];
    }
    payInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doPay(); });

    var delCtrl;
    if (confirmingDeleteCardId === c.id) {
      delCtrl = el('div', { className: 'card-inline-form' }, [
        el('div', { style: 'font-size:0.82rem; font-weight:700;', text: '¿Eliminar la tarjeta «' + c.name + '»?' }),
        el('div', { style: 'display:flex; gap:6px;' }, [
          el('button', { type: 'button', className: 'sm danger', text: 'Confirmar', onclick: function () {
            var node = grid.querySelector('[data-card="' + c.id + '"]');
            animateOut([node], function () {
              appState.cards = appState.cards.filter(function (x) { return x.id !== c.id; });
              confirmingDeleteCardId = null;
              var t = 'Tarjeta eliminada: ' + c.name;
              saveChange(t, function () { return FinDB.deleteRow('Tarjetas', c.id, { texto: t }); });
            });
          } }),
          el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { confirmingDeleteCardId = null; renderAll(); } })
        ])
      ]);
    }
    var anot = m.cardCons[c.id] || [];
    var body = [
      plastic,
      el('div', { className: 'cc-meta' }, [
        el('span', { className: 'num', text: 'Uso cupo: ' + Math.round(usage) + '% · Liquidación est.: ' + (months === null ? '—' : months + ' meses') }),
        el('span', { className: 'num nowrap' }, ['Cuota ', el('strong', { text: fmt(c.monthlyPay) })])
      ]),
      el('div', { className: 'cc-meta', text: 'Regla: ' + (c.rule || '—') }),
      cupo.shared ? el('div', { className: 'cc-shared-note cc-meta', text: 'Cupo compartido con ' + cupo.others.map(function (x) { return x.name; }).join(', ') + ' · ' + fmt(cupo.used) + ' de ' + fmt(cupo.limit) }) : null,
      el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill ' + (usage > 80 ? 'crimson' : 'amber'), style: 'width:' + Math.min(100, Math.max(0, usage)) + '%' })]),
      el('div', { className: 'cc-pay-box' + (payCta ? ' with-cta' : '') }, [payCta, payInp, el('button', { type: 'button', className: 'sm primary', text: 'Ingresar pago', onclick: doPay })]),
      anot.length ? el('div', { className: 'cc-anot', 'data-card-cons': c.id }, [
        el('div', { className: 'cut-col-sub' }, [el('span', { text: 'Consumos manuales del mes (' + anot.length + ')' }), el('strong', { className: 'num', text: fmt(sumAmt(anot)) })])
      ].concat(anot.map(function (x) { return puntRow(m, c, x); }))) : null,
      buildCardRec(m, c),
      buildCardConsumos(c),
      el('label', { className: 'check-line' }, [
        el('input', { type: 'checkbox', checked: c.paidThisMonth, onchange: function () {
          var want = !c.paidThisMonth;
          c.paidThisMonth = want;
          saveChange((want ? 'Cuota marcada: ' : 'Cuota pendiente: ') + c.name + ' (' + fmt(c.monthlyPay) + ')', function () { return FinDB.setHecho('Tarjetas', c.id, want); });
        } }),
        el('span', { text: 'Cuota del mes pagada' })
      ]),
      el('div', { className: 'card-actions' }, [
        el('button', { type: 'button', className: 'sm', text: '+ Consumo', onclick: function () { activeCardAction = (activeCardAction && activeCardAction.id === c.id && activeCardAction.type === 'consumo') ? null : { id: c.id, type: 'consumo' }; renderAll(); } }),
        el('button', { type: 'button', className: 'sm', text: 'Editar', onclick: function () { activeCardAction = (activeCardAction && activeCardAction.id === c.id && activeCardAction.type === 'edit') ? null : { id: c.id, type: 'edit' }; renderAll(); } }),
        el('button', { type: 'button', className: 'sm danger', text: 'Eliminar', onclick: function () { confirmingDeleteCardId = c.id; renderAll(); } })
      ]),
      delCtrl || null
    ];

    if (activeCardAction && activeCardAction.id === c.id) {
      if (activeCardAction.type === 'consumo') {
        var dInp = draftInput('cons-d:' + c.id, { type: 'text', placeholder: 'Descripción del consumo...', 'aria-label': 'Descripción del consumo' });
        var aInp = draftInput('cons-a:' + c.id, { type: 'number', step: '0.01', placeholder: 'Monto', 'aria-label': 'Monto del consumo' });
        function doConsumo() {
          var desc = dInp.value.trim();
          var amt = r2(parseNum(aInp.value));
          if (!desc) { showToast('Indica la descripción del consumo.', false); return; }
          if (!(amt > 0)) { showToast('Indica un monto mayor que 0.', false); return; }
          if (!dupGuard('consumo:' + c.id + ':' + desc + ':' + amt)) return;
          delete fieldDrafts['cons-d:' + c.id]; delete fieldDrafts['cons-a:' + c.id];
          c.balance = r2(c.balance + amt);
          activeCardAction = null;
          var cid = uid('c');
          (m.cardCons[c.id] = m.cardCons[c.id] || []).push({ id: cid, name: desc, amount: amt, tid: c.id, tipo: 'puntual', mes: mesId });
          markNew(cid);
          var t = 'Consumo en ' + c.name + ': ' + desc + ' (' + fmt(amt) + ')';
          saveChange(t, function () {
            return pasos(function () {
              return deltaSaldo('Tarjetas', c.id, 'saldo', amt, t);
            }, function () {
              return FinDB.addRow('Consumos', { id: cid, mes: mesId, tarjeta_id: c.id, descripcion: desc, monto: amt, tipo: 'puntual', fecha: todayISO() }, { texto: t });
            }, function () {
              return deltaSaldo('Tarjetas', c.id, 'saldo', -amt, 'Se devuelve el consumo en ' + c.name + ' (no se pudo anotar en Consumos)');
            }, ['saldo de ' + c.name, 'consumo en Consumos']);
          });
        }
        dInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doConsumo(); });
        aInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doConsumo(); });
        aInp.style.width = '100%';
        dInp.style.flex = '1';
        body.push(el('div', { className: 'card-inline-form' }, [
          el('div', { style: 'display:flex; gap:6px;' }, [dInp, el('div', { style: 'width:110px; flex-shrink:0;' }, [aInp])]),
          el('div', { style: 'display:flex; gap:6px;' }, [
            el('button', { type: 'button', className: 'sm primary', text: 'Agregar Consumo', onclick: doConsumo }),
            el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { activeCardAction = null; clearDrafts('cons-'); renderAll(); } })
          ])
        ]));
      } else {
        var f = cardFormFields(c);
        function doEdit() {
          var nums = { saldo: f.balance, cupo: f.limit, pago_mensual: f.pay }, bad = false, v = {};
          Object.keys(nums).forEach(function (k) { var s0 = String(nums[k].value).trim(); v[k] = s0 === '' ? 0 : r2(parseNum(s0)); if (isNaN(v[k]) || v[k] < 0) bad = true; });
          if (bad) { showToast('Saldo, cupo y cuota deben ser números (0 o más).', false); return; }
          var name = f.name.value.trim() || c.name;
          /* solo se escriben los campos que cambiaron */
          var patch = {};
          if (name !== c.name) patch.nombre = name;
          if (v.saldo !== r2(c.balance)) patch.saldo = v.saldo;
          if (v.cupo !== r2(c.limit)) patch.cupo = v.cupo;
          if (f.rule.value.trim() !== String(c.rule || '')) patch.uso = f.rule.value.trim();
          if (v.pago_mensual !== r2(c.monthlyPay)) patch.pago_mensual = v.pago_mensual;
          if (f.group.value.trim() !== String(c.group || '').trim()) patch.grupo_cupo = f.group.value.trim();
          var dc = f.readCorte();
          if (dc !== (c.diaCorte || 31)) patch.dia_corte = dc;
          var bs = String(f.budget.value).trim(), bv = bs === '' ? 0 : r2(parseNum(bs));
          if (isNaN(bv) || bv < 0) { showToast('El presupuesto debe ser un número (0 o más).', false); return; }
          if (bv !== r2(c.budget || 0)) patch.presupuesto_mensual = bv > 0 ? bv : '';
          activeCardAction = null; clearDrafts(f.draftKey);
          if (!Object.keys(patch).length) { renderAll(); return; }
          var cupoChanged = 'cupo' in patch;
          if ('nombre' in patch) c.name = patch.nombre;
          if ('saldo' in patch) c.balance = patch.saldo;
          if ('cupo' in patch) c.limit = patch.cupo;
          if ('uso' in patch) c.rule = patch.uso;
          if ('pago_mensual' in patch) c.monthlyPay = patch.pago_mensual;
          if ('grupo_cupo' in patch) c.group = patch.grupo_cupo;
          if ('dia_corte' in patch) c.diaCorte = dc === 31 ? 0 : dc;
          if ('presupuesto_mensual' in patch) c.budget = bv;
          /* Si cambia el cupo de una tarjeta con cupo compartido, se actualiza el cupo de todas las del grupo. */
          var syncMembers = cupoChanged ? cardGroupMembers(c).filter(function (x) { return x !== c && r2(x.limit) !== patch.cupo; }) : [];
          syncMembers.forEach(function (x) { x.limit = patch.cupo; });
          var t = 'Tarjeta actualizada: ' + c.name + ' (' + Object.keys(patch).join(', ') + ')' + (syncMembers.length ? ' · cupo compartido ' + fmt(patch.cupo) + ' también en ' + syncMembers.map(function (x) { return x.name; }).join(', ') : '');
          saveChange(t, function () {
            var chain = FinDB.updateRow('Tarjetas', c.id, patch, { texto: 'Tarjeta actualizada: ' + c.name + ' (' + Object.keys(patch).map(function (k) { return k + ' ' + patch[k]; }).join(', ') + ')' });
            syncMembers.forEach(function (x) {
              chain = chain.then(function () {
                return FinDB.updateRow('Tarjetas', x.id, { cupo: patch.cupo }, { texto: 'Cupo compartido (' + (c.group || 'grupo') + ') actualizado en ' + x.name + ': ' + fmt(patch.cupo) + ' (igual que ' + c.name + ')' });
              });
            });
            return chain;
          });
        }
        body.push(el('div', { className: 'card-inline-form' }, f.rows.concat([
          el('div', { style: 'display:flex; gap:6px;' }, [
            el('button', { type: 'button', className: 'sm primary', text: 'Guardar', onclick: doEdit }),
            el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { activeCardAction = null; clearDrafts(f.draftKey); renderAll(); } })
          ])
        ])));
      }
    }

    var open = activeCardAction && activeCardAction.id === c.id || confirmingDeleteCardId === c.id;
    if (open) cxOpen['card:' + c.id] = true;
    appendCardNode(c, grid, cx('card:' + c.id, {
      className: 'cc-card' + enterCls(c.id), headClass: 'cc-row', attrs: { 'data-card': c.id },
      label: c.name + ', deuda ' + fmt(c.balance) + ', disponible ' + fmt(cupo.limit - cupo.used),
      head: head, body: body.filter(Boolean)
    }));
  });
}

/* ---------- VIEW 4: DEUDAS Y PRÉSTAMOS ---------- */
var showNewLoanPanel = false;
var editingLoanId = null;
var confirmingDeleteLoanId = null;
var loanAbonoForm = {};      /* loanId → {fecha, monto, notas} cuando el formulario de abono está abierto */
var editingAbonoId = null;
var loanOpen = {};           /* loanId:calc / loanId:amort → details abierto */
var loanCalcInput = {};      /* loanId → {monto, k, fecha, modo, extra} */

function addMonthsISO(iso, k) {
  var y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) - 1 + k, d = Number(iso.slice(8, 10));
  var yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  var dim = new Date(yy, mm + 1, 0).getDate();
  return yy + '-' + p2(mm + 1) + '-' + p2(Math.min(d, dim));
}
function monthsDiff(a, b) { return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7))); }
function fmtDate(iso) { return validFecha(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—'; }
function annuity(P, r, n) { if (n <= 0) return P; return r > 0 ? P * r / (1 - Math.pow(1 + r, -n)) : P / n; }
function loanRate(L) { return (Number(L.tasa) || 0) / 1200; }
/* Cuota fija. Capital + interés (pi) por amortización francesa; si el préstamo trae cuota_mensual, esa es la cuota
 * total que se debita (va al flujo) y la diferencia positiva con pi es el seguro (desgravamen), que no es capital. */
/* Datos que faltan (vacío o 0): monto, plazo, tasa. */
function loanFalta(L) { return { monto: !(Number(L.monto) > 0), plazo: !(Number(L.plazo) > 0), tasa: !(Number(L.tasa) > 0) }; }
function loanResumenTxt(v) {
  return [v.monto > 0 ? fmt(v.monto) : 'monto por definir', v.plazo_meses > 0 ? v.plazo_meses + ' meses' : 'plazo por definir', v.tasa_anual > 0 ? 'al ' + v.tasa_anual + '%' : 'sin tasa'].join(', ') + (v.cuota_mensual > 0 ? ', cuota ' + fmt(v.cuota_mensual) : '');
}
function loanCuota(L) {
  var fa = loanFalta(L);
  if (fa.monto || fa.plazo || fa.tasa) {
    /* Sin datos completos (p. ej. plan de cuotas sin interés): la cuota es la guardada; si no hay, monto/plazo. */
    if (L.cuotaMensual != null && L.cuotaMensual > 0) return { value: L.cuotaMensual, pi: L.cuotaMensual, seguro: 0, est: false };
    if (!fa.monto && !fa.plazo) { var q = L.monto / L.plazo; return { value: q, pi: q, seguro: 0, est: true }; }
    return { value: 0, pi: 0, seguro: 0, est: true };
  }
  var pi = annuity(Number(L.monto) || 0, loanRate(L), L.plazo);
  if (L.cuotaMensual != null && L.cuotaMensual > 0) {
    var seg = r2(L.cuotaMensual - pi);
    if (seg >= 0.5) return { value: L.cuotaMensual, pi: pi, seguro: seg, est: false };  /* < $0,50 = redondeo, no seguro */
    return { value: L.cuotaMensual, pi: L.cuotaMensual, seguro: 0, est: false };
  }
  return { value: pi, pi: pi, seguro: 0, est: true };
}
/* fecha_inicio = fecha de la cuota Nº 1. */
function cuotaFecha(L, k) {
  if (L.official && L.official[k - 1] && validFecha(L.official[k - 1].venc)) return L.official[k - 1].venc;
  return validFecha(L.fechaInicio) && k >= 1 ? addMonthsISO(L.fechaInicio, k - 1) : '';
}
function cuotaKDeFecha(L, iso) { return monthsDiff(L.fechaInicio, iso) + 1; }
function loanAbonos(L) { return (appState.abonos || []).filter(function (a) { return a.prestamoId === L.id; }); }
/* Cuota tras la cual se aplica un abono: la del mes de su fecha (con fecha de inicio);
 * sin fecha de inicio se ubica respecto de las cuotas pagadas y la fecha de hoy. */
function abonoK(L, a) {
  if (!validFecha(a.fecha)) return Math.max(0, L.pagadas);
  if (validFecha(L.fechaInicio)) return Math.max(0, cuotaKDeFecha(L, a.fecha));
  return Math.max(0, L.pagadas - Math.max(0, monthsDiff(a.fecha, todayISO())));
}
/* Cronograma con cuota fija. Cada abono baja el capital justo después de la cuota de su mes (se acorta el plazo).
 * opt: {abonos:[{k, monto}], cuota, extra, extraFrom, modo:'plazo'|'cuota', termEnd} */
function loanSchedule(L, opt) {
  /* opt.startB/kOffset: arrancar desde un saldo real después de la cuota Nº kOffset (las k son absolutas). */
  opt = opt || {};
  var r = loanRate(L), off = Math.max(0, opt.kOffset || 0);
  var C = opt.cuota != null ? opt.cuota : loanCuota(L).pi;
  var ab = {}, a0 = 0;
  (opt.abonos || []).forEach(function (a) { var m = Number(a.monto) || 0; if (a.k <= off) a0 += m; else ab[a.k] = (ab[a.k] || 0) + m; });
  var B = opt.startB != null ? Number(opt.startB) || 0 : Number(L.monto) || 0, rows = [], totalInt = 0, totalAb = 0, infinite = false;
  a0 = Math.min(a0, B); B -= a0; totalAb += a0;
  if (opt.modo === 'cuota' && a0 > 0 && opt.termEnd && opt.termEnd - off > 0) C = annuity(B, r, opt.termEnd - off);
  for (var k = off + 1; B > 0.005 && k <= off + 1200; k++) {
    var it = B * r, cap = C - it;
    if (cap <= 1e-9) { infinite = true; break; }
    if (cap > B || (opt.modo === 'cuota' && opt.termEnd && k >= opt.termEnd)) cap = B;
    B -= cap;
    var extra = (ab[k] || 0) + (opt.extra && k >= (opt.extraFrom || 1) ? opt.extra : 0);
    extra = Math.min(extra, B); B -= extra; totalAb += extra; totalInt += it;
    rows.push({ k: k, fecha: cuotaFecha(L, k), cuota: it + cap, interes: it, capital: cap, abono: extra, saldo: Math.max(0, B) });
    if (opt.modo === 'cuota' && extra > 0 && B > 0.005 && opt.termEnd && opt.termEnd - k > 0) C = annuity(B, r, opt.termEnd - k);
  }
  return { rows: rows, totalInt: totalInt, totalAb: totalAb, infinite: infinite, cuotaFinal: C };
}
/* Con tabla oficial (pestaña Amortizacion): se usan sus filas tal cual hasta el primer abono (o abono extra);
 * desde ahí se recalcula con amortización francesa sobre el saldo real, con la misma cuota total y el seguro
 * proporcional al saldo (tasa de seguro = seguro de la cuota 1 / monto). */
function officialSchedule(L, O, opt) {
  opt = opt || {};
  var r = loanRate(L), sr = L.monto > 0 ? (O[0].seguro || 0) / L.monto : 0;
  var ab = {}, devK = Infinity;
  (opt.abonos || []).forEach(function (a) { var m = Number(a.monto) || 0; if (m > 0) { ab[a.k] = (ab[a.k] || 0) + m; devK = Math.min(devK, a.k); } });
  if (opt.extra > 0) devK = Math.min(devK, opt.extraFrom || 1);
  var T = L.cuotaMensual > 0 ? L.cuotaMensual : O[0].total;
  var B = Number(L.monto) || 0, rows = [], totalInt = 0, totalSeg = 0, totalTot = 0, infinite = false;
  var a0 = Math.min(ab[0] || 0, B); B -= a0;
  if (opt.modo === 'cuota' && a0 > 0 && opt.termEnd) T = annuity(B, r + sr, opt.termEnd);
  for (var k = 1; B > 0.005 && k <= 1200; k++) {
    var it, sg, cap, tot, useO = k <= devK && k <= O.length;
    if (!useO && k > O.length && devK >= O.length) break;   /* centavos de redondeo al final de la tabla */
    if (useO) { var o = O[k - 1]; it = o.interes; sg = o.seguro; cap = Math.min(o.capital, B); tot = o.total; }
    else {
      it = B * r; sg = B * sr; cap = T - it - sg;
      if (cap <= 1e-9) { infinite = true; break; }
      if (cap > B || (opt.modo === 'cuota' && opt.termEnd && k >= opt.termEnd)) cap = B;
      tot = it + sg + cap;
    }
    B -= cap;
    var extra = (ab[k] || 0) + (opt.extra && k >= (opt.extraFrom || 1) ? opt.extra : 0);
    extra = Math.min(extra, B); B -= extra;
    totalInt += it; totalSeg += sg; totalTot += tot;
    rows.push({ k: k, fecha: cuotaFecha(L, k), cuota: it + cap, interes: it, capital: cap, seguro: sg, total: tot, abono: extra, saldo: Math.max(0, B), oficial: useO });
    if (opt.modo === 'cuota' && extra > 0 && B > 0.005 && opt.termEnd && opt.termEnd - k > 0) T = annuity(B, r + sr, opt.termEnd - k);
  }
  return { rows: rows, totalInt: totalInt, totalSeg: totalSeg, totalTot: totalTot, infinite: infinite };
}
function officialInfo(L) {
  var O = L.official;
  var abs = loanAbonos(L).map(function (a) { return { k: abonoK(L, a), monto: a.monto }; });
  var abTot = abs.reduce(function (s, a) { return s + a.monto; }, 0);
  var sch = officialSchedule(L, O, { abonos: abs }), base = officialSchedule(L, O, {});
  var n = sch.rows.length, pag = Math.min(Math.max(0, L.pagadas), n);
  var intPag = 0; for (var i = 0; i < pag; i++) intPag += sch.rows[i].interes;
  var next = sch.rows[pag] || sch.rows[n - 1] || { total: O[0].total, cuota: O[0].capital + O[0].interes, seguro: O[0].seguro };
  var a0 = abs.filter(function (a) { return a.k === 0; }).reduce(function (s, a) { return s + a.monto; }, 0);
  return {
    official: true, cuota: next.total, cuotaPI: next.cuota, seguro: next.seguro, cuotaEst: false, base: base, abTot: abTot,
    sch: sch, n: n, pagadas: pag, restantes: Math.max(0, n - pag), intPagados: intPag, intPorPagar: Math.max(0, sch.totalInt - intPag),
    ahorro: Math.max(0, base.totalInt - sch.totalInt), totalInt: sch.totalInt, totalSeguro: sch.totalSeg, totalPagar: sch.totalTot,
    saldo: pag > 0 ? sch.rows[pag - 1].saldo : Math.max(0, L.monto - a0), saldoEst: false,
    tailOpt: { official: true, headInt: 0, kOffset: 0 },
    fin: n ? sch.rows[n - 1].fecha : ''
  };
}
/* Si el préstamo tiene `saldo` (real), lo que falta se calcula desde ese saldo con la cuota fija, después de las
 * cuotas pagadas; los abonos ya registrados están incluidos en ese saldo. Si no, cronograma teórico con abonos. */
function loanInfo(L) {
  if (L.official) return officialInfo(L);
  var cu = loanCuota(L);
  var fa = loanFalta(L);
  if (!(cu.value > 0) || (fa.monto && L.saldo == null)) {
    /* Sin cronograma posible: se muestra lo que hay, sin inventar montos ni intereses. */
    var pg = Math.max(0, L.pagadas), nn = fa.plazo ? 0 : L.plazo;
    return { simple: true, cuota: cu.value, cuotaPI: cu.pi, seguro: 0, cuotaEst: cu.est, base: { rows: [], totalInt: 0 }, abTot: 0,
      sch: { rows: [], totalInt: 0, infinite: false }, tailOpt: { kOffset: 0, headInt: 0 }, n: nn, pagadas: pg,
      restantes: nn ? Math.max(0, nn - pg) : null, intPagados: 0, intPorPagar: 0, ahorro: 0, totalInt: 0, totalSeguro: 0,
      totalPagar: !fa.monto ? L.monto : null, saldo: L.saldo != null ? L.saldo : null, saldoEst: false, fin: nn && validFecha(L.fechaInicio) ? cuotaFecha(L, nn) : '' };
  }
  var abs = loanAbonos(L).map(function (a) { return { k: abonoK(L, a), monto: a.monto }; });
  var abTot = abs.reduce(function (s, a) { return s + a.monto; }, 0);
  var th = loanSchedule(L, { abonos: abs });
  var base = loanSchedule(L, {});
  var res = { cuota: cu.value, cuotaPI: cu.pi, seguro: cu.seguro, cuotaEst: cu.est, base: base, abTot: abTot };
  if (L.saldo != null) {
    var pagR = Math.max(0, L.pagadas);
    var head = th.rows.slice(0, pagR);
    var tail = loanSchedule(L, { startB: L.saldo, kOffset: pagR });
    var tailNoAb = loanSchedule(L, { startB: L.saldo + abTot, kOffset: pagR });
    var intPagR = head.reduce(function (s, r) { return s + r.interes; }, 0);
    var nR = pagR + tail.rows.length;
    res.sch = { rows: head.concat(tail.rows), totalInt: intPagR + tail.totalInt, infinite: tail.infinite };
    res.tailOpt = { startB: L.saldo, kOffset: pagR, headInt: intPagR, real: true };
    Object.assign(res, { n: nR, pagadas: pagR, restantes: tail.rows.length, intPagados: intPagR, intPorPagar: tail.totalInt,
      ahorro: Math.max(0, tailNoAb.totalInt - tail.totalInt), totalInt: intPagR + tail.totalInt, saldo: L.saldo, saldoEst: false });
  } else {
    var n = th.rows.length;
    var pag = Math.min(Math.max(0, L.pagadas), n);
    var intPag = 0; for (var i = 0; i < pag; i++) intPag += th.rows[i].interes;
    var a0 = abs.filter(function (a) { return a.k === 0; }).reduce(function (s, a) { return s + a.monto; }, 0);
    res.sch = th;
    res.tailOpt = { startB: undefined, kOffset: 0, headInt: 0, real: false };
    Object.assign(res, { n: n, pagadas: pag, restantes: Math.max(0, n - pag), intPagados: intPag, intPorPagar: Math.max(0, th.totalInt - intPag),
      ahorro: Math.max(0, base.totalInt - th.totalInt), totalInt: th.totalInt, saldo: pag > 0 ? th.rows[pag - 1].saldo : Math.max(0, L.monto - a0), saldoEst: true });
  }
  res.totalSeguro = cu.seguro * res.n;
  /* total a pagar = lo ya pagado (cuotas) + saldo pendiente + intereses y seguro que faltan */
  res.totalPagar = res.pagadas * cu.value + (res.saldo || 0) + res.intPorPagar + cu.seguro * res.restantes;
  if (!res.tailOpt.real) res.totalPagar = (Number(L.monto) || 0) + res.totalInt + res.totalSeguro;
  res.fin = res.n ? cuotaFecha(L, res.n) : '';
  res.sch.rows.forEach(function (r) { r.seguro = cu.seguro; r.total = r.cuota + cu.seguro; });
  return res;
}
function plazoText(n) { var y = Math.round(n / 12 * 10) / 10; return n + ' meses (' + String(y).replace('.', ',') + ' año' + (y === 1 ? '' : 's') + ')'; }
function findLoan(id) { return (appState.loans || []).filter(function (l) { return l.id === id; })[0] || null; }
function loanIdFromMov(movId) {
  var s = String(movId || '');
  if (s.indexOf('pr-') !== 0) return null;
  var i = /-\d{4}-\d{2}$/.test(s) ? s.length - 8 : s.lastIndexOf('-');
  return i > 3 ? s.slice(3, i) : null;
}

/* Pago de una cuota (desde «Registrar cuota» o al tachar la cuota en el flujo): ajusta cuotas_pagadas y, si el préstamo
 * tiene saldo, le resta (o devuelve) la porción de capital de esa cuota. → patch para Prestamos o null. */
/* src (opcional): fila tipada de Prestamos recién leída de la base; se usa en vez de lo que está en pantalla. */
function loanPagoPatch(L, delta, src) {
  if (src) {
    var sv = String(src.saldo == null ? '' : src.saldo).trim();
    L = Object.assign({}, L, { pagadas: Number(FinDB.parseNumber(src.cuotas_pagadas)) || 0, saldo: sv === '' ? null : r2(FinDB.parseNumber(src.saldo)) });
  }
  var info = loanInfo(L);
  var oldP = Math.max(0, L.pagadas), newP = oldP + delta;
  if (newP < 0 || (delta > 0 && info.n && oldP >= info.n)) return null;
  var patch = { cuotas_pagadas: newP };
  if (L.saldo != null) {
    var row = info.sch.rows[(delta > 0 ? newP : oldP) - 1];
    var cap = row ? row.capital : 0;
    patch.saldo = r2(Math.max(0, L.saldo - delta * cap));
  }
  return patch;
}
/* Escribe la cuota (±1) en Prestamos calculándola sobre la fila guardada. */
function loanPagoWrite(L, delta, pre) {
  return FinDB.updateRow('Prestamos', L.id, function (b) { return loanPagoPatch(L, delta, b); }, { texto: function (b, p) {
    return (pre || 'Cuota: ') + L.nombre + ' → ' + (p && 'cuotas_pagadas' in p ? p.cuotas_pagadas : '?') + ' cuotas pagadas' + (p && 'saldo' in p ? ' (saldo ' + fmt(p.saldo) + ')' : '');
  } });
}
/* Cuota escalonada desde las notas: sección «Cuotas: 1–12 (…) $244,32 · 13–60 (…) $213,32» → monto de la cuota k o null. */
function loanCuotaEscalonada(L, k) {
  var out = null;
  parseLoanNotas(L.notas).forEach(function (sec) {
    if (normTitle(sec.title) !== 'cuotas') return;
    sec.items.forEach(function (it) {
      var m = String(it).match(/^\s*(\d+)\s*[–\-a]+\s*(\d+)\b[^$]*\$\s*([\d.,]+)/);
      if (m && k >= Number(m[1]) && k <= Number(m[2])) out = r2(FinDB.parseNumber(m[3]));
    });
  });
  return out;
}
function applyLoanPatchLocal(L, patch) {
  if ('cuotas_pagadas' in patch) { L.pagadas = patch.cuotas_pagadas; L.pagadasVacio = false; }
  if ('saldo' in patch) L.saldo = patch.saldo === '' ? null : patch.saldo;
}
/* Cuota del préstamo en un mes: {k, fecha (vencimiento), monto, corte, id}. */
function loanCuotaMes(L, mesId) {
  var info = loanInfo(L);
  var k = validFecha(L.fechaInicio) ? cuotaKDeFecha(L, mesPrefix(mesId) + '-01') : Math.max(0, L.pagadas) + 1;
  var row = k >= 1 ? info.sch.rows[k - 1] : null;
  var fecha = row && row.fecha ? row.fecha : (validFecha(L.fechaInicio) && k >= 1 ? cuotaFecha(L, k) : '');
  if (!fecha || fecha.slice(0, 7) !== mesPrefix(mesId)) fecha = defaultFecha(mesId, L.corte);
  var monto = row && row.total != null ? r2(row.total) : r2(info.cuota);
  /* sin tabla oficial, una cuota escalonada de las notas manda (p. ej. 244,32 las 12 primeras y luego 213,32) */
  var esc = !L.official && k >= 1 ? loanCuotaEscalonada(L, k) : null;
  if (esc > 0) monto = esc;
  return { k: k, fecha: fecha, monto: monto, corte: Number(fecha.slice(8, 10)) <= 15 ? 1 : 2, id: 'pr-' + L.id + '-' + mesId };
}
/* Cuota vigente: la del cronograma para el mes activo (con fecha de inicio); si no, la próxima cuota. */
function loanCuotaActual(L, info) {
  info = info || loanInfo(L);
  var rows = info.sch.rows || [], k = 0;
  if (validFecha(L.fechaInicio) && appState.activeMonth && rows.length) {
    k = cuotaKDeFecha(L, mesPrefix(appState.activeMonth) + '-01');
    if (k >= 1 && k <= rows.length) {
      var r = rows[k - 1], v = r.total != null ? r.total : r.cuota;
      var esc = !L.official ? loanCuotaEscalonada(L, k) : null;
      if (esc > 0) { var nx = null; for (var q = k + 1; q <= rows.length; q++) { var e2 = loanCuotaEscalonada(L, q); if (e2 > 0 && Math.abs(e2 - esc) >= 0.01) { nx = { k: q, monto: e2 }; break; } } return { monto: esc, k: k, sig: nx }; }
      var sig = null;
      for (var j = k; j < rows.length; j++) { var t = rows[j].total != null ? rows[j].total : rows[j].cuota; if (Math.abs(t - v) >= 0.01 && !rows[j].abono) { var t2 = rows[j + 1] ? (rows[j + 1].total != null ? rows[j + 1].total : rows[j + 1].cuota) : null; if (t2 != null && Math.abs(t2 - t) < 0.01) sig = { k: j + 1, monto: t }; break; } }
      return { monto: r2(v), k: k, sig: sig };
    }
  }
  return { monto: info.cuota, k: 0, sig: null };
}
/* ¿La cuota de este mes ya está en el flujo y tachada? */
function loanCuotaPagadaMes(L, mesId) {
  var f = findMovItem('pr-' + L.id + '-' + mesId);
  return !!(f && f.item.done);
}
/* «Registrar cuota»: crea en Movimientos la cuota del mes activo (id pr-<préstamo>-<mes>, Gasto, tachada) y suma una
 * cuota pagada al préstamo. Si la fila existe sin tachar, la tacha (que también suma la cuota). */
function registrarCuota(L) {
  var mesId = appState.activeMonth, m = appState.months[mesId];
  if (!m) { showToast('No hay mes activo.', false); return; }
  var c = loanCuotaMes(L, mesId);
  if (validFecha(L.fechaInicio) && c.k < 1) { showToast('El préstamo ' + L.nombre + ' empieza en ' + fmtDate(L.fechaInicio) + ': no hay cuota en ' + m.name + '.', false); return; }
  if (!dupGuard('cuota:' + c.id)) return;
  var f = findMovItem(c.id);
  if (f && f.item.done) { showToast('La cuota de ' + m.name + ' de ' + L.nombre + ' ya está registrada.', false); return; }
  if (f) { toggleMovDone(f.item); return; }
  var patch = loanPagoPatch(L, 1);
  if (!patch) { showToast('Este préstamo ya tiene todas sus cuotas pagadas.', false); return; }
  var cut = m.cuts[c.corte - 1];
  var item = { id: c.id, desc: 'Cuota ' + L.nombre, amount: c.monto, done: true, orden: nextOrden(cut), fecha: c.fecha, mes: mesId, corte: c.corte, tipo: 'Gasto' };
  cut.expenses.push(item);
  applyLoanPatchLocal(L, patch);
  var tMov = 'Cuota pagada: ' + item.desc + ' ' + fmt(c.monto) + ' (' + m.name + ', Corte ' + c.corte + ', ' + c.fecha + ')';
  var nTot = loanInfo(L).n;
  var t = tMov + ' · ' + L.nombre + ': ' + patch.cuotas_pagadas + (nTot ? ' de ' + nTot : '') + ' cuotas pagadas' + ('saldo' in patch ? ' (saldo ' + fmt(patch.saldo) + ')' : '');
  saveChange(t, function () {
    return pasos(function () {
      return FinDB.addRow('Movimientos', { id: c.id, mes: mesId, corte: c.corte, tipo: 'Gasto', descripcion: item.desc, monto: c.monto, hecho: true, orden: item.orden, fecha: c.fecha }, { texto: tMov });
    }, function () {
      return loanPagoWrite(L, 1, 'Cuota registrada en ');
    }, function () {
      return FinDB.deleteRow('Movimientos', c.id, { texto: 'Se anula la cuota ' + item.desc + ' (no se pudo actualizar el préstamo)' });
    }, [tMov, 'cuotas pagadas de ' + L.nombre]);
  });
}


/* ---- Abonos a capital ---- */
function saveAbono(L, a, vals) {
  var isNew = !a;   /* nuevo solo si no llegó un abono existente (no depende de estado global) */
  var fecha = String(vals.fecha || '').trim(), monto = r2(parseNum(vals.monto)), notas = String(vals.notas || '').trim();
  if (!validFecha(fecha)) { showToast('Indica la fecha del abono.', false); return false; }
  if (!(monto > 0)) { showToast('Indica un monto de abono mayor que cero.', false); return false; }
  if (!dupGuard('abono:' + L.id + ':' + (a ? a.id : '') + ':' + fecha + ':' + monto)) return false;
  var delta = a ? r2(monto - a.monto) : monto;
  var antes = a ? { fecha: a.fecha, monto: a.monto, notas: a.notas } : null;
  var saldoPatch = L.saldo != null && delta !== 0 ? { saldo: r2(Math.max(0, L.saldo - delta)) } : null;
  var t;
  if (a) {
    a.fecha = fecha; a.monto = monto; a.notas = notas; editingAbonoId = null;
    t = 'Abono a capital editado en ' + L.nombre + ': ' + fmt(monto) + ' (' + fmtDate(fecha) + ')';
  } else {
    a = { id: uid('ab'), prestamoId: L.id, fecha: fecha, monto: monto, notas: notas };
    appState.abonos.push(a); delete loanAbonoForm[L.id]; markNew(a.id);
    t = 'Abono a capital en ' + L.nombre + ': ' + fmt(monto) + ' (' + fmtDate(fecha) + ')';
  }
  if (saldoPatch) applyLoanPatchLocal(L, saldoPatch);
  var aid = a.id;
  saveChange(t, function () {
    return pasos(function () {
      return isNew ? FinDB.addRow('Abonos', { id: aid, prestamo_id: L.id, fecha: fecha, monto: monto, notas: notas }, { texto: t })
        : FinDB.updateRow('Abonos', aid, { fecha: fecha, monto: monto, notas: notas }, { texto: t });
    }, function () {
      if (saldoPatch) return deltaSaldo('Prestamos', L.id, 'saldo', -delta, 'Saldo de ' + L.nombre + ' tras abono (' + (delta > 0 ? '−' : '+') + fmt(Math.abs(delta)) + ')');
    }, function () {
      return isNew ? FinDB.deleteRow('Abonos', aid, { texto: 'Se anula el abono (no se pudo actualizar el saldo de ' + L.nombre + ')' })
        : FinDB.updateRow('Abonos', aid, antes, { texto: 'Se revierte el abono (no se pudo actualizar el saldo de ' + L.nombre + ')' });
    }, [t, 'saldo de ' + L.nombre]);
  });
  return true;
}
function deleteAbono(L, a) {
  appState.abonos = appState.abonos.filter(function (x) { return x.id !== a.id; });
  var saldoPatch = L.saldo != null ? { saldo: r2(L.saldo + a.monto) } : null;
  if (saldoPatch) applyLoanPatchLocal(L, saldoPatch);
  var t = 'Abono a capital eliminado en ' + L.nombre + ': ' + fmt(a.monto) + ' (' + fmtDate(a.fecha) + ')';
  saveChange(t, function () {
    return pasos(function () {
      return FinDB.deleteRow('Abonos', a.id, { texto: t });
    }, function () {
      if (saldoPatch) return deltaSaldo('Prestamos', L.id, 'saldo', a.monto, 'Saldo de ' + L.nombre + ' tras quitar abono (+' + fmt(a.monto) + ')');
    }, function () {
      return FinDB.addRow('Abonos', { id: a.id, prestamo_id: L.id, fecha: a.fecha, monto: a.monto, notas: a.notas }, { texto: 'Se restaura el abono (no se pudo actualizar el saldo de ' + L.nombre + ')' });
    }, [t, 'saldo de ' + L.nombre]);
  });
}

/* ---- Formularios ---- */
function loanFormFields(L) {
  var dk = 'loan:' + (L ? L.id : 'nuevo') + ':';
  var D = function (k, a) { return draftInput(dk + k, a); };
  var f = {
    nombre: D('nombre', { type: 'text', placeholder: 'Nombre del préstamo', value: L ? L.nombre : '' }),
    entidad: D('entidad', { type: 'text', placeholder: 'Banco o entidad', value: L ? L.entidad : '' }),
    monto: D('monto', { type: 'number', step: '0.01', placeholder: 'Por definir', value: L && L.monto > 0 ? L.monto : '' }),
    plazo: D('plazo', { type: 'number', step: '1', placeholder: 'Meses', value: L && L.plazo > 0 ? L.plazo : '' }),
    tasa: D('tasa', { type: 'number', step: '0.01', placeholder: '% anual (vacío = sin interés)', value: L && L.tasa > 0 ? L.tasa : '' }),
    fechaInicio: D('fecha', { type: 'date', value: L ? (L.fechaInicioReal != null ? L.fechaInicioReal : (L.fechaInicio || '')) : '' }),
    cuota: D('cuota', { type: 'number', step: '0.01', placeholder: 'Vacío = estimada', value: L && L.cuotaMensual != null ? L.cuotaMensual : '' }),
    pagadas: D('pagadas', { type: 'number', step: '1', placeholder: 'Vacío = por confirmar', value: L ? (L.pagadasVacio ? '' : L.pagadas) : '' }),
    saldo: D('saldo', { type: 'number', step: '0.01', placeholder: 'Vacío = estimado', value: L && L.saldo != null ? L.saldo : '' }),
    corte: el('select', null, [el('option', { value: '1', text: 'Corte 1 (días 1–15)' }), el('option', { value: '2', text: 'Corte 2 (16 a fin de mes)' })]),
    notas: D('notas', { tag: 'textarea', rows: '3', className: 'loan-notas-input', placeholder: 'Fechas: 1.ª cuota … · día de pago … | Seguro: … | Débito automático: …' })
  };
  f.corte.value = String(L ? L.corte : 2);
  if (!Object.prototype.hasOwnProperty.call(fieldDrafts, dk + 'notas')) f.notas.value = L ? L.notas : '';
  f.draftKey = dk;
  var lbl = 'font-size:0.72rem; font-weight:700; color:var(--muted);';
  function fld(t, inp) { return el('div', { style: 'display:flex; flex-direction:column; gap:3px; flex:1; min-width:120px;' }, [el('label', { style: lbl, text: t }), inp]); }
  f.rows = [
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Nombre', f.nombre), fld('Entidad', f.entidad)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Monto ($)', f.monto), fld('Plazo (meses)', f.plazo), fld('Tasa anual (%)', f.tasa)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Fecha de inicio', f.fechaInicio), fld('Cuota mensual ($)', f.cuota), fld('Corte del flujo', f.corte)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Cuotas pagadas', f.pagadas), fld('Saldo pendiente ($)', f.saldo)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Notas (opcional) · formato: «Título: dato · dato | Otro título: dato»', f.notas)])
  ];
  /* vacío se respeta (''), la tasa no se redondea; bad = campos con texto que no es número */
  f.read = function () {
    var bad = [];
    var num = function (inp, nombre) { var v = String(inp.value).trim(); if (v === '') return ''; var n = parseNum(v); if (isNaN(n) || n < 0) { bad.push(nombre); return ''; } return r2(n); };
    var monto = num(f.monto, 'monto'), plazo = num(f.plazo, 'plazo'), pag = num(f.pagadas, 'cuotas pagadas');
    var tasaS = String(f.tasa.value).trim(), tasa = tasaS === '' ? '' : parseNum(tasaS);
    if (tasa !== '' && (isNaN(tasa) || tasa < 0)) { bad.push('tasa'); tasa = ''; }
    return {
      nombre: f.nombre.value.trim(), entidad: f.entidad.value.trim(), monto: monto > 0 ? monto : '',
      plazo_meses: plazo > 0 ? Math.round(plazo) : '', tasa_anual: tasa > 0 ? tasa : '',
      fecha_inicio: validFecha(f.fechaInicio.value) ? f.fechaInicio.value : '', cuota_mensual: num(f.cuota, 'cuota'),
      cuotas_pagadas: pag === '' ? '' : Math.round(pag), saldo: num(f.saldo, 'saldo'), notas: f.notas.value.trim(), corte: Number(f.corte.value) === 1 ? 1 : 2,
      _bad: bad
    };
  };
  f.initial = L ? {
    nombre: L.nombre, entidad: L.entidad, monto: L.monto > 0 ? L.monto : '', plazo_meses: L.plazo > 0 ? L.plazo : '', tasa_anual: L.tasa > 0 ? L.tasa : '',
    fecha_inicio: L.fechaInicioReal || '', cuota_mensual: L.cuotaMensual == null ? '' : L.cuotaMensual, cuotas_pagadas: L.pagadasVacio ? '' : L.pagadas,
    saldo: L.saldo == null ? '' : L.saldo, notas: L.notas, corte: L.corte
  } : null;
  /* campos que cambiaron respecto del préstamo (lo que se escribe al editar) */
  f.changed = function (v) {
    var out = {};
    Object.keys(f.initial).forEach(function (k) {
      var a = f.initial[k], b = v[k];
      var same = (a === '' || b === '') ? String(a) === String(b) : (typeof a === 'number' || typeof b === 'number') ? Math.abs(Number(a) - Number(b)) < 1e-9 : String(a) === String(b);
      if (!same) out[k] = b;
    });
    return out;
  };
  return f;
}
function loanFromRow(r) {
  var num = function (v) { return typeof v === 'number' ? r2(v) : (String(v == null ? '' : v).trim() === '' ? null : r2(FinDB.parseNumber(v))); };
  return {
    id: r.id, nombre: String(r.nombre || ''), entidad: String(r.entidad || ''), monto: r2(r.monto) || 0, plazo: Number(r.plazo_meses) || 0,
    tasa: Number(r.tasa_anual) || 0, fechaInicio: validFecha(r.fecha_inicio) ? r.fecha_inicio : '', fechaInicioReal: validFecha(r.fecha_inicio) ? r.fecha_inicio : '', cuotaMensual: num(r.cuota_mensual),
    pagadas: Number(r.cuotas_pagadas) || 0, pagadasVacio: String(r.cuotas_pagadas == null ? '' : r.cuotas_pagadas).trim() === '', saldo: num(r.saldo), notas: String(r.notas || ''), corte: Number(r.corte) === 1 ? 1 : 2
  };
}
function applyLoanForm(L, v) {
  L.nombre = v.nombre; L.entidad = v.entidad; L.monto = Number(v.monto) || 0; L.plazo = Number(v.plazo_meses) || 0; L.tasa = Number(v.tasa_anual) || 0; L.fechaInicio = v.fecha_inicio || (L.official && L.official[0].venc) || ''; L.fechaInicioReal = v.fecha_inicio;
  L.cuotaMensual = v.cuota_mensual === '' ? null : v.cuota_mensual; L.pagadas = Number(v.cuotas_pagadas) || 0; L.pagadasVacio = v.cuotas_pagadas === ''; L.saldo = v.saldo === '' ? null : v.saldo; L.notas = v.notas; L.corte = v.corte;
}

function renderNewLoanPanel() {
  var box = document.getElementById('newLoanInlinePanel');
  clearNode(box);
  if (!showNewLoanPanel) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  var f = loanFormFields(null);
  function save() {
    var v = f.read();
    if (v._bad.length) { showToast('Revisa: ' + v._bad.join(', ') + ' (deben ser números).', false); return; }
    delete v._bad;
    if (!v.nombre || !(v.monto > 0 || v.cuota_mensual > 0)) { showToast('Indica al menos el nombre y el monto o la cuota mensual.', false); return; }
    if (!dupGuard('loan:' + v.nombre)) return;
    clearDrafts(f.draftKey);
    var id = uid('pr');
    var L = { id: id }; applyLoanForm(L, v);
    appState.loans.push(L);
    showNewLoanPanel = false;
    var t = 'Préstamo agregado: ' + v.nombre + ' (' + loanResumenTxt(v) + ')';
    saveChange(t, function () { return FinDB.addRow('Prestamos', Object.assign({ id: id }, v), { texto: t }); });
  }
  box.appendChild(el('div', { className: 'card-inline-form' }, f.rows.concat([
    el('div', { style: 'display:flex; gap:6px;' }, [
      el('button', { type: 'button', className: 'sm primary', text: 'Guardar préstamo', onclick: save }),
      el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { showNewLoanPanel = false; clearDrafts(f.draftKey); renderNewLoanPanel(); } })
    ])
  ])));
  setTimeout(function () { f.nombre.focus({ preventScroll: true }); }, 20);
}

function statBox(label, value, cls, note) {
  return el('div', { className: 'loan-stat' }, [
    el('span', { className: 'loan-stat-label', text: label }),
    el('strong', { className: (cls || '') + ' num', text: value }),
    note ? el('span', { className: 'loan-stat-note', text: note }) : null
  ]);
}

/* Calculadora inteligente: simulación local, sin guardar nada. */
function loanCalcResults(L, info, inp) {
  var abs = loanAbonos(L).map(function (a) { return { k: abonoK(L, a), monto: a.monto }; });
  var monto = parseNum(inp.monto) || 0, extra = parseNum(inp.extra) || 0;
  var k = Math.max(0, parseInt(inp.k, 10) || 0);
  if (validFecha(inp.fecha) && validFecha(L.fechaInicio)) k = Math.max(0, cuotaKDeFecha(L, inp.fecha));
  var to = info.tailOpt;
  if (info.official) {
    var oAbs = abs.slice(); if (monto > 0) oAbs.push({ k: k, monto: monto });
    var os = officialSchedule(L, L.official, { abonos: oAbs, extra: extra, extraFrom: info.pagadas + 1, modo: inp.modo, termEnd: info.n });
    var on = os.rows.length, oa = os.rows[Math.min(on - 1, Math.max(k, info.pagadas))];
    return {
      k: k,
      cur: { restantes: info.restantes, fin: info.fin, cuota: info.cuota, intereses: info.totalInt },
      sim: { restantes: Math.max(0, on - info.pagadas), fin: on ? os.rows[on - 1].fecha : '', cuota: inp.modo === 'cuota' && oa ? oa.total : info.cuota, intereses: os.totalInt, infinite: os.infinite }
    };
  }
  var simAbs = to.real ? [] : abs.slice(); if (monto > 0) simAbs.push({ k: k, monto: monto });
  var sim = loanSchedule(L, { abonos: simAbs, extra: extra, extraFrom: info.pagadas + 1, modo: inp.modo, termEnd: info.n, startB: to.startB, kOffset: to.kOffset });
  var simN = to.kOffset + sim.rows.length;
  var idx = Math.max(k, info.pagadas) - to.kOffset;
  var firstAfter = sim.rows[Math.min(sim.rows.length - 1, Math.max(0, idx))];
  return {
    k: k,
    cur: { restantes: info.restantes, fin: info.fin, cuota: info.cuota, intereses: info.totalInt },
    sim: { restantes: Math.max(0, simN - info.pagadas), fin: simN ? cuotaFecha(L, simN) : '', cuota: (inp.modo === 'cuota' && firstAfter ? firstAfter.cuota : info.cuotaPI) + info.seguro, intereses: to.headInt + sim.totalInt, infinite: sim.infinite }
  };
}
function buildLoanCalc(L, info) {
  var inp = loanCalcInput[L.id] = loanCalcInput[L.id] || { monto: '', k: String(Math.min(info.n, info.pagadas + 1)), fecha: '', modo: 'plazo', extra: '' };
  var out = el('div', { className: 'calc-out' });
  var mInp = el('input', { type: 'number', step: '0.01', placeholder: 'Abono ($)', value: inp.monto });
  var kInp = el('input', { type: 'number', step: '1', min: '0', placeholder: 'Nº cuota', value: inp.k, title: 'El abono se aplica después de esta cuota' });
  var dInp = el('input', { type: 'date', value: inp.fecha, title: validFecha(L.fechaInicio) ? 'O elige la fecha del abono' : 'Define la fecha de inicio del préstamo para usar fechas' });
  if (!validFecha(L.fechaInicio)) dInp.disabled = true;
  var modo = el('select', null, [el('option', { value: 'plazo', text: 'Reducir plazo (misma cuota)' }), el('option', { value: 'cuota', text: 'Reducir cuota (mismo plazo)' })]);
  modo.value = inp.modo;
  var xInp = el('input', { type: 'number', step: '0.01', placeholder: 'Extra mensual ($)', value: inp.extra });
  function upd() {
    inp.monto = mInp.value; inp.k = kInp.value; inp.fecha = dInp.value; inp.modo = modo.value; inp.extra = xInp.value;
    clearNode(out);
    var res = loanCalcResults(L, info, inp);
    var c = res.cur, s = res.sim;
    function row(label, a, b, better) {
      return el('tr', null, [el('th', { text: label }), el('td', { className: 'num', text: a }), el('td', { className: 'num' + (better ? ' pos' : ''), text: b })]);
    }
    if (s.infinite) { out.appendChild(el('div', { className: 'cal-empty', text: 'Con esa cuota el préstamo no se termina de pagar.' })); return; }
    out.appendChild(el('table', { className: 'calc-table' }, [
      el('thead', null, [el('tr', null, [el('th', { text: '' }), el('th', { text: 'Actual' }), el('th', { text: 'Simulado' })])]),
      el('tbody', null, [
        row('Cuotas restantes', String(c.restantes), String(s.restantes), s.restantes < c.restantes),
        row('Fecha de fin', c.fin ? fmtDate(c.fin) : 'sin fecha de inicio', s.fin ? fmtDate(s.fin) : 'sin fecha de inicio', false),
        row('Cuota', fmt(c.cuota), fmt(s.cuota), s.cuota < c.cuota - 0.005),
        row('Total intereses', fmt(c.intereses), fmt(s.intereses), s.intereses < c.intereses - 0.005),
        row('Ahorro en intereses', '—', fmt(Math.max(0, c.intereses - s.intereses)), c.intereses - s.intereses > 0.005)
      ])
    ]));
    var m = parseNum(inp.monto) || 0;
    if (m > 0) {
      out.appendChild(el('button', { type: 'button', className: 'sm emerald-btn', text: 'Registrar este abono', onclick: function () {
        var f = validFecha(inp.fecha) ? inp.fecha : (validFecha(L.fechaInicio) && res.k >= 1 ? cuotaFecha(L, res.k) : todayISO());
        loanAbonoForm[L.id] = { fecha: f, monto: String(m), notas: inp.modo === 'cuota' ? 'Simulado: reducir cuota' : '' };
        renderAll();
        var fm = document.querySelector('[data-abono-form="' + L.id + '"] input[type=number]');
        if (fm) fm.focus({ preventScroll: true });
      } }));
    }
  }
  [mInp, kInp, dInp, xInp].forEach(function (i) { i.addEventListener('input', upd); });
  modo.addEventListener('change', upd);
  upd();
  var lbl = 'font-size:0.72rem; font-weight:700; color:var(--muted);';
  function fld(t, i) { return el('div', { style: 'display:flex; flex-direction:column; gap:3px; flex:1; min-width:110px;' }, [el('label', { style: lbl, text: t }), i]); }
  return [
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [fld('Abono a capital ($)', mInp), fld('Después de la cuota Nº', kInp), fld('o en la fecha', dInp)]),
    el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;' }, [fld('Aplicar abono para', modo), fld('Abono mensual extra ($)', xInp)]),
    out
  ];
}
function loanDetails(L, key, title, buildBody) {
  var d = el('details', { className: 'loan-sub' });
  if (loanOpen[L.id + ':' + key]) d.open = true;
  d.addEventListener('toggle', function () { loanOpen[L.id + ':' + key] = d.open; });
  d.appendChild(el('summary', { text: title }));
  var body = el('div', { className: 'loan-sub-body' }, buildBody());
  d.appendChild(body);
  return d;
}

/* ---- Información adicional (desplegable, por secciones) ---- */
function normTitle(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }
/* notas: secciones separadas por " | ", cada una "Título: dato · dato · dato". Sin ese formato → una sección "Notas". */
function parseLoanNotas(txt) {
  var raw = String(txt || '').trim();
  if (!raw) return [];
  var parts = raw.split(/\s+\|\s+/), out = [], ok = true;
  parts.forEach(function (p) {
    var i = p.indexOf(':');
    if (i < 1 || i > 60) { ok = false; return; }
    var items = p.slice(i + 1).split(/\s+·\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
    out.push({ title: p.slice(0, i).trim(), items: items });
  });
  return ok && out.length ? out : [{ title: 'Notas', items: [raw] }];
}
function diaDePago(L) {
  var f0 = L.official && validFecha(L.official[0].venc) ? L.official[0].venc : L.fechaInicio;
  if (!validFecha(f0)) return 'sin definir';
  var d = Number(f0.slice(8, 10));
  return d >= 28 ? 'fin de mes (día ' + d + ')' : 'día ' + d + ' de cada mes';
}
function buildLoanInfo(L, info, progress, extras) {
  var hasF = validFecha(L.fechaInicio);
  var prox = info.pagadas < info.n ? cuotaFecha(L, info.pagadas + 1) : '';
  var abTot = loanAbonos(L).reduce(function (s, a) { return s + a.monto; }, 0);
  var tasaM = (Number(L.tasa) || 0) / 12;
  var fa = loanFalta(L), sinInt = fa.tasa || info.simple;
  var computed = [
    { title: 'Fechas', rows: [
      ['1.ª cuota', hasF ? fmtDate(L.fechaInicio) : 'sin definir'],
      ['Fin estimado (cálculo)', hasF && info.fin ? fmtDate(info.fin) : 'sin definir'],
      L.pagadasVacio && hasF && loanCuotaActual(L, info).k ? ['Cuota de este mes', fmtDate(cuotaFecha(L, loanCuotaActual(L, info).k)) + ' (Nº ' + loanCuotaActual(L, info).k + ')'] : ['Próxima cuota', hasF ? (prox || !info.n ? fmtDate(prox || cuotaFecha(L, info.pagadas + 1)) + ' (Nº ' + (info.pagadas + 1) + ')' : 'pagado') : 'Nº ' + (info.n ? Math.min(info.n, info.pagadas + 1) : info.pagadas + 1)],
      ['Día de pago', diaDePago(L)],
      ['Corte del flujo', 'Corte ' + L.corte + (L.corte === 1 ? ' (días 1–15)' : ' (16 a fin de mes)')]
    ] },
    { title: 'Progreso', rows: [
      ['Cuotas pagadas', L.pagadasVacio ? 'por confirmar' : info.pagadas + (info.n ? ' de ' + info.n : '')],
      ['Cuotas restantes', info.restantes == null ? 'Por definir' : L.pagadasVacio ? info.n + ' en total' : String(info.restantes)]
    ].concat(sinInt ? [] : [['Intereses por pagar', fmt(info.intPorPagar)]]).concat(info.ahorro > 0.005 ? [['Ahorro por abonos', fmt(info.ahorro)]] : []) },
    { title: 'Cuota', rows: [
      ['Débito mensual', info.cuota > 0 ? fmt(info.cuota) + (info.cuotaEst ? ' (estimada)' : '') : 'Por definir']
    ].concat(sinInt ? [] : [['Capital + interés', fmt(info.cuotaPI) + (info.official ? ' (tabla del banco)' : ' (francesa)')]]).concat(info.seguro > 0 ? [[info.official ? 'Seguro incluido' : 'Seguro y otros cargos', fmt(info.seguro)]] : []).concat(info.official ? [['Fuente', 'tabla oficial · ' + L.official.length + ' cuotas']] : []) },
    info.seguro > 0 ? { title: info.official ? 'Seguro' : 'Seguro y otros cargos', alias: 'seguro', rows: [
      info.official ? ['Esta cuota (tabla)', fmt(info.seguro)] : ['Por mes (calculado)', fmt(info.seguro)],
      ['Total en ' + info.n + ' cuotas', fmt(info.totalSeguro)],
      ['Tratamiento', 'no es capital']
    ] } : null,
    { title: 'Tasa', rows: (fa.tasa ? [['Tasa anual', fa.monto ? 'Por definir (sin interés)' : 'Sin interés (0%)']] : [
      ['Tasa anual', String(L.tasa).replace('.', ',') + '%'],
      ['Tasa mensual', String(Math.round(tasaM * 1000) / 1000).replace('.', ',') + '%']
    ]).concat([['Plazo', fa.plazo ? 'Por definir' : plazoText(L.plazo)]])
      .concat(!fa.plazo && !info.simple && info.n !== L.plazo ? [['Plazo con abonos', info.n + ' meses']] : []) },
    sinInt ? { title: 'Totales', rows: [
      ['Total a pagar', info.totalPagar != null && info.totalPagar > 0 ? fmt(info.totalPagar) : 'Por definir'],
      ['Abonos a capital', fmt(abTot)]
    ] } : { title: 'Totales', rows: [
      ['Total a pagar', fmt(info.totalPagar)],
      ['Total intereses', fmt(info.totalInt)],
      ['Intereses pagados', fmt(info.intPagados)],
      ['Intereses por pagar', fmt(info.intPorPagar)],
      ['Abonos a capital', fmt(abTot)],
      ['Ahorro por abonos', fmt(info.ahorro)]
    ] }
  ].filter(Boolean);
  var byTitle = {};
  computed.forEach(function (c) { c.notes = []; byTitle[normTitle(c.title)] = c; if (c.alias) byTitle[c.alias] = c; });
  /* Fechas: si las notas ya traen la 1.ª cuota o el fin, se muestran las de las notas y no las calculadas. */
  var notasFechas = [];
  parseLoanNotas(L.notas).forEach(function (sec) { if (normTitle(sec.title) === 'fechas') notasFechas = notasFechas.concat(sec.items); });
  var hasNota = function (re) { return notasFechas.some(function (x) { return re.test(normTitle(x)); }); };
  computed[0].rows = computed[0].rows.filter(function (r) {
    if (r[0] === '1.ª cuota') return !hasNota(/(1\.\s*[aª]|primera) cuota|primer pago/);
    if (r[0] === 'Fin estimado (cálculo)') return !hasNota(/\bfin\b|ultima cuota|vence/);
    return true;
  });
  var extra = [];
  parseLoanNotas(L.notas).forEach(function (sec) {
    var c = byTitle[normTitle(sec.title)];
    if (c) c.notes = c.notes.concat(sec.items);
    else {
      var prev = extra.filter(function (x) { return normTitle(x.title) === normTitle(sec.title); })[0];
      if (prev) prev.notes = prev.notes.concat(sec.items); else extra.push({ title: sec.title, rows: [], notes: sec.items.slice() });
    }
  });
  var key = L.id + ':info', open = !!loanOpen[key];
  var panelId = 'loanInfo-' + L.id;
  var wrap = el('div', { className: 'loan-info' + (open ? ' open' : '') });
  var btn = el('button', { type: 'button', className: 'loan-info-toggle', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': panelId, onclick: function () {
    loanOpen[key] = !loanOpen[key];
    var o = loanOpen[key];
    wrap.classList.toggle('open', o); btn.setAttribute('aria-expanded', o ? 'true' : 'false'); panel.hidden = !o;
  } }, [el('span', { text: 'Más información' }), el('span', { className: 'loan-info-chev', 'aria-hidden': 'true', text: '▾' })]);
  var grid = el('div', { className: 'loan-info-grid' }, computed.concat(extra).map(function (sec) {
    return el('div', { className: 'loan-info-card' }, [
      el('div', { className: 'loan-info-title', text: sec.title }),
      sec.rows.length ? el('div', { className: 'loan-info-rows' }, sec.rows.map(function (r) {
        return el('div', { className: 'loan-info-row' }, [el('span', { text: r[0] }), el('strong', { className: 'num', text: r[1] })]);
      })) : null,
      sec.notes.length ? el('ul', { className: 'loan-info-notes' + (sec.rows.length ? ' with-rows' : '') }, sec.notes.map(function (n) { return el('li', { text: n }); })) : null
    ]);
  }));
  var panel = el('div', { className: 'loan-info-panel', id: panelId }, [progress || null, grid].concat(extras || []));
  panel.hidden = !open;
  wrap.appendChild(el('div', { className: 'loan-actions' }, [btn,
    loanCuotaPagadaMes(L, appState.activeMonth)
      ? el('button', { type: 'button', className: 'sm loan-paid-btn', text: '✓ Cuota de ' + appState.months[appState.activeMonth].name + ' pagada', disabled: true, title: 'Ya está en el flujo y tachada' })
      : el('button', { type: 'button', className: 'sm emerald-btn', text: 'Registrar cuota', title: 'Agrega la cuota de ' + (appState.months[appState.activeMonth] || {}).name + ' al flujo (tachada) y suma una cuota pagada', onclick: function () { registrarCuota(L); } })
  ]));
  wrap.appendChild(panel);
  return wrap;
}

function buildLoanCard(L) {
  var info = loanInfo(L);
  var ca0 = loanCuotaActual(L, info);
  var pagadaMes = loanCuotaPagadaMes(L, appState.activeMonth);
  var headKids = [
    el('div', { className: 'loan-compact' }, [
      el('div', { style: 'min-width:0;' }, [
        el('div', { className: 'loan-name', text: L.nombre }),
        el('div', { className: 'loan-sub-text', text: (L.entidad || 'Sin entidad') + ' · cuota en Corte ' + L.corte })
      ]),
      el('div', { className: 'loan-compact-nums num' }, [
        el('strong', { className: 'vio', text: info.saldo == null ? 'Saldo por definir' : fmt(info.saldo) }),
        el('span', { className: pagadaMes ? 'pos' : 'warn', text: (ca0.monto > 0 ? 'Cuota ' + fmt(ca0.monto) : 'Cuota por definir') + (pagadaMes ? ' ✓' : '') })
      ])
    ])
  ];
  var children = [el('div', { className: 'card-actions' }, confirmingDeleteLoanId === L.id ? [] : [
    el('button', { type: 'button', className: 'sm', text: 'Editar', onclick: function () { editingLoanId = editingLoanId === L.id ? null : L.id; confirmingDeleteLoanId = null; renderAll(); } }),
    el('button', { type: 'button', className: 'sm danger', text: 'Eliminar', onclick: function () { confirmingDeleteLoanId = L.id; editingLoanId = null; renderAll(); } })
  ])];
  if (confirmingDeleteLoanId === L.id) {
    var abs = loanAbonos(L);
    children.push(el('div', { className: 'card-inline-form' }, [
      el('div', { style: 'font-size:0.82rem; font-weight:700;', text: '¿Eliminar «' + L.nombre + '»? También se borrarán ' + abs.length + ' abono(s) registrados. Los movimientos del flujo no se tocan.' }),
      el('div', { style: 'display:flex; gap:6px;' }, [
        el('button', { type: 'button', className: 'sm danger', text: 'Sí, eliminar', onclick: function () {
          confirmingDeleteLoanId = null;
          appState.loans = appState.loans.filter(function (x) { return x.id !== L.id; });
          appState.abonos = appState.abonos.filter(function (x) { return x.prestamoId !== L.id; });
          var t = 'Préstamo eliminado: ' + L.nombre;
          saveChange(t, function () {
            /* si algo falla a medias, el aviso dice exactamente qué se borró */
            var chain = Promise.resolve(), hechos = 0;
            abs.forEach(function (a) { chain = chain.then(function () { return FinDB.deleteRow('Abonos', a.id, { texto: 'Abono eliminado con el préstamo ' + L.nombre + ': ' + fmt(a.monto) }); }).then(function () { hechos++; }); });
            return chain.then(function () { return FinDB.deleteRow('Prestamos', L.id, { texto: t }); }).then(function () { return FinDB.loadAll({ historial: false }); }, function (e) {
              throw userErr(errText(e) + ' · Se borraron ' + hechos + ' de ' + abs.length + ' abono(s) y el préstamo «' + L.nombre + '» NO se borró. Puedes restaurar los abonos desde el Historial.', e);
            });
          });
        } }),
        el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { confirmingDeleteLoanId = null; renderAll(); } })
      ])
    ]));
  }
  if (editingLoanId === L.id) {
    var f = loanFormFields(L);
    children.push(el('div', { className: 'card-inline-form' }, f.rows.concat([el('div', { style: 'display:flex; gap:6px;' }, [
      el('button', { type: 'button', className: 'sm primary', text: 'Guardar', onclick: function () {
        var v = f.read();
        if (v._bad.length) { showToast('Revisa: ' + v._bad.join(', ') + ' (deben ser números).', false); return; }
        delete v._bad;
        if (!v.nombre || !(v.monto > 0 || v.cuota_mensual > 0)) { showToast('Indica al menos el nombre y el monto o la cuota mensual.', false); return; }
        var patch = f.changed(v);
        editingLoanId = null; clearDrafts(f.draftKey);
        if (!Object.keys(patch).length) { renderAll(); return; }
        applyLoanForm(L, v);
        var t = 'Préstamo actualizado: ' + v.nombre + ' (' + Object.keys(patch).join(', ') + ')';
        saveChange(t, function () { return FinDB.updateRow('Prestamos', L.id, patch, { texto: t }); });
      } }),
      el('button', { type: 'button', className: 'sm', text: 'Cancelar', onclick: function () { editingLoanId = null; clearDrafts(f.draftKey); renderAll(); } })
    ])])));
  }
  var fa = loanFalta(L), ca = loanCuotaActual(L, info);
  var nTxt = L.plazo > 0 && info.n !== L.plazo ? info.n + ' (antes ' + L.plazo + ')' : String(info.n);
  children.push(el('div', { className: 'loan-stats' }, [
    statBox('Monto', fa.monto ? 'Por definir' : fmt(L.monto)),
    statBox('Plazo', fa.plazo ? 'Por definir' : plazoText(L.plazo), null, fa.plazo && !info.simple && info.n ? '≈ ' + info.n + ' cuotas (cálculo)' : null),
    statBox('Cuota mensual', ca.monto > 0 ? fmt(ca.monto) : 'Por definir', 'warn', !(ca.monto > 0) ? null : [info.cuotaEst ? 'estimada' : (info.seguro > 0 ? 'débito total' : ''), ca.sig ? 'desde la Nº ' + ca.sig.k + ': ' + fmt(ca.sig.monto) : ''].filter(Boolean).join(' · ') || null),
    statBox('Saldo pendiente', info.saldo == null ? 'Por definir' : fmt(info.saldo), 'vio', info.saldo == null ? null : L.pagadasVacio && L.saldo == null ? 'por confirmar cuotas pagadas' : info.saldoEst ? 'estimado' : null)
  ]));
  var pct = info.n > 0 ? Math.min(100, info.pagadas / info.n * 100) : 0;
  var progress = el('div', { className: 'loan-progress' }, [
    el('div', { className: 'loan-progress-label' }, [el('span', { text: L.pagadasVacio ? 'Cuotas pagadas: por confirmar (' + info.n + ' en total)' : info.n > 0 ? info.pagadas + ' de ' + nTxt + ' cuotas pagadas' : info.pagadas + ' cuota' + (info.pagadas === 1 ? '' : 's') + ' pagada' + (info.pagadas === 1 ? '' : 's') + ' · plazo por definir' }), el('span', { className: 'num', text: info.n > 0 ? Math.round(pct) + '%' : '—' })]),
    el('div', { className: 'progress-track' }, [el('div', { className: 'progress-fill', style: 'width:' + pct + '%' })])
  ]);
  if (info.sch.infinite) children.push(el('div', { className: 'neg', style: 'font-size:0.8rem; font-weight:700;', text: 'La cuota no cubre los intereses: revisa cuota, tasa y monto.' }));

  /* Abonos a capital */
  var abList = loanAbonos(L).slice().sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });
  var abBox = el('div', { className: 'loan-abonos' }, [
    el('div', { className: 'loan-abonos-head' }, [
      el('span', { text: 'Abonos a capital (' + abList.length + ')' }),
      el('div', { style: 'display:flex; gap:6px; flex-wrap:wrap;' }, [
        el('button', { type: 'button', className: 'sm primary', text: '+ Abono a capital', onclick: function () {
          if (loanAbonoForm[L.id]) delete loanAbonoForm[L.id]; else loanAbonoForm[L.id] = { fecha: todayISO(), monto: '', notas: '' };
          renderAll();
        } })
      ])
    ])
  ]);
  abList.forEach(function (a) {
    if (editingAbonoId === a.id) {
      var adk = 'abE:' + a.id + ':';
      var fe = draftInput(adk + 'f', { type: 'date', value: a.fecha, 'aria-label': 'Fecha' }), mo = draftInput(adk + 'm', { type: 'number', step: '0.01', value: a.monto, 'aria-label': 'Monto' }), no = draftInput(adk + 'n', { type: 'text', value: a.notas, placeholder: 'Notas', 'aria-label': 'Notas' });
      abBox.appendChild(el('div', { className: 'item-row editing' }, [el('div', { className: 'inline-edit-group' }, [fe, mo, no,
        el('button', { type: 'button', className: 'sm primary', text: 'Guardar', onclick: function () { var ok = saveAbono(L, a, { fecha: fe.value, monto: mo.value, notas: no.value }); if (ok !== false) clearDrafts(adk); } }),
        el('button', { type: 'button', className: 'sm', text: '✕', 'aria-label': 'Cancelar', onclick: function () { editingAbonoId = null; clearDrafts(adk); renderAll(); } })
      ])]));
      return;
    }
    var abRow = itemRowWithMenu('ab:' + a.id, enterCls(a.id), [
      el('span', { className: 'cal-tag', text: fmtDate(a.fecha) }),
      el('span', { className: 'item-name', title: a.notas || '', text: a.notas || 'Abono a capital' })
    ], [el('strong', { className: 'pos num', text: fmt(a.monto) })], [
      el('button', { type: 'button', className: 'sm', title: 'Editar abono', text: '✎ Editar', onclick: function () { editingAbonoId = a.id; rowMenuKey = null; renderAll(); } }),
      el('button', { type: 'button', className: 'sm danger', title: 'Eliminar abono', text: '× Eliminar', onclick: function () { animateOut([abRow], function () { rowMenuKey = null; deleteAbono(L, a); }); } })
    ]);
    abBox.appendChild(abRow);
  });
  if (!abList.length && !loanAbonoForm[L.id]) abBox.appendChild(el('div', { className: 'cal-empty', text: 'Sin abonos registrados' }));
  if (loanAbonoForm[L.id]) {
    var pf = loanAbonoForm[L.id];
    var fF = el('input', { type: 'date', value: pf.fecha }), fM = el('input', { type: 'number', step: '0.01', placeholder: 'Monto', value: pf.monto }), fN = el('input', { type: 'text', placeholder: 'Notas (opcional)', value: pf.notas });
    [fF, fM, fN].forEach(function (i) { i.addEventListener('input', function () { pf.fecha = fF.value; pf.monto = fM.value; pf.notas = fN.value; }); });
    abBox.appendChild(el('div', { className: 'inline-add', 'data-abono-form': L.id }, [fF, fM, fN,
      el('button', { type: 'button', className: 'sm primary', text: 'Guardar abono', onclick: function () { saveAbono(L, null, { fecha: fF.value, monto: fM.value, notas: fN.value }); } })
    ]));
  }
  var extras = [abBox];
  /* Calculadora y tabla solo con datos suficientes (monto y tasa; la tabla también sin tasa si hay cronograma). */
  if (!info.simple && !fa.monto && !fa.tasa) extras.push(loanDetails(L, 'calc', 'Calculadora inteligente', function () { return buildLoanCalc(L, info); }));
  if (!info.simple && info.sch.rows.length) extras.push(loanDetails(L, 'amort', 'Tabla de amortización (' + info.n + ' cuotas)', function () {
    var hasF = validFecha(L.fechaInicio), hasAb = info.sch.rows.some(function (r) { return r.abono > 0; });
    var seg = info.sch.rows.some(function (r) { return r.seguro > 0.004; });
    var hasInt = info.sch.rows.some(function (r) { return r.interes > 0.004; });
    var head = ['Nº'].concat(hasF ? ['Fecha'] : []).concat([seg ? 'Cap.+Int.' : 'Cuota']).concat(hasInt ? ['Interés', 'Capital'] : []).concat(seg ? ['Seguro', 'Débito'] : []).concat(hasAb ? ['Abono'] : []).concat(['Saldo']);
    return [el('div', { className: 'amort-scroll' }, [el('table', { className: 'amort-table' }, [
      el('thead', null, [el('tr', null, head.map(function (h) { return el('th', { text: h }); }))]),
      el('tbody', null, info.sch.rows.map(function (r) {
        var cells = [String(r.k)].concat(hasF ? [fmtDate(r.fecha)] : []).concat([fmt(r.cuota)]).concat(hasInt ? [fmt(r.interes), fmt(r.capital)] : []).concat(seg ? [fmt(r.seguro), fmt(r.total)] : []).concat(hasAb ? [r.abono > 0 ? fmt(r.abono) : ''] : []).concat([fmt(r.saldo)]);
        return el('tr', { className: r.k <= info.pagadas ? 'paid' : '' }, cells.map(function (c) { return el('td', { className: 'num', text: c }); }));
      }))
    ])])];
  }));
  children.push(buildLoanInfo(L, info, progress, extras));
  if (editingLoanId === L.id || confirmingDeleteLoanId === L.id || loanAbonoForm[L.id] || editingAbonoId && loanAbonos(L).some(function (a) { return a.id === editingAbonoId; })) cxOpen['loan:' + L.id] = true;
  return cx('loan:' + L.id, { className: 'cc-card loan-card' + enterCls(L.id), attrs: { 'data-loan': L.id }, label: L.nombre, head: headKids, body: children });
}

function renderDeudas() {
  var m = currentMonthData();
  document.getElementById('deudasMonthBadge').textContent = m.name;
  renderNewLoanPanel();
  var loans = appState.loans || [];
  var infos = loans.map(loanInfo);
  var totLoans = infos.reduce(function (s, i) { return s + (i.saldo > 0 ? i.saldo : 0); }, 0);
  var sinSaldo = infos.filter(function (i) { return i.saldo == null; }).length;
  var totCuotas = loans.reduce(function (s, L, j) { var i = infos[j], c = loanCuotaActual(L, i).monto; return s + ((i.restantes == null || i.restantes > 0) && c > 0 ? c : 0); }, 0);
  var totCards = appState.cards.reduce(function (s, c) { return s + Number(c.balance || 0); }, 0);
  var tiles = document.getElementById('deudasTiles');
  clearNode(tiles);
  var lbl = 'font-size:0.72rem; font-weight:800; text-transform:uppercase; color:var(--muted); letter-spacing:0.03em;';
  var big = 'font-size:1.3rem; font-weight:800;';
  var sub = 'font-size:0.75rem; color:var(--muted); font-weight:600;';
  function tile(t, v, cls, s, hi) {
    return el('div', { className: 'smart-box' + (hi ? ' highlight' : '') }, [el('span', { style: lbl, text: t }), el('strong', { className: cls + ' num', style: big, text: v }), el('span', { style: sub, text: s })]);
  }
  tiles.appendChild(tile('Deuda total en préstamos', fmt(totLoans), 'vio', loans.length + ' préstamo' + (loans.length === 1 ? '' : 's') + ' · saldo pendiente' + (sinSaldo ? ' (' + sinSaldo + ' sin saldo definido)' : ''), true));
  tiles.appendChild(tile('Cuotas mensuales de préstamos', fmt(totCuotas), '', 'Cuotas vigentes en ' + m.name));
  tiles.appendChild(tile('Deuda en tarjetas', fmt(totCards), 'neg', appState.cards.length + ' tarjetas activas'));

  var grid = document.getElementById('loansGrid');
  clearNode(grid);
  if (!loans.length) grid.appendChild(el('div', { className: 'cal-empty', text: 'No hay préstamos registrados. Usa «+ Nuevo préstamo».' }));
  loans.forEach(function (L) { grid.appendChild(buildLoanCard(L)); });
}

/* ---------- VIEW 5: HISTORIAL ---------- */
var histSearchInput = null;
var restoringFila = null;   /* fila del Historial que se está restaurando (botones deshabilitados) */
function histMonthName(h) {
  var d = h.datos || {};
  var src = d.despues || d.antes || null;
  var mes = src && src.mes ? FinDB.pad2(src.mes) : (/^(Meses|Cortes)$/.test(h.tabla) ? FinDB.pad2((String(h.id).match(/^(\d{4}-\d{1,2}|\d{1,2})/) || [''])[0]) : '');
  if (mes && appState && appState.months[mes]) return appState.months[mes].name;
  return mes ? ('Mes ' + mes) : 'General';
}

function renderHistory() {
  var actions = document.getElementById('histHeaderActions');
  clearNode(actions);
  if (!histSearchInput) {
    histSearchInput = el('input', { type: 'text', placeholder: 'Filtrar por fecha o acción...', style: 'padding:5px 10px; font-size:0.78rem; width:200px;' });
    histSearchInput.addEventListener('input', function () { histSearchQuery = histSearchInput.value; renderHistoryList(); });
  }
  actions.appendChild(histSearchInput);
  renderHistoryList();
}

function renderHistoryList() {
  var list = document.getElementById('historyList');
  clearNode(list);
  var q = histSearchQuery.trim().toLowerCase();
  var rows = changeHistory.filter(function (h) {
    if (!q) return true;
    return (h.fecha + ' ' + h.accion + ' ' + h.tabla + ' ' + h.texto).toLowerCase().indexOf(q) !== -1;
  });
  if (!rows.length) {
    list.appendChild(el('div', { style: 'font-size:0.84rem; color:var(--muted); padding:10px 4px;', text: changeHistory.length ? 'Ningún registro coincide con el filtro.' : 'Sin cambios registrados todavía.' }));
    return;
  }
  rows.forEach(function (h) {
    var isFirst = h === changeHistory[0];
    var right;
    if (isFirst) {
      right = el('span', { className: 'badge-live', text: 'Actual' });
    } else if (h.puedeDeshacer) {
      if (restoringFila === h._fila) {
        right = el('button', { type: 'button', className: 'sm', text: 'Restaurando…', disabled: true });
      } else if (confirmingRestoreId === h._fila) {
        right = el('div', { style: 'display:flex; gap:4px;' }, [
          el('button', { type: 'button', className: 'sm violet-btn', text: 'Confirmar', disabled: restoringFila != null, onclick: function () {
            if (restoringFila != null) return;
            confirmingRestoreId = null;
            restoringFila = h._fila;
            renderHistoryList();
            undoHistEntries([h], 'Punto restaurado: ' + h.texto, function () { restoringFila = null; renderAll(); });
          } }),
          el('button', { type: 'button', className: 'sm', text: '✕', onclick: function () { confirmingRestoreId = null; renderHistoryList(); } })
        ]);
      } else {
        right = el('button', { type: 'button', className: 'sm', text: 'Restaurar punto', disabled: restoringFila != null, onclick: function () { confirmingRestoreId = h._fila; renderHistoryList(); } });
      }
    } else {
      right = null;
    }
    list.appendChild(el('div', { className: 'item-row', style: 'padding:10px 12px; align-items:flex-start;' }, [
      el('div', { style: 'min-width:0; flex:1;' }, [
        el('div', { style: 'font-size:0.78rem; font-weight:700;' }, [
          el('span', { className: 'pri num', text: h.fecha }),
          el('span', { style: 'color:var(--muted); font-weight:600;', text: ' · ' + histMonthName(h) + ' · ' + h.tabla + (h.accion ? ' (' + h.accion + ')' : '') })
        ]),
        el('div', { style: 'font-size:0.83rem; font-weight:600; margin-top:2px; overflow-wrap:anywhere;', text: h.texto })
      ]),
      right
    ]));
  });
}

/* =========================================================
   EVENTS & STARTUP
   ========================================================= */
function bindEvents() {
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (catPicker) { closeCatPicker(); return; }
    if (txSheet) { closeTxSheet(); return; }
    if (dashMenuOpen) { setDashMenu(false); var db0 = document.getElementById('dashMenuBtn'); if (db0) db0.focus(); return; }
    if (dashEdit) { dashEdit = null; renderDashboard(); renderDashEditor(); return; }
    if (cuentaMenuOpen) { cuentaMenuOpen = false; renderAll(); }
  });
  /* doble toque: un segundo clic en un botón de guardar/confirmar en < 0,5 s se ignora */
  /* (por etiqueta del botón: tras un re-render el «Guardar» nuevo es otro nodo, pero el mismo botón para el usuario) */
  var lastGuarded = 0, lastGuardedKey = '';
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button.primary, button.danger, button.emerald-btn, button.violet-btn, button[data-submit]');
    if (!b) return;
    var ctx = b.closest('[data-loan],[data-card],[data-cut],[data-row],[data-cuenta],[data-cat],[data-cx]');
    var now = Date.now(), key = (b.id || '') + '|' + b.textContent.trim() + '|' + (ctx ? ctx.getAttribute('data-loan') || ctx.getAttribute('data-card') || ctx.getAttribute('data-cut') || ctx.getAttribute('data-row') || ctx.getAttribute('data-cuenta') || ctx.getAttribute('data-cat') || ctx.getAttribute('data-cx') : '');
    if (now - lastGuarded < 500 && key === lastGuardedKey) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    lastGuarded = now; lastGuardedKey = key;
  }, true);
  document.addEventListener('click', cxClick);
  document.addEventListener('keydown', cxClick);
  document.addEventListener('click', rowMenuClick);
  document.addEventListener('click', function (e) {
    /* tocar fuera cierra los menús emergentes */
    if (cuentaMenuOpen && !e.target.closest('#cuentaMenu, #cuentaMenuBtn')) { cuentaMenuOpen = false; var cm = document.getElementById('cuentaMenu'); if (cm) cm.hidden = true; var cb = document.getElementById('cuentaMenuBtn'); if (cb) cb.setAttribute('aria-expanded', 'false'); }
    if (dashMenuOpen && !e.target.closest('#dashMenu, #dashMenuBtn')) setDashMenu(false);
  });
  window.addEventListener('hashchange', function () { applyRoute(); });
  document.querySelectorAll('[data-route]').forEach(function (b) {
    b.addEventListener('click', function () { navigate(b.getAttribute('data-route')); });
  });
  document.getElementById('dashMenuBtn').addEventListener('click', function () { setDashMenu(!dashMenuOpen); });
  document.getElementById('dashMenu').addEventListener('click', function (e) { var b = e.target.closest('[data-dash-act]'); if (b) dashMenuAction(b.getAttribute('data-dash-act')); });
  document.getElementById('dashMenu').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var items = Array.prototype.slice.call(this.querySelectorAll('button')), i = items.indexOf(document.activeElement);
    e.preventDefault();
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  });
  document.querySelectorAll('[data-back]').forEach(function (b) { b.addEventListener('click', function () { goBack('inicio'); }); });
  document.getElementById('dockAdd').addEventListener('click', addAction);
  document.getElementById('txSheet').addEventListener('click', function (e) { if (e.target === this) closeTxSheet(); });
  document.getElementById('monthSelect').addEventListener('change', function (e) {
    var v = e.target.value;
    if (!appState) return;
    if (v === '__new' || v === '__all') {
      e.target.value = appState.activeMonth;
      if (v === '__new') { showNewMonthPanel = true; showQuickAddPanel = false; } else { showAllMonthsPanel = true; confirmingDeleteMonthId = null; }
      renderTopPanels();
      scrollToY(0);
      return;
    }
    changeMonth(v);
  });
  document.getElementById('btnQuickAdd').addEventListener('click', function () {
    if (!appState) return;
    showQuickAddPanel = !showQuickAddPanel; showNewMonthPanel = false; renderTopPanels(); scrollToY(0);
  });
  document.getElementById('btnNewMonth').addEventListener('click', function () {
    if (!appState) return;
    showNewMonthPanel = !showNewMonthPanel; showQuickAddPanel = false; renderTopPanels(); scrollToY(0);
  });
  document.getElementById('btnAllMonths').addEventListener('click', function () {
    if (!appState) return;
    showAllMonthsPanel = !showAllMonthsPanel; confirmingDeleteMonthId = null; renderTopPanels(); scrollToY(0);
  });
  document.getElementById('btnExport').addEventListener('click', function () {
    if (hayDatos()) guardarCopia();
  });
  document.getElementById('btnImport').addEventListener('click', function () {
    mostrarRestaurar();
  });
  document.getElementById('btnToggle3D').addEventListener('click', function () {
    dots3DEnabled = !dots3DEnabled;
    this.setAttribute('aria-pressed', dots3DEnabled ? 'true' : 'false');
    var st = document.getElementById('toggle3DState');
    if (st) st.textContent = dots3DEnabled ? 'Activado' : 'Desactivado';
  });
  document.getElementById('btnEditCash').addEventListener('click', function () {
    if (!appState) return;
    editingCash = !editingCash; renderAll();
  });
  document.getElementById('cutSearchInput').addEventListener('input', function (e) {
    cutSearchQuery = e.target.value;
    if (appState) renderCuts(computeAllMonthsCuts()[appState.activeMonth]);
  });
  document.querySelectorAll('#cutFilterPills .filter-pill').forEach(function (p) {
    p.addEventListener('click', function () {
      document.querySelectorAll('#cutFilterPills .filter-pill').forEach(function (x) { x.classList.remove('active'); });
      p.classList.add('active');
      cutStatusFilter = p.getAttribute('data-filter');
      if (appState) renderCuts(computeAllMonthsCuts()[appState.activeMonth]);
    });
  });
  function onEnter(ids, fn) {
    ids.forEach(function (id) { document.getElementById(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') fn(); }); });
  }
  var addFix = function () { addPlanItem('fixedInc', 'newFixIncName', 'newFixIncAmt'); };
  var addVar = function () { addPlanItem('varInc', 'newVarIncName', 'newVarIncAmt'); };
  var addExp = function () { addPlanItem('monthExp', 'newExpName', 'newExpAmt'); };
  var addRec = function () { var sel = document.getElementById('newRecCard'); addRecItem(sel ? sel.value : '', 'newRecName', 'newRecAmt'); };
  document.getElementById('btnAddFixInc').addEventListener('click', addFix);
  document.getElementById('btnAddVarInc').addEventListener('click', addVar);
  document.getElementById('btnAddMonthExp').addEventListener('click', addExp);
  document.getElementById('btnAddRec').addEventListener('click', addRec);
  onEnter(['newFixIncName', 'newFixIncAmt'], addFix);
  onEnter(['newVarIncName', 'newVarIncAmt'], addVar);
  onEnter(['newExpName', 'newExpAmt'], addExp);
  onEnter(['newRecName', 'newRecAmt'], addRec);
  document.getElementById('btnAddLoan').addEventListener('click', function () {
    if (!appState) return;
    showNewLoanPanel = !showNewLoanPanel; renderNewLoanPanel();
  });
  document.getElementById('btnAddNewCard').addEventListener('click', function () {
    if (!appState) return;
    showNewCardPanel = !showNewCardPanel; renderNewCardPanel();
  });
  window.addEventListener('focus', function () {
    if (!fdReady || pendingOps > 0 || Date.now() - lastLoadAt < 15000) return;
    var a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox') return;
    if (txSheet || catPicker) return;   /* con un formulario abierto no se recarga */
    releerDatos({ keepBadge: true });
  });
}

/* Botón ⋯ de arriba: abre la página Más; tocarlo otra vez vuelve a la pantalla anterior */
(function () {
  function px(sel) { var b = sel && document.querySelector(sel); if (b) b.click(); }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest('#dashMenuBtn')) {
      e.preventDefault(); e.stopImmediatePropagation();
      var m = document.getElementById('dashMenu'); if (m) m.hidden = true;
      var mas = document.getElementById('view-mas');
      var cur = document.querySelector('#pages > .page.active');
      if (mas && cur === mas) {
        /* Segundo toque: cerrar Más y volver a la pantalla anterior */
        var prev = window.__masPrev;
        if (prev && prev.page && prev.page !== 'mas') {
          var r = document.querySelector('[data-route="' + prev.page + '"]');
          if (r) { r.click(); }
          else if (prev.el && document.body.contains(prev.el)) {
            mas.classList.remove('active'); prev.el.classList.add('active');
            document.querySelectorAll('#dock .dock-item.active').forEach(function (b) { b.classList.remove('active'); });
          } else { px('#dock-inicio'); }
        } else { px('#dock-inicio'); }
        return;
      }
      window.__masPrev = cur ? {page: cur.getAttribute('data-page'), el: cur} : null;
      px('#dock-mas'); return;
    }
    var it = t.closest('[data-mas-proxy]');
    if (it) { e.preventDefault(); px(it.getAttribute('data-mas-pre')); px(it.getAttribute('data-mas-proxy')); }
  }, true);
})();
