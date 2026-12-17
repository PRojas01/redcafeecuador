/* Pasaporte de café · utilidades comunes de las páginas /pasaporte/ (sin React). */
(function () {
  "use strict";
  var P = (window.RCP = {});

  P.api = function (accion, datos, metodo) {
    var m = metodo || (datos ? "POST" : "GET");
    var url = "/api/pasaporte.php?action=" + encodeURIComponent(accion);
    var op = { method: m, credentials: "include", headers: {} };
    if (m === "GET" && datos) url += "&" + new URLSearchParams(datos).toString();
    else if (datos) { op.headers["Content-Type"] = "application/json"; op.body = JSON.stringify(datos); }
    return fetch(url, op).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "Respuesta no válida (" + r.status + ")" }; })
        .then(function (j) { j.status = r.status; return j; });
    }, function () { return { ok: false, error: "Sin conexión. Inténtalo de nuevo." }; });
  };
  P.auth = function (accion, datos) {
    return fetch("/api/auth.php?action=" + accion, { method: datos ? "POST" : "GET", credentials: "include", headers: datos ? { "Content-Type": "application/json" } : {}, body: datos ? JSON.stringify(datos) : undefined })
      .then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: "Sin conexión." }; });
  };
  P.yo = function () { return P.auth("me").then(function (j) { return (j && j.ok && j.data && j.data.user) || null; }); };

  /** h("div", {class: "x", onclick: fn}, [hijos | "texto"]) — siempre con textContent. */
  P.h = function (tag, at, hijos) {
    var e = document.createElement(tag);
    if (at) Object.keys(at).forEach(function (k) {
      var v = at[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else e.setAttribute(k, v === true ? "" : v);
    });
    (Array.isArray(hijos) ? hijos : hijos == null ? [] : [hijos]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return e;
  };
  var h = P.h;
  P.$ = function (s, r) { return (r || document).querySelector(s); };
  P.vaciar = function (e) { while (e.firstChild) e.removeChild(e.firstChild); return e; };

  P.toast = function (txt) {
    Array.prototype.forEach.call(document.querySelectorAll(".toast"), function (x) { x.remove(); });
    var t = h("div", { class: "toast", role: "status" }, txt);
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  };
  P.fecha = function (iso) {
    var d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" });
  };
  P.plural = function (n, uno, varios) { return n + " " + (Number(n) === 1 ? uno : varios); };
  P.lugar = function (ciudad, prov) { return ciudad && prov && ciudad.toLowerCase() === prov.toLowerCase() ? [ciudad] : [ciudad, prov]; };
  P.est = function (n) { n = Math.round(Number(n) || 0); return n ? "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n) : ""; };

  /** Grupo de estrellas accesible (radiogroup). */
  P.estrellas = function (nombre, etiqueta, valor) {
    var actual = valor || 0;
    var g = h("div", { class: "estrellas", role: "radiogroup", "aria-label": etiqueta, "data-campo": nombre });
    var bts = [];
    function pintar() { bts.forEach(function (b, i) { b.setAttribute("aria-checked", String(i + 1 === actual)); b.classList.toggle("on", i < actual); }); g.dataset.valor = String(actual); }
    for (var i = 1; i <= 5; i++) (function (n) {
      var b = h("button", { type: "button", role: "radio", "aria-label": n + (n === 1 ? " estrella" : " estrellas"), onclick: function () { actual = n; pintar(); } }, "★");
      bts.push(b); g.appendChild(b);
    })(i);
    pintar();
    g.valor = function () { return actual; };
    return g;
  };
  P.chips = function (opciones, multiple, elegidas) {
    var sel = (elegidas || []).slice();
    var g = h("div", { class: "chips" });
    opciones.forEach(function (o) {
      var v = typeof o === "string" ? o : o.v, txt = typeof o === "string" ? o : o.t;
      var b = h("button", { type: "button", class: "chip", "aria-pressed": String(sel.indexOf(v) >= 0), "data-v": v }, txt);
      b.addEventListener("click", function () {
        if (multiple) { var i = sel.indexOf(v); if (i >= 0) sel.splice(i, 1); else sel.push(v); }
        else sel = [v];
        Array.prototype.forEach.call(g.children, function (c) { c.setAttribute("aria-pressed", String(sel.indexOf(c.dataset.v) >= 0)); });
        if (g.alCambiar) g.alCambiar(sel);
      });
      g.appendChild(b);
    });
    g.valor = function () { return multiple ? sel.slice() : sel[0] || ""; };
    return g;
  };

  /** Copiar enlace y Compartir (menú del teléfono; en computadora, WhatsApp Web, Facebook y correo). */
  P.compartir = function (url, texto, titulo) {
    var c = h("div", { class: "acciones" });
    c.appendChild(h("button", { type: "button", class: "cafe", onclick: function () {
      var hecho = function () { P.toast("Enlace copiado"); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(hecho, function () { copiaVieja(url); hecho(); });
      else { copiaVieja(url); hecho(); }
    } }, "🔗 Copiar enlace"));
    c.appendChild(h("button", { type: "button", class: "prim", onclick: function () {
      if (navigator.share) { navigator.share({ title: titulo || "Red Café Ecuador", text: texto, url: url }).catch(function () {}); return; }
      menu.hidden = !menu.hidden;
    } }, "📤 Compartir"));
    var t = encodeURIComponent(texto + " " + url);
    var menu = h("div", { class: "acciones", hidden: true }, [
      h("a", { class: "boton peq", href: "https://wa.me/?text=" + t, target: "_blank", rel: "noopener" }, "WhatsApp"),
      h("a", { class: "boton peq", href: "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(url), target: "_blank", rel: "noopener" }, "Facebook"),
      h("a", { class: "boton peq", href: "mailto:?subject=" + encodeURIComponent(titulo || "Te recomiendo este café") + "&body=" + t }, "Correo"),
    ]);
    var w = h("div", null, [c, menu]);
    return w;
  };
  function copiaVieja(txt) {
    var a = h("textarea", { style: "position:fixed;opacity:0" }); a.value = txt; document.body.appendChild(a); a.select();
    try { document.execCommand("copy"); } catch (e) { /* nada */ }
    a.remove();
  }

  /** Bloque «inicia sesión o crea tu cuenta» que vuelve a esta misma página. */
  P.bloqueSesion = function (motivo) {
    var volver = location.pathname + location.search;
    try { sessionStorage.setItem("rc-volver", volver); } catch (e) { /* nada */ }
    var msg = h("p", { role: "status", "aria-live": "polite" });
    var email = h("input", { type: "email", autocomplete: "email", required: true, id: "rcp-email" });
    var pass = h("input", { type: "password", autocomplete: "current-password", required: true, id: "rcp-pass" });
    var f = h("form", { class: "caja", novalidate: true }, [
      h("h2", { style: "margin-top:0" }, "Inicia sesión"),
      h("p", null, motivo || "Para sellar tu pasaporte necesitas una cuenta de Red Café Ecuador. Es gratis."),
      h("label", { for: "rcp-email" }, "Correo"), email,
      h("label", { for: "rcp-pass" }, "Contraseña"), pass,
      h("div", { class: "acciones" }, [h("button", { type: "submit", class: "cafe" }, "Entrar"), h("a", { class: "boton prim", href: "/afiliate/" }, "Crear cuenta gratis")]),
      msg,
      h("p", { class: "nota" }, "Después de crear tu cuenta volverás aquí para seguir."),
    ]);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      msg.className = ""; msg.textContent = "Entrando…";
      P.auth("login", { email: email.value.trim(), pass: pass.value }).then(function (j) {
        if (j && j.ok && j.data && j.data.requires_2fa) { location.href = "/login/"; return; }
        if (!j || !j.ok) { msg.className = "error"; msg.textContent = (j && j.error) || "No se pudo entrar."; return; }
        try { sessionStorage.removeItem("rc-volver"); } catch (e) { /* nada */ }
        location.reload();
      });
    });
    return f;
  };

  /** Recomendación pendiente (?ref=): 30 días en este navegador hasta que la persona selle. */
  P.guardarRef = function (codigo, punto) {
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(codigo || "")) return;
    try { localStorage.setItem("rc-pasaporte-ref", JSON.stringify({ c: codigo, p: punto || "", exp: Date.now() + 30 * 86400000 })); } catch (e) { /* nada */ }
  };
  P.leerRef = function () {
    try {
      var r = JSON.parse(localStorage.getItem("rc-pasaporte-ref") || "null");
      if (r && r.exp > Date.now()) return r;
      localStorage.removeItem("rc-pasaporte-ref");
    } catch (e) { /* nada */ }
    return null;
  };
  P.borrarRef = function () { try { localStorage.removeItem("rc-pasaporte-ref"); } catch (e) { /* nada */ } };

  P.PROVINCIAS = ["Azuay", "Bolívar", "Cañar", "Carchi", "Chimborazo", "Cotopaxi", "El Oro", "Esmeraldas", "Galápagos", "Guayas", "Imbabura", "Loja",
    "Los Ríos", "Manabí", "Morona Santiago", "Napo", "Orellana", "Pastaza", "Pichincha", "Santa Elena", "Santo Domingo de los Tsáchilas", "Sucumbíos", "Tungurahua", "Zamora Chinchipe"];
  P.selectProvincia = function (id, valor) {
    var s = h("select", { id: id }, [h("option", { value: "" }, "Elige la provincia")]);
    P.PROVINCIAS.forEach(function (p) { var o = h("option", { value: p }, p); if (p === valor) o.selected = true; s.appendChild(o); });
    return s;
  };
  P.NOTAS = ["dulce", "floral", "frutal", "cítrico", "chocolate", "caramelo", "nuez", "especiado", "panela", "herbal", "ácido", "amargo"];
  P.METODOS = [["espresso", "Espresso"], ["americano", "Americano"], ["capuchino", "Capuchino"], ["latte", "Latte"], ["v60", "V60"], ["chemex", "Chemex"], ["prensa", "Prensa francesa"],
    ["aeropress", "Aeropress"], ["moka", "Moka"], ["cold-brew", "Cold brew"], ["grano", "En grano (para casa)"], ["molido", "Molido (para casa)"], ["otro", "Otro"]];
})();
