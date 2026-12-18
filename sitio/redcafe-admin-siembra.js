/* Red Café Ecuador — Plan Siembra 2027 en el admin.
   En /admin/: botón «Plan Siembra (N)» junto a «Cerrar sesión» y una sección para
   gestionar proveedores (nivel de verificación, estado, nota, borrar) e interesados,
   y abrir la etapa de directorio y pedidos. Quien autoriza es la API
   (api/plan-siembra.php, acciones admin_*): sin sesión de administración responde
   403 y la sección no aparece. */
(function () {
  "use strict";
  if (window.__redcafeAdminSiembra) return;
  window.__redcafeAdminSiembra = true;
  var D = null, NIV = { 1: "Registrado", 2: "Documentos verificados", 3: "Vivero verificado Red Café", 4: "Semilla certificada oficial" };
  var VAR = {};

  function api(accion, datos) {
    var op = { credentials: "include", cache: "no-store" };
    if (datos) { op.method = "POST"; op.headers = { "Content-Type": "application/json" }; op.body = JSON.stringify(datos); }
    return fetch("/api/plan-siembra.php?action=" + accion, op).then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: "Sin conexión." }; });
  }
  function el(tag, css, txt) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (txt != null) e.textContent = txt; return e; }
  function fecha(v) { var d = new Date(v); return isNaN(d) ? "" : d.toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" }); }
  var BTN = "display:inline-flex;align-items:center;min-height:36px;padding:6px 12px;border-radius:4px;font-weight:700;font-size:.85rem;cursor:pointer;";
  var B_VERDE = BTN + "background:#2f6b45;color:#fff;border:1.5px solid #2f6b45;";
  var B_ROJO = BTN + "background:#fff;color:#a01b12;border:1.5px solid #a01b12;";
  var CAJA = "border:1px solid #e6d9c8;border-radius:6px;padding:10px 12px;margin:0 0 8px;background:#fffdf9";
  var CAMPO = "padding:6px 8px;border:1px solid #b89a7c;border-radius:4px;font:inherit;background:#fff;color:#2b1a12;min-height:36px";

  function csv(filas) {
    return filas.map(function (f) { return f.map(function (v) { v = String(v == null ? "" : v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(","); }).join("\n");
  }
  function descargar(nombre, texto) {
    var a = el("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + texto], { type: "text/csv;charset=utf-8" })); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
  }

  function proveedor(p) {
    var c = el("div", CAJA);
    var cab = el("div", "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap");
    cab.appendChild(el("strong", "", p.nombre + " · " + p.provincia + (p.canton ? ", " + p.canton : "")));
    cab.appendChild(el("span", "font-size:.85rem;font-weight:700;color:" + (p.nivel_vigente >= 2 ? "#2f6b45" : "#8c3604"), "Nivel " + p.nivel_vigente + ": " + NIV[p.nivel_vigente] +
      (p.estado === "pausado" ? " · pausado por el vivero" : p.estado === "suspendido" ? " · SUSPENDIDO" : "")));
    c.appendChild(cab);
    c.appendChild(el("p", "margin:4px 0;font-size:.88rem;color:#5c4636", "Usuario: " + (p.usuario || "—") + " · RUC " + (p.ruc || "—") + " · GUIA " + (p.guia || "—") + " · WhatsApp " + (p.whatsapp || "—") +
      " · anotado " + fecha(p.creado) + (p.nivel_vence ? " · nivel vence " + fecha(p.nivel_vence) : "")));
    c.appendChild(el("p", "margin:4px 0;font-size:.88rem", (p.variedades || []).map(function (v) { return VAR[v] || v; }).join(", ") +
      (p.capacidad_mes ? " · " + Number(p.capacidad_mes).toLocaleString("es-EC") + "/mes" : "") + (p.precio ? " · " + p.precio : "") + (p.origen ? " · Origen: " + p.origen : "")));
    var fila = el("div", "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px");
    var niv = el("select", CAMPO); niv.setAttribute("aria-label", "Nivel de " + p.nombre);
    [1, 2, 3, 4].forEach(function (n) { var o = el("option", "", n + ". " + NIV[n]); o.value = n; if (n === p.nivel_vigente) o.selected = true; niv.appendChild(o); });
    var est = el("select", CAMPO); est.setAttribute("aria-label", "Estado de " + p.nombre);
    [["activo", "Activo"], ["suspendido", "Suspendido"]].forEach(function (x) { var o = el("option", "", x[1]); o.value = x[0]; if (x[0] === (p.estado === "suspendido" ? "suspendido" : "activo")) o.selected = true; est.appendChild(o); });
    var nota = el("input", CAMPO + ";flex:1 1 200px"); nota.placeholder = "Nota para el proveedor (opcional)"; nota.maxLength = 300; nota.value = p.nivel_nota || ""; nota.setAttribute("aria-label", "Nota");
    var g = el("button", B_VERDE, "Guardar"); g.type = "button";
    g.addEventListener("click", function () { api("admin_nivel", { id: p.id, nivel: niv.value, estado: est.value, nota: nota.value }).then(function (j) { if (j.ok) cargar(); else alert(j.error); }); });
    var b = el("button", B_ROJO, "Borrar"); b.type = "button";
    b.addEventListener("click", function () { if (confirm("¿Borrar la ficha de " + p.nombre + "?")) api("admin_borrar", { id: p.id }).then(function (j) { if (j.ok) cargar(); else alert(j.error); }); });
    [niv, est, nota, g, b].forEach(function (x) { fila.appendChild(x); });
    if (p.whatsapp) { var w = el("a", BTN + "background:#fff;color:#8c3604;border:1.5px solid #8c3604;text-decoration:none", "WhatsApp"); w.href = "https://wa.me/" + p.whatsapp; w.target = "_blank"; w.rel = "noopener"; fila.appendChild(w); }
    c.appendChild(fila);
    return c;
  }
  function interesado(i) {
    var c = el("div", CAJA + ";display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center");
    c.appendChild(el("span", "font-size:.9rem", (i.usuario || "—") + " · " + i.provincia + (i.canton ? ", " + i.canton : "") + (i.altura ? " · " + i.altura + " m" : "") + " · " +
      Number(i.plantas || 0).toLocaleString("es-EC") + " plantas · " + (i.recomienden ? "pide recomendación" : (i.variedades || []).map(function (v) { return VAR[v] || v; }).join(", ")) +
      (i.mes ? " · " + i.mes : "") + (i.financiamiento ? " · busca financiamiento" : "") + " · " + fecha(i.creado)));
    var b = el("button", B_ROJO, "Borrar"); b.type = "button";
    b.addEventListener("click", function () { if (confirm("¿Borrar este registro?")) api("admin_borrar", { id: i.id, tipo: "interesado" }).then(function (j) { if (j.ok) cargar(); else alert(j.error); }); });
    c.appendChild(b);
    return c;
  }

  function pintar(s) {
    while (s.firstChild) s.removeChild(s.firstChild);
    s.appendChild(el("h2", "font-size:1.25rem;margin:0 0 6px", "Plan Siembra 2027"));
    var abierta = D.etapa === "abierta";
    var et = el("div", "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px;padding:10px;border-radius:6px;background:" + (abierta ? "#e3f0e7" : "#fff7e6"));
    et.appendChild(el("span", "font-weight:700", abierta ? "Etapa: directorio y pedidos abiertos al público." : "Etapa de registros: solo se anotan; el directorio y los pedidos están cerrados."));
    var bt = el("button", abierta ? B_ROJO : B_VERDE, abierta ? "Volver a solo registros" : "Abrir directorio y pedidos"); bt.type = "button";
    bt.addEventListener("click", function () { if (confirm(abierta ? "¿Cerrar el directorio y los pedidos?" : "¿Abrir el directorio público y los pedidos de plantas?")) api("admin_etapa", { etapa: abierta ? "registros" : "abierta" }).then(function (j) { if (j.ok) cargar(); else alert(j.error); }); });
    et.appendChild(bt);
    s.appendChild(et);
    s.appendChild(el("p", "margin:0 0 10px", D.proveedores.length + " proveedores · " + D.interesados.length + " interesados en sembrar · " + D.solicitudes + " pedidos"));
    var acc = el("p", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px");
    var e1 = el("button", B_VERDE, "Descargar proveedores (CSV)"); e1.type = "button";
    e1.addEventListener("click", function () { descargar("plan-siembra-proveedores.csv", csv([["Vivero", "Usuario", "Provincia", "Cantón", "Altura", "RUC", "GUIA", "WhatsApp", "Variedades", "Capacidad/mes", "Precio", "Nivel", "Estado", "Anotado"]].concat(D.proveedores.map(function (p) {
      return [p.nombre, p.usuario, p.provincia, p.canton, p.altura, p.ruc, p.guia, p.whatsapp, (p.variedades || []).map(function (v) { return VAR[v] || v; }).join(" / "), p.capacidad_mes, p.precio, p.nivel_vigente, p.estado, p.creado];
    })))); });
    var e2 = el("button", B_VERDE, "Descargar interesados (CSV)"); e2.type = "button";
    e2.addEventListener("click", function () { descargar("plan-siembra-interesados.csv", csv([["Usuario", "Provincia", "Cantón", "Altura", "Plantas", "Hectáreas", "Variedades", "Recomendación", "Mes", "Financiamiento", "Anotado"]].concat(D.interesados.map(function (i) {
      return [i.usuario, i.provincia, i.canton, i.altura, i.plantas, i.hectareas, (i.variedades || []).map(function (v) { return VAR[v] || v; }).join(" / "), i.recomienden ? "sí" : "", i.mes, i.financiamiento ? "sí" : "", i.creado];
    })))); });
    var ver = el("a", "align-self:center;color:#8c3604", "Ver la página pública"); ver.href = "/plan-siembra/"; ver.target = "_blank"; ver.rel = "noopener";
    [e1, e2, ver].forEach(function (x) { acc.appendChild(x); });
    s.appendChild(acc);
    s.appendChild(el("h3", "font-size:1.05rem;margin:10px 0 6px", "Proveedores (" + D.proveedores.length + ")"));
    if (!D.proveedores.length) s.appendChild(el("p", "color:#5c4636", "Aún no hay proveedores anotados."));
    D.proveedores.forEach(function (p) { s.appendChild(proveedor(p)); });
    s.appendChild(el("h3", "font-size:1.05rem;margin:14px 0 6px", "Interesados en sembrar (" + D.interesados.length + ")"));
    if (!D.interesados.length) s.appendChild(el("p", "color:#5c4636", "Aún no hay interesados anotados."));
    var caja = el("div", "max-height:420px;overflow:auto");
    D.interesados.forEach(function (i) { caja.appendChild(interesado(i)); });
    s.appendChild(caja);
  }
  function boton() {
    if (!D) return;
    var a = document.getElementById("redcafe-admin-siembra-ir");
    if (a) { a.textContent = "Plan Siembra (" + D.proveedores.length + ")"; return; }
    var salir = Array.prototype.find.call(document.querySelectorAll("main button"), function (b) { return /Cerrar sesión/i.test(b.textContent || ""); });
    if (!salir || !salir.parentNode) return;
    a = el("a", "display:inline-flex;align-items:center;background:#2f6b45;color:#fff;font-weight:700;font-size:.875rem;padding:8px 14px;border-radius:4px;text-decoration:none;white-space:nowrap", "Plan Siembra (" + D.proveedores.length + ")");
    a.id = "redcafe-admin-siembra-ir"; a.href = "#redcafe-admin-siembra"; a.setAttribute("data-redcafe-propio", "1");
    a.addEventListener("click", function (e) { var s = document.getElementById("redcafe-admin-siembra"); if (s) { e.preventDefault(); s.scrollIntoView({ behavior: "smooth", block: "start" }); } });
    salir.parentNode.insertBefore(a, salir);
  }
  function montar() {
    boton();
    if (!D) return;
    var s = document.getElementById("redcafe-admin-siembra");
    if (s) return;
    var main = document.getElementById("redcafe-capa") || document.querySelector("main");
    if (!main) return;
    s = el("section", "background:#fff;border:1px solid #e6d9c8;border-radius:8px;padding:18px;margin:18px auto;max-width:1100px;color:#2b1a12;scroll-margin-top:90px");
    s.id = "redcafe-admin-siembra"; s.setAttribute("data-redcafe-propio", "1");
    pintar(s);
    main.insertBefore(s, main.firstChild);
    if (location.hash === "#redcafe-admin-siembra") s.scrollIntoView({ block: "start" });
  }
  function cargar() {
    return Promise.all([api("admin_listar"), VAR.sidra ? null : api("resumen")]).then(function (r) {
      if (!r[0] || !r[0].ok) return;
      if (r[1] && r[1].ok) VAR = r[1].data.variedades;
      D = r[0].data;
      var s = document.getElementById("redcafe-admin-siembra");
      if (s) pintar(s);
      montar();
    });
  }
  var cargando = false;
  function iniciar() {
    if (location.pathname.indexOf("/admin") !== 0 || D || cargando) return;
    cargando = true;
    cargar().then(function () {
      cargando = false;
      if (!D) return;
      var v = 0, t = setInterval(function () { montar(); if (++v >= 40) clearInterval(t); }, 1500);
    }, function () { cargando = false; });
  }
  function arrancar() {
    setTimeout(iniciar, 700);
    var n = 0, vigia = setInterval(function () {
      if (D || ++n > 600) { clearInterval(vigia); return; }
      if (document.querySelector('input[name="admin-password"]')) return;
      if (n % 3 === 1) iniciar();
    }, 2000);
  }
  if (document.readyState === "complete") arrancar();
  else window.addEventListener("load", arrancar, { once: true });
})();
