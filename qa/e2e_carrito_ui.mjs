// Carrito en el navegador contra el servidor real: añade TODO lo que ofrece el
// Marketplace (cafés y servicios), revisa el cajón y envía el pedido.
// Uso: node qa/e2e_carrito_ui.mjs http://localhost:PUERTO credenciales.json carpeta-capturas
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const [BASE, CRED, OUT] = process.argv.slice(2);
const cred = JSON.parse(fs.readFileSync(CRED, "utf8"));
const fallos = [];
const caso = (d, ok, det = "") => { console.log((ok ? "OK    " : "FALLA ") + d + (ok ? "" : " " + det)); if (!ok) fallos.push(d); };

const b = await chromium.launch();
for (const [nombre, opts] of [["movil", devices["iPhone 13"]], ["escritorio", { viewport: { width: 1280, height: 860 } }]]) {
  const ctx = await b.newContext(opts);
  const page = await ctx.newPage();
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  const r = await page.request.post(BASE + "/api/auth.php?action=login", { data: { email: cred.email, pass: cred.pass }, headers: { Origin: BASE } });
  const me = (await r.json()).data?.user;
  await page.addInitScript((u) => { localStorage.setItem("redcafe_sesion", JSON.stringify(u)); sessionStorage.setItem("redcafe-aviso-pedidos", "2026-10-23"); localStorage.removeItem("redcafe-carrito-v1"); }, me);
  const lotes = (await (await page.request.get(BASE + "/api/lotes.php?action=list")).json()).data.lotes;
  const servs = (await (await page.request.get(BASE + "/api/marketplace-servicios.php?action=list")).json()).data.servicios;
  const comprables = lotes.filter((l) => !(l.ejemplo || l.demo) && l.disponibilidad !== "agotado" && (l.productor_id || l.published_by) !== me.id);
  await page.goto(BASE + "/marketplace/", { waitUntil: "networkidle" });
  await page.waitForSelector(".rc-anadir", { timeout: 20000 });
  await page.evaluate(() => localStorage.removeItem("redcafe-carrito-v1"));
  // Al abrir: «Todos» muestra cafés y servicios juntos; las pestañas filtran.
  caso(`${nombre}: abre en «Todos»`, (await page.locator('[data-redcafe-tab="todos"].bg-coffee-900').count()) === 1);
  const botonesLote = page.locator('.rc-anadir[data-rc-tipo="lote"]');
  const botonesServ = page.locator('.rc-anadir[data-rc-tipo="servicio"]');
  await page.waitForTimeout(800);
  caso(`${nombre}: un «Comprar» por café comprable (${comprables.length})`, (await botonesLote.count()) === comprables.length, await botonesLote.count());
  const propios = servs.filter((s) => (s.proveedor_id || s.owner_id) === me.id).length;
  caso(`${nombre}: un botón por servicio en «Todos» (${servs.length - propios})`, (await botonesServ.count()) === servs.length - propios, await botonesServ.count());
  const rotulos = await page.locator(".rc-anadir span").allTextContents();
  caso(`${nombre}: rótulos «Comprar» o «Solicitar»`, rotulos.every((t) => t === "Comprar" || t === "Solicitar") && rotulos.includes("Comprar"), rotulos.join(","));
  const contactarVisibles = await page.locator("article:has(.rc-anadir)").evaluateAll((as) => as.filter((a) => [...a.querySelectorAll(".redcafe-contactar, [data-solicitar-servicio], a.btn-primary")].some((x) => x.offsetParent !== null)).length);
  caso(`${nombre}: ya no se ve «Contactar» ni «Solicitar servicio» donde está «Comprar»`, contactarVisibles === 0, contactarVisibles);
  const agotados = lotes.filter((l) => l.disponibilidad === "agotado").map((l) => l.id);
  for (const id of agotados) caso(`${nombre}: sin «Comprar» en lote agotado`, (await page.locator(`article[data-redcafe-api-lote="${id}"] .rc-anadir`).count()) === 0);
  if (nombre === "movil") await page.screenshot({ path: `${OUT}/${nombre}-todos.png` });
  await page.locator('[data-redcafe-tab="lotes"]').first().click(); await page.waitForTimeout(700);
  caso(`${nombre}: pestaña Cafés filtra (sin servicios)`, (await botonesServ.count()) === 0 && (await botonesLote.count()) === comprables.length);
  await page.locator('[data-redcafe-tab="servicios"]').first().click(); await page.waitForTimeout(700);
  caso(`${nombre}: pestaña Servicios filtra (sin cafés)`, (await botonesLote.count()) === 0 && (await botonesServ.count()) === servs.length - propios);
  await page.locator('[data-redcafe-tab="todos"]').first().click(); await page.waitForTimeout(900);
  for (let i = 0; i < (await botonesLote.count()); i++) { const bt = botonesLote.nth(i); await bt.evaluate((e) => e.scrollIntoView({ block: "center" })); await bt.click(); await page.waitForTimeout(150); }
  for (let i = 0; i < (await botonesServ.count()); i++) { const bt = botonesServ.nth(i); await bt.evaluate((e) => e.scrollIntoView({ block: "center" })); await bt.click(); await page.waitForTimeout(150); }
  if (nombre === "movil") await page.screenshot({ path: `${OUT}/${nombre}-servicios.png` });
  const enCarrito = await page.evaluate(() => JSON.parse(localStorage.getItem("redcafe-carrito-v1") || "[]"));
  caso(`${nombre}: todo quedó en el carrito`, enCarrito.length === comprables.length + (await botonesServ.count()), enCarrito.length);
  await page.click(".rc-carrito-fab");
  await page.waitForTimeout(1500);
  const lineas = await page.locator(".rc-carrito-linea").count();
  caso(`${nombre}: el cajón muestra todas las líneas`, lineas === enCarrito.length, lineas);
  await page.screenshot({ path: `${OUT}/${nombre}-carrito.png` });
  await page.locator(".rc-carrito-cuerpo").evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.screenshot({ path: `${OUT}/${nombre}-carrito-final.png` });
  await page.click(".rc-carrito-pie .rc-carrito-enviar");
  await page.waitForSelector(".rc-carrito-ok", { timeout: 20000 });
  const grupos = await page.locator(".rc-carrito-cuerpo .rc-carrito-grupo").count();
  const vendedores = new Set(enCarrito.map((x) => x.vendedor_id)).size;
  caso(`${nombre}: un pedido por vendedor (${vendedores})`, grupos === vendedores, grupos);
  caso(`${nombre}: botón de WhatsApp por vendedor`, (await page.locator(".rc-carrito-wa").count()) === vendedores);
  await page.screenshot({ path: `${OUT}/${nombre}-enviado.png` });
  caso(`${nombre}: carrito vacío tras enviar`, (await page.evaluate(() => localStorage.getItem("redcafe-carrito-v1"))) === "[]");
  caso(`${nombre}: sin errores de React`, errores.length === 0, errores.join(" | "));
  await ctx.close();
}
await b.close();
console.log(fallos.length ? `\n${fallos.length} fallos` : "\nTodo correcto");
process.exit(fallos.length ? 1 : 0);
