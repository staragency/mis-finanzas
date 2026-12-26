/* Bienvenida, instalación en el iPhone y copias de seguridad. Usa el(), ico(), showToast() y releerDatos() de app.js. */

var DIAS_AVISO_COPIA = 14;
var AVISO_LUEGO_KEY = 'mf_aviso_copia_luego';   /* fecha (ms) hasta la que no se vuelve a recordar la copia */
var ultimaCopiaMs = null;

function esIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1); }
function instalada() { return navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }

/* ---------- pantalla completa (bienvenida / restaurar) ---------- */
function abrirCapa(titulo, hijos) {
  var c = document.getElementById('capa');
  clearNode(c);
  c.setAttribute('aria-label', titulo);
  c.appendChild(el('div', { className: 'capa-in' }, hijos));
  c.hidden = false;
  c.scrollTop = 0;
}
function cerrarCapa() { var c = document.getElementById('capa'); c.hidden = true; clearNode(c); }
function boton(texto, clase, fn) { return el('button', { type: 'button', className: 'btn-block ' + (clase || ''), text: texto, onclick: fn }); }

function mostrarInstalar() {
  function paso(icono, texto) { return el('li', null, [ico(icono), el('span', { text: texto })]); }
  abrirCapa('Instalar la app', [
    el('img', { src: 'icons/icon-192.png', alt: '' }),
    el('h2', { text: 'Instala Mis Finanzas en tu iPhone' }),
    el('p', { text: 'Hazlo antes de cargar tus datos: la app instalada guarda su propia información, aparte de Safari.' }),
    el('ol', null, [
      paso('share', 'En Safari, toca Compartir (si no lo ves, está dentro de ⋯)'),
      paso('plus', 'Elige «Agregar a inicio» y toca Agregar'),
      paso('home', 'Abre Mis Finanzas desde el ícono nuevo')
    ]),
    boton('Usarla en Safari sin instalar', 'btn-text', mostrarBienvenida)
  ]);
}

function mostrarBienvenida() {
  abrirCapa('Bienvenida', [
    el('img', { src: 'icons/icon-192.png', alt: '' }),
    el('h2', { text: 'Tus finanzas, guardadas en este iPhone' }),
    el('p', { text: 'Funciona sin internet y nada sale del teléfono. Si ya tienes tu archivo de datos, ábrelo ahora.' }),
    el('div', { className: 'copia-btns' }, [
      boton('Abrir mi archivo de datos', 'primary', elegirArchivo),
      boton('Empezar de cero', '', function () { empezarDeCero(this); })
    ])
  ]);
}

/* ---------- empezar de cero ---------- */
function datosIniciales() {
  var d = new Date(), mes = ymToMes(d.getFullYear(), d.getMonth() + 1), n = 0;
  var cats = [];
  function cat(tipo, icono, nombre, subs) {
    var id = 'cat-' + (++n);
    cats.push({ id: id, nombre: nombre, tipo: tipo, padre_id: '', icono: icono, presupuesto: '', activa: true, orden: n });
    (subs || []).forEach(function (s) { cats.push({ id: 'cat-' + (++n), nombre: s, tipo: tipo, padre_id: id, icono: '', presupuesto: '', activa: true, orden: n }); });
  }
  cat('Ingreso', '💼', 'Sueldo'); cat('Ingreso', '🧾', 'Clientes'); cat('Ingreso', '➕', 'Otros ingresos');
  cat('Gasto', '🏠', 'Casa', ['Arriendo', 'Servicios básicos', 'Internet y teléfono']);
  cat('Gasto', '🛒', 'Alimentación', ['Supermercado', 'Restaurantes']);
  cat('Gasto', '🚗', 'Transporte', ['Gasolina', 'Taxi y apps']);
  cat('Gasto', '💊', 'Salud'); cat('Gasto', '🎬', 'Ocio'); cat('Gasto', '👕', 'Compras');
  cat('Gasto', '💳', 'Tarjetas de crédito'); cat('Gasto', '🏦', 'Préstamos'); cat('Gasto', '📦', 'Otros gastos');
  return {
    Meses: [{ mes: mes, nombre: monthLabel(mes), caja_inicial: 0, caja_actual: 0, ultimo_cuadre: FinDB.nowStr(), cuadre_anterior: FinDB.nowStr() }],
    Cortes: [0, 1].map(function (i) { return { mes: mes, corte: i + 1, titulo: DEFAULT_CUT_TITLES[i], saldo_inicial: 0, encadenado: i === 1, inicio_manual: false }; }),
    Cuentas: [{ id: 'cta-efectivo', nombre: 'Efectivo', banco: '', tipo: 'Efectivo', saldo_inicial: 0, activa: true, orden: 1 }],
    Categorias: cats,
    Config: [{ clave: 'mes_activo', valor: mes }, { clave: 'anio', valor: String(d.getFullYear()) }]
  };
}
function empezarDeCero(btn) {
  btn.disabled = true;
  FinDB.empezar(datosIniciales()).then(entrar, function (e) { btn.disabled = false; showToast('No se pudo empezar: ' + errText(e), false, { sticky: true }); });
}
/* Muestra la app con los datos recién guardados. */
function entrar() {
  fdReady = true;
  simExcludedIds = {};
  appState = null;
  return releerDatos({ text: 'Abriendo...' }).then(function () { cerrarCapa(); navigate('inicio'); revisarAvisoCopia(); });
}

/* ---------- guardar copia ---------- */
function guardarCopia() {
  return FinDB.exportar().then(function (copia) {
    var nombre = 'mis-finanzas-' + todayISO() + '.json';
    var archivo = new File([JSON.stringify(copia)], nombre, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
      return navigator.share({ files: [archivo] }).then(function () { return true; }, function (e) {
        if (e && e.name === 'AbortError') return false;   /* cerró el menú de compartir */
        throw e;
      });
    }
    var url = URL.createObjectURL(archivo), a = el('a', { href: url, download: nombre });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    return true;
  }).then(function (hecha) {
    if (!hecha) return;
    return FinDB.marcarCopia().then(function () { showToast('Copia guardada', false); return revisarAvisoCopia(); });
  }).catch(function (e) { showToast('No se pudo guardar la copia: ' + errText(e), false, { sticky: true }); });
}

/* ---------- restaurar ---------- */
function elegirArchivo() { var i = document.getElementById('archivoCopia'); i.value = ''; i.click(); }
function hayDatos() { return !!(appState && appState.monthOrder.length); }

document.getElementById('archivoCopia').addEventListener('change', function () {
  var f = this.files && this.files[0];
  if (!f) return;
  f.text().then(function (t) {
    var copia;
    try { copia = JSON.parse(t); } catch (e) { throw new Error('El archivo no se puede leer. Elige el .json que guardaste desde la app.'); }
    confirmarCopia(copia, f.name, FinDB.revisarCopia(copia));
  }).catch(function (e) { showToast(errText(e), false, { sticky: true }); });
});

function numerosCopia(r) {
  function n(tab, uno, varios) { var c = r[tab] || 0; return c ? c + ' ' + (c === 1 ? uno : varios) : ''; }
  return [n('Meses', 'mes', 'meses'), n('Cuentas', 'cuenta', 'cuentas'), n('Transacciones', 'transacción', 'transacciones'), n('Movimientos', 'movimiento de cortes', 'movimientos de cortes'),
    n('Tarjetas', 'tarjeta', 'tarjetas'), n('Prestamos', 'préstamo', 'préstamos'), n('Categorias', 'categoría', 'categorías')].filter(Boolean).join(' · ');
}
function confirmarCopia(copia, nombre, rev) {
  var con = hayDatos();
  abrirCapa('Abrir copia', [
    el('h2', { text: con ? '¿Reemplazar todo por esta copia?' : 'Abrir tus datos' }),
    el('p', { text: nombre + (copia.creado ? ' · creada el ' + fmtDate(String(copia.creado).slice(0, 10)) : '') }),
    el('p', { className: 'copia-nums', text: numerosCopia(rev.resumen) + (rev.omitidas ? ' · se omiten ' + rev.omitidas + ' filas vacías o repetidas' : '') }),
    con ? el('p', { text: 'Lo que tienes ahora queda guardado como punto anterior, por si necesitas volver.' }) : null,
    el('div', { className: 'copia-btns' }, [
      boton(con ? 'Reemplazar mis datos' : 'Cargar estos datos', 'primary', function () {
        this.disabled = true;
        ponerCopia(copia, 'Antes de abrir ' + nombre, 'Datos cargados');
      }),
      boton('Cancelar', 'btn-text', function () { if (con) cerrarCapa(); else mostrarBienvenida(); })
    ])
  ]);
}
function ponerCopia(copia, motivo, aviso) {
  return opChain.then(function () { return FinDB.importar(copia, motivo); }).then(entrar).then(function () { showToast(aviso, false); }, function (e) {
    showToast('No se cargó la copia: ' + errText(e) + ' Tus datos no cambiaron.', false, { sticky: true });
    if (hayDatos()) cerrarCapa(); else mostrarBienvenida();
  });
}
function mostrarRestaurar() {
  FinDB.puntoAnterior().then(function (p) {
    abrirCapa('Restaurar copia', [
      el('h2', { text: 'Restaurar una copia' }),
      el('p', { text: 'Elige un archivo que hayas guardado con «Guardar copia». Verás qué contiene antes de reemplazar nada.' }),
      el('div', { className: 'copia-btns' }, [
        boton('Elegir archivo', 'primary', elegirArchivo),
        p ? boton('Volver al punto anterior (' + p.fecha + ')', '', function () {
          this.disabled = true;
          ponerCopia(p.copia, 'Antes de volver al punto anterior', 'Volviste al punto anterior');
        }) : null,
        p ? el('p', { className: 'copia-nums', text: 'Punto anterior: ' + p.motivo }) : null,
        boton('Cancelar', 'btn-text', cerrarCapa)
      ])
    ]);
  }).catch(function (e) { showToast(errText(e), false, { sticky: true }); });
}

/* ---------- recordatorio ---------- */
function textoCopia() {
  if (!ultimaCopiaMs) return 'Aún no has guardado ninguna';
  var d = Math.floor((Date.now() - ultimaCopiaMs) / 86400000);
  return 'Última: ' + (d <= 0 ? 'hoy' : d === 1 ? 'ayer' : 'hace ' + d + ' días');
}
function pintarEstadoCopia() { var n = document.getElementById('estadoCopia'); if (n) n.textContent = textoCopia(); }
function revisarAvisoCopia() {
  return FinDB.ultimaCopia().then(function (ms) {
    ultimaCopiaMs = ms || null;
    pintarEstadoCopia();
    var box = document.getElementById('avisoCopia'), luego = 0;
    try { luego = Number(localStorage.getItem(AVISO_LUEGO_KEY)) || 0; } catch (e) { /* sin almacenamiento */ }
    clearNode(box);
    var toca = hayDatos() && Date.now() > luego && (!ms || Date.now() - ms > DIAS_AVISO_COPIA * 86400000);
    box.style.display = toca ? 'block' : 'none';
    if (!toca) return;
    box.appendChild(el('div', { className: 'inline-banner aviso-copia' }, [
      el('span', { text: (ms ? 'Tu última copia fue hace ' + Math.floor((Date.now() - ms) / 86400000) + ' días.' : 'Tus datos solo están en este iPhone.') + ' Guarda una copia en Archivos o iCloud por si lo pierdes o borras la app.' }),
      el('button', { type: 'button', className: 'sm primary', text: 'Guardar copia', onclick: guardarCopia }),
      el('button', { type: 'button', className: 'sm', text: 'Luego', onclick: function () {
        try { localStorage.setItem(AVISO_LUEGO_KEY, String(Date.now() + 3 * 86400000)); } catch (e) { /* sin almacenamiento */ }
        box.style.display = 'none';
      } })
    ]));
  }).catch(function () { /* el recordatorio nunca bloquea la app */ });
}
