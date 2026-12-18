// Plan Siembra 2027 en el navegador (Playwright) contra el servidor real local.
// Sin sesión: la página pide entrar para anotarse. Un vivero (móvil) entra,
// anota su ficha y queda «Registrado»; la administración lo sube a nivel 3;
// una productora (móvil) anota lo que va a sembrar, ve el vivero con su nivel y
// WhatsApp, y le pide plantas; el vivero ve el pedido y lo marca atendido.
// Comprueba la banda compacta de la portada (tras la del pasaporte), la tarjeta
// de /servicios/, el menú y que no haya errores de página.
// Uso: node qa/e2e_plan_siembra_ui.mjs http://127.0.0.1:PUERTO <sitio> <carpeta-capturas> [pass-admin]
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }

const BASE = process.argv[2].replace("127.0.0.1", "localhost").replace(/\/$/, "");
const OUT = process.argv[4] || "/tmp/capturas-siembra";
const PASS_ADMIN = process.argv[5] || "Admin-Prueba-Local-1234";
fs.mkdirSync(OUT, { recursive: true });
const S = Math.random().toString(16).slice(2, 8);
const PASS = "Prueba-" + S + "x9";
const RES = [];
const caso = (d, ok, det = "") => RES.push([d, !!ok, String(det).slice(0, 200)]);
const errores = [];
const TEL = "09" + String(10_000_000 + Math.floor(Math.random() * 89_999_999)); // ficticio, al azar
const MOVIL = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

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
  await page.waitForSelector(".pestanas", { timeout: 15000 });
}
const chip = (page, form, txt) => page.locator(form).locator(".chip", { hasText: txt }).first().click();

const browser = await chromium.launch();
try {
  // ── Vivero (móvil) ──
  const cv = await browser.newContext(MOVIL);
  const pv = await cv.newPage(); vigilar(pv, "vivero");
  await pv.goto(BASE + "/plan-siembra/");
  const emailV = await registrar(pv, "Rosa Vivero", "productor");
  const emailA = await registrar(pv, "Ana Siembra", "productor");
  await pv.goto(BASE + "/plan-siembra/#mio");
  await pv.waitForSelector("#rcp-email");
  caso("sin sesión pide entrar para anotarse", await pv.locator("#ps-app").getByText("necesitas tu cuenta de Red Café").isVisible());
  caso("cobertura muestra las 24 provincias", (await pv.locator("#ps-provincias li").count()) === 24);
  caso("etapa de registros: directorio oculto y etapas visibles", await pv.locator("#directorio").isHidden() && await pv.locator("#etapas").isVisible());
  caso("hereda la cabecera del sitio y la barra de accesos", (await pv.locator("header").first().textContent()).includes("Marketplace") && (await pv.locator("#rc-pestanas").count()) === 1);
  await pv.screenshot({ path: OUT + "/1-sin-sesion-movil.png" });
  await entrar(pv, emailV);
  await pv.click(".pestanas button:has-text('Tengo vivero')");
  await pv.fill("#ps-v-nombre", "Vivero El Cafetal " + S);
  await pv.fill("#ps-v-ruc", "1104567890001");
  await pv.selectOption("#ps-v-prov", "Loja");
  await pv.fill("#ps-v-canton", "Quilanga");
  await pv.fill("#ps-v-alt", "1650");
  await pv.fill("#ps-v-wa", TEL);
  await chip(pv, "#ps-app form", "Sidra"); await chip(pv, "#ps-app form", "Sarchimor 4260"); await chip(pv, "#ps-app form", "Plántula en funda");
  await pv.fill("#ps-v-cap", "5000");
  await pv.fill("#ps-v-precio", "USD 0,45 por planta");
  await pv.fill("#ps-v-guia", "GUIA-" + S);
  await pv.click("#ps-app button[type=submit]");
  caso("sin consentimiento no guarda", await pv.locator("#ps-app .error", { hasText: "Acepta" }).waitFor({ timeout: 8000 }).then(() => true, () => false));
  await pv.check("#ps-v-acepta");
  await pv.click("#ps-app button[type=submit]");
  caso("vivero anotado queda en nivel 1 «Registrado»", await pv.locator("#ps-app .ps-nivtxt", { hasText: "Registrado (sin verificar)" }).waitFor({ timeout: 10000 }).then(() => true, () => false));
  await pv.evaluate(() => document.getElementById("mio").scrollIntoView());
  await pv.screenshot({ path: OUT + "/2-ficha-vivero-movil.png", fullPage: false });

  // ── Administración en /admin/: sube el vivero a nivel 3 y abre la etapa de directorio y pedidos ──
  const ca = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pa = await ca.newPage(); vigilar(pa, "admin");
  pa.on("dialog", (d) => d.accept());
  await pa.goto(BASE + "/");
  const lg = await pa.evaluate(async (p) => (await fetch("/api/auth.php?action=admin_login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pass: p }), credentials: "include" })).json(), PASS_ADMIN);
  caso("admin entra", lg.ok, lg.error);
  const enRegistros = await pa.evaluate(async () => (await fetch("/api/plan-siembra.php?action=listar")).json());
  caso("en registros el directorio público está vacío", enRegistros.data.etapa === "registros" && enRegistros.data.proveedores.length === 0);
  await pa.goto(BASE + "/admin/");
  await pa.waitForSelector("#redcafe-admin-siembra", { timeout: 30000 });
  caso("botón «Plan Siembra (N)» en el admin", (await pa.locator("#redcafe-admin-siembra-ir").textContent()).includes("Plan Siembra (1)"));
  const fichaA = pa.locator("#redcafe-admin-siembra > div", { hasText: "Vivero El Cafetal " + S });
  const txtA = await fichaA.textContent();
  caso("admin ve usuario, RUC y GUIA", txtA.includes("Rosa Vivero") && txtA.includes("1104567890001") && txtA.includes("GUIA-" + S), txtA);
  await fichaA.locator("select").first().selectOption("3");
  await fichaA.locator("input").fill("Visita 20-ene-2027");
  await fichaA.locator("button:has-text('Guardar')").click();
  await pa.locator("#redcafe-admin-siembra").getByText("Nivel 3: Vivero verificado Red Café").waitFor({ timeout: 10000 });
  await pa.locator("#redcafe-admin-siembra button:has-text('Abrir directorio y pedidos')").click();
  await pa.locator("#redcafe-admin-siembra button:has-text('Volver a solo registros')").waitFor({ timeout: 10000 });
  await pa.locator("#redcafe-admin-siembra").scrollIntoViewIfNeeded();
  await pa.screenshot({ path: OUT + "/3-admin-escritorio.png" });
  const pub = await pa.evaluate(async () => (await fetch("/api/plan-siembra.php?action=listar", { credentials: "omit" })).json());
  const mio = pub.data.proveedores.find((p) => p.nombre.endsWith(S));
  caso("etapa abierta: nivel 3 público, sin RUC ni WhatsApp sin sesión", mio && mio.nivel === 3 && !mio.ruc && !mio.whatsapp, JSON.stringify(mio));
  // sin sesión de administración no se puede poner nivel
  const intruso = await pv.evaluate(async (id) => (await fetch("/api/plan-siembra.php?action=admin_nivel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, nivel: 4 }), credentials: "include" })).json(), mio && mio.id);
  caso("un usuario no puede ponerse nivel", !intruso.ok);

  // ── Productora (móvil) ──
  const cc = await browser.newContext(MOVIL);
  const pc = await cc.newPage(); vigilar(pc, "productora");
  await pc.goto(BASE + "/plan-siembra/#mio");
  await pc.waitForSelector("#rcp-email");
  await entrar(pc, emailA);
  await pc.selectOption("#ps-i-prov", "Loja");
  await pc.fill("#ps-i-alt", "1700");
  await pc.fill("#ps-i-pl", "3000");
  await chip(pc, "#ps-app form", "Sidra");
  await pc.selectOption("#ps-i-mes", "febrero");
  await pc.click("#ps-app button[type=submit]");
  await pc.locator("#ps-app h3", { hasText: "Lo que voy a sembrar" }).waitFor({ timeout: 10000 });
  caso("intención de siembra guardada", true);
  await pc.screenshot({ path: OUT + "/4-voy-a-sembrar-movil.png" });
  const cif = await pc.locator("#ps-cifras").textContent();
  caso("cifras: 1 vivero y plantas pedidas", /1\s*vivero anotado/.test(cif) && /3[.,]?000\s*plantas/.test(cif), cif);
  await pc.selectOption("#ps-f-prov", "Loja");
  const tar = pc.locator("#ps-lista .ps-viv", { hasText: "Vivero El Cafetal " + S });
  await tar.waitFor({ timeout: 10000 });
  caso("con sesión ve WhatsApp y nivel del vivero", await tar.locator("a:has-text('WhatsApp')").isVisible() && (await tar.textContent()).includes("Vivero verificado Red Café"));
  await tar.locator("button:has-text('Pedir plantas')").click();
  await tar.locator(".ps-pedir input[type=number]").fill("500");
  await tar.locator(".ps-pedir select").first().selectOption("sidra");
  await tar.locator("button:has-text('Enviar pedido')").click();
  await tar.getByText("Pedido enviado").waitFor({ timeout: 10000 });
  caso("pedido enviado con enlace de WhatsApp", new RegExp("wa\\.me/593" + TEL.slice(1) + "\\?text=").test(await tar.locator("a:has-text('Escribirle por WhatsApp')").getAttribute("href")));
  await tar.scrollIntoViewIfNeeded();
  await pc.screenshot({ path: OUT + "/5-pedido-movil.png" });
  await pc.evaluate(() => document.getElementById("cobertura").scrollIntoView());
  await pc.screenshot({ path: OUT + "/6-cobertura-movil.png" });

  // ── El vivero ve el pedido ──
  await pv.reload();
  await pv.waitForSelector(".pestanas");
  await pv.click(".pestanas button:has-text('Pedidos')");
  const ped = pv.locator("#ps-app .caja", { hasText: "500 plantas de Sidra" });
  caso("el vivero recibe el pedido", await ped.isVisible());
  await ped.locator("button:has-text('Marcar atendido')").click();
  await pv.locator("#ps-app .etq", { hasText: "Atendido" }).waitFor({ timeout: 8000 });
  caso("el vivero marca atendido", true);

  // ── Portada, servicios y menú ──
  const cp = await browser.newContext(MOVIL);
  const pp = await cp.newPage(); vigilar(pp, "portada");
  await pp.goto(BASE + "/");
  await pp.waitForSelector("#rc-siembra-portada", { timeout: 25000 });
  const orden = await pp.evaluate(() => { const s = document.getElementById("rc-siembra-portada"); return [s.previousElementSibling && s.previousElementSibling.id, Math.round(s.getBoundingClientRect().height)]; });
  caso("banda Siembra va tras la del pasaporte", orden[0] === "rc-pasaporte-portada", orden[0]);
  caso("banda Siembra compacta en móvil (< 200 px)", orden[1] < 200, orden[1] + " px");
  await pp.addStyleTag({ content: "*{animation:none!important;transition:none!important}" });
  await pp.evaluate(() => document.getElementById("rc-siembra-portada").scrollIntoView({ block: "center" }));
  await pp.waitForTimeout(400);
  await pp.screenshot({ path: OUT + "/7-portada-movil.png" });
  const pd = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); vigilar(pd, "escritorio");
  await pd.goto(BASE + "/");
  await pd.waitForSelector("#rc-siembra-portada", { timeout: 25000 });
  await pd.addStyleTag({ content: "*{animation:none!important;transition:none!important}" });
  await pd.evaluate(() => document.getElementById("rc-siembra-portada").scrollIntoView({ block: "center" }));
  await pd.waitForTimeout(400);
  caso("banda Siembra compacta en escritorio (< 160 px)", (await pd.evaluate(() => document.getElementById("rc-siembra-portada").getBoundingClientRect().height)) < 160);
  await pd.screenshot({ path: OUT + "/8-portada-escritorio.png" });
  await pd.goto(BASE + "/servicios/");
  await pd.waitForSelector("#rc-siembra-servicio", { timeout: 25000 });
  caso("tarjeta en /servicios/", true);
  caso("enlace en el menú", (await pd.locator("header a.rc-menu-siembra").count()) > 0);
} catch (e) {
  caso("excepción", false, e.stack || e.message);
} finally {
  await browser.close();
}
caso("sin errores de página", !errores.length, errores.join(" | "));
let mal = 0;
for (const [d, ok, det] of RES) { if (!ok) mal++; console.log((ok ? "OK  " : "FALLA ") + d + (det && !ok ? " → " + det : "")); }
console.log(`${RES.length - mal}/${RES.length} casos bien`);
process.exit(mal ? 1 : 0);
