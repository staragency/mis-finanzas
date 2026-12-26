/* FinDB — base de datos local de la app (IndexedDB).
 *
 * Todo se guarda en el propio iPhone y funciona sin internet. Cada cambio y su anotación en Historial van en UNA
 * transacción: o se guardan los dos o ninguno.
 *
 * Almacenes:
 *   filas  [_t, _r] → una fila de una tabla (_t = tabla, _r = número correlativo que también da el orden)
 *   meta   clave → valor (seq, ultima_copia, punto_anterior)
 */
(function (global) {
  'use strict';

  const DB_NAME = 'finanzas', DB_VERSION = 1;
  const FORMATO = 'mis-finanzas-iphone', FORMATO_VERSION = 1;

  /* tipos: s texto · m mes ("01".."12", "2027-01"…) · i entero · n monto · b booleano · d fecha "YYYY-MM-DD" · x número o vacío */
  const TABS = {
    Movimientos: {key: 'movimientos', idPrefix: 'm',
      cols: {id: 's', mes: 'm', corte: 'i', tipo: 's', descripcion: 's', monto: 'n', hecho: 'b', orden: 'n', fecha: 'd'}},
    Cortes: {key: 'cortes', keys: ['mes', 'corte'],
      cols: {mes: 'm', corte: 'i', titulo: 's', saldo_inicial: 'n', encadenado: 'b', inicio_manual: 'x'}},
    Tarjetas: {key: 'tarjetas', idPrefix: 'tc',
      cols: {id: 's', nombre: 's', saldo: 'n', cupo: 'n', uso: 'x', pago_mensual: 'n', pagado_mes: 'b', activa: 'b', grupo_cupo: 's',
        dia_corte: 'i', presupuesto_mensual: 'n'}},
    /* fecha: solo la llevan los consumos puntuales anotados en la app; con ella entran en el ciclo de corte de la tarjeta */
    Consumos: {key: 'consumos', idPrefix: 'c',
      cols: {id: 's', mes: 'm', tarjeta_id: 's', descripcion: 's', monto: 'n', tipo: 's', fecha: 'd'}},
    Plan: {key: 'plan', idPrefix: 'p',
      cols: {id: 's', mes: 'm', grupo: 's', nombre: 's', monto: 'n', hecho: 'b', saldo_ref: 'x'}},
    Meses: {key: 'meses', keys: ['mes'],
      cols: {mes: 'm', nombre: 's', caja_inicial: 'n', caja_actual: 'n', cuadre_a_fecha: 'x', ultimo_cuadre: 's', cuadre_anterior: 's', saldo_mes_anterior: 'n'}},
    Prestamos: {key: 'prestamos', idPrefix: 'pr',
      cols: {id: 's', nombre: 's', entidad: 's', monto: 'n', plazo_meses: 'i', tasa_anual: 'n', fecha_inicio: 'd', cuota_mensual: 'x',
        cuotas_pagadas: 'x', saldo: 'x', notas: 's', corte: 'i'}},
    Abonos: {key: 'abonos', idPrefix: 'ab',
      cols: {id: 's', prestamo_id: 's', fecha: 'd', monto: 'n', notas: 's'}},
    /* Tabla oficial del banco por préstamo (solo se lee; entra al importar una copia). */
    Amortizacion: {key: 'amortizacion', readOnly: true, keys: ['prestamo_id', 'no'],
      cols: {prestamo_id: 's', no: 'i', vencimiento: 'd', capital: 'n', interes: 'n', seguro: 'n', total: 'n'}},
    Cuentas: {key: 'cuentas', idPrefix: 'cta',
      cols: {id: 's', nombre: 's', banco: 's', tipo: 's', saldo_inicial: 'n', activa: 'b', orden: 'n'}},
    Transacciones: {key: 'transacciones', idPrefix: 'tx',
      cols: {id: 's', fecha: 'd', cuenta_id: 's', tipo: 's', descripcion: 's', monto: 'n', cuenta_destino_id: 's', categoria: 's', notas: 's'}},
    Categorias: {key: 'categorias', idPrefix: 'cat',
      cols: {id: 's', nombre: 's', tipo: 's', padre_id: 's', icono: 's', presupuesto: 'x', activa: 'b', orden: 'n'}},
    /* Avisos del banco traídos con la copia inicial (solo lectura). */
    ConsumosBanco: {key: 'consumos_banco', readOnly: true, keys: [],
      cols: {fecha: 's', banco: 's', digitos: 's', lugar: 's', valor: 'n', tipo: 's', ref: 's'}},
    Historial: {key: 'historial', readOnly: true, keys: [],
      cols: {fecha: 's', accion: 's', tabla: 's', id: 's', detalle: 's'}},
    Config: {key: 'config', keys: ['clave'],
      cols: {clave: 's', valor: 's'}}
  };
  const TODAS = Object.keys(TABS);
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const HIST_MAX = 200;   /* filas de Historial que se muestran; en la base se conservan todas */

  const raw = {};         /* tabla → filas en memoria (copia de lo guardado) */
  TODAS.forEach(t => { raw[t] = []; });

  /* ---------- lectura de valores ---------- */
  function parseNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (typeof v === 'boolean' || v == null) return 0;
    let s = String(v).trim();
    if (!s) return 0;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[^\d.,\-]/g, '');
    if (s.startsWith('-')) neg = !neg;
    s = s.replace(/-/g, '');
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > -1 && ld > -1) {
      s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (lc > -1) {
      const p = s.split(',');
      s = p.length > 2 ? p.join('') : p[0] + '.' + p[1];                       /* "1240,5" → 1240.5 */
    } else if (ld > -1) {
      const p = s.split('.');
      if (p.length > 2) s = p.join('');                                         /* "1.240.000" */
      else if (p[1].length === 3 && p[0] !== '' && p[0] !== '0') s = p.join(''); /* "1.240" → 1240 */
    }
    const n = parseFloat(s);
    return isFinite(n) ? (neg ? -n : n) : 0;
  }
  const numLike = v => typeof v === 'number' || /^\s*[-(]?\s*(US)?\$?\s*-?[\d.,]*\d[\d.,]*\s*\)?\s*$/.test(String(v ?? ''));
  const parseBool = v => v === true || /^(true|verdadero|s[ií]|1|x|✓)$/i.test(String(v ?? '').trim());
  const cint = v => typeof v === 'number' ? Math.trunc(v) || 0 : parseInt(String(v ?? '').replace(/\D/g, ''), 10) || 0;
  const round2 = n => Math.round(n * 100) / 100;

  /* Id de mes: 2026 usa "01".."12"; desde 2027 lleva el año, "2027-01"… (un "13" antiguo se lee como "2027-01"). */
  const MES_BASE = 2026;
  const mesSeq = v => {
    const s = String(v ?? '').trim().replace(/^'/, '');
    const ym = s.match(/^(\d{4})-(\d{1,2})$/);
    if (ym) return (+ym[1] - MES_BASE) * 12 + (+ym[2]);
    const n = parseInt(s.replace(/\D/g, ''), 10);
    return isNaN(n) ? 0 : n;
  };
  const seqToMes = n => {
    const y = MES_BASE + Math.floor((n - 1) / 12), mo = ((n - 1) % 12) + 1;
    return y === MES_BASE ? String(mo).padStart(2, '0') : y + '-' + String(mo).padStart(2, '0');
  };
  const pad2 = v => {
    const s = String(v ?? '').trim().replace(/^'/, '');
    if (s === '') return '';
    if (!/^\d{4}-\d{1,2}$/.test(s) && isNaN(parseInt(s.replace(/\D/g, ''), 10))) return s;
    const n = mesSeq(s);
    return n >= 1 ? seqToMes(n) : String(n).padStart(2, '0');
  };
  const mesNombre = m => {
    const n = mesSeq(m);
    if (!(n >= 1)) return String(m ?? '');
    const y = MES_BASE + Math.floor((n - 1) / 12);
    return MESES[(n - 1) % 12] + (y === MES_BASE ? '' : ' ' + y);
  };

  const FMT = new Intl.NumberFormat('es-EC', {style: 'currency', currency: 'USD'});
  const formatMoney = n => FMT.format(round2(Number(n) || 0));
  const p2 = n => String(n).padStart(2, '0');
  function nowStr() {
    const d = new Date();
    return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  }
  /* Fecha → "YYYY-MM-DD". Acepta "YYYY-MM-DD", "DD/MM/YYYY" o el número de serie de una hoja de cálculo. */
  function parseFecha(v) {
    const s = String(v ?? '').trim().replace(/^'/, '');
    if (!s) return '';
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${p2(+m[2])}-${p2(+m[3])}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${p2(+m[2])}-${p2(+m[1])}`;
    if (/^\d{4,6}([.,]\d+)?$/.test(s)) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(parseFloat(s.replace(',', '.'))) * 86400000);
      return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
    }
    return s;
  }

  /* Cualquier valor → el valor tipado que se guarda. */
  function canon(tipo, v) {
    if (v == null) v = '';
    /* «36.5» con un solo punto y sin miles es 36,5 (no 365) */
    if (typeof v === 'string' && (tipo === 'n' || tipo === 'x') && /^-?\d+\.\d+$/.test(v.trim()) && !/^-?\d{1,3}\.\d{3}$/.test(v.trim())) v = Number(v.trim());
    switch (tipo) {
      case 'n': return round2(parseNumber(v));
      case 'i': return cint(v);
      case 'b': return parseBool(v);
      case 'm': return pad2(v);
      case 'd': return parseFecha(v);
      case 'x': return typeof v === 'number' ? v : typeof v === 'boolean' ? v : (v.trim() !== '' && numLike(v) ? parseNumber(v) : v);
      default: return String(v);
    }
  }
  const typeOf = (tab, col) => TABS[tab].cols[col] || 's';
  function canonFila(tab, obj, completa) {
    const o = {};
    for (const k of Object.keys(TABS[tab].cols)) {
      if (!completa && !(k in obj)) continue;
      o[k] = canon(typeOf(tab, k), obj[k]);
      if (tab === 'Tarjetas' && k === 'activa' && String(obj[k] ?? '').trim() === '') o[k] = true;   /* vacío = activa */
    }
    return o;
  }

  /* ---------- errores ---------- */
  function fail(code, message) { const e = new Error(message); e.code = code; return e; }
  function errorMessage(e) {
    const n = e && e.name;
    if (n === 'QuotaExceededError') return 'El iPhone no tiene espacio para guardar. Libera espacio y vuelve a intentarlo.';
    if (e && e.code === 'no_db') return e.message;
    if (n === 'InvalidStateError' || n === 'UnknownError' || n === 'AbortError') return 'El iPhone cerró la base de datos. Cierra la app y vuelve a abrirla.';
    return (e && e.message) || String(e);
  }

  /* ---------- IndexedDB ---------- */
  let conexion = null;
  function abrir() {
    if (conexion) return conexion;
    conexion = new Promise((ok, mal) => {
      if (!global.indexedDB) { mal(fail('no_db', 'Este navegador no permite guardar datos. Abre la app desde Safari, fuera de la navegación privada.')); return; }
      const rq = global.indexedDB.open(DB_NAME, DB_VERSION);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('filas')) db.createObjectStore('filas', {keyPath: ['_t', '_r']});
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      rq.onsuccess = () => {
        const db = rq.result;
        db.onclose = () => { conexion = null; };
        db.onversionchange = () => { db.close(); conexion = null; };
        ok(db);
      };
      rq.onerror = () => mal(rq.error);
      rq.onblocked = () => mal(fail('no_db', 'La app está abierta en otra ventana. Ciérrala y vuelve a intentarlo.'));
    });
    conexion.catch(() => { conexion = null; });
    return conexion;
  }
  /* iOS puede cortar la conexión mientras la app está en segundo plano: si no se logra ABRIR la transacción, se reconecta una vez.
   * Nunca se repite una transacción ya iniciada (podría duplicar un registro). */
  async function transaccion(modo) {
    let db = await abrir();
    const opciones = modo === 'readwrite' ? {durability: 'strict'} : undefined;
    try { return db.transaction(['filas', 'meta'], modo, opciones); } catch (e) {
      conexion = null;
      db = await abrir();
      return db.transaction(['filas', 'meta'], modo, opciones);
    }
  }
  const pedir = rq => new Promise((ok, mal) => { rq.onsuccess = () => ok(rq.result); rq.onerror = () => mal(rq.error); });
  const terminar = tx => new Promise((ok, mal) => {
    tx.oncomplete = () => ok();
    tx.onabort = () => mal(tx.error || fail('no_db', 'No se pudo guardar el cambio.'));
    tx.onerror = () => { /* le sigue onabort */ };
  });
  const rango = tab => global.IDBKeyRange.bound([tab, 0], [tab, Number.MAX_SAFE_INTEGER]);

  async function leer(tabs) {
    const tx = await transaccion('readonly'), st = tx.objectStore('filas');
    const res = await Promise.all(tabs.map(t => pedir(st.getAll(rango(t)))));
    tabs.forEach((t, i) => { raw[t] = res[i]; });
  }
  async function leerMeta(clave) { const tx = await transaccion('readonly'); return pedir(tx.objectStore('meta').get(clave)); }
  async function ponerMeta(clave, valor) {
    const tx = await transaccion('readwrite'), fin = terminar(tx);
    if (valor === undefined) tx.objectStore('meta').delete(clave); else tx.objectStore('meta').put(valor, clave);
    return fin;
  }
  /* ops: [{t, fila}] pone (sin _r = fila nueva) · [{t, borrar: _r}] borra · [{vaciar: true}] borra todas las filas. Todo o nada. */
  async function aplicar(ops, meta) {
    const tx = await transaccion('readwrite'), fin = terminar(tx);
    const filas = tx.objectStore('filas'), m = tx.objectStore('meta');
    const rq = m.get('seq');
    rq.onsuccess = () => {
      try {
        let seq = rq.result || 0;
        for (const op of ops) {
          if (op.vaciar) filas.clear();
          else if ('borrar' in op) filas.delete([op.t, op.borrar]);
          else filas.put(Object.assign({}, op.fila, {_t: op.t, _r: op.fila._r || ++seq}));
        }
        m.put(seq, 'seq');
        for (const k of Object.keys(meta || {})) m.put(meta[k], k);
      } catch (e) { tx.abort(); }
    };
    await fin;
    const tocadas = ops.some(o => o.vaciar) ? TODAS : [...new Set(ops.map(o => o.t))];
    if (tocadas.length) await leer(tocadas);
  }

  /* ---------- claves ---------- */
  const keyCols = tab => TABS[tab].keys || ['id'];
  function normKey(tab, k, v) {
    const t = typeOf(tab, k);
    return t === 'm' ? pad2(v) : t === 'i' ? String(cint(v)) : String(v ?? '').trim();
  }
  const sameKeys = (tab, o, keys) => Object.keys(keys).every(k => normKey(tab, k, o[k]) === normKey(tab, k, keys[k]));
  /* id → claves. Cortes acepta {mes, corte} o "12-1" / "2027-01-1"; Meses "12"; Config "mes_activo". */
  function keysFrom(tab, id) {
    const kc = keyCols(tab);
    if (id && typeof id === 'object') return Object.fromEntries(kc.map(k => [k, id[k]]));
    if (kc.length === 2) {
      const ym = String(id).match(/^(\d{4}-\d{1,2})[-/|](\d+)$/);
      const [a, b] = ym ? [ym[1], ym[2]] : String(id).split(/[-/|]/);
      return {[kc[0]]: a, [kc[1]]: b};
    }
    return {[kc[0]]: id};
  }
  const idLabel = keys => Object.values(keys).map(String).join('-');
  const buscar = (tab, keys) => raw[tab].find(o => sameKeys(tab, o, keys)) || null;
  function exigir(tab, keys) {
    const o = buscar(tab, keys);
    if (!o) throw fail('not_found', 'Ese registro ya no existe (quizá se borró).');
    return o;
  }
  const plain = o => { const r = {}; for (const k of Object.keys(o)) if (k !== '_r' && k !== '_t') r[k] = o[k]; return r; };
  function typed(o) {
    if (!o) return null;
    const t = plain(o);
    Object.defineProperty(t, '_fila', {value: o._r, enumerable: false});
    return t;
  }
  const label = o => [o.descripcion || o.nombre || o.titulo || o.clave || '', o.monto != null && o.monto !== '' ? formatMoney(parseNumber(o.monto)) : ''].filter(Boolean).join(' ');

  /* ---------- historial ---------- */
  function filaHist(accion, tabla, id, texto, antes, despues, campos) {
    const d = {antes: antes || null, despues: despues || null, texto: String(texto || '')};
    if (campos) d.campos = campos;
    return {t: 'Historial', fila: {fecha: nowStr(), accion, tabla, id: String(id), detalle: JSON.stringify(d)}};
  }
  function parseDetalle(s) {
    const x = String(s ?? '').trim();
    if (!x.startsWith('{')) return null;
    try { const o = JSON.parse(x); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (e) { return null; }
  }
  function canUndo(h) {
    if (!h) return false;
    const d = parseDetalle(h.detalle), tab = String(h.tabla ?? '').trim();
    if (!d || String(h.accion ?? '').trim().toLowerCase() === 'migracion') return false;
    if (!('antes' in d) || !('despues' in d) || (!d.antes && !d.despues)) return false;
    const okObj = o => o == null || (typeof o === 'object' && !Array.isArray(o));
    return okObj(d.antes) && okObj(d.despues) && !!TABS[tab] && !TABS[tab].readOnly;
  }
  function typedHist(o) {
    const d = parseDetalle(o.detalle), h = typed(o);
    h.texto = d && d.texto != null ? String(d.texto) : h.detalle;
    h.datos = d;                       /* {antes, despues, texto, campos} o null si es texto plano */
    h.puedeDeshacer = canUndo(h);
    return h;
  }

  function getState() {
    const st = {};
    for (const tab of TODAS) if (tab !== 'Config' && tab !== 'Historial') st[TABS[tab].key] = raw[tab].map(typed);
    const cfg = {};
    for (const o of raw.Config) { const k = String(o.clave ?? '').trim(); if (k) cfg[k] = String(o.valor ?? '').trim(); }
    if (cfg.mes_activo) cfg.mes_activo = pad2(cfg.mes_activo);
    st.config = cfg;
    st.historial = raw.Historial.slice(-HIST_MAX).reverse().map(typedHist);   /* más reciente primero */
    return st;
  }

  /* ---------- escrituras (en serie) ---------- */
  let cola = Promise.resolve();
  function write(tabs, fn) {
    const run = async () => {
      try { await leer(tabs); return await fn(); } catch (e) { if (e) { try { e.mensaje = errorMessage(e); } catch (x) { /* DOMException congelada */ } } throw e; }
    };
    const p = cola.then(run, run);
    cola = p.catch(() => {});
    return p;
  }
  function writable(tab) {
    if (!TABS[tab]) throw fail('bad_tab', 'Tabla desconocida: ' + tab);
    if (TABS[tab].readOnly) throw fail('bad_tab', `La tabla ${tab} no se edita desde la app.`);
  }
  function completas(tab, keys) {
    if (Object.values(keys).some(v => v == null || String(v).trim() === '')) throw fail('bad_request', 'Faltan los datos clave: ' + keyCols(tab).join(', '));
  }
  const sinId = (tab, i) => TABS[tab].idPrefix + Date.now() + (i == null ? '' : '_' + i);

  /* localizar → calcular sobre el valor guardado → escribir la fila y su anotación juntas */
  async function updRec(tab, keys, parche, accion, texto) {
    const antes = exigir(tab, keys);
    const cambios = canonFila(tab, (typeof parche === 'function' ? parche(antes) : parche) || {});
    const campos = Object.keys(cambios);
    if (!campos.length) return antes;                                   /* nada que cambiar: no se escribe ni se anota */
    const despues = Object.assign({}, antes, cambios);
    const nk = keysFrom(tab, despues), otra = buscar(tab, nk);
    if (otra && otra._r !== antes._r) throw fail('duplicate', `Ya existe un registro con ${idLabel(nk)}.`);
    await aplicar([{t: tab, fila: despues}, filaHist(accion, tab, idLabel(keys), typeof texto === 'function' ? texto(antes, cambios) : texto, plain(antes), plain(despues), campos)]);
    return raw[tab].find(o => o._r === antes._r);
  }
  async function addRecs(tab, objs, accion, texto) {
    const vistos = new Set(), ops = [], claves = [];
    objs.forEach((obj, i) => {
      const o = Object.assign({}, obj);
      if (TABS[tab].idPrefix && !o.id) o.id = sinId(tab, objs.length > 1 ? i : null);
      const keys = keysFrom(tab, o), id = idLabel(keys);
      completas(tab, keys);
      if (vistos.has(id) || buscar(tab, keys)) throw fail('duplicate', `Ya existe un registro con ${id}.`);
      vistos.add(id); claves.push(keys);
      const fila = canonFila(tab, o, true);
      ops.push({t: tab, fila}, filaHist(accion, tab, id, typeof texto === 'function' ? texto(o) : texto || `Agregar ${tab}: ${label(o)}`, null, fila));
    });
    if (ops.length) await aplicar(ops);
    return claves.map(k => buscar(tab, k));
  }

  /* ---------- copias ---------- */
  async function exportar() {
    await cola;
    await leer(TODAS);
    const tablas = {};
    for (const t of TODAS) tablas[t] = raw[t].map(plain);
    return {formato: FORMATO, version: FORMATO_VERSION, creado: new Date().toISOString(), tablas};
  }
  /* Comprueba una copia y la deja lista para guardar → {ops, resumen}. No escribe nada. */
  function revisarCopia(copia) {
    if (!copia || typeof copia !== 'object' || copia.formato !== FORMATO || !copia.tablas || typeof copia.tablas !== 'object') {
      throw fail('bad_file', 'Este archivo no es una copia de Mis Finanzas.');
    }
    if (Number(copia.version) > FORMATO_VERSION) throw fail('bad_file', 'La copia es de una versión más nueva de la app. Actualiza la app y vuelve a intentarlo.');
    const ops = [], resumen = {}, omitidas = [];
    for (const tab of TODAS) {
      const filas = copia.tablas[tab];
      if (filas == null) { resumen[tab] = 0; continue; }
      if (!Array.isArray(filas)) throw fail('bad_file', `La copia está dañada (tabla ${tab}).`);
      const vistos = new Set(); let n = 0;
      for (const f of filas) {
        if (!f || typeof f !== 'object') { omitidas.push(tab); continue; }
        const fila = canonFila(tab, f, true), kc = keyCols(tab);
        if (kc.length) {
          const k = kc.map(c => normKey(tab, c, fila[c]));
          if (k.some(x => x === '') || vistos.has(k.join('|'))) { omitidas.push(tab); continue; }   /* sin clave o repetida */
          vistos.add(k.join('|'));
        }
        ops.push({t: tab, fila}); n++;
      }
      resumen[tab] = n;
    }
    if (!resumen.Meses) throw fail('bad_file', 'La copia no tiene ningún mes.');
    if (!ops.some(o => o.t === 'Config' && o.fila.clave === 'mes_activo')) {
      const ultimo = ops.filter(o => o.t === 'Meses').map(o => o.fila.mes).sort((x, y) => mesSeq(y) - mesSeq(x))[0];
      ops.push({t: 'Config', fila: {clave: 'mes_activo', valor: ultimo}});
    }
    return {ops, resumen, omitidas: omitidas.length};
  }

  const FinDB = {
    MESES, FORMATO, TABS: TODAS,

    /* Abre la base y pide a iOS que no borre los datos para liberar espacio. → {ok, vacia, error} */
    async init() {
      try {
        await leer(['Meses']);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        return {ok: true, vacia: !raw.Meses.length, error: null};
      } catch (e) { return {ok: false, vacia: false, error: {code: e.code || e.name, message: errorMessage(e)}}; }
    },
    async loadAll() { await cola; await leer(TODAS); return getState(); },
    getState,

    /* addRow(tabla, obj, {texto, accion}) → fila. Genera el id si falta. */
    addRow(tab, obj, opts) {
      opts = opts || {};
      return write([tab], async () => { writable(tab); return typed((await addRecs(tab, [obj], opts.accion || 'agregar', opts.texto))[0]); });
    },
    /* Varias filas en una sola operación (importar): una anotación por fila, para poder deshacer cada una. */
    addRows(tab, objs, opts) {
      opts = opts || {};
      return write([tab], async () => { writable(tab); return (await addRecs(tab, objs || [], opts.accion || 'agregar', opts.texto)).map(typed); });
    },
    /* updateRow(tabla, id, parche, {texto, accion}) → fila. parche: objeto o función (fila guardada) → objeto (null = no escribir). */
    updateRow(tab, id, patch, opts) {
      return write([tab], async () => {
        writable(tab);
        const t = opts && opts.texto;
        const row = await updRec(tab, keysFrom(tab, id), b => typeof patch === 'function' ? patch(typed(b)) : patch, (opts && opts.accion) || 'editar',
          (b, c) => typeof t === 'function' ? t(typed(b), c) : t || `Editar ${tab}: ${label(b)} → ${Object.entries(c).map(([k, v]) => k + ' ' + v).join(', ')}`);
        return typed(row);
      });
    },
    deleteRow(tab, id, opts) {
      return write([tab], async () => {
        writable(tab);
        const keys = keysFrom(tab, id), b = exigir(tab, keys), t = opts && opts.texto;
        await aplicar([{t: tab, borrar: b._r}, filaHist('eliminar', tab, idLabel(keys), typeof t === 'function' ? t(typed(b)) : t || `Borrar ${tab}: ${label(b)}`, plain(b), null)]);
        return true;
      });
    },
    /* Fija hecho / pagado_mes al valor deseado. Si ya lo tenía no escribe y la fila vuelve con _sinCambio = true.
     * opts.fechaSiVacia: al marcar como hecho una fila sin fecha, también la llena. */
    setHecho(tab, id, valor, opts) {
      return write([tab], async () => {
        writable(tab);
        const campo = tab === 'Tarjetas' ? 'pagado_mes' : 'hecho';
        if (!(campo in TABS[tab].cols)) throw fail('bad_request', `${tab} no se puede tachar.`);
        const v = !!valor, fechaSi = opts && opts.fechaSiVacia ? parseFecha(opts.fechaSiVacia) : '';
        let cambio = false;
        const row = await updRec(tab, keysFrom(tab, id), b => {
          const c = {};
          if (b[campo] !== v) { c[campo] = v; cambio = true; }
          if (fechaSi && v && 'fecha' in TABS[tab].cols && !b.fecha) c.fecha = fechaSi;
          return c;
        }, 'tachar', b => `${label(b)}: ${v ? 'hecho' : 'pendiente'}`);
        const out = typed(row);
        Object.defineProperty(out, '_sinCambio', {value: !cambio, enumerable: false});
        return out;
      });
    },
    /* caja_actual ← monto, cuadre_anterior ← ultimo_cuadre, ultimo_cuadre ← ahora */
    registrarCuadre(mes, cajaActual) {
      return write(['Meses'], async () => {
        mes = pad2(mes);
        const caja = round2(parseNumber(cajaActual));
        return typed(await updRec('Meses', {mes}, b => ({caja_actual: caja, cuadre_anterior: b.ultimo_cuadre, ultimo_cuadre: nowStr()}), 'cuadre',
          b => `Cuadre ${b.nombre || mesNombre(mes)}: caja ${formatMoney(b.caja_actual)} → ${formatMoney(caja)}`));
      });
    },

    /* Crea un mes completo en una sola transacción. filas = {Meses:[…], Cortes:[…], Movimientos:[…], Plan:[…], Consumos:[…]} */
    crearMes(id, filas, texto) {
      return write(['Meses', 'Cortes', 'Movimientos', 'Plan', 'Consumos', 'Config'], async () => {
        id = pad2(id);
        if (buscar('Meses', {mes: id})) throw fail('duplicate', 'Ese mes ya existe.');
        const ops = [];
        for (const tab of ['Meses', 'Cortes', 'Movimientos', 'Plan', 'Consumos']) {
          /* restos sueltos de un mes sin fila en Meses: se quitan para no duplicar */
          raw[tab].filter(o => pad2(o.mes) === id).forEach(o => ops.push({t: tab, borrar: o._r}));
          (filas[tab] || []).forEach(f => ops.push({t: tab, fila: canonFila(tab, Object.assign({}, f, {mes: id}), true)}));
        }
        ops.push(mesActivoOp(id), filaHist('nuevo_mes', 'Meses', id, texto));
        await aplicar(ops);
      });
    },
    /* Borra un mes con todo lo suyo. Antes guarda un punto de restauración completo. */
    async borrarMes(id, nuevoActivo, texto) {
      const punto = await exportar();
      return write(['Meses', 'Cortes', 'Movimientos', 'Plan', 'Consumos', 'Config'], async () => {
        id = pad2(id);
        const ops = [];
        for (const tab of ['Meses', 'Cortes', 'Movimientos', 'Plan', 'Consumos']) raw[tab].filter(o => pad2(o.mes) === id).forEach(o => ops.push({t: tab, borrar: o._r}));
        if (nuevoActivo) ops.push(mesActivoOp(nuevoActivo));
        ops.push(filaHist('eliminar_mes', 'Meses', id, texto));
        await aplicar(ops, {punto_anterior: {motivo: texto, fecha: nowStr(), copia: punto}});
      });
    },

    /* Deshace un cambio del Historial: repone solo las columnas que tocó, borra lo que creó o vuelve a crear lo que borró. */
    undo(h) {
      const tab = String((h && h.tabla) ?? '').trim();
      if (!canUndo(h)) return Promise.reject(fail('bad_request', 'Este cambio no se puede deshacer.'));
      return write([tab], async () => {
        const d = parseDetalle(h.detalle), texto = 'Deshacer: ' + String(d.texto || h.accion || 'cambio');
        const {antes, despues} = d;
        if (antes && despues) {
          const keys = keysFrom(tab, despues), cur = exigir(tab, keys);
          const tocadas = Array.isArray(d.campos) ? d.campos.map(String) : Object.keys(antes).filter(k => String(antes[k] ?? '') !== String(despues[k] ?? ''));
          const c = {};
          for (const k of tocadas) if (k in TABS[tab].cols && k in antes) { const v = canon(typeOf(tab, k), antes[k]); if (v !== cur[k]) c[k] = v; }
          if (!Object.keys(c).length) throw fail('nothing', 'El registro ya tiene los valores anteriores; no hay nada que deshacer.');
          await updRec(tab, keys, c, 'deshacer', texto);
        } else if (despues) {
          const keys = keysFrom(tab, despues), cur = exigir(tab, keys);
          await aplicar([{t: tab, borrar: cur._r}, filaHist('deshacer', tab, idLabel(keys), texto, plain(cur), null)]);
        } else {
          const keys = keysFrom(tab, antes);
          if (buscar(tab, keys)) throw fail('duplicate', 'Ese registro ya existe; no se vuelve a crear.');
          const fila = canonFila(tab, antes, true);
          await aplicar([{t: tab, fila}, filaHist('deshacer', tab, idLabel(keys), texto, null, fila)]);
        }
        return true;
      });
    },

    /* ---------- copias de seguridad ---------- */
    exportar,
    revisarCopia: copia => { const r = revisarCopia(copia); return {resumen: r.resumen, omitidas: r.omitidas}; },
    /* Reemplaza TODO por la copia, en una transacción. Lo que había queda como punto de restauración. */
    async importar(copia, motivo) {
      const r = revisarCopia(copia);
      const habia = await exportar();
      const meta = {ultima_copia: Date.parse(copia.creado) || Date.now()};      /* ese archivo ya es una copia de lo que queda guardado */
      if (habia.tablas.Meses.length) meta.punto_anterior = {motivo: motivo || 'Copia importada', fecha: nowStr(), copia: habia};
      await write([], () => aplicar([{vaciar: true}].concat(r.ops), meta));
      return {resumen: r.resumen, omitidas: r.omitidas};
    },
    /* Empieza de cero con el mes en curso. */
    async empezar(filas) {
      await write(TODAS, async () => {
        if (raw.Meses.length) throw fail('duplicate', 'La app ya tiene datos.');
        const ops = [];
        for (const tab of Object.keys(filas)) filas[tab].forEach(f => ops.push({t: tab, fila: canonFila(tab, f, true)}));
        await aplicar(ops);
      });
    },
    puntoAnterior: () => leerMeta('punto_anterior'),
    ultimaCopia: () => leerMeta('ultima_copia'),
    marcarCopia: () => ponerMeta('ultima_copia', Date.now()),

    canUndo, errorMessage,
    parseNumber, parseBool, parseFecha, pad2, mesSeq, seqToMes, mesNombre, formatMoney, nowStr
  };
  function mesActivoOp(id) {
    const c = buscar('Config', {clave: 'mes_activo'});
    return {t: 'Config', fila: Object.assign({clave: 'mes_activo'}, c || {}, {valor: id})};
  }

  global.FinDB = Object.freeze(FinDB);
})(typeof window !== 'undefined' ? window : globalThis);
