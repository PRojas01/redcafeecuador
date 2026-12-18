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
  /* ── Imagen del pasaporte completo (1080×1350, para redes) ─────────── */
  P.SIGLAS = { "Azuay": "AZU", "Bolívar": "BOL", "Cañar": "CAÑ", "Carchi": "CAR", "Chimborazo": "CHI", "Cotopaxi": "COT", "El Oro": "ORO", "Esmeraldas": "ESM", "Galápagos": "GAL",
    "Guayas": "GUA", "Imbabura": "IMB", "Loja": "LOJ", "Los Ríos": "RÍO", "Manabí": "MAN", "Morona Santiago": "MOR", "Napo": "NAP", "Orellana": "ORE", "Pastaza": "PAS", "Pichincha": "PIC",
    "Santa Elena": "SEL", "Santo Domingo de los Tsáchilas": "STD", "Sucumbíos": "SUC", "Tungurahua": "TUN", "Zamora Chinchipe": "ZAM" };
  /** d: { nombre, resumen, entradas:[{cafe_nombre|nombre_cafe, lugar, provincia, cafe, verificado}] } → Promise<Blob> PNG */
  P.imagenPasaporte = function (d) {
    var W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
    var x = c.getContext("2d"), F = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", r = d.resumen || {};
    var g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#742d03"); g.addColorStop(.35, "#5e2402"); g.addColorStop(1, "#2a140a");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = "rgba(255,255,255,.10)"; x.fillRect(0, 0, W, 4);
    x.textBaseline = "alphabetic"; x.fillStyle = "#f7d08a"; x.font = "700 30px " + F; x.fillText("RED CAFÉ ECUADOR", 70, 100);
    x.fillStyle = "#fff"; x.font = "800 84px " + F; x.fillText("Pasaporte de café", 70, 200);
    x.fillStyle = "#fbeedd"; x.font = "500 40px " + F; x.fillText("de " + (d.nombre || "un amante del café"), 70, 260);
    var k = [[r.cafes || 0, (r.cafes === 1 ? "café" : "cafés")], [r.verificados || 0, "verificados"], [r.lugares || 0, (r.lugares === 1 ? "lugar" : "lugares")], [(r.provincias || []).length + "/24", "provincias"]];
    k.forEach(function (it, i) {
      var bx = 70 + i * 240, by = 310;
      x.fillStyle = "rgba(255,255,255,.08)"; redondo(x, bx, by, 220, 150, 18); x.fill();
      x.fillStyle = "#f7d08a"; x.font = "800 64px " + F; x.fillText(String(it[0]), bx + 24, by + 80);
      x.fillStyle = "#fbeedd"; x.font = "500 28px " + F; x.fillText(it[1], bx + 24, by + 125);
    });
    x.fillStyle = "#fff"; x.font = "700 38px " + F; x.fillText("Sellos por provincia", 70, 540);
    var on = r.provincias || [];
    P.PROVINCIAS.forEach(function (p, i) {
      var col = i % 8, fila = Math.floor(i / 8), cx = 70 + 58 + col * 120, cy = 610 + fila * 118, rad = 50, si = on.indexOf(p) >= 0;
      x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2);
      if (si) { x.fillStyle = "#f7d08a"; x.fill(); x.lineWidth = 4; x.strokeStyle = "#d4893f"; x.stroke(); }
      else { x.setLineDash([8, 8]); x.lineWidth = 3; x.strokeStyle = "rgba(251,238,221,.45)"; x.stroke(); x.setLineDash([]); }
      x.fillStyle = si ? "#3b1a0c" : "rgba(251,238,221,.7)"; x.font = "800 26px " + F; x.textAlign = "center"; x.fillText(P.SIGLAS[p] || p.slice(0, 3), cx, cy + 9); x.textAlign = "left";
    });
    x.fillStyle = "#fff"; x.font = "700 38px " + F; x.fillText("Mis últimos cafés", 70, 1000);
    var l = (d.entradas || []).slice(0, 4);
    if (!l.length) { x.fillStyle = "#fbeedd"; x.font = "400 30px " + F; x.fillText("Todavía sin cafés. ¡Sella el primero!", 70, 1050); }
    l.forEach(function (e, i) {
      var y = 1055 + i * 54, nom = String(e.cafe_nombre || e.nombre_cafe || ""), est = "★★★★★".slice(0, e.cafe || 0);
      x.fillStyle = "#f7d08a"; x.font = "400 28px " + F; x.fillText(est, 70, y);
      x.fillStyle = "#fff"; x.font = "700 30px " + F; x.fillText(corta(x, nom, 330), 250, y);
      x.fillStyle = "#e9d6c0"; x.font = "400 28px " + F; x.fillText(corta(x, [e.lugar, e.provincia].filter(Boolean).join(" · "), 410), 600, y);
    });
    x.fillStyle = "#2f6b45"; redondo(x, 70, 1250, 940, 64, 10); x.fill();
    x.fillStyle = "#fff"; x.font = "700 30px " + F; x.textAlign = "center"; x.fillText("Crea el tuyo gratis: redcafeecuador.com/pasaporte", W / 2, 1293); x.textAlign = "left";
    return new Promise(function (ok) { c.toBlob(function (b) { ok(b); }, "image/png"); });
  };
  function redondo(x, a, b, w, hh, rr) { x.beginPath(); x.moveTo(a + rr, b); x.arcTo(a + w, b, a + w, b + hh, rr); x.arcTo(a + w, b + hh, a, b + hh, rr); x.arcTo(a, b + hh, a, b, rr); x.arcTo(a, b, a + w, b, rr); x.closePath(); }
  function corta(x, t, max) { if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + "…").width > max) t = t.slice(0, -1); return t + "…"; }
  var NOMBRE_IMG = "pasaporte-de-cafe-red-cafe-ecuador.png";
  /** Botones «Descargar imagen», «Compartir imagen» y «Descargar PDF» del pasaporte. */
  P.botonesImagen = function (datos) {
    var bajar = function (b) { var a = h("a", { href: URL.createObjectURL(b), download: NOMBRE_IMG }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };
    return h("div", { class: "acciones" }, [
      h("button", { type: "button", class: "prim", "data-img": "compartir", onclick: function () {
        P.imagenPasaporte(datos()).then(function (b) {
          var f = window.File ? new File([b], NOMBRE_IMG, { type: "image/png" }) : null;
          if (f && navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: "Mi pasaporte de café", text: "Mi pasaporte de café en Red Café Ecuador ☕ Crea el tuyo gratis: https://redcafeecuador.com/pasaporte/" }).catch(function () {});
          else { bajar(b); P.toast("Imagen descargada: súbela a tus redes"); }
        });
      } }, "📤 Compartir imagen"),
      h("button", { type: "button", class: "cafe", "data-img": "descargar", onclick: function () { P.imagenPasaporte(datos()).then(function (b) { bajar(b); P.toast("Imagen descargada"); }); } }, "🖼️ Descargar imagen"),
      h("button", { type: "button", "data-img": "pdf", onclick: function () {
        var w = window.open("", "_blank");
        P.imagenPasaporte(datos()).then(function (b) {
          var fr = new FileReader();
          fr.onload = function () {
            if (!w) { bajar(b); return; }
            w.document.write('<!doctype html><title>Mi pasaporte de café</title><style>@page{size:A4;margin:12mm}body{margin:0;text-align:center}img{max-width:100%;max-height:270mm}</style><img src="' + fr.result + '" alt="Mi pasaporte de café"><script>window.onload=function(){setTimeout(function(){print()},300)}<\/script>');
            w.document.close();
          };
          fr.readAsDataURL(b);
        });
      } }, "📄 Descargar PDF"),
    ]);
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
