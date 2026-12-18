/* Plan Siembra 2027 · página /plan-siembra/ (sin React). Usa las utilidades de /pasaporte/pasaporte.js (window.RCP). */
(function () {
  "use strict";
  var P = window.RCP, h = P.h, $ = P.$;
  var R = null, yo = null, mio = null;

  function api(accion, datos, metodo) {
    var m = metodo || (datos ? "POST" : "GET");
    var url = "/api/plan-siembra.php?action=" + encodeURIComponent(accion);
    var op = { method: m, credentials: "include", headers: {} };
    if (m === "GET" && datos) url += "&" + new URLSearchParams(datos).toString();
    else if (datos) { op.headers["Content-Type"] = "application/json"; op.body = JSON.stringify(datos); }
    return fetch(url, op).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "Respuesta no válida (" + r.status + ")" }; });
    }, function () { return { ok: false, error: "Sin conexión. Inténtalo de nuevo." }; });
  }
  var num = function (n) { return Number(n || 0).toLocaleString("es-EC"); };
  var VAR = function (v) { return (R && R.variedades[v]) || v; };
  var MES = function (m) { return m ? m.charAt(0).toUpperCase() + m.slice(1) : ""; };
  function etqNivel(n) { return h("span", { class: "ps-niv n" + n, title: R ? R.niveles[n] : "" }, String(n)); }
  function nivelTxt(n) { return h("span", { class: "ps-nivtxt n" + n }, [etqNivel(n), " " + (R ? R.niveles[n] : "")]); }

  /* ── Cifras y cobertura ─────────────────────────────── */
  function cifras() {
    var c = P.vaciar($("#ps-cifras"));
    [[R.verificados, "viveros verificados"], [R.provincias_con_proveedor + " / 24", "provincias con vivero"], [num(R.interesados), "personas por sembrar"], [num(R.plantas), "plantas pedidas"]]
      .forEach(function (x) { c.appendChild(h("span", null, [h("b", { class: "cifra" }, String(x[0])), " " + x[1]])); });
  }
  function cobertura() {
    var ul = P.vaciar($("#ps-provincias"));
    R.por_provincia.forEach(function (p) {
      var cls = p.verificados ? "v" : p.proveedores ? "r" : "";
      var b = h("button", { type: "button", class: "ps-prov " + cls, onclick: function () { $("#ps-f-prov").value = p.provincia; directorio(); $("#directorio").scrollIntoView({ behavior: "smooth" }); } },
        [h("b", null, p.provincia), h("span", null, p.proveedores ? P.plural(p.proveedores, "vivero", "viveros") : "Falta vivero"), p.interesados ? h("span", null, P.plural(p.interesados, "por sembrar", "por sembrar")) : null]);
      ul.appendChild(h("li", null, b));
    });
    var d = P.vaciar($("#ps-demanda"));
    var l = R.demanda.filter(function (x) { return x.interesados; });
    if (!l.length) { d.appendChild(h("p", { class: "nota" }, "Aún no hay pedidos. Anota lo que vas a sembrar y aparecerá aquí.")); return; }
    var max = l[0].interesados;
    l.slice(0, 8).forEach(function (x) {
      d.appendChild(h("div", { class: "ps-barra" }, [h("span", null, x.nombre), h("i", { style: "width:" + Math.max(6, Math.round(x.interesados / max * 100)) + "%" }), h("b", null, String(x.interesados))]));
    });
  }

  /* ── Directorio ─────────────────────────────────────── */
  function directorio() {
    var cont = P.vaciar($("#ps-lista"));
    cont.appendChild(h("p", null, "Buscando viveros…"));
    var q = {}; if ($("#ps-f-prov").value) q.provincia = $("#ps-f-prov").value; if ($("#ps-f-var").value) q.variedad = $("#ps-f-var").value;
    api("listar", q, "GET").then(function (j) {
      P.vaciar(cont);
      if (!j.ok) { cont.appendChild(h("p", { class: "error" }, j.error)); return; }
      var l = j.data.proveedores;
      if (!l.length) {
        cont.appendChild(h("div", { class: "caja" }, [h("p", { style: "margin:0" }, "Todavía no hay viveros con ese filtro."),
          h("p", { class: "nota" }, "¿Tienes vivero en esta zona? Anótate y sé el primero de tu provincia."), h("a", { class: "boton prim peq", href: "#mio" }, "Anotar mi vivero")]));
        return;
      }
      l.forEach(function (p) { cont.appendChild(tarjeta(p, j.data.sesion)); });
    });
  }
  function tarjeta(p, sesion) {
    var lugar = [p.canton, p.provincia].filter(Boolean).join(", ") + (p.altura ? " · " + num(p.altura) + " m" : "");
    var acc = h("div", { class: "acciones" });
    if (sesion) acc.appendChild(h("button", { type: "button", class: "prim peq", onclick: function () { pedir(p, c); } }, "Pedir plantas"));
    else acc.appendChild(h("a", { class: "boton prim peq", href: "#mio" }, "Entrar para pedir"));
    if (sesion && p.whatsapp) acc.appendChild(h("a", { class: "boton peq", href: "https://wa.me/" + p.whatsapp, target: "_blank", rel: "noopener" }, "WhatsApp"));
    var c = h("article", { class: "caja ps-viv" }, [
      h("div", { class: "fila" }, [h("h3", { style: "margin:0" }, p.nombre), nivelTxt(p.nivel)]),
      h("p", { class: "nota", style: "margin:.2rem 0" }, lugar),
      h("div", { class: "chips ps-vars" }, p.variedades.map(function (v) { return h("span", { class: "etq no" }, VAR(v)); })),
      h("p", { style: "margin:.4rem 0 0;font-size:.92rem" }, [p.tipos.map(function (x) { return R.tipos[x] || x; }).join(" · "),
        p.capacidad_mes ? " · hasta " + num(p.capacidad_mes) + " al mes" : "", p.precio ? " · " + p.precio : ""]),
      p.descripcion ? h("p", { class: "nota", style: "margin:.3rem 0 0" }, p.descripcion) : null,
      acc,
    ]);
    return c;
  }
  function pedir(p, tarjeta) {
    if (tarjeta.querySelector("form")) return;
    var sel = h("select", { id: "ps-p-var-" + p.id }, [h("option", { value: "" }, "La que me recomienden")].concat(p.variedades.map(function (v) { return h("option", { value: v }, VAR(v)); })));
    var pl = h("input", { type: "number", min: "1", required: true, id: "ps-p-pl-" + p.id, inputmode: "numeric" });
    var mes = selMes("ps-p-mes-" + p.id, "");
    var con = h("input", { maxlength: "80", id: "ps-p-con-" + p.id, placeholder: "Opcional: tu teléfono o correo" });
    var msj = h("textarea", { maxlength: "400", id: "ps-p-msj-" + p.id, placeholder: "Opcional: altura de tu finca, entrega, preguntas…" });
    var out = h("p", { role: "status", "aria-live": "polite" });
    var f = h("form", { class: "ps-pedir" }, [h("div", { class: "dos" }, [
      h("div", null, [h("label", { for: sel.id }, "Variedad"), sel]), h("div", null, [h("label", { for: pl.id }, "Número de plantas"), pl]),
      h("div", null, [h("label", { for: mes.id }, "Mes de siembra"), mes]), h("div", null, [h("label", { for: con.id }, "Cómo contactarte"), con])]),
      h("label", { for: msj.id }, "Mensaje"), msj,
      h("p", { class: "nota" }, "Le llega un aviso al vivero con tu nombre y este pedido. Tu contacto solo si lo escribes aquí."),
      h("div", { class: "acciones" }, [h("button", { type: "submit", class: "prim" }, "Enviar pedido")]), out]);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      api("solicitar", { proveedor_id: p.id, variedad: sel.value, plantas: pl.value, mes: mes.value, contacto: con.value, mensaje: msj.value }).then(function (j) {
        if (!j.ok) { out.className = "error"; out.textContent = j.error; return; }
        P.vaciar(f).appendChild(h("p", { class: "exito" }, "Pedido enviado a " + p.nombre + "."));
        if (j.data.whatsapp_link) f.appendChild(h("a", { class: "boton prim", href: j.data.whatsapp_link, target: "_blank", rel: "noopener" }, "Escribirle por WhatsApp"));
        cargarMio();
      });
    });
    tarjeta.appendChild(f);
    pl.focus();
  }

  /* ── Formularios (requieren sesión) ─────────────────── */
  function selMes(id, val) {
    var s = h("select", { id: id }, [h("option", { value: "" }, "Aún no sé")]);
    (R ? R.meses : []).forEach(function (m) { var o = h("option", { value: m }, MES(m)); if (m === val) o.selected = true; s.appendChild(o); });
    return s;
  }
  function opciones(obj) { return Object.keys(obj).map(function (k) { return { v: k, t: obj[k] }; }); }
  function campo(id, txt, el) { el.id = id; return h("div", null, [h("label", { for: id }, txt), el]); }

  function formVivero(p) {
    p = p || {};
    var inp = function (v, at) { var e = h("input", at || {}); if (v != null) e.value = v; return e; };
    var nombre = inp(p.nombre, { maxlength: "80", required: true }), ruc = inp(p.ruc, { inputmode: "numeric", maxlength: "13" });
    var prov = P.selectProvincia("ps-v-prov", p.provincia), canton = inp(p.canton, { maxlength: "60" }), alt = inp(p.altura, { type: "number", min: "0", max: "3500" });
    var vars = P.chips(opciones(R.variedades), true, p.variedades), tipos = P.chips(opciones(R.tipos), true, p.tipos);
    var cap = inp(p.capacidad_mes, { type: "number", min: "1" }), precio = inp(p.precio, { maxlength: "60", placeholder: "Ej.: USD 0,45 por planta" });
    var guia = inp(p.guia, { maxlength: "40", placeholder: "Número de registro en GUIA de Agrocalidad" }), wa = inp(p.whatsapp, { type: "tel", required: true, autocomplete: "tel" });
    var origen = h("textarea", { maxlength: "300", placeholder: "Ej.: semilla de INIAP, planta madre propia de 8 años, lote certificado N.º…" }); origen.value = p.origen || "";
    var desc = h("textarea", { maxlength: "500", placeholder: "Entregas, fundas, tiempo de vivero…" }); desc.value = p.descripcion || "";
    var acepta = h("input", { type: "checkbox", id: "ps-v-acepta" }); acepta.checked = !!p.consentimiento;
    var out = h("p", { role: "status", "aria-live": "polite" });
    prov.removeAttribute("id");
    var f = h("form", { class: "caja", novalidate: true }, [
      h("h3", null, p.id ? "Mi vivero" : "Anotar mi vivero o semillero"),
      p.id ? h("p", null, ["Nivel: ", nivelTxt(p.nivel_vigente), p.estado === "pausado" ? " · Pausado (no se muestra)" : "", p.estado === "suspendido" ? " · Suspendido por la administración" : ""]) : null,
      p.nivel_nota ? h("p", { class: "priv" }, p.nivel_nota) : null,
      h("div", { class: "dos" }, [campo("ps-v-nombre", "Nombre del vivero", nombre), campo("ps-v-ruc", "RUC (13 dígitos)", ruc), campo("ps-v-prov", "Provincia", prov),
        campo("ps-v-canton", "Cantón", canton), campo("ps-v-alt", "Altura (m s. n. m.)", alt), campo("ps-v-wa", "WhatsApp para compradores", wa)]),
      h("label", null, "Variedades que ofreces"), vars,
      h("label", null, "Qué vendes"), tipos,
      h("div", { class: "dos" }, [campo("ps-v-cap", "Plantas o semillas por mes", cap), campo("ps-v-precio", "Precio", precio), campo("ps-v-guia", "Registro GUIA (Agrocalidad)", guia)]),
      campo("ps-v-origen", "Origen de la semilla o planta madre", origen),
      campo("ps-v-desc", "Descripción", desc),
      h("p", { class: "nota" }, "Para subir a «Documentos verificados» te pediremos por WhatsApp foto del RUC y del certificado GUIA vigente. Si cambias el RUC o el registro GUIA, vuelves a «Registrado» hasta revisarlos."),
      h("label", { class: "check", for: "ps-v-acepta" }, [acepta, "Acepto que Red Café publique esta ficha (sin mi RUC ni registro GUIA) y muestre mi WhatsApp a usuarios con sesión."]),
      h("div", { class: "acciones" }, [h("button", { type: "submit", class: "prim" }, p.id ? "Guardar cambios" : "Anotar mi vivero"),
        p.id ? h("button", { type: "button", class: "peq", onclick: function () { api("pausar_proveedor", { pausar: p.estado !== "pausado" }).then(listo); } }, p.estado === "pausado" ? "Volver a mostrar" : "Pausar") : null,
        p.id ? h("button", { type: "button", class: "peq peligro", onclick: function () { if (confirm("¿Borrar la ficha de tu vivero?")) api("borrar_proveedor", {}).then(listo); } }, "Borrar ficha") : null]),
      out,
    ]);
    function listo(j) { if (j.ok) { P.toast("Listo"); recargar(); } else P.toast(j.error); }
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var d = { nombre: nombre.value, ruc: ruc.value, provincia: prov.value, canton: canton.value, altura: alt.value, whatsapp: wa.value, variedades: vars.valor(), tipos: tipos.valor(),
        capacidad_mes: cap.value, precio: precio.value, guia: guia.value, origen: origen.value, descripcion: desc.value, acepta: acepta.checked };
      out.className = ""; out.textContent = "Guardando…";
      api("guardar_proveedor", d).then(function (j) {
        if (!j.ok) { out.className = "error"; out.textContent = j.error; return; }
        P.toast(j.data.nuevo ? "Vivero anotado. Te avisaremos al verificarlo." : "Cambios guardados"); recargar();
      });
    });
    return f;
  }

  function formInteres(i) {
    i = i || {};
    var prov = P.selectProvincia("ps-i-prov", i.provincia); prov.removeAttribute("id");
    var canton = h("input", { maxlength: "60" }); canton.value = i.canton || "";
    var alt = h("input", { type: "number", min: "0", max: "3500" }); alt.value = i.altura != null ? i.altura : "";
    var plantas = h("input", { type: "number", min: "1", required: true, inputmode: "numeric" }); plantas.value = i.plantas || "";
    var ha = h("input", { type: "number", min: "0", step: "0.1" }); ha.value = i.hectareas != null ? i.hectareas : "";
    var vars = P.chips(opciones(R.variedades), true, i.variedades);
    var rec = h("input", { type: "checkbox", id: "ps-i-rec" }); rec.checked = !!i.recomienden;
    var mes = selMes("ps-i-mes", i.mes || "");
    var fin = h("input", { type: "checkbox", id: "ps-i-fin" }); fin.checked = !!i.financiamiento;
    var com = h("textarea", { maxlength: "400", placeholder: "Opcional" }); com.value = i.comentario || "";
    var out = h("p", { role: "status", "aria-live": "polite" });
    var f = h("form", { class: "caja", novalidate: true }, [
      h("h3", null, i.id ? "Lo que voy a sembrar" : "Voy a sembrar café"),
      h("p", { class: "nota" }, "Con esto sabemos qué variedades faltan en tu provincia y te avisamos cuando haya un vivero verificado cerca. Solo publicamos cifras, nunca tu nombre."),
      h("div", { class: "dos" }, [campo("ps-i-prov", "Provincia", prov), campo("ps-i-canton", "Cantón", canton), campo("ps-i-alt", "Altura de la finca (m s. n. m.)", alt),
        campo("ps-i-pl", "Número de plantas", plantas), campo("ps-i-ha", "Hectáreas (opcional)", ha), campo("ps-i-mes", "Mes de siembra", mes)]),
      h("label", null, "Variedades que te interesan"), vars,
      h("label", { class: "check", for: "ps-i-rec" }, [rec, "No sé cuál: quiero que me recomienden según mi altura."]),
      h("label", { class: "check", for: "ps-i-fin" }, [fin, "Me interesa financiamiento o compra agrupada con otros productores."]),
      campo("ps-i-com", "Comentario", com),
      h("div", { class: "acciones" }, [h("button", { type: "submit", class: "prim" }, i.id ? "Guardar cambios" : "Anotarme"),
        i.id ? h("button", { type: "button", class: "peq peligro", onclick: function () { if (confirm("¿Borrar lo que anotaste?")) api("borrar_interes", {}).then(function () { recargar(); }); } }, "Borrar") : null]),
      out,
    ]);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      out.className = ""; out.textContent = "Guardando…";
      api("guardar_interes", { provincia: prov.value, canton: canton.value, altura: alt.value, plantas: plantas.value, hectareas: ha.value, variedades: vars.valor(),
        recomienden: rec.checked, mes: mes.value, financiamiento: fin.checked, comentario: com.value }).then(function (j) {
        if (!j.ok) { out.className = "error"; out.textContent = j.error; return; }
        P.toast("Anotado. ¡Buena siembra!"); recargar();
      });
    });
    return f;
  }

  function pedidos() {
    var w = h("div");
    if (mio.recibidas.length) {
      w.appendChild(h("h3", null, "Pedidos que recibí"));
      mio.recibidas.forEach(function (s) {
        w.appendChild(h("div", { class: "caja" }, [h("div", { class: "fila" }, [h("b", null, s.comprador + " · " + num(s.plantas) + " plantas" + (s.variedad_nombre ? " de " + s.variedad_nombre : "")),
          h("span", { class: "etq " + (s.estado === "nueva" ? "pend" : "ok") }, s.estado === "nueva" ? "Nuevo" : s.estado === "atendida" ? "Atendido" : "Descartado")]),
          h("p", { class: "nota", style: "margin:.2rem 0" }, [P.fecha(s.creado), s.mes ? " · siembra en " + s.mes : "", s.contacto ? " · contacto: " + s.contacto : ""]),
          s.mensaje ? h("p", { style: "margin:.2rem 0" }, s.mensaje) : null,
          s.estado === "nueva" ? h("div", { class: "acciones" }, [
            h("button", { type: "button", class: "prim peq", onclick: function () { api("solicitud_estado", { id: s.id, estado: "atendida" }).then(recargar); } }, "Marcar atendido"),
            h("button", { type: "button", class: "peq", onclick: function () { api("solicitud_estado", { id: s.id, estado: "descartada" }).then(recargar); } }, "Descartar")]) : null]));
      });
    }
    if (mio.enviadas.length) {
      w.appendChild(h("h3", null, "Plantas que pedí"));
      mio.enviadas.forEach(function (s) {
        w.appendChild(h("div", { class: "caja" }, [h("b", null, s.vivero), " · " + num(s.plantas) + " plantas" + (s.variedad_nombre ? " de " + s.variedad_nombre : ""),
          h("p", { class: "nota", style: "margin:.2rem 0 0" }, P.fecha(s.creado) + " · " + (s.estado === "nueva" ? "Enviado" : s.estado === "atendida" ? "El vivero lo atendió" : "El vivero lo descartó"))]));
      });
    }
    if (!w.firstChild) w.appendChild(h("p", { class: "nota" }, "Aún no hay pedidos. Busca un vivero abajo y toca «Pedir plantas»."));
    return w;
  }

  var pestana = "";
  function pintarMio() {
    var app = P.vaciar($("#ps-app"));
    if (!yo) {
      app.appendChild(h("div", { class: "rejilla ps-dos" }, [
        h("div", { class: "caja" }, [h("h3", null, "🌱 Tengo vivero o semillas"), h("p", null, "Anota tu vivero gratis, aparece en tu provincia y recibe pedidos de quienes van a sembrar.")]),
        h("div", { class: "caja" }, [h("h3", null, "☕ Voy a sembrar café"), h("p", null, "Anota cuántas plantas y qué variedades buscas, y pide a viveros verificados de tu zona.")])]));
      app.appendChild(P.bloqueSesion("Para anotarte en Plan Siembra 2027 necesitas tu cuenta de Red Café Ecuador. Es gratis y toma 2 minutos."));
      return;
    }
    if (!pestana) pestana = mio.proveedor ? "vivero" : mio.interes ? "siembra" : "siembra";
    var tabs = [["siembra", "Voy a sembrar"], ["vivero", "Tengo vivero"], ["pedidos", "Pedidos" + (mio.recibidas.filter(function (s) { return s.estado === "nueva"; }).length ? " (" + mio.recibidas.filter(function (s) { return s.estado === "nueva"; }).length + ")" : "")]];
    var bar = h("div", { class: "pestanas", role: "tablist" });
    tabs.forEach(function (t) {
      bar.appendChild(h("button", { type: "button", role: "tab", class: "peq", "aria-selected": String(pestana === t[0]), onclick: function () { pestana = t[0]; pintarMio(); } }, t[1]));
    });
    app.appendChild(bar);
    app.appendChild(pestana === "vivero" ? formVivero(mio.proveedor) : pestana === "pedidos" ? pedidos() : formInteres(mio.interes));
  }
  function cargarMio() {
    return P.yo().then(function (u) {
      yo = u;
      if (!u) { pintarMio(); return; }
      return api("mio", null, "GET").then(function (j) { mio = j.ok ? j.data : { proveedor: null, interes: null, recibidas: [], enviadas: [] }; pintarMio(); });
    });
  }

  /* ── Administración (solo con sesión de administración) ── */
  function admin() {
    api("admin_listar", null, "GET").then(function (j) {
      if (!j.ok) return;
      var s = P.vaciar($("#admin")); s.hidden = false;
      s.appendChild(h("h2", null, "Administración · verificar viveros"));
      s.appendChild(h("p", { class: "nota" }, j.data.proveedores.length + " viveros · " + j.data.interesados + " personas por sembrar · " + j.data.solicitudes + " pedidos"));
      j.data.proveedores.forEach(function (p) {
        var niv = h("select", { "aria-label": "Nivel de " + p.nombre }, [1, 2, 3, 4].map(function (n) { var o = h("option", { value: String(n) }, n + ". " + R.niveles[n]); if (n === p.nivel_vigente) o.selected = true; return o; }));
        var est = h("select", { "aria-label": "Estado de " + p.nombre }, [["activo", "Activo"], ["suspendido", "Suspendido"]].map(function (x) { var o = h("option", { value: x[0] }, x[1]); if (x[0] === (p.estado === "suspendido" ? "suspendido" : "activo")) o.selected = true; return o; }));
        var nota = h("input", { maxlength: "300", placeholder: "Nota para el vivero (opcional)", "aria-label": "Nota" }); nota.value = p.nivel_nota || "";
        s.appendChild(h("div", { class: "caja" }, [
          h("div", { class: "fila" }, [h("b", null, p.nombre + " · " + p.provincia), nivelTxt(p.nivel_vigente)]),
          h("p", { class: "nota", style: "margin:.2rem 0" }, "RUC " + (p.ruc || "—") + " · GUIA " + (p.guia || "—") + " · WhatsApp " + (p.whatsapp || "—") + (p.estado === "pausado" ? " · pausado por el vivero" : "") +
            (p.nivel_vence ? " · vence " + P.fecha(p.nivel_vence) : "")),
          h("p", { style: "margin:.2rem 0;font-size:.9rem" }, (p.variedades || []).map(VAR).join(", ") + (p.origen ? " · Origen: " + p.origen : "")),
          h("div", { class: "dos" }, [niv, est]), nota,
          h("div", { class: "acciones" }, [h("button", { type: "button", class: "cafe peq", onclick: function () {
            api("admin_nivel", { id: p.id, nivel: niv.value, estado: est.value, nota: nota.value }).then(function (r) { P.toast(r.ok ? "Nivel guardado" : r.error); if (r.ok) recargar(); });
          } }, "Guardar nivel"), p.whatsapp ? h("a", { class: "boton peq", href: "https://wa.me/" + p.whatsapp, target: "_blank", rel: "noopener" }, "WhatsApp") : null])]));
      });
    });
  }

  function recargar() {
    return api("resumen", null, "GET").then(function (j) {
      if (!j.ok) { P.vaciar($("#ps-app")).appendChild(h("p", { class: "error" }, j.error)); return; }
      R = j.data; cifras(); cobertura(); directorio(); admin();
      return cargarMio();
    });
  }
  function filtros() {
    var fp = $("#ps-f-prov"), fv = $("#ps-f-var");
    P.PROVINCIAS.forEach(function (p) { fp.appendChild(h("option", { value: p }, p)); });
    fp.addEventListener("change", directorio); fv.addEventListener("change", directorio);
  }
  filtros();
  recargar().then(function () {
    var fv = $("#ps-f-var");
    Object.keys(R.variedades).forEach(function (v) { fv.appendChild(h("option", { value: v }, R.variedades[v])); });
    if (location.hash === "#mio" || location.hash === "#admin") { var e = $(location.hash); if (e) e.scrollIntoView(); }
  });
})();
