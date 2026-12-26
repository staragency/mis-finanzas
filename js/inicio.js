/* Arranque: abre la base, muestra la app (o la bienvenida si está vacía) y registra el modo sin conexión. */

function ocultarCarga() {
  var n = document.getElementById('bootLoader');
  if (!n || n.classList.contains('done')) return;
  n.classList.add('done');
  setTimeout(function () { n.remove(); }, 600);
}
function arrancar() {
  setCloudBadge('warn', 'Abriendo...');
  return FinDB.init().then(function (r) {
    if (!r.ok) {
      setCloudBadge('err', r.error.message);
      abrirCapa('Error', [
        el('h2', { text: 'No se pudieron abrir tus datos' }),
        el('p', { text: r.error.message }),
        boton('Reintentar', 'primary', function () { location.reload(); })
      ]);
      return;
    }
    if (r.vacia) {
      if (esIOS() && !instalada()) mostrarInstalar(); else mostrarBienvenida();
      return;
    }
    fdReady = true;
    return releerDatos({ text: 'Abriendo...' }).then(revisarAvisoCopia);
  }).then(ocultarCarga, function (e) { ocultarCarga(); showToast(errText(e), false, { sticky: true }); });
}

bindEvents();
bindSwipeBack();
applyRoute();
arrancar();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function (e) { console.warn('Sin modo sin conexión:', e); }); });
}
