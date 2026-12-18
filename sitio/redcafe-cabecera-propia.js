/* Red Café Ecuador — cabecera, menús y barra de accesos para páginas propias
   ------------------------------------------------------------------
   Las páginas que no son de React (/pasaporte/, /subastas/, …) heredan con este
   script la misma cabecera del sitio (logo, enlaces, «Más», Entrar / Crear
   cuenta o «Mi Red» con sesión, menú móvil) y la barra de 7 iconos abajo en el
   teléfono. Uso: <script src="/redcafe-cabecera-propia.js?v=…" defer></script>.
   Si la página tiene <header class="barra">, lo reemplaza; si no, la pone
   arriba. Los colores imitan la cabecera compilada (#8c3604, ámbar #f7d08a). */
(function () {
  "use strict";
  if (window.__rcCabeceraPropia) return;
  window.__rcCabeceraPropia = true;

  var PRINCIPALES = [["/marketplace/", "Marketplace"], ["/servicios/", "Servicios"], ["/servicios/precios/", "Precios"], ["/academia/", "Academia"], ["/comunidad/", "Comunidad"], ["/quienes-somos/", "Quiénes somos"]];
  var MAS = [["/pasaporte/", "Pasaporte de café", true], ["/plan-siembra/", "Plan Siembra 2027", true], ["/marketplace/#mapa", "Mapa / Ubicaciones"], ["/noticias/", "Noticias"], ["/recetas/", "Recetas"], ["/bar/", "Bar / Cafeterías"], ["/laboratorio/", "Laboratorio"],
    ["/servicios/calculadora/", "Calculadora"], ["/servicios/eudr/", "Trazabilidad / EUDR"], ["/servicios/factura/", "Facturación"], ["/terminos-y-condiciones/", "Términos"], ["/politica-de-privacidad/", "Privacidad"]];
  // Mismo orden que el menú móvil del sitio, con el Pasaporte tras Servicios.
  var MOVIL = [["/servicios/precios/", "Precios"], ["/marketplace/", "Marketplace"], ["/servicios/", "Servicios"], ["/pasaporte/", "Pasaporte de café", true], ["/plan-siembra/", "Plan Siembra 2027", true], ["/marketplace/#mapa", "Mapa / Ubicaciones"], ["/academia/", "Academia"],
    ["/comunidad/", "Comunidad"], ["/quienes-somos/", "Quiénes somos"]].concat(MAS.filter(function (l) { return !l[2] && l[0] !== "/marketplace/#mapa"; }));
  var ICONOS = [
    ["/", "Inicio", '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h4.5v-6h4v6h4.5V10"/>'],
    ["/marketplace/", "Marketplace", '<path d="M5 8.5h14l-1.2 11.5H6.2z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/><path d="M9.5 13.5c1.5 1.3 3.5 1.3 5 0"/>'],
    ["/servicios/", "Servicios", '<rect x="3" y="7.5" width="18" height="12" rx="1.5"/><path d="M9 7.5V5h6v2.5"/><path d="M3 12.5h18"/><path d="M11 12.5h2v2h-2z"/>'],
    ["/servicios/precios/", "Precios", '<path d="M3.5 20h17"/><path d="M5 15.5l4-4.5 3.5 3 6.5-7.5"/><path d="M15.5 6.5H19V10"/>'],
    ["/academia/", "Academia", '<path d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5v4.5c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4.5"/><path d="M21.5 9.5v5"/>'],
    ["/comunidad/", "Comunidad", '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16.5 13.6c2.6.3 4.5 2.6 4.5 5.4"/>'],
    ["/afiliate/", "Crear perfil", '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c0-3.6 2.9-6.5 6.5-6.5 1.3 0 2.5.4 3.5 1"/><path d="M18 13.5v6.5"/><path d="M14.8 16.75h6.4"/>']
  ];
  var LOGO = '<svg viewBox="0 0 96 96" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 32a35 35 0 0 1 54-6"/><path d="M60 21l12 5-4 12"/><path d="M78 64a35 35 0 0 1-54 6"/><path d="M36 75l-12-5 4-12"/></g>' +
    '<mask id="rcp-hendidura"><rect width="96" height="96" fill="#fff"/><path d="M48 34c-3.6 5.6 3.6 11.2 0 16.8s-3.6 11.2 0 16.8" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/></mask><ellipse cx="48" cy="50" rx="12" ry="17" fill="currentColor" mask="url(#rcp-hendidura)"/></svg>';

  var CSS =
    "#rc-cab{position:sticky;top:0;z-index:9990;background-color:#8c3604;background-image:linear-gradient(rgba(154,62,7,.35),rgba(140,54,4,0) 55%,rgba(80,30,2,.35));border-bottom:1px solid rgba(240,195,106,.3);font:15px/1.5 Inter,-apple-system,'Segoe UI',Roboto,system-ui,sans-serif;color:#fbf6f0}" +
    "#rc-cab *{box-sizing:border-box}#rc-cab a{text-decoration:none}" +
    "#rc-cab .rc-cab-in{max-width:72rem;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px}" +
    "#rc-cab .rc-cab-logo{display:flex;align-items:center;gap:10px;min-height:44px;color:#fbf6f0}" +
    "#rc-cab .rc-cab-logo svg{width:36px;height:36px;flex:none}" +
    "#rc-cab .rc-cab-marca{font:600 16px/1.2 Figtree,Inter,system-ui,sans-serif;display:flex;flex-direction:column}" +
    "#rc-cab .rc-cab-marca small{font:600 11px/1.3 Inter,system-ui,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:#f0c36a}" +
    "#rc-cab nav.rc-cab-nav{display:none;align-items:center;gap:6px}" +
    "#rc-cab .rc-cab-nav>a,#rc-cab .rc-cab-nav summary{display:inline-flex;align-items:center;min-height:40px;padding:0 11px;border-radius:4px;border:1px solid rgba(251,246,239,.16);background:rgba(251,246,239,.05);color:rgba(255,252,247,.82);font:600 13px/1.6 Inter,system-ui,sans-serif;white-space:nowrap;cursor:pointer;list-style:none}" +
    "#rc-cab .rc-cab-nav summary::-webkit-details-marker{display:none}" +
    "#rc-cab .rc-cab-nav>a:hover,#rc-cab .rc-cab-nav summary:hover,#rc-cab a[aria-current=page]{color:#f7d08a}" +
    "#rc-cab details{position:relative}#rc-cab details>div{position:absolute;right:0;top:calc(100% + 8px);z-index:60;display:grid;gap:4px;min-width:14rem;padding:8px;background:#5e2402;border:1px solid rgba(251,246,239,.15);box-shadow:0 12px 28px rgba(0,0,0,.3)}" +
    "#rc-cab details>div a{padding:8px 12px;color:rgba(255,252,247,.85);font-size:14px;white-space:nowrap}#rc-cab details>div a:hover{background:#742d03;color:#f7d08a}" +
    "#rc-cab .rc-cab-cta{display:inline-flex;align-items:center;min-height:44px;padding:8px 16px;border-radius:4px;background:#f7d08a;color:#8c3604;border:1px solid #f7d08a;font:700 14px/1.6 Inter,system-ui,sans-serif;white-space:nowrap}" +
    "#rc-cab .rc-cab-nuevo{display:inline-block;margin-left:4px;padding:0 6px;border-radius:4px;background:#f7d08a;color:#3b1a0c;font-size:10px;font-weight:800;line-height:1.6;vertical-align:middle}" +
    "#rc-cab .rc-cab-boton{display:grid;place-items:center;width:44px;height:44px;border:1px solid rgba(251,246,240,.25);background:transparent;color:#fbf6f0;font-size:22px;line-height:1;cursor:pointer;border-radius:4px}" +
    "#rc-cab .rc-cab-movil{border-top:1px solid rgba(140,54,4,.3);background:#8c3604;padding:8px 16px 20px}" +
    "#rc-cab .rc-cab-movil[hidden]{display:none}" +
    "#rc-cab .rc-cab-movil>div{display:grid;grid-template-columns:1fr 1fr;gap:6px}" +
    "#rc-cab .rc-cab-movil a{display:flex;align-items:center;min-height:44px;padding:8px 12px;border:1px solid rgba(251,246,239,.18);background:rgba(251,246,239,.06);color:rgba(255,252,247,.85);font:600 13px/1.2 Inter,system-ui,sans-serif}" +
    "#rc-cab .rc-cab-movil a.rc-cab-cta{grid-column:1/-1;justify-content:center;color:#8c3604;background:#f7d08a}" +
    "#rc-cab a.rc-cab-pas{color:#f7d08a}" +
    "@media (min-width:1024px){#rc-cab nav.rc-cab-nav{display:flex}#rc-cab .rc-cab-boton,#rc-cab .rc-cab-movil{display:none!important}}" +
    "#rc-pestanas{position:fixed;left:0;right:0;bottom:0;z-index:9996;display:flex;justify-content:space-around;align-items:stretch;padding:0 4px env(safe-area-inset-bottom);background:rgba(255,253,249,.6);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);border-top:1px solid rgba(255,255,255,.5);box-shadow:0 -2px 10px rgba(59,26,12,.08)}" +
    "#rc-pestanas a{position:relative;flex:1 1 0;display:flex;align-items:center;justify-content:center;min-height:48px;color:#3b1a0c;text-decoration:none;-webkit-tap-highlight-color:transparent}" +
    "#rc-pestanas a span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
    "#rc-pestanas svg{width:25px;height:25px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}" +
    "#rc-pestanas a[aria-current=page]{color:#8C3604}#rc-pestanas a[aria-current=page]::after{content:'';position:absolute;bottom:5px;left:50%;width:5px;height:5px;margin-left:-2.5px;background:#8C3604;border-radius:50%}" +
    "html.rc-con-pestanas body{padding-bottom:calc(48px + env(safe-area-inset-bottom))}" +
    "@media print{#rc-cab,#rc-pestanas{display:none!important}}" +
    "@media (min-width:1024px){#rc-pestanas{display:none}html.rc-con-pestanas body{padding-bottom:0}}";

  function ruta() { var p = location.pathname.replace(/index\.html$/, ""); return p.slice(-1) === "/" ? p : p + "/"; }
  function actual(href) { var p = ruta(); return href.indexOf("#") < 0 && (p === href || (href !== "/" && href.length > 1 && p.indexOf(href) === 0 && href !== "/servicios/")); }
  function enlace(l, extra) {
    return '<a href="' + l[0] + '"' + (extra ? ' class="' + extra + '"' : "") + (actual(l[0]) ? ' aria-current="page"' : "") + ">" + l[1] + (l[2] ? ' <span class="rc-cab-nuevo">Nuevo</span>' : "") + "</a>";
  }
  function poner() {
    var est = document.createElement("style"); est.id = "rc-cab-estilo"; est.textContent = CSS; document.head.appendChild(est);
    var cab = document.createElement("header"); cab.id = "rc-cab";
    cab.innerHTML = '<div class="rc-cab-in"><a class="rc-cab-logo" href="/">' + LOGO + '<span class="rc-cab-marca">Red Café<small>Ecuador</small></span></a>' +
      '<nav class="rc-cab-nav" aria-label="Menú principal">' + PRINCIPALES.map(function (l) { return enlace(l); }).join("") +
      '<details><summary>Más ▾</summary><div>' + MAS.map(function (l) { return enlace(l, l[2] ? "rc-cab-pas" : ""); }).join("") + '</div></details>' +
      '<span class="rc-cab-ses" style="display:contents"><a href="/login/">Entrar</a><a class="rc-cab-cta" href="/afiliate/">Crear cuenta gratis</a></span></nav>' +
      '<button type="button" class="rc-cab-boton" aria-expanded="false" aria-controls="rc-cab-movil" aria-label="Abrir menú">≡</button></div>' +
      '<div class="rc-cab-movil" id="rc-cab-movil" hidden><div><span class="rc-cab-ses-m" style="display:contents"><a class="rc-cab-cta" href="/afiliate/">Crear cuenta gratis</a><a href="/login/">Entrar</a></span>' +
      MOVIL.map(function (l) { return enlace(l, l[2] ? "rc-cab-pas" : ""); }).join("") + "</div></div>";
    var viejo = document.querySelector("body > header.barra");
    if (viejo) viejo.parentNode.replaceChild(cab, viejo); else document.body.insertBefore(cab, document.body.firstChild);
    var b = cab.querySelector(".rc-cab-boton"), m = cab.querySelector(".rc-cab-movil");
    b.addEventListener("click", function () { var abrir = m.hidden; m.hidden = !abrir; b.setAttribute("aria-expanded", String(abrir)); b.setAttribute("aria-label", abrir ? "Cerrar menú" : "Abrir menú"); b.textContent = abrir ? "×" : "≡"; });
    document.addEventListener("click", function (e) { var d = cab.querySelector("details[open]"); if (d && !d.contains(e.target)) d.removeAttribute("open"); });
    // Sesión: «Mi Red» en vez de Entrar / Crear cuenta.
    fetch("/api/auth.php?action=me", { credentials: "include" }).then(function (r) { return r.json(); }).then(function (j) {
      var u = j && j.ok && j.data && j.data.user;
      if (!u) return;
      var nom = String(u.nombre || "").split(" ")[0].replace(/[<>&"]/g, "");
      cab.querySelector(".rc-cab-ses").innerHTML = '<a href="/panel/">Mi Red' + (nom ? " (" + nom + ")" : "") + '</a>';
      cab.querySelector(".rc-cab-ses-m").innerHTML = '<a class="rc-cab-cta" href="/panel/">Mi Red' + (nom ? " (" + nom + ")" : "") + "</a>";
    }).catch(function () {});
    // Barra de accesos abajo (teléfono)
    if (!document.getElementById("rc-pestanas")) {
      var barra = document.createElement("nav"); barra.id = "rc-pestanas"; barra.setAttribute("aria-label", "Secciones principales");
      barra.innerHTML = ICONOS.map(function (l) {
        return '<a href="' + l[0] + '"' + (ruta() === l[0] ? ' aria-current="page"' : "") + '><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + l[2] + "</svg><span>" + l[1] + "</span></a>";
      }).join("");
      document.body.appendChild(barra);
      document.documentElement.classList.add("rc-con-pestanas");
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", poner); else poner();
})();
