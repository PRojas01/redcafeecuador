// Pasaporte de café en el navegador (Playwright) contra el servidor real local.
// Negocio (escritorio) crea local, carta, premio y QR; una amante (móvil) entra
// desde el QR sin sesión, inicia sesión, sella con las tres calificaciones,
// gana el premio, copia el enlace del perfil del local y ve su pasaporte; el
// negocio canjea el código. Comprueba también la tarjeta de /servicios/, la
// vista previa de la portada, la vuelta desde /panel/ y que no haya errores.
// Uso: node qa/e2e_pasaporte_ui.mjs http://127.0.0.1:PUERTO <sitio> <carpeta-capturas>
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }

const BASE = process.argv[2].replace("127.0.0.1", "localhost").replace(/\/$/, "");
const OUT = process.argv[4] || "/tmp/capturas-pasaporte";
fs.mkdirSync(OUT, { recursive: true });
const S = Math.random().toString(16).slice(2, 8);
const PASS = "Prueba-" + S + "x9";
const RES = [];
const caso = (d, ok, det = "") => RES.push([d, !!ok, String(det).slice(0, 200)]);
const errores = [];

function cedula() {
  for (;;) {
    const b = String(1 + Math.floor(Math.random() * 24)).padStart(2, "0") + Math.floor(Math.random() * 6) + Array.from({ length: 6 }, () => Math.floor(Math.random() * 10)).join("");
    const t = [...b].map(Number).reduce((s, v, i) => s + (i % 2 === 0 ? (v * 2 > 9 ? v * 2 - 9 : v * 2) : v), 0);
    return b + ((10 - (t % 10)) % 10);
  }
}
async function registrar(page, nombre, rol) {
  const email = `${nombre.split(" ").pop().toLowerCase()}.${S}@ejemplo.test`;
  const r = await page.evaluate(async (u) => (await fetch("/api/auth.php?action=register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(u), credentials: "include" })).json(),
    { nombre, email, pass: PASS, rol, roles: [rol], provincia: "Loja", telefono: "099" + String(Math.random()).slice(2, 9), cedula: cedula(), acepta_terminos: true, acepta_privacidad: true, acepta_uso_datos: true });
  if (!r.ok) throw new Error("registro " + nombre + ": " + r.error);
  await page.evaluate(() => fetch("/api/auth.php?action=logout", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" }));
  return email;
}
function vigilar(page, nombre) {
  page.on("pageerror", (e) => errores.push(nombre + ": " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errores.push(nombre + " consola: " + m.text()); });
}
async function entrar(page, email) {
  await page.fill("#rcp-email", email);
  await page.fill("#rcp-pass", PASS);
  await Promise.all([page.waitForLoadState("load"), page.click("form button[type=submit]:has-text('Entrar')")]);
  await page.waitForTimeout(600);
}

const browser = await chromium.launch();
try {
  // ── Negocio (escritorio) ──────────────────────────────────────────────
  const ctxN = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const neg = await ctxN.newPage(); vigilar(neg, "negocio");
  await neg.goto(BASE + "/pasaporte/negocio/");
  const emailN = await registrar(neg, "Cafeteria Lucia", "bar");
  await neg.reload();
  caso("negocio sin sesión ve «Inicia sesión»", await neg.locator("text=Inicia sesión").first().isVisible());
  await entrar(neg, emailN);
  await neg.waitForSelector("text=Crea tu local");
  await neg.fill("input[id^='fl-nom']", "Café La Plaza " + S);
  await neg.fill("input[id^='fl-dir']", "Bolívar y 10 de Agosto");
  await neg.fill("input[id^='fl-ciu']", "Loja");
  await neg.selectOption("select[id^='fl-prov']", "Loja");
  await neg.fill("input[id^='fl-hor']", "7:30 a 21:00");
  await neg.click("button:has-text('Crear local y mi QR')");
  await neg.waitForSelector(".qr svg", { timeout: 10000 });
  caso("negocio crea su local y ve su QR", await neg.locator("#app .qr svg").count() === 1);
  const urlQr = await neg.locator("p.nota").filter({ hasText: "/pasaporte/sellar/?c=" }).first().textContent();
  const codigo = (urlQr.match(/c=([A-Za-z0-9_-]+)/) || [])[1];
  caso("el QR apunta a /pasaporte/sellar/", !!codigo, urlQr);
  await neg.screenshot({ path: OUT + "/negocio-qr-escritorio.png" });
  await neg.click("button[role=tab]:has-text('Carta de cafés')");
  await neg.fill("input[id^='fc-nom']", "Típica lavado");
  await neg.fill("input[id^='fc-ori']", "Finca El Mirador, Loja");
  await neg.fill("input[id^='fc-pr']", "Lavado");
  await neg.fill("input[id^='fc-pre']", "2,50");
  await neg.click("button:has-text('Agregar a la carta')");
  await neg.waitForSelector("text=Carta actualizada");
  caso("negocio agrega un café a la carta", await neg.locator("b", { hasText: "Típica lavado" }).count() >= 1);
  await neg.click("button[role=tab]:has-text('Premios')");
  await neg.selectOption("select[id^='fp-t']", "primera");
  await neg.fill("input[id^='fp-n']", "10 % en tu primera visita");
  await neg.click("button:has-text('Crear premio')");
  await neg.waitForSelector("text=Premio guardado");
  caso("negocio crea un premio", await neg.locator("b", { hasText: "10 % en tu primera visita" }).count() >= 1);
  await neg.screenshot({ path: OUT + "/negocio-premios-escritorio.png", fullPage: true });

  // ── Amante (móvil): escanea el QR sin sesión ───────────────────────────
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctxA.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const ama = await ctxA.newPage(); vigilar(ama, "amante");
  await ama.goto(BASE + "/pasaporte/sellar/?c=" + codigo);
  const emailA = await registrar(ama, "Amante Ana", "amante");
  await ama.reload();
  await ama.waitForSelector("text=Inicia sesión");
  caso("sin sesión el QR pide iniciar sesión (no hay sellos anónimos)", await ama.locator("button:has-text('Guardar en mi pasaporte')").count() === 0);
  await ama.screenshot({ path: OUT + "/1-qr-sin-sesion-movil.png" });
  await entrar(ama, emailA);
  await ama.waitForSelector("text=¿Qué café tomaste?");
  await ama.click(".chip:has-text('Típica lavado')");
  await ama.click("[data-campo=cafe] button[aria-label='5 estrellas']");
  await ama.click("[data-campo=ambiente] button[aria-label='4 estrellas']");
  await ama.click("[data-campo=servicio] button[aria-label='5 estrellas']");
  await ama.click(".chip:has-text('floral')");
  await ama.fill("#rcp-com", "Muy limpio, notas de panela");
  await ama.screenshot({ path: OUT + "/2-sellar-movil.png", fullPage: true });
  await ama.click("button:has-text('Guardar en mi pasaporte')");
  await ama.waitForSelector("text=Marca la casilla");
  caso("pide consentimiento la primera vez", true);
  await ama.check("label.check:has-text('Activo mi pasaporte') input");
  await ama.click("button:has-text('Guardar en mi pasaporte')");
  await ama.waitForSelector("text=¡Sello enviado!", { timeout: 10000 });
  const numSello = ((await ama.locator(".numsello b").textContent()) || "").trim();
  caso("tras sellar ve «Falta que el local lo valide» con su N.º", /^N\.º [0-9A-Z]{4}$/.test(numSello) && await ama.locator("text=Falta que el local lo valide").count() === 1, numSello);
  await ama.waitForSelector("button:has-text('Copiar enlace')");
  await ama.click("button:has-text('Copiar enlace')");
  await ama.waitForSelector(".toast:has-text('Enlace copiado')");
  const copiado = await ama.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  caso("«Copiar enlace» copia el perfil del local con su código", /\/pasaporte\/local\/\?id=[0-9a-f]+&ref=/.test(copiado), copiado);
  caso("hay botón «Compartir»", await ama.locator("button:has-text('Compartir')").count() === 1);
  await ama.screenshot({ path: OUT + "/3-sello-guardado-movil.png", fullPage: true });

  await ama.goto(BASE + "/pasaporte/");
  await ama.waitForSelector("text=Mis premios");
  caso("en su pasaporte el sello sale «Por validar» y sin premio aún", await ama.locator(".etq.pend", { hasText: "Por validar" }).count() === 1 && await ama.locator("#premios .codigo").count() === 0);
  // El negocio valida desde su panel (pestaña «Validar sellos»), comparando el N.º
  await neg.click("button[role=tab]:has-text('Validar sellos')");
  await neg.waitForSelector("[data-sello]");
  caso("el negocio ve el sello con el mismo N.º", await neg.locator("[data-sello] h3", { hasText: numSello }).count() === 1);
  await neg.click("[data-sello] button:has-text('✓ Validar')");
  await neg.waitForSelector("text=No hay sellos por validar");
  caso("el negocio valida el sello", true);
  await ama.reload();
  await ama.waitForSelector("#premios .codigo");
  const codPremio = ((await ama.locator("#premios .codigo").first().textContent()) || "").replace(/\D/g, "");
  caso("al validarlo la amante gana el premio con código de 6 dígitos", /^\d{6}$/.test(codPremio), codPremio);
  caso("Mi pasaporte muestra el café validado por el local y el premio", await ama.locator("text=✓ Validado por el local").count() === 1 && await ama.locator(".codigo", { hasText: codPremio.slice(0, 3) }).count() === 1);
  await ama.locator("#como-funciona").scrollIntoViewIfNeeded();
  const pasos = await ama.locator(".pasos li").count();
  const imgsOk = await ama.evaluate(async () => { const l = [...document.querySelectorAll(".pasos img")]; for (const i of l) { i.loading = "eager"; if (!i.complete) await new Promise((r) => { i.onload = i.onerror = r; }); } return l.length && l.every((i) => i.naturalWidth > 0); });
  caso("«Cómo funciona» explica 8 pasos con capturas que cargan", pasos === 8 && imgsOk, pasos);
  caso("/pasaporte/ hereda la cabecera, el menú y la barra de accesos del sitio", await ama.locator("header#rc-cab a.rc-cab-logo[href='/']").count() === 1 && await ama.locator("#rc-pestanas a").count() === 7 && await ama.locator("#rc-cab #rc-cab-movil a[href='/marketplace/']").count() === 1);
  await ama.click("#rc-cab .rc-cab-boton");
  caso("el menú móvil abre con «Pasaporte de café · Nuevo»", await ama.locator("#rc-cab-movil a.rc-cab-pas[href='/pasaporte/']").isVisible() && /Mi Red/.test(await ama.locator("#rc-cab-movil").textContent()));
  await ama.screenshot({ path: OUT + "/16-pasaporte-menu-movil.png" });
  await ama.click("#rc-cab .rc-cab-boton");
  // Compartir en redes y descargar el pasaporte completo
  await ama.evaluate(() => window.scrollTo(0, 0));
  const [desc] = await Promise.all([ama.waitForEvent("download", { timeout: 15000 }).catch(() => null), ama.click("#compartir button[data-img=descargar]")]);
  const ruta = desc ? await desc.path() : "";
  const png = ruta ? fs.readFileSync(ruta) : Buffer.alloc(0);
  caso("«Descargar imagen» baja un PNG del pasaporte (1080×1350)", desc && desc.suggestedFilename().endsWith(".png") && png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1350, desc && desc.suggestedFilename());
  if (ruta) fs.copyFileSync(ruta, OUT + "/12-imagen-pasaporte.png");
  caso("hay «Compartir imagen» y «Descargar PDF»", await ama.locator("#compartir button[data-img=compartir]").count() === 1 && await ama.locator("#compartir button[data-img=pdf]").count() === 1);
  await ama.check("#rcp-publico");
  await ama.waitForSelector("#compartir p.nota:has-text('/pasaporte/ver/?t=')", { timeout: 10000 }).catch(() => {});
  const urlPub = ((await ama.locator("#compartir p.nota", { hasText: "/pasaporte/ver/?t=" }).textContent().catch(() => "")) || "").trim();
  caso("activa el enlace público y aparece con Copiar/Compartir", /\/pasaporte\/ver\/\?t=/.test(urlPub) && await ama.locator("#compartir button:has-text('Copiar enlace')").count() === 1, urlPub);
  const vis = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true })).newPage(); vigilar(vis, "pasaporte público");
  await vis.goto(urlPub.replace(/^https?:\/\/[^/]+/, BASE));
  await vis.waitForSelector("text=Pasaporte de café de Amante", { timeout: 10000 }).catch(() => {});
  caso("cualquiera ve el pasaporte compartido (sin comentarios)", await vis.locator("h1", { hasText: "Pasaporte de café de Amante" }).count() === 1 && await vis.locator("text=Muy limpio").count() === 0);
  await vis.screenshot({ path: OUT + "/13-pasaporte-publico-movil.png", fullPage: true });
  await ama.uncheck("#rcp-publico");
  await ama.waitForSelector(".toast:has-text('desactivado')", { state: "attached", timeout: 10000 }).catch(() => {});
  await vis.reload();
  await vis.waitForSelector("text=Pasaporte no disponible", { timeout: 10000 }).catch(() => {});
  caso("al desactivarlo el enlace deja de funcionar", await vis.locator("text=Pasaporte no disponible").count() === 1);
  caso("sello de Loja marcado", await ama.locator(".sello.on[title=Loja]").count() === 1);
  await ama.screenshot({ path: OUT + "/4-mi-pasaporte-movil.png", fullPage: true });

  // Ficha pública
  await ama.goto(copiado.replace(/^https?:\/\/[^/]+/, BASE));
  await ama.waitForSelector("text=Opiniones verificadas");
  caso("ficha pública con promedios y opinión anónima", await ama.locator("text=Cliente anónimo").count() === 1 && (await ama.locator(".kpis b").first().textContent()) === "5");
  await ama.screenshot({ path: OUT + "/5-ficha-local-movil.png", fullPage: true });

  // Negocio canjea el premio
  await neg.click("button[role=tab]:has-text('Canjear premio')");
  await neg.fill("#cj-cod", codPremio);
  await neg.click("form button[type=submit]:has-text('Canjear')");
  await neg.waitForSelector("text=✓ Canjeado");
  caso("el negocio canjea el código de la amante", await neg.locator("text=para Amante").count() === 1);
  await neg.click("button[role=tab]:has-text('Opiniones')");
  await neg.waitForSelector("text=Muy limpio");
  caso("el negocio ve la opinión sin el nombre", await neg.locator("text=Cliente anónimo").count() >= 1);
  await neg.click("button[role=tab]:has-text('Resumen')");
  await neg.waitForSelector("text=Cafés más sellados");
  await neg.screenshot({ path: OUT + "/negocio-resumen-escritorio.png", fullPage: true });

  // Vuelta desde /panel/ tras entrar (flujo de registro)
  await ama.evaluate((v) => sessionStorage.setItem("rc-volver", v), "/pasaporte/sellar/?c=" + codigo);
  await ama.goto(BASE + "/panel/");
  await ama.waitForURL(/\/pasaporte\/sellar\//, { timeout: 15000 }).catch(() => {});
  caso("tras entrar en /panel/ vuelve al QR que estaba sellando", ama.url().includes("/pasaporte/sellar/"), ama.url());

  // Menú: escritorio («Más») y móvil
  const esc = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); vigilar(esc, "escritorio");
  await esc.goto(BASE + "/marketplace/");
  await esc.waitForSelector("header details .rc-menu-pasaporte", { state: "attached", timeout: 15000 }).catch(() => {});
  caso("el menú «Más» incluye «Pasaporte de café · Nuevo»", await esc.locator("header details a.rc-menu-pasaporte[href='/pasaporte/']").count() === 1);
  await esc.goto(BASE + "/");
  await esc.waitForSelector("#rc-pasaporte-portada", { timeout: 20000 }).catch(() => {});
  const orden = await esc.evaluate(() => { const b = document.getElementById("rc-pasaporte-portada"), h = document.getElementById("portada-hero"), c = document.getElementById("rc-comunidad-previa"); if (!b || !h) return false; const yb = b.getBoundingClientRect().top, yh = h.getBoundingClientRect().bottom; return yb >= yh - 2 && (!c || c.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 2); });
  caso("la portada destaca el Pasaporte justo debajo de la portada principal", orden);
  await esc.locator("#rc-pasaporte-portada").scrollIntoViewIfNeeded(); await esc.waitForTimeout(500);
  await esc.locator("#rc-pasaporte-portada").screenshot({ path: OUT + "/9-portada-destacado-escritorio.png" });
  const pubM = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage(); vigilar(pubM, "móvil menú");
  await pubM.goto(BASE + "/");
  await pubM.waitForSelector("#rc-pasaporte-portada .rc-pp-gal img", { timeout: 20000 }).catch(() => {});
  caso("la banda de la portada trae la galería de 4 capturas", await pubM.locator("#rc-pasaporte-portada .rc-pp-gal img").count() === 4);
  await pubM.locator("#rc-pasaporte-portada").scrollIntoViewIfNeeded(); await pubM.waitForTimeout(500);
  await pubM.locator("#rc-pasaporte-portada").screenshot({ path: OUT + "/10-portada-destacado-movil.png" });
  await pubM.click("header button[aria-label='Abrir menú']");
  await pubM.waitForSelector("header a.rc-menu-pasaporte", { timeout: 5000 }).catch(() => {});
  caso("el menú móvil incluye «Pasaporte de café» tras «Servicios»", await pubM.evaluate(() => { const a = document.querySelector("header div.flex-col a.rc-menu-pasaporte"); return !!a && /servicios/.test(a.previousElementSibling && a.previousElementSibling.getAttribute("href") || ""); }));
  await pubM.screenshot({ path: OUT + "/11-menu-movil.png" });

  // /servicios/ y portada
  const pub = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true })).newPage(); vigilar(pub, "público");
  await pub.goto(BASE + "/servicios/");
  await pub.waitForSelector("#rc-pasaporte-servicio", { timeout: 15000 }).catch(() => {});
  caso("/servicios/ muestra la tarjeta del Pasaporte de café (gratis)", await pub.locator("#rc-pasaporte-servicio:has-text('Pasaporte de café')").count() === 1);
  await pub.locator("#rc-pasaporte-servicio").screenshot({ path: OUT + "/6-servicios-tarjeta-movil.png" }).catch(() => {});
  await pub.goto(BASE + "/");
  await pub.waitForSelector(".rc-vp-c3 .rc-vp-item", { timeout: 20000 }).catch(() => {});
  const prim = await pub.locator(".rc-vp-c3 .rc-vp-item").first().textContent().catch(() => "");
  caso("la vista previa de Servicios en la portada empieza por el Pasaporte", /Pasaporte de café/.test(prim || ""), prim);
  const vp = pub.locator(".rc-vp-c3");
  if (await vp.count()) { await vp.scrollIntoViewIfNeeded(); await pub.waitForTimeout(400); await vp.screenshot({ path: OUT + "/7-portada-vista-previa-movil.png" }); }
  await pub.goto(BASE + "/comunidad/");
  await pub.waitForSelector("text=Pasaporte de café", { timeout: 15000 }).catch(() => {});
  caso("Comunidad muestra el aviso «Nuevo en Red Café: Pasaporte de café»", await pub.locator("text=Nuevo en Red Café: Pasaporte de café").count() >= 1);
  await pub.screenshot({ path: OUT + "/8-aviso-comunidad-movil.png" });
} finally {
  await browser.close();
}
const reacts = errores.filter((e) => /#418|#423|#425|hydrat/i.test(e));
caso("sin errores de hidratación de React", reacts.length === 0, reacts.join(" | "));
caso("sin errores de JavaScript", errores.length === 0, errores.join(" | "));
const fallos = RES.filter((r) => !r[1]);
for (const [d, ok, det] of RES) console.log((ok ? "OK   " : "FALLA"), d, ok ? "" : det);
for (const [d, , det] of fallos) console.log("RESUMEN FALLA", d, det);
console.log(`\n${RES.length - fallos.length}/${RES.length} correctos · capturas en ${OUT}`);
process.exit(fallos.length ? 1 : 0);
