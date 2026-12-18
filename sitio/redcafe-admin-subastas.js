/* Red Café Ecuador — reservas de puesto de la subasta 2027 en el admin.
   En /admin/: botón «Reservas subasta (N)» arriba, junto a «Cerrar sesión», que
   baja a la sección con el resumen por tipo, la lista de reservas (la más
   reciente primero) y la descarga en CSV. Quien autoriza es la API
   (api/subastas.php): sin sesión de administración responde 403 y esta
   sección no llega a existir. Si se entra sin recargar la página, se vuelve
   a pedir cuando desaparece el formulario de contraseña. */
(function () {
  "use strict";
  if (window.__redcafeAdminSubastas) return;
  window.__redcafeAdminSubastas = true;
  var datos = null, lista = [];

  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function fecha(v) {
    var d = new Date(v);
    return isNaN(d) ? esc(v) : esc(d.toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }));
  }
  function contacto(r) {
    var p = [];
    if (r.whatsapp) p.push('<a href="https://wa.me/' + esc(String(r.whatsapp).replace(/\D/g, "")) + '" target="_blank" rel="noopener" style="color:#2f6b45">' + esc(r.whatsapp) + "</a>");
    if (r.email) p.push('<a href="mailto:' + esc(r.email) + '" style="color:#8c3604">' + esc(r.email) + "</a>");
    return p.join("<br>");
  }
  function tabla() {
    if (!lista.length) return '<p style="margin:0 0 12px;color:#5b4636">Aún no hay reservas.</p>';
    var th = 'style="text-align:left;padding:6px 8px;border-bottom:2px solid #e6d9c8;white-space:nowrap"';
    var td = 'style="padding:6px 8px;border-bottom:1px solid #f0e6da;vertical-align:top"';
    var filas = lista.map(function (r) {
      return "<tr><td " + td + ">" + fecha(r.fecha) + "</td><td " + td + ">" + esc(r.tipo) + "</td><td " + td + "><strong>" + esc(r.nombre) + "</strong>" +
        (r.empresa ? "<br><span style=\"color:#5b4636\">" + esc(r.empresa) + "</span>" : "") + "</td><td " + td + ">" + esc(r.ciudad) + "</td><td " + td + ">" + contacto(r) + "</td></tr>";
    }).join("");
    return '<div style="max-height:420px;overflow:auto;border:1px solid #e6d9c8;border-radius:6px;margin:0 0 12px">' +
      '<table style="width:100%;border-collapse:collapse;font-size:.92rem"><thead style="position:sticky;top:0;background:#fbf6f0"><tr>' +
      "<th " + th + ">Fecha</th><th " + th + ">Tipo</th><th " + th + ">Nombre</th><th " + th + ">Ciudad</th><th " + th + ">Contacto</th>" +
      "</tr></thead><tbody>" + filas + "</tbody></table></div>";
  }
  function pintar(s) {
    var d = datos, filas = "";
    Object.keys(d.etiquetas).forEach(function (k) {
      filas += "<li><strong>" + esc(d.por_tipo[k] || 0) + "</strong> " + esc(d.etiquetas[k]) + "</li>";
    });
    s.innerHTML = '<h2 style="font-size:1.25rem;margin:0 0 6px">Reservas de la subasta 2027</h2>' +
      '<p style="margin:0 0 10px">' + esc(d.total) + (d.total === 1 ? " reserva" : " reservas") + " de puesto (solo interés, sin pago)." +
      (d.ultima ? " Última: " + fecha(d.ultima) : "") + "</p>" +
      '<ul style="display:flex;flex-wrap:wrap;gap:6px 18px;list-style:none;padding:0;margin:0 0 12px">' + filas + "</ul>" +
      tabla() +
      '<a href="/api/subastas.php?action=exportar" download style="display:inline-block;background:#2f6b45;color:#fff;font-weight:700;padding:10px 16px;border-radius:4px;text-decoration:none">Descargar reservas (CSV)</a>' +
      ' <a href="/subastas/" target="_blank" rel="noopener" style="margin-left:10px;color:#8c3604">Ver la página de la subasta</a>';
  }
  /* Botón arriba, junto a «Cerrar sesión», que lleva a la lista. */
  function boton() {
    if (!datos || document.getElementById("redcafe-admin-subastas-ir")) return;
    var salir = Array.prototype.find.call(document.querySelectorAll("main button"), function (b) { return /Cerrar sesión/i.test(b.textContent || ""); });
    if (!salir || !salir.parentNode) return;
    var a = document.createElement("a");
    a.id = "redcafe-admin-subastas-ir"; a.href = "#redcafe-admin-subastas"; a.setAttribute("data-redcafe-propio", "1");
    a.textContent = "Reservas subasta (" + datos.total + ")";
    a.style.cssText = "display:inline-flex;align-items:center;background:#2f6b45;color:#fff;font-weight:700;font-size:.875rem;padding:8px 14px;border-radius:4px;text-decoration:none;white-space:nowrap";
    a.addEventListener("click", function (e) {
      var s = document.getElementById("redcafe-admin-subastas");
      if (s) { e.preventDefault(); s.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
    salir.parentNode.insertBefore(a, salir);
    // Plan Siembra 2027: verificar viveros (la lista vive en /plan-siembra/#admin).
    var ps = document.createElement("a");
    ps.id = "redcafe-admin-siembra-ir"; ps.href = "/plan-siembra/#admin"; ps.setAttribute("data-redcafe-propio", "1");
    ps.textContent = "Plan Siembra: verificar viveros";
    ps.style.cssText = a.style.cssText;
    salir.parentNode.insertBefore(ps, salir);
  }
  function montar() {
    boton();
    if (!datos || document.getElementById("redcafe-admin-subastas")) return;
    var main = document.getElementById("redcafe-capa") || document.querySelector("main");
    if (!main) return;
    var s = document.createElement("section");
    s.id = "redcafe-admin-subastas"; s.setAttribute("data-redcafe-propio", "1");
    s.style.cssText = "background:#fff;border:1px solid #e6d9c8;border-radius:8px;padding:18px;margin:18px auto;max-width:1100px;color:#2b1a12;scroll-margin-top:90px";
    pintar(s);
    main.insertBefore(s, main.firstChild);
    if (location.hash === "#redcafe-admin-subastas") s.scrollIntoView({ block: "start" });
  }
  function pedir(accion) {
    return fetch("/api/subastas.php?action=" + accion, { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json(); });
  }
  var cargando = false;
  function iniciar() {
    if (location.pathname.indexOf("/admin") !== 0 || datos || cargando) return;
    cargando = true;
    Promise.all([pedir("resumen"), pedir("listar")])
      .then(function (r) {
        cargando = false;
        if (!r[0] || !r[0].ok || !r[0].data) return;
        datos = r[0].data;
        lista = (r[1] && r[1].ok && r[1].data && r[1].data.reservas) || [];
        montar();
        // React repinta el panel al cargar: se vuelve a poner, con tope de un minuto.
        var v = 0, t = setInterval(function () { montar(); if (++v >= 40) clearInterval(t); }, 1500);
      })
      .catch(function () { cargando = false; });
  }
  function arrancar() {
    setTimeout(iniciar, 600);
    // Se entra sin recargar: cuando ya no está el formulario de contraseña se vuelve a pedir.
    var n = 0, vigia = setInterval(function () {
      if (datos || ++n > 600) { clearInterval(vigia); return; }
      if (document.querySelector('input[name="admin-password"]')) return;
      if (n % 3 === 1) iniciar();
    }, 2000);
  }
  if (document.readyState === "complete") arrancar();
  else window.addEventListener("load", arrancar, { once: true });
})();
