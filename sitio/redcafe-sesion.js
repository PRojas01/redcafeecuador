/* Red Café Ecuador — una sola pregunta por respuesta
   ---------------------------------------------------------------------------
   Cada uno de nuestros archivos pregunta por su cuenta "¿quién ha entrado?"
   (api/auth.php?action=me). En /comunidad/ eso son seis llamadas idénticas en
   la misma carga, más la lista de la comunidad pedida dos veces. En un hosting
   compartido cada llamada cuesta medio segundo largo, y para quien ha iniciado
   sesión se suman: PHP guarda la sesión en un archivo con candado exclusivo, y
   mientras una petición lo tiene, las demás del mismo visitante hacen cola.

   Aquí no se toca ningún archivo: se envuelve fetch y, durante unos segundos,
   la misma consulta de solo lectura se responde una vez y se reparte. Cualquier
   envío (entrar, salir, publicar) vacía lo guardado, así que nadie ve datos
   viejos después de actuar.

   Va antes que el resto de scripts a propósito. */
(function () {
  "use strict";

  if (window.__redcafeUnaSolaVez) return;
  window.__redcafeUnaSolaVez = true;

  var original = window.fetch;
  if (typeof original !== "function") return;

  // Cuánto vale una respuesta guardada. Lo justo para juntar la ráfaga de una
  // carga de página, no tanto como para mostrar algo desactualizado. Cualquier envío la vacía.
  var VIDA_MS = 10000;

  // Solo consultas de lectura que varias partes piden a la vez.
  var REPETIDAS = [
    /\/api\/auth\.php\?action=me(&|$)/,
    /\/api\/media\.php\?action=redes(&|$)/,
    /\/api\/comunidad\.php\?action=list(&|$)/,
    /\/api\/precios\.php\?action=list(&|$)/,
    /\/api\/marketplace-servicios\.php\?action=list(&|$)/,
    /\/api\/lotes\.php\?action=mine(&|$)/
  ];

  var guardadas = Object.create(null);

  function direccion(entrada) {
    if (typeof entrada === "string") return entrada;
    if (entrada && typeof entrada.url === "string") return entrada.url;
    return "";
  }

  /* Varias partes añaden un parámetro contra la caché (?_v=1790…) distinto en
     cada llamada. Para el navegador son direcciones diferentes y nunca
     coincidirían. Se ignora solo al agrupar: la petición real va tal cual. */
  function claveDe(url) {
    return String(url).replace(/([?&])(_v|_|cb|ts|t)=\d+(&|$)/g, function (todo, antes, nombre, despues) {
      return despues === "&" ? antes : (antes === "?" ? "" : "");
    });
  }

  function metodoDe(entrada, opciones) {
    var m = (opciones && opciones.method) || (entrada && entrada.method) || "GET";
    return String(m).toUpperCase();
  }

  window.fetch = function (entrada, opciones) {
    var url, metodo;
    try {
      url = direccion(entrada);
      metodo = metodoDe(entrada, opciones);
    } catch (e) {
      return original.apply(this, arguments);
    }

    // Algo cambió: lo guardado deja de valer.
    if (metodo !== "GET") {
      guardadas = Object.create(null);
      return original.apply(this, arguments);
    }

    var repetida = false;
    for (var i = 0; i < REPETIDAS.length; i++) {
      if (REPETIDAS[i].test(url)) { repetida = true; break; }
    }
    if (!repetida) return original.apply(this, arguments);

    var ahora = Date.now();
    var clave = claveDe(url);
    var v = guardadas[clave];
    if (v && (ahora - v.ts) < VIDA_MS) {
      // Cada quien recibe su propia copia: un cuerpo de respuesta solo se
      // puede leer una vez.
      return v.promesa.then(function (r) { return r.clone(); });
    }

    var promesa = original.apply(this, arguments);
    guardadas[clave] = { ts: ahora, promesa: promesa };
    promesa.catch(function () { delete guardadas[clave]; });
    return promesa.then(function (r) { return r.clone(); });
  };
})();

/* Perfil: no guardar datos viejos encima de los nuevos
   ---------------------------------------------------------------------------
   El formulario «Mi cuenta» se llena con la sesión guardada en el navegador, que
   puede estar atrasada. Se anota lo que mostraba ANTES de tocarlo y se envía en
   «base»; el servidor conserva los campos que la persona no cambió y avisa con un
   409 si uno que cambió también se modificó en otro lado (lib/perfil-base.ts). */
(function () {
  "use strict";
  if (window.__redcafePerfilBase || typeof window.fetch !== "function") return;
  window.__redcafePerfilBase = true;
  var base = null, formBase = null;

  function formulario(nodo) {
    var pais = document.getElementById("cuenta-pais");
    var f = pais && pais.closest("form");
    return f && nodo && f.contains(nodo) ? f : null;
  }
  function anotar(ev) {
    var f = formulario(ev.target);
    if (!f || (base && formBase === f)) return;
    // Orden del formulario: nombre, correo, contraseña, teléfono, WhatsApp, provincia.
    var c = f.querySelectorAll("input");
    if (c.length !== 6) return;
    base = { nombre: c[0].value, email: c[1].value, telefono: c[3].value, whatsapp: c[4].value, provincia: c[5].value, pais: document.getElementById("cuenta-pais").value };
    formBase = f;
  }
  document.addEventListener("focusin", anotar, true);
  document.addEventListener("submit", anotar, true);

  function refrescarGuardada() {
    return previo.call(window, "/api/auth.php?action=me", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var u = j && j.ok && j.data && j.data.user;
        if (!u) return;
        [localStorage, sessionStorage].forEach(function (s) { if (s.getItem("redcafe_sesion")) s.setItem("redcafe_sesion", JSON.stringify(u)); });
      }).catch(function () {});
  }

  var previo = window.fetch;
  window.fetch = function (entrada, opciones) {
    var url = typeof entrada === "string" ? entrada : (entrada && entrada.url) || "";
    if (!/\/api\/members\.php\?action=update(&|$)/.test(url) || !base || !formBase || !formBase.isConnected || !opciones || typeof opciones.body !== "string") return previo.apply(this, arguments);
    var copia = Object.assign({}, opciones);
    try { var cuerpo = JSON.parse(opciones.body); if (!cuerpo.base) cuerpo.base = base; copia.body = JSON.stringify(cuerpo); }
    catch (e) { return previo.apply(this, arguments); }
    return previo.call(this, entrada, copia).then(function (r) {
      if (r.ok) { base = null; formBase = null; return r; }
      // Conflicto: se actualiza la sesión guardada para que al recargar se vea lo último.
      return r.status === 409 ? refrescarGuardada().then(function () { return r; }) : r;
    });
  };
})();
