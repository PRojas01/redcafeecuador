/* Red Café Ecuador — reservas de puesto de la subasta 2027 en el admin.
   Muestra cuántas reservas hay por tipo de asistente y descarga el CSV.
   Quien autoriza es la API (api/subastas.php): sin sesión de administración
   responde 403 y esta sección no llega a existir. */
(function () {
  "use strict";
  if (window.__redcafeAdminSubastas) return;
  window.__redcafeAdminSubastas = true;
  var datos = null;

  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function pintar(s) {
    var d = datos, filas = "";
    Object.keys(d.etiquetas).forEach(function (k) {
      filas += "<li><strong>" + esc(d.por_tipo[k] || 0) + "</strong> " + esc(d.etiquetas[k]) + "</li>";
    });
    s.innerHTML = '<h2 style="font-size:1.25rem;margin:0 0 6px">Reservas de la subasta 2027</h2>' +
      '<p style="margin:0 0 10px">' + esc(d.total) + (d.total === 1 ? " reserva" : " reservas") + " de puesto (solo interés, sin pago)." +
      (d.ultima ? " Última: " + esc(new Date(d.ultima).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" })) + "." : "") + "</p>" +
      '<ul style="display:flex;flex-wrap:wrap;gap:6px 18px;list-style:none;padding:0;margin:0 0 12px">' + filas + "</ul>" +
      '<a href="/api/subastas.php?action=exportar" download style="display:inline-block;background:#2f6b45;color:#fff;font-weight:700;padding:10px 16px;border-radius:4px;text-decoration:none">Descargar reservas (CSV)</a>' +
      ' <a href="/subastas/" target="_blank" rel="noopener" style="margin-left:10px;color:#8c3604">Ver la página de la subasta</a>';
  }
  function montar() {
    if (!datos || document.getElementById("redcafe-admin-subastas")) return;
    var main = document.getElementById("redcafe-capa") || document.querySelector("main");
    if (!main) return;
    var s = document.createElement("section");
    s.id = "redcafe-admin-subastas"; s.setAttribute("data-redcafe-propio", "1");
    s.style.cssText = "background:#fff;border:1px solid #e6d9c8;border-radius:8px;padding:18px;margin:18px auto;max-width:1100px;color:#2b1a12";
    pintar(s);
    var vecino = document.getElementById("redcafe-admin-respaldos");
    if (vecino && vecino.parentNode) vecino.parentNode.insertBefore(s, vecino); else main.appendChild(s);
  }
  function iniciar() {
    if (location.pathname.indexOf("/admin") !== 0) return;
    fetch("/api/subastas.php?action=resumen", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok || !j.data) return;
        datos = j.data; montar();
        // React repinta el panel al cargar: se vuelve a poner, con tope de un minuto.
        var v = 0, t = setInterval(function () { montar(); if (++v >= 40) clearInterval(t); }, 1500);
      })
      .catch(function () {});
  }
  if (document.readyState === "complete") setTimeout(iniciar, 600);
  else window.addEventListener("load", function () { setTimeout(iniciar, 600); }, { once: true });
})();
