/* Red Café Ecuador — carrito del Marketplace
   ------------------------------------------------------------------
   Convierte el Marketplace en una tienda: se añaden varios cafés y
   servicios, se ajustan cantidades y se envía un solo pedido. El servidor
   (pedidos.php?action=create_carrito) recalcula precios y existencias y lo
   divide en un pedido por vendedor: cada propietario lo ve en su panel, le
   llega el aviso de la campana y su correo, y el comprador tiene un botón
   de WhatsApp por vendedor con el pedido ya escrito.

   Lo carga redcafe-v60-final.js. No toca nada hasta que React hidrata
   (window.__redcafeReactListo): solo añade botones junto a los de React.
   El carrito vive en localStorage de este navegador. */
(function () {
  "use strict";
  if (window.__redcafeCarrito) return;
  window.__redcafeCarrito = true;

  var CLAVE = "redcafe-carrito-v1";
  var MAX_LINEAS = 100;
  var ruta = location.pathname;
  var enMarketplace = /^\/marketplace\//.test(ruta);
  var enServicios = /^\/servicios\/?$/.test(ruta);
  var enPanel = /^\/panel\/?/.test(ruta);

  /* ── Utilidades ──────────────────────────────────────────────────── */
  function el(tag, clase, texto) {
    var n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined && texto !== null) n.textContent = texto;
    return n;
  }
  function plata(n) {
    return "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  // «3 sacos», «2 fundas 340 g», «1 muestra»: plural en la primera palabra.
  function cuanto(n, u) {
    u = String(u || "unidad");
    if (Number(n) === 1) return n + " " + u;
    var p = u.split(" "), w = p[0];
    p[0] = /s$/.test(w) ? w : /[aeiou]$/i.test(w) ? w + "s" : w + "es";
    return n + " " + p.join(" ");
  }
  function s(v) { return v === undefined || v === null ? "" : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function api(url, cuerpo) {
    var op = { credentials: "include", cache: "no-store" };
    if (cuerpo) { op.method = "POST"; op.headers = { "Content-Type": "application/json" }; op.body = JSON.stringify(cuerpo); }
    return fetch(url, op).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j || {} }; });
    }, function () { return { status: 0, j: {} }; });
  }

  /* ── Estado ──────────────────────────────────────────────────────── */
  function leer() {
    try {
      var c = JSON.parse(localStorage.getItem(CLAVE) || "[]");
      return Array.isArray(c) ? c.filter(function (x) { return x && x.id && x.tipo; }) : [];
    } catch (e) { return []; }
  }
  var carrito = leer();
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(carrito)); } catch (e) {}
    pintarBoton();
    if (cajon && !cajon.hidden) pintarCajon();
    marcarBotones();
  }
  window.addEventListener("storage", function (e) { if (e.key === CLAVE) { carrito = leer(); guardar(); } });
  function buscar(tipo, id) {
    for (var i = 0; i < carrito.length; i++) if (carrito[i].tipo === tipo && carrito[i].id === id) return carrito[i];
    return null;
  }
  function unidades() { return carrito.reduce(function (t, x) { return t + num(x.cantidad); }, 0); }

  /* ── Catálogo (lotes y servicios del marketplace) ─────────────────── */
  var catalogo = null;
  function cargarCatalogo() {
    if (catalogo) return catalogo;
    catalogo = Promise.all([
      api("/api/lotes.php?action=list&_=" + Date.now()),
      api("/api/marketplace-servicios.php?action=list&_=" + Date.now())
    ]).then(function (r) {
      var d1 = r[0].j.data || r[0].j, d2 = r[1].j.data || r[1].j;
      return { lotes: (d1 && d1.lotes) || [], servicios: (d2 && (d2.servicios || d2.items)) || [] };
    });
    return catalogo;
  }
  function esDemo(l) { return !!(l.ejemplo || l.demo) || /^(loja-gesha-01|zamora-sidra-02)$/.test(s(l.id)); }
  function lineaDeLote(l) {
    var terminado = s(l.categoria) === "terminado";
    var siembra = !!l.siembra || /^(semilla|plantula)$/.test(s(l.estado).toLowerCase());
    var porUnidad = terminado || siembra;
    // Café verde: por saco; si solo hay precio por quintal, por quintal (como la tarjeta).
    var porQuintal = !porUnidad && !(num(l.precioSaco) > 0) && num(l.precioQuintal) > 0;
    var precio = porUnidad ? num(l.precioUnidad) : porQuintal ? num(l.precioQuintal) : num(l.precioSaco);
    var titulo = (terminado ? [l.variedad || "Café", l.tueste ? "tueste " + l.tueste : ""] : [l.variedad || "Café", l.proceso || ""])
      .filter(Boolean).join(" · ");
    var g = num(l.pesoGramos);
    var peso = g > 0 ? (g >= 1000 ? (g / 1000).toFixed(g % 1000 ? 1 : 0) + " kg" : g + " g") : "";
    var max = l.max_pedido != null ? num(l.max_pedido) : porUnidad ? num(l.unidades) : num(l.stockSacos) + num(l.stockQuintales);
    return {
      tipo: "lote", id: s(l.id), titulo: titulo, detalle: s(l.finca || l.productor || "Lote"),
      precio: precio > 0 ? precio : 0,
      unidad: terminado ? (peso ? "unidad de " + peso : "unidad") : siembra ? (s(l.estado).toLowerCase() === "semilla" ? "semilla" : "planta") : porQuintal ? "quintal" : "saco",
      vendedor_id: s(l.productor_id || l.published_by || "redcafe"),
      vendedor: s((l.contacto && l.contacto.nombre) || l.productor || l.finca),
      max: max > 0 ? max : 0, cantidad: 1,
      // Envío aparte, incluido desde este monto del pedido al vendedor (p. ej. Legacy: 100 USD).
      envio: num(l.envio_gratis_desde) > 0 ? num(l.envio_gratis_desde) : 0
    };
  }
  function lineaDeServicio(sv) {
    var gratis = sv.gratis === true || sv.plan === "gratis" || sv.tipo_plan === "gratis";
    var precio = gratis ? 0 : num(sv.precio);
    return {
      tipo: "servicio", id: s(sv.id), titulo: s(sv.titulo || sv.nombre || "Servicio"),
      detalle: "", precio: precio, unidad: s(sv.unidad) || "servicio",
      vendedor_id: s(sv.proveedor_id || sv.owner_id || "redcafe"), vendedor: s(sv.proveedor || "Red Café Ecuador"),
      gratis: gratis, max: 1000, cantidad: 1
    };
  }

  function anadir(linea) {
    var ya = buscar(linea.tipo, linea.id);
    if (ya) {
      if (ya.max && ya.cantidad >= ya.max) { avisar("Ya tienes todas las existencias de este producto en el carrito."); return; }
      ya.cantidad = num(ya.cantidad) + 1;
    } else {
      if (carrito.length >= MAX_LINEAS) { avisar("Máximo " + MAX_LINEAS + " productos por pedido."); return; }
      carrito.push(linea);
    }
    guardar();
    avisar("Añadido al carrito: " + linea.titulo, true);
    if (boton) { boton.classList.remove("rc-carrito-late"); void boton.offsetWidth; boton.classList.add("rc-carrito-late"); }
  }

  /* ── Estilos ─────────────────────────────────────────────────────── */
  function estilos() {
    if (document.getElementById("rc-carrito-estilos")) return;
    var st = document.createElement("style");
    st.id = "rc-carrito-estilos";
    st.textContent =
      "body .rc-anadir{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:8px 16px;border:1.5px solid #8C3604;border-radius:4px;background:#8C3604 !important;color:#fff !important;font:700 14px/1.1 Figtree,Inter,system-ui,sans-serif;cursor:pointer}" +
      // «Comprar» ocupa el lugar de «Contactar» / «Solicitar servicio»: el botón de React queda fuera de la vista.
      "[data-rc-reemplazado]{display:none !important}" +
      "body .rc-anadir:hover{background:#6f2b03 !important}.rc-anadir:focus-visible{outline:3px solid #f7d08a;outline-offset:2px}" +
      "body .rc-anadir.es-dentro{background:#2f6b45 !important;border-color:#2f6b45;color:#fff !important}" +
      ".rc-anadir svg,.rc-carrito-fab svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
      "body .rc-carrito-fab.fixed{position:fixed;left:16px;bottom:calc(70px + env(safe-area-inset-bottom));z-index:9997;display:flex;align-items:center;gap:8px;min-height:48px;padding:10px 16px;border:0;border-radius:999px;background:#8C3604;color:#fff;font:700 15px/1 Figtree,Inter,system-ui,sans-serif;box-shadow:0 8px 22px rgba(59,26,12,.28);cursor:pointer}" +
      "body .rc-carrito-fab.fixed[hidden]{display:none}" +
      ".rc-carrito-fab b{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:#f7d08a;color:#3b1a0c;font-size:13px}" +
      // Encima de «¿Un problema?» (abajo a la izquierda) y de la barra de pestañas del móvil.
      "html.rc-con-pestanas body .rc-carrito-fab.fixed{bottom:calc(66px + env(safe-area-inset-bottom))}" +
      "@media (min-width:1024px){html.rc-con-pestanas body .rc-carrito-fab.fixed{bottom:calc(70px + env(safe-area-inset-bottom))}}" +
      ".rc-carrito-late{animation:rc-carrito-late .5s ease}" +
      "@keyframes rc-carrito-late{0%,100%{transform:none}40%{transform:scale(1.12)}}" +
      "body .rc-carrito-fondo.fixed{position:fixed;inset:0;z-index:2147482990;background:rgba(30,14,6,.45)}" +
      "body .rc-carrito-cajon.fixed{position:fixed;top:0;right:0;bottom:0;z-index:2147482995;display:flex;flex-direction:column;width:min(440px,100vw);background:#fbf6f0;color:#3b1a0c;box-shadow:-8px 0 30px rgba(0,0,0,.2);font:15px/1.45 Figtree,Inter,system-ui,sans-serif}" +
      "body .rc-carrito-cajon.fixed[hidden],body .rc-carrito-fondo.fixed[hidden]{display:none}" +
      ".rc-carrito-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:16px 18px;border-bottom:1px solid #ead8c6;background:#fff}" +
      ".rc-carrito-cab h2{margin:0;font:800 20px/1.2 Figtree,Inter,system-ui,sans-serif;color:#3b1a0c}" +
      ".rc-carrito-cerrar{width:40px;height:40px;border:0;border-radius:4px;background:transparent;color:#3b1a0c;font-size:26px;line-height:1;cursor:pointer}" +
      ".rc-carrito-cuerpo{flex:1;overflow:auto;padding:14px 18px}" +
      ".rc-carrito-vacio{margin:24px 0;text-align:center;color:#5b4636}" +
      ".rc-carrito-grupo{margin:0 0 14px;padding:12px 14px;border:1px solid #ead8c6;border-radius:6px;background:#fff}" +
      ".rc-carrito-vend{margin:0 0 8px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#2f6b45}" +
      ".rc-carrito-linea{display:grid;grid-template-columns:1fr auto;gap:4px 10px;padding:10px 0;border-top:1px solid #f1e5d8}" +
      ".rc-carrito-linea:first-of-type{border-top:0}" +
      ".rc-carrito-linea h3{margin:0;font:700 15px/1.3 Figtree,Inter,system-ui,sans-serif;color:#3b1a0c}" +
      ".rc-carrito-linea p{margin:0;font-size:13px;color:#5b4636}" +
      ".rc-carrito-sub{align-self:start;font-weight:800;white-space:nowrap}" +
      ".rc-carrito-cant{grid-column:1/-1;display:flex;align-items:center;gap:6px}" +
      ".rc-carrito-cant button{width:36px;height:36px;border:1px solid #d9c2ab;border-radius:4px;background:#fff;color:#3b1a0c;font-size:18px;font-weight:700;cursor:pointer}" +
      ".rc-carrito-cant input{width:64px;height:36px;border:1px solid #d9c2ab;border-radius:4px;text-align:center;font:600 15px Figtree,Inter,system-ui,sans-serif;color:#3b1a0c}" +
      ".rc-carrito-cant .rc-quitar{width:auto;margin-left:auto;padding:0 10px;border-color:transparent;background:transparent;color:#8C3604;font-size:13px;text-decoration:underline}" +
      ".rc-carrito-subgrupo{margin:6px 0 0;text-align:right;font-weight:700}" +
      ".rc-carrito-pie{padding:14px 18px calc(14px + env(safe-area-inset-bottom));border-top:1px solid #ead8c6;background:#fff}" +
      ".rc-carrito-envio{margin:4px 0 0;font-size:13px;color:#5b4636}" +
      ".rc-carrito-total{display:flex;justify-content:space-between;margin:0 0 6px;font-size:18px;font-weight:800}" +
      ".rc-carrito-nota-txt{margin:0 0 10px;font-size:13px;color:#5b4636}" +
      ".rc-carrito-pie label{display:block;margin:0 0 4px;font-size:13px;font-weight:700}" +
      ".rc-carrito-pie textarea{width:100%;min-height:54px;margin:0 0 10px;padding:8px 10px;border:1px solid #d9c2ab;border-radius:4px;font:14px/1.4 Figtree,Inter,system-ui,sans-serif;color:#3b1a0c;resize:vertical}" +
      ".rc-carrito-enviar{display:flex;width:100%;min-height:48px;align-items:center;justify-content:center;border:0;border-radius:4px;background:#2f6b45 !important;color:#fff !important;font:800 16px/1 Figtree,Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer}" +
      ".rc-carrito-enviar[disabled]{opacity:.6;cursor:progress}" +
      ".rc-carrito-error{margin:8px 0 0;padding:8px 10px;border-radius:4px;background:#fde8e1;color:#7a1d05;font-size:14px;font-weight:600}" +
      ".rc-carrito-ok{margin:0 0 12px;padding:12px;border-radius:6px;background:#e6f2ea;color:#1f5130;font-weight:700}" +
      ".rc-carrito-wa{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;margin:10px 0 0;border-radius:4px;background:#1f7a46;color:#fff !important;font-weight:800;text-decoration:none}" +
      ".rc-carrito-sinwa{margin:10px 0 0;font-size:13px;color:#5b4636}" +
      ".rc-carrito-panel{display:block;margin:4px 0 0;color:#8C3604;font-weight:700}" +
      "body .rc-aviso-carrito.fixed{position:fixed;left:50%;bottom:calc(120px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483000;max-width:min(92vw,420px);padding:12px 16px;border-radius:8px;background:#3b1a0c;color:#fff;font:600 15px/1.35 Figtree,Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.2)}" +
      ".rc-aviso-carrito.es-ok{background:#1f5130}" +
      ".rc-ped-items{margin:10px 0 0;padding:10px 0 0;border-top:1px dashed #e2cdb8;font-size:13px;color:#3b1a0c}" +
      ".rc-ped-items ul{margin:0;padding:0 0 0 18px}.rc-ped-items li{margin:2px 0}" +
      ".rc-ped-items p{margin:6px 0 0}" +
      ".rc-ped-acc{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}" +
      ".rc-ped-acc a,.rc-ped-acc button{display:inline-flex;align-items:center;min-height:36px;padding:6px 12px;border:1px solid #8C3604;border-radius:4px;background:#fff;color:#8C3604;font:700 13px Figtree,Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer}" +
      ".rc-ped-acc .es-principal{background:#8C3604;color:#fff}" +
      "@media (prefers-reduced-motion:reduce){.rc-carrito-late{animation:none}}" +
      "body .rc-agotado{display:inline-flex;align-items:center;min-height:40px;padding:8px 16px;border:1.5px solid #6b5a4e;border-radius:4px;color:#4a3b31;background:#f3efe9;font:700 14px/1.1 Figtree,Inter,system-ui,sans-serif}" +
      "@media print{.rc-carrito-fab,.rc-anadir{display:none !important}}";
    document.head.appendChild(st);
  }
  var ICONO = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/></svg>';

  /* ── Aviso corto ─────────────────────────────────────────────────── */
  var avisoActual = null;
  function avisar(texto, ok) {
    if (avisoActual && avisoActual.parentNode) avisoActual.parentNode.removeChild(avisoActual);
    var t = el("div", "rc-aviso-carrito fixed" + (ok ? " es-ok" : ""), texto);
    t.setAttribute("role", "status");
    document.body.appendChild(t);
    avisoActual = t;
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
  }

  /* ── Botón flotante ──────────────────────────────────────────────── */
  var boton = null;
  function pintarBoton() {
    if (!boton) {
      boton = el("button", "rc-carrito-fab fixed");
      boton.type = "button";
      boton.setAttribute("aria-haspopup", "dialog");
      boton.addEventListener("click", abrirCajon);
      document.body.appendChild(boton);
    }
    var n = unidades();
    boton.hidden = carrito.length === 0;
    boton.innerHTML = ICONO + "<span>Carrito</span><b>" + (n > 99 ? "99+" : n) + "</b>";
    boton.setAttribute("aria-label", "Abrir carrito: " + carrito.length + " producto" + (carrito.length === 1 ? "" : "s"));
  }

  /* ── Cajón del carrito ───────────────────────────────────────────── */
  var cajon = null, fondo = null, previoFoco = null, resultado = null;
  function crearCajon() {
    fondo = el("div", "rc-carrito-fondo fixed"); // «fixed»: el tema pone position:relative a lo suelto del body
    fondo.hidden = true;
    fondo.addEventListener("click", cerrarCajon);
    cajon = el("aside", "rc-carrito-cajon fixed");
    cajon.hidden = true;
    cajon.setAttribute("role", "dialog");
    cajon.setAttribute("aria-modal", "true");
    cajon.setAttribute("aria-labelledby", "rc-carrito-titulo");
    cajon.setAttribute("data-sin-deslizar", "");
    document.body.appendChild(fondo);
    document.body.appendChild(cajon);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && cajon && !cajon.hidden) cerrarCajon(); });
  }
  function abrirCajon() {
    if (!cajon) crearCajon();
    previoFoco = document.activeElement;
    resultado = null;
    fondo.hidden = false; cajon.hidden = false;
    document.documentElement.style.overflow = "hidden";
    pintarCajon();
    var c = cajon.querySelector(".rc-carrito-cerrar"); if (c) c.focus();
    refrescarDesdeCatalogo();
  }
  function cerrarCajon() {
    if (!cajon) return;
    fondo.hidden = true; cajon.hidden = true;
    document.documentElement.style.overflow = "";
    if (previoFoco && previoFoco.focus) { try { previoFoco.focus(); } catch (e) {} }
  }
  // Precios y existencias al día: si el vendedor cambió algo, se ve antes de enviar.
  function refrescarDesdeCatalogo() {
    if (!carrito.length) return;
    cargarCatalogo().then(function (cat) {
      var cambio = false;
      carrito.forEach(function (x) {
        var fuente = x.tipo === "lote"
          ? cat.lotes.filter(function (l) { return s(l.id) === x.id; }).map(lineaDeLote)[0]
          : cat.servicios.filter(function (v) { return s(v.id) === x.id; }).map(lineaDeServicio)[0];
        if (!fuente) { if (!x.noDisponible) { x.noDisponible = true; cambio = true; } return; }
        ["titulo", "detalle", "precio", "unidad", "vendedor_id", "vendedor", "max", "gratis", "envio"].forEach(function (k) {
          if (s(x[k]) !== s(fuente[k])) { x[k] = fuente[k]; cambio = true; }
        });
        if (x.noDisponible) { delete x.noDisponible; cambio = true; }
        if (x.max && x.cantidad > x.max) { x.cantidad = x.max; cambio = true; }
      });
      if (cambio) guardar();
    }, function () {});
  }
  function grupos() {
    var orden = [], mapa = {};
    carrito.forEach(function (x) {
      var k = x.vendedor_id || "redcafe";
      if (!mapa[k]) { mapa[k] = { nombre: x.vendedor || "Vendedor", items: [] }; orden.push(k); }
      mapa[k].items.push(x);
    });
    return orden.map(function (k) { return mapa[k]; });
  }
  function subtotal(x) { return x.precio > 0 ? Math.round(x.precio * x.cantidad * 100) / 100 : 0; }

  function pintarCajon() {
    if (!cajon) return;
    cajon.innerHTML = "";
    var cab = el("div", "rc-carrito-cab");
    var h = el("h2", "", resultado ? "Pedido enviado" : "Tu carrito");
    h.id = "rc-carrito-titulo";
    var cerrar = el("button", "rc-carrito-cerrar", "×");
    cerrar.type = "button"; cerrar.setAttribute("aria-label", "Cerrar carrito");
    cerrar.addEventListener("click", cerrarCajon);
    cab.appendChild(h); cab.appendChild(cerrar);
    cajon.appendChild(cab);
    var cuerpo = el("div", "rc-carrito-cuerpo");
    cajon.appendChild(cuerpo);
    if (resultado) { pintarResultado(cuerpo); return; }
    if (!carrito.length) {
      cuerpo.appendChild(el("p", "rc-carrito-vacio", "Tu carrito está vacío. Añade cafés o servicios desde el Marketplace."));
      var ir = el("a", "rc-carrito-enviar", "Ir al Marketplace");
      ir.href = "/marketplace/";
      cuerpo.appendChild(ir);
      return;
    }
    var gs = grupos(), total = 0, aConvenir = false;
    gs.forEach(function (g) {
      var caja = el("section", "rc-carrito-grupo");
      caja.appendChild(el("p", "rc-carrito-vend", "Vende: " + g.nombre));
      var sub = 0;
      g.items.forEach(function (x) {
        var fila = el("div", "rc-carrito-linea");
        var info = el("div");
        info.appendChild(el("h3", "", x.titulo));
        info.appendChild(el("p", "", [x.detalle, x.precio > 0 ? plata(x.precio) + " / " + x.unidad : x.gratis ? "Gratis" : "Precio a convenir"].filter(Boolean).join(" · ")));
        if (x.noDisponible) info.appendChild(el("p", "rc-carrito-error", "Ya no está disponible: quítalo para enviar."));
        fila.appendChild(info);
        fila.appendChild(el("span", "rc-carrito-sub", x.precio > 0 ? plata(subtotal(x)) : x.gratis ? "Gratis" : "A convenir"));
        var cant = el("div", "rc-carrito-cant");
        var menos = el("button", "", "−"); menos.type = "button"; menos.setAttribute("aria-label", "Uno menos de " + x.titulo);
        var campo = el("input"); campo.type = "number"; campo.min = "1"; if (x.max) campo.max = String(x.max);
        campo.inputMode = "numeric"; campo.value = String(x.cantidad); campo.setAttribute("aria-label", "Cantidad de " + x.titulo + " (" + x.unidad + ")");
        var mas = el("button", "", "+"); mas.type = "button"; mas.setAttribute("aria-label", "Uno más de " + x.titulo);
        var quitar = el("button", "rc-quitar", "Quitar"); quitar.type = "button";
        function fijar(v) {
          v = Math.floor(num(v));
          if (v < 1) v = 1;
          if (x.max && v > x.max) { v = x.max; avisar("Solo hay " + x.max + " disponibles de " + x.titulo + "."); }
          x.cantidad = v; guardar();
        }
        menos.addEventListener("click", function () { fijar(x.cantidad - 1); });
        mas.addEventListener("click", function () { fijar(x.cantidad + 1); });
        campo.addEventListener("change", function () { fijar(campo.value); });
        quitar.addEventListener("click", function () {
          carrito = carrito.filter(function (y) { return y !== x; }); guardar();
        });
        cant.appendChild(menos); cant.appendChild(campo); cant.appendChild(mas); cant.appendChild(el("span", "", cuanto(x.cantidad, x.unidad).replace(/^\S+ /, ""))); cant.appendChild(quitar);
        fila.appendChild(cant);
        caja.appendChild(fila);
        sub += subtotal(x); if (!(x.precio > 0) && !x.gratis) aConvenir = true;
      });
      caja.appendChild(el("p", "rc-carrito-subgrupo", "Subtotal: " + plata(sub)));
      var desde = g.items.reduce(function (m, x) { return Math.max(m, x.tipo === "lote" ? num(x.envio) : 0); }, 0);
      if (desde > 0) caja.appendChild(el("p", "rc-carrito-envio", sub >= desde
        ? "Envío incluido (pedido desde " + plata(desde) + ")."
        : "Envío aparte, a coordinar con el vendedor. Desde " + plata(desde) + " va incluido: te faltan " + plata(Math.round((desde - sub) * 100) / 100) + "."));
      total += sub;
      cuerpo.appendChild(caja);
    });

    var pie = el("div", "rc-carrito-pie");
    var t = el("p", "rc-carrito-total");
    t.appendChild(el("span", "", "Total"));
    t.appendChild(el("span", "", plata(total) + (aConvenir ? " + a convenir" : "")));
    pie.appendChild(t);
    pie.appendChild(el("p", "rc-carrito-nota-txt", gs.length > 1
      ? "Se enviará un pedido a cada vendedor (" + gs.length + "). Cada uno lo recibe en su panel y por WhatsApp. El pago y la entrega se acuerdan con cada vendedor."
      : "El vendedor lo recibe en su panel y por WhatsApp. El pago y la entrega se acuerdan con él."));
    var lab = el("label", "", "Nota para el vendedor (opcional)");
    lab.htmlFor = "rc-carrito-nota";
    var nota = el("textarea"); nota.id = "rc-carrito-nota"; nota.maxLength = 500;
    nota.placeholder = "Ej.: entrega en Quito, factura a nombre de…";
    try { nota.value = sessionStorage.getItem("redcafe-carrito-nota") || ""; } catch (e) {}
    nota.addEventListener("input", function () { try { sessionStorage.setItem("redcafe-carrito-nota", nota.value); } catch (e) {} });
    pie.appendChild(lab); pie.appendChild(nota);
    var enviar = el("button", "rc-carrito-enviar", "Enviar pedido");
    enviar.type = "button";
    var error = el("p", "rc-carrito-error"); error.hidden = true; error.setAttribute("role", "alert");
    enviar.addEventListener("click", function () { enviarPedido(enviar, error, nota.value); });
    pie.appendChild(enviar); pie.appendChild(error);
    cajon.appendChild(pie);
  }

  function enviarPedido(btn, error, nota) {
    if (carrito.some(function (x) { return x.noDisponible; })) {
      error.textContent = "Quita los productos que ya no están disponibles."; error.hidden = false; return;
    }
    btn.disabled = true; btn.textContent = "Enviando…"; error.hidden = true;
    api("/api/auth.php?action=me&_=" + Date.now()).then(function (me) {
      var u = me.j && me.j.data && me.j.data.user;
      if (!u || !u.id) {
        btn.disabled = false; btn.textContent = "Enviar pedido";
        error.innerHTML = "";
        error.appendChild(document.createTextNode("Para enviar el pedido entra con tu cuenta (es gratis). Tu carrito se queda guardado. "));
        var a = el("a", "", "Entrar"); a.href = "/login/"; error.appendChild(a);
        error.appendChild(document.createTextNode(" · "));
        var b = el("a", "", "Crear cuenta"); b.href = "/afiliate/"; error.appendChild(b);
        error.hidden = false; return;
      }
      // redcafe-aviso-pedidos.js muestra antes la advertencia de pedidos.
      return api("/api/pedidos.php?action=create_carrito", {
        items: carrito.map(function (x) { return { tipo: x.tipo, id: x.id, cantidad: x.cantidad }; }),
        nota: nota
      }).then(function (r) {
        btn.disabled = false; btn.textContent = "Enviar pedido";
        if (r.status === 409 && /cancelada/i.test(s(r.j.error))) return; // canceló la advertencia
        if (!r.j.ok) { error.textContent = r.j.error || "No se pudo enviar el pedido. Inténtalo de nuevo."; error.hidden = false; refrescarDesdeCatalogo(); return; }
        resultado = (r.j.data && r.j.data.pedidos) || [];
        carrito = [];
        try { sessionStorage.removeItem("redcafe-carrito-nota"); sessionStorage.setItem("redcafe-aviso-whatsapp", "1"); } catch (e) {}
        guardar();
        pintarCajon();
      });
    });
  }

  function pintarResultado(cuerpo) {
    var n = resultado.length;
    cuerpo.appendChild(el("p", "rc-carrito-ok", n > 1
      ? "Listo: tu pedido se dividió en " + n + " pedidos, uno por vendedor. Cada uno ya lo tiene en su panel."
      : "Listo: el vendedor ya tiene tu pedido en su panel."));
    if (resultado.some(function (p) { return p.whatsapp_link; }))
      cuerpo.appendChild(el("p", "rc-carrito-nota-txt", "Envíaselo también por WhatsApp para coordinar el pago y la entrega:"));
    resultado.forEach(function (p) {
      var caja = el("section", "rc-carrito-grupo");
      caja.appendChild(el("p", "rc-carrito-vend", "Pedido #" + p.nro + " · " + s(p.vendedor)));
      var ul = el("ul");
      ul.style.cssText = "margin:0;padding:0 0 0 18px";
      (p.items || []).forEach(function (it) {
        ul.appendChild(el("li", "", cuanto(it.cantidad, it.unidad) + " · " + it.titulo + (it.subtotal > 0 ? " — " + plata(it.subtotal) : it.gratis ? " — gratis" : " — a convenir")));
      });
      caja.appendChild(ul);
      caja.appendChild(el("p", "rc-carrito-subgrupo", "Total: " + (num(p.total) > 0 ? plata(p.total) : "a convenir") + (num(p.total) > 0 && p.precio_a_convenir ? " + a convenir" : "")));
      if (p.whatsapp_link) {
        var wa = el("a", "rc-carrito-wa", "Enviar por WhatsApp a " + s(p.vendedor));
        wa.href = "https://wa.me/" + s(p.whatsapp_link).replace(/\D+/g, "") + "?text=" + encodeURIComponent(s(p.mensaje));
        wa.target = "_blank"; wa.rel = "noopener noreferrer";
        caja.appendChild(wa);
      } else {
        caja.appendChild(el("p", "rc-carrito-sinwa", "Este vendedor no tiene WhatsApp registrado: le avisamos en su panel y por correo."));
      }
      cuerpo.appendChild(caja);
    });
    var panel = el("a", "rc-carrito-enviar", "Ver mis pedidos en el panel");
    panel.href = "/panel/#redcafe-panel-orders";
    panel.style.marginTop = "8px";
    cuerpo.appendChild(panel);
  }

  /* ── Botones «Añadir al carrito» ─────────────────────────────────── */
  // «Comprar» para lo que tiene precio; «Solicitar» para servicios gratis o a convenir.
  function crearBotonAnadir(obtener, rotulo) {
    var b = el("button", "rc-anadir");
    b.type = "button";
    b.setAttribute("data-rc-rotulo", rotulo || "Comprar");
    b.innerHTML = ICONO + "<span>" + (rotulo || "Comprar") + "</span>";
    b.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      b.disabled = true;
      obtener().then(function (linea) {
        b.disabled = false;
        if (!linea) { avisar("Este producto ya no está disponible."); return; }
        anadir(linea);
      }, function () { b.disabled = false; avisar("No se pudo añadir. Revisa tu conexión."); });
    });
    return b;
  }
  function reemplazar(lista) {
    for (var i = 0; i < lista.length; i++) if (!lista[i].classList.contains("rc-anadir")) lista[i].setAttribute("data-rc-reemplazado", "");
  }
  // Lote agotado sin sesión: «Entra para contactar al vendedor» → «Agotado» (no se puede comprar).
  function marcarAgotado(cont) {
    var ls = cont.querySelectorAll('a.btn-primary[href="/afiliate/"]:not([data-rc-reemplazado])');
    if (!ls.length) return;
    reemplazar(ls);
    var e = document.createElement("span");
    e.className = "rc-agotado"; e.textContent = "Agotado";
    ls[0].parentNode.insertBefore(e, ls[0]);
  }
  function marcarBotones() {
    var bs = document.querySelectorAll(".rc-anadir[data-rc-tipo]");
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i], x = buscar(b.getAttribute("data-rc-tipo"), b.getAttribute("data-rc-id"));
      b.classList.toggle("es-dentro", !!x);
      var t = b.querySelector("span");
      var texto = x ? "En el carrito (" + x.cantidad + ") · +1" : (b.getAttribute("data-rc-rotulo") || "Comprar");
      if (t && t.textContent !== texto) t.textContent = texto; // sin cambios no hay mutación (el observador no entra en bucle)
    }
  }
  function loteDe(id) {
    return cargarCatalogo().then(function (cat) {
      var l = cat.lotes.filter(function (x) { return s(x.id) === id; })[0];
      if (!l || esDemo(l) || s(l.disponibilidad) === "agotado") return null;
      var linea = lineaDeLote(l);
      return linea.max > 0 ? linea : null;
    });
  }
  function servicioDe(id, titulo) {
    return cargarCatalogo().then(function (cat) {
      var v = cat.servicios.filter(function (x) { return id ? s(x.id) === id : s(x.titulo || x.nombre).trim() === titulo; })[0];
      return v && v.id ? lineaDeServicio(v) : null;
    });
  }
  function ponerBotones() {
    // Tarjetas de lotes del listado.
    var ts = document.querySelectorAll("article[data-redcafe-api-lote]:not([data-rc-carrito])");
    for (var i = 0; i < ts.length; i++) (function (art) {
      art.setAttribute("data-rc-carrito", "1");
      var id = art.getAttribute("data-redcafe-api-lote");
      if (id && art.getAttribute("data-disponibilidad") === "agotado") { marcarAgotado(art); return; }
      if (!id || art.querySelector(".redcafe-etiqueta-demo")) return;
      var fila = art.querySelector(".mt-4.flex") || art;
      var b = crearBotonAnadir(function () { return loteDe(id); }, "Comprar");
      b.setAttribute("data-rc-tipo", "lote"); b.setAttribute("data-rc-id", id);
      // «Contactar» / «Solicitar este lote» / «Entra para contactar…» → «Comprar» (sin sesión se pide entrar al enviar).
      reemplazar(fila.querySelectorAll(".btn-primary, .redcafe-contactar"));
      fila.appendChild(b);
    })(ts[i]);
    // Ficha del lote.
    var ficha = document.querySelector("#redcafe-lote-detalle:not([data-loading]) .redcafe-lote-acciones:not([data-rc-carrito])");
    if (ficha) {
      ficha.setAttribute("data-rc-carrito", "1");
      var sec = document.getElementById("redcafe-lote-detalle");
      var ref = ficha.querySelector("[data-lote]");
      var idf = s((ref && ref.getAttribute("data-lote")) || (sec && sec.getAttribute("data-lote")));
      if (idf && idf !== "ficha" && !sec.querySelector(".redcafe-etiqueta-demo")) {
        loteDe(idf).then(function (linea) {
          if (!linea) { marcarAgotado(ficha); return; }
          var bf = crearBotonAnadir(function () { return loteDe(idf); }, "Comprar");
          bf.setAttribute("data-rc-tipo", "lote"); bf.setAttribute("data-rc-id", idf);
          // «Solicitar este lote» y «Entra para contactar…» → «Comprar». «Contactar por WhatsApp» queda para preguntas.
          reemplazar(ficha.querySelectorAll(".btn-primary"));
          ficha.insertBefore(bf, ficha.firstChild);
          marcarBotones();
        });
      }
    }
    // Tarjetas de servicios (Marketplace y /servicios/).
    var arts = document.querySelectorAll("article .redcafe-service-plan-badge");
    for (var j = 0; j < arts.length; j++) (function (art) {
      if (!art || art.hasAttribute("data-rc-carrito")) return;
      art.setAttribute("data-rc-carrito", "1");
      var sol = art.querySelector("[data-solicitar-servicio]");
      var id = sol ? sol.getAttribute("data-solicitar-servicio") : "";
      var h = art.querySelector("h3");
      var titulo = h ? h.textContent.trim() : "";
      var precioTxt = (art.querySelector("p.text-lg") || {}).textContent || "";
      var b = crearBotonAnadir(function () { return servicioDe(id, titulo); }, /gratis|a convenir/i.test(precioTxt) ? "Solicitar" : "Comprar");
      if (id) { b.setAttribute("data-rc-tipo", "servicio"); b.setAttribute("data-rc-id", id); }
      reemplazar(art.querySelectorAll('[data-solicitar-servicio], a.btn-primary[href="/login/"]'));
      b.style.marginTop = "10px";
      var ultimo = sol || art.querySelector("a.btn-primary");
      if (ultimo && ultimo.parentNode === art) art.insertBefore(b, ultimo.nextSibling);
      else art.appendChild(b);
      // Servicios que enlazan a su ficha (cursos de pago de Legacy → Academia).
      cargarCatalogo().then(function (cat) {
        var v = cat.servicios.filter(function (x) { return id ? s(x.id) === id : s(x.titulo || x.nombre).trim() === titulo; })[0];
        var enlace = v ? s(v.enlace) : "";
        if (!/^\/academia\/[a-z0-9-]+\/$/.test(enlace) || art.querySelector(".rc-ver-ficha")) return;
        var a = el("a", "btn-ghost !px-4 !py-2 text-sm rc-ver-ficha", "Ver curso");
        a.href = enlace; a.style.marginTop = "10px"; a.style.marginLeft = "8px";
        art.insertBefore(a, b.nextSibling);
      }, function () {});
    })(arts[j].closest("article"));
    // «Solicitar servicio» fuera de tarjetas (intermediación en /servicios/).
    var sueltos = document.querySelectorAll("[data-solicitar-servicio]:not([data-rc-carrito])");
    for (var k = 0; k < sueltos.length; k++) (function (a) {
      a.setAttribute("data-rc-carrito", "1");
      var art = a.closest("article");
      if (art && art.querySelector(".redcafe-service-plan-badge")) return; // ya lo atiende el bucle anterior
      var id = a.getAttribute("data-solicitar-servicio");
      var b = crearBotonAnadir(function () { return servicioDe(id, ""); }, "Solicitar");
      b.setAttribute("data-rc-tipo", "servicio"); b.setAttribute("data-rc-id", id);
      reemplazar([a]);
      a.parentNode.insertBefore(b, a.nextSibling);
    })(sueltos[k]);
    marcarBotones();
  }

  /* ── Panel: detalle de los pedidos del carrito ───────────────────── */
  var pedidosPanel = null;
  function mejorarPanel() {
    var cards = document.querySelectorAll("#redcafe-panel-orders article[data-nro]:not([data-rc-carrito])");
    if (!cards.length) return;
    if (!pedidosPanel) {
      pedidosPanel = Promise.all([api("/api/pedidos.php?action=list&_=" + Date.now()), api("/api/auth.php?action=me&_=" + Date.now())])
        .then(function (r) {
          var d = r[0].j.data || r[0].j;
          var u = r[1].j.data && r[1].j.data.user;
          return { lista: (d && d.pedidos) || [], uid: u ? s(u.id) : "" };
        });
    }
    pedidosPanel.then(function (res) {
      var cs = document.querySelectorAll("#redcafe-panel-orders article[data-nro]:not([data-rc-carrito])");
      for (var i = 0; i < cs.length; i++) {
        var art = cs[i];
        art.setAttribute("data-rc-carrito", "1");
        var nro = art.getAttribute("data-nro");
        var p = res.lista.filter(function (x) { return String(x.nro) === nro; })[0];
        if (!p || p.tipo !== "carrito" || !Array.isArray(p.items)) continue;
        var vendo = s(p.vendedor_id) === res.uid;
        var caja = el("div", "rc-ped-items");
        caja.appendChild(el("p", "", vendo ? "Pedido de " + s(p.solicitante) + ":" : "Vende " + s(p.vendedor) + ":"));
        var ul = el("ul");
        p.items.forEach(function (it) {
          ul.appendChild(el("li", "", cuanto(it.cantidad, it.unidad) + " · " + it.titulo + (it.tipo === "lote" ? " (" + it.detalle + ")" : "") + (it.subtotal > 0 ? " — " + plata(it.subtotal) : it.gratis ? " — gratis" : " — a convenir")));
        });
        caja.appendChild(ul);
        caja.appendChild(el("p", "", "Total: " + (num(p.total) > 0 ? plata(p.total) : "a convenir") + (num(p.total) > 0 && p.precio_a_convenir ? " + a convenir" : "")));
        if (p.nota) caja.appendChild(el("p", "", "Nota: " + s(p.nota)));
        if (vendo) {
          var acc = el("div", "rc-ped-acc");
          if (["Entregado", "Cancelado"].indexOf(s(p.estado)) < 0) {
            var av = el("button", "es-principal", "Avanzar estado");
            av.type = "button";
            (function (p, av, art) {
              av.addEventListener("click", function () {
                av.disabled = true;
                api("/api/pedidos.php?action=advance", { nro: Number(p.nro) }).then(function (r) {
                  av.disabled = false;
                  if (!r.j.ok) { avisar(r.j.error || "No se pudo avanzar el pedido."); return; }
                  var nuevo = s(r.j.data && r.j.data.pedido && r.j.data.pedido.estado);
                  avisar("Pedido #" + p.nro + ": " + nuevo, true);
                  var est = art.querySelector("p.mt-2.font-semibold");
                  if (est && nuevo) est.textContent = nuevo;
                  if (nuevo === "Entregado") av.remove();
                });
              });
            })(p, av, art);
            acc.appendChild(av);
          }
          if (p.solicitante_id) {
            var chat = el("a", "", "Escribir a " + s(p.solicitante));
            chat.href = "/chat/?user=" + encodeURIComponent(s(p.solicitante_id));
            acc.appendChild(chat);
          }
          caja.appendChild(acc);
        }
        art.appendChild(caja);
      }
    });
  }

  /* ── Arranque ────────────────────────────────────────────────────── */
  // React vuelve a pintar listas al filtrar: se revisa una vez por fotograma.
  function observar(fn) {
    var pendiente = false;
    new MutationObserver(function () {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(function () { pendiente = false; fn(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  function iniciar() {
    estilos();
    pintarBoton();
    if (enMarketplace || enServicios) {
      ponerBotones();
      observar(ponerBotones);
    }
    if (enPanel) {
      mejorarPanel();
      observar(mejorarPanel);
    }
    if (/[?&]carrito=1/.test(location.search)) abrirCajon();
  }
  var intentos = 0;
  (function esperar() {
    if ((window.__redcafeReactListo && window.__redcafeReactListo()) || intentos > 60) { iniciar(); return; }
    intentos++; setTimeout(esperar, 200);
  })();
})();
