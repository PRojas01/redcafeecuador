// Port de api/pedidos.php (versión corregida: total calculado por el
// servidor, existencias, proveedor del catálogo, sin entregar cancelados).
import { fail, type Ctx, type Modulo } from "../lib/http.js";
import { listar, mutar, type Doc } from "../lib/docs.js";
import { cupo } from "../lib/seguridad.js";
import { filtroVisible, requiereUsuario, tieneRol, usuarioActual } from "../lib/usuarios.js";
import { AVISO_PAGOS_VERSION, nombreMiembro, notificar, notificarAdmins, registrarActividad } from "../lib/avisos.js";
import { enviarCorreo } from "../lib/correo.js";
import { db } from "../lib/db.js";
import { bool, cortar, int, num, nowIso, str, textoEntrada, today, whatsappDigitos } from "../lib/util.js";
import { esSiembra, lotesTodos } from "./lotes.js";
import { INTERMEDIACION } from "./marketplace-servicios.js";

const ESTADOS = ["Solicitado", "Aceptado", "En camino", "Entregado"];
const plata = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function usuarioOAdmin(ctx: Ctx): Promise<Doc> {
  const u = await usuarioActual(ctx);
  if (u) return u;
  if (ctx.ses.d.admin) return { id: "admin", nombre: "Administración", rol: "admin", roles: ["admin"] };
  fail("No autenticado.", 401);
}

function aviso(i: Doc) {
  const ok = bool(i.aviso_aceptado ?? false);
  return { aviso_aceptado: ok, aviso_aceptado_at: ok ? nowIso() : "", aviso_version: AVISO_PAGOS_VERSION };
}

/** Repara números repetidos y asigna el siguiente, dentro del bloqueo. */
function conNumero(todos: Doc[], p: Doc): Doc[] {
  const vistos = new Set<number>();
  let max = todos.reduce((m, t) => Math.max(m, int(t.nro)), 0);
  for (const t of todos) {
    const n = int(t.nro);
    if (n > 0 && !vistos.has(n)) { vistos.add(n); continue; }
    t.nro_anterior = n;
    t.nro = ++max;
    vistos.add(t.nro);
  }
  p.nro = max + 1;
  return [...todos, p];
}

/* ── Carrito ───────────────────────────────────────────────────────
   Varios lotes y servicios en un solo envío. El servidor recalcula todo
   (título, precio, existencias y vendedor salen del catálogo) y crea UN
   pedido por vendedor, con sus líneas en «items». Así cada propietario ve
   solo lo suyo en su panel y recibe su propio mensaje de WhatsApp. */
const MAX_LINEAS = 100;
const RED_WA = process.env.REDCAFE_WHATSAPP || "593968641376";
const RED_IDS = ["redcafe", "redcafe_admin", "admin"];

type Linea = {
  tipo: "lote" | "servicio"; id: string; titulo: string; detalle: string; cantidad: number; unidad: string;
  precio: number; subtotal: number; vendedor_id: string; vendedor: string; gratis?: boolean;
};

/** «3 sacos», «2 fundas 340 g», «1 muestra»: plural en la primera palabra. */
function unidadTxt(n: number, u: string): string {
  if (n === 1) return `${n} ${u}`;
  const [w, ...resto] = u.split(" ");
  const pl = w.endsWith("s") ? w : /[aeiou]$/i.test(w) ? w + "s" : w + "es";
  return [n, pl, ...resto].join(" ");
}

function lineaLote(l: Doc, cantidad: number, u: Doc): Linea {
  if (l.ejemplo || l.demo) fail(`«${str(l.finca) || "Lote"}» es un lote de demostración: quítalo del carrito.`, 422);
  const vendedorId = str(l.productor_id) || str(l.published_by);
  if (vendedorId && vendedorId === u.id) fail("No puedes pedir tu propio lote: quítalo del carrito.", 422);
  const terminado = str(l.categoria ?? "verde") === "terminado";
  const porUnidad = terminado || esSiembra(l);
  const existencias = porUnidad ? num(l.unidades) : num(l.stockSacos) + num(l.stockQuintales);
  const finca = cortar(str(l.finca || l.productor).trim(), 200) || "Lote";
  if (str(l.disponibilidad).toLowerCase() === "agotado" || existencias <= 0) fail(`El café de ${finca} está agotado: quítalo del carrito.`, 409);
  if (cantidad > existencias) fail(`De ${finca} solo hay ${existencias} ${porUnidad ? "unidades" : "sacos"}.`, 422);
  // Café verde: por saco; si solo tiene precio por quintal, por quintal (como la tarjeta).
  const porQuintal = !porUnidad && !(num(l.precioSaco) > 0) && num(l.precioQuintal) > 0;
  const precio = porUnidad ? num(l.precioUnidad) : porQuintal ? num(l.precioQuintal) : num(l.precioSaco);
  const titulo = cortar((terminado
    ? [str(l.variedad) || "Café", str(l.tueste) ? "tueste " + str(l.tueste) : ""]
    : [str(l.variedad) || "Café", str(l.proceso)]).filter(Boolean).join(" · "), 120);
  // Tostado: «unidad de 340 g» (el peso es la presentación que muestra la tarjeta).
  const g = num(l.pesoGramos);
  const peso = g > 0 ? (g >= 1000 ? (g / 1000).toFixed(g % 1000 ? 1 : 0) + " kg" : g + " g") : "";
  const unidad = terminado ? (peso ? "unidad de " + peso : "unidad") : esSiembra(l) ? (str(l.estado).trim().toLowerCase() === "semilla" ? "semilla" : "planta") : porQuintal ? "quintal" : "saco";
  return {
    tipo: "lote", id: str(l.id), titulo, detalle: finca, cantidad, unidad, precio: precio > 0 ? precio : 0,
    subtotal: precio > 0 ? Math.round(precio * cantidad * 100) / 100 : 0, vendedor_id: vendedorId || "redcafe",
    vendedor: cortar(str(l.productor).trim(), 200) || finca,
  };
}

async function contactoVendedor(id: string): Promise<{ nombre: string; email: string; wa: string }> {
  if (RED_IDS.includes(id)) return { nombre: "Red Café Ecuador", email: "", wa: whatsappDigitos(RED_WA) };
  const d = await db.usuario.findUnique({ where: { id }, select: { nombre: true, email: true, whatsapp: true, telefono: true } });
  return { nombre: d?.nombre ?? "", email: d?.email ?? "", wa: d ? whatsappDigitos(d.whatsapp || d.telefono) : "" };
}

/** «Envío incluido» desde el monto; si no, aparte y a coordinar (sin tarifa inventada). */
export function textoEnvio(total: number, desde: number): string {
  return total >= desde ? `incluido (pedido desde $${plata(desde)})` : `aparte, a coordinar con el vendedor (incluido desde $${plata(desde)})`;
}

export function mensajeCarrito(p: Doc, comprador: string): string {
  const items = (p.items as Linea[]) ?? [];
  const lineas = items.map((it) => `• ${unidadTxt(it.cantidad, it.unidad)} de ${it.titulo}${it.tipo === "lote" ? " (" + it.detalle + ")" : ""}` +
    (it.subtotal > 0 ? ` — $${plata(it.subtotal)}` : it.gratis ? " — gratis" : " — precio a convenir"));
  return [
    `Hola ${str(p.vendedor)}, soy ${comprador}. Te hice el pedido #${p.nro} en Red Café Ecuador:`,
    ...lineas,
    num(p.total) > 0 ? `Total: $${plata(num(p.total))}${p.precio_a_convenir ? " + lo que quede a convenir" : ""}` : "Total: a convenir",
    p.envio ? `Envío: ${str(p.envio)}` : "",
    p.nota ? `Nota: ${str(p.nota)}` : "",
    "Lo tienes también en tu panel: https://redcafeecuador.com/panel/",
  ].filter(Boolean).join("\n");
}

const acciones: Modulo["acciones"] = {
  async list(ctx) {
    const u = await usuarioOAdmin(ctx);
    const todos = await listar("pedidos");
    if (tieneRol(ctx, u, "admin")) return { pedidos: [...todos].reverse() };
    const mios = todos.filter((p) => [p.solicitante_id, p.productor_id, p.proveedor_id, p.vendedor_id].includes(u.id));
    return { pedidos: mios.reverse() };
  },

  async create(ctx) {
    const u = await requiereUsuario(ctx);
    if (!(await cupo(ctx, "pedido_create", 30, 3600))) fail("Demasiados pedidos seguidos. Vuelve a intentarlo en una hora.", 429);
    const i = ctx.in;
    const loteId = textoEntrada(i.loteId, 60);
    const sacos = num(i.sacos);
    const totalCliente = num(i.total);
    if (sacos <= 0 || sacos > 10000) fail("Cantidad de sacos inválida.", 422);
    if (totalCliente < 0 || totalCliente > 1000000) fail("Total inválido.", 422);
    let origenRol = "comprador";
    for (const r of ["vendedor", "bar", "barista"]) if (tieneRol(ctx, u, r)) { origenRol = r; break; }

    const lote = loteId ? (await lotesTodos()).find((l) => l.id === loteId) : undefined;
    const visible = await filtroVisible(ctx);
    if (!lote || lote.oculto || !visible(lote)) fail("Ese lote ya no está disponible.", 404);
    if (lote.ejemplo || lote.demo) fail("Este es un lote de demostración: no se puede pedir. Mira los lotes publicados por productores de la Red.", 422);
    const productorId = str(lote.productor_id) || str(lote.published_by);
    if (productorId && productorId === u.id) fail("No puedes hacer un pedido de tu propio lote.", 422);

    // Cantidad y precio los decide el lote. total = sacos × precioSaco (o por unidad); 0 = a convenir.
    const porUnidad = str(lote.categoria ?? "verde") === "terminado" || esSiembra(lote);
    const existencias = porUnidad ? num(lote.unidades) : num(lote.stockSacos) + num(lote.stockQuintales);
    if (str(lote.disponibilidad).toLowerCase() === "agotado" || existencias <= 0) fail("Este lote está agotado. Escribe al vendedor para preguntar por el próximo.", 409);
    if (sacos > existencias) fail(`Solo hay ${existencias} ${porUnidad ? "unidades" : "sacos"} disponibles.`, 422);
    const precio = porUnidad ? num(lote.precioUnidad) : num(lote.precioSaco);
    const total = precio > 0 ? Math.round(precio * sacos * 100) / 100 : 0;
    const finca = cortar(str(lote.finca).trim(), 200);
    const productor = cortar(str(lote.productor).trim(), 200);

    const p: Doc = {
      nro: 0, loteId, finca, productor, productor_id: productorId, sacos, total,
      precio_a_convenir: total <= 0, estado: "Solicitado", fecha: today(), origenRol,
      solicitante: u.nombre, solicitante_id: u.id, created_at: nowIso(), ...aviso(i),
    };
    await mutar("pedidos", (todos) => conNumero(todos, p));
    await mutar("lotes", (ls) => ls.map((l) => (l.id === loteId ? { ...l, confirmacion_pendiente: true, ultimo_contacto: nowIso() } : l)));

    await notificar(productorId, "pedido", `Nuevo pedido #${p.nro} de ${u.nombre}`,
      `${sacos}${porUnidad ? " unidad(es)" : " saco(s)"} de ${finca}${total > 0 ? " por $" + plata(total) : " (precio a convenir)"}. Revísalo en tu panel.`, "/panel/");
    const resumen = `${sacos}${porUnidad ? " unidad(es)" : " saco(s)"} de ${finca}${total > 0 ? " por $" + plata(total) : " (precio a convenir)"}`;
    await notificar(u.id, "pedido", `Tu pedido #${p.nro} quedó enviado`, `${resumen}. El vendedor lo revisará; sigue su estado en tu panel.`, "/panel/");
    await notificarAdmins("pedido", `Nueva compra de lote #${p.nro}`, `${u.nombre} pidió ${resumen}.`, "/admin/", [u.id, productorId]);
    await registrarActividad(ctx, "pedido-creado", {
      objeto_tipo: "pedido", objeto_id: String(p.nro), ref: "#" + p.nro, detalle: `${sacos} saco(s) de ${finca}`, monto: total,
      contraparte: productor || (await nombreMiembro(productorId)),
    });
    if (productorId) {
      const dest = await db.usuario.findUnique({ where: { id: productorId }, select: { email: true, nombre: true } });
      if (dest) await enviarCorreo("pedido", dest.email, { nombre: dest.nombre, nro: String(p.nro), cliente: u.nombre, total: total > 0 ? "$" + plata(total) : "A convenir" });
    }
    return { pedido: p };
  },

  async create_service(ctx) {
    const u = await requiereUsuario(ctx);
    if (!(await cupo(ctx, "pedido_servicio", 30, 3600))) fail("Demasiadas solicitudes de servicio seguidas. Vuelve a intentarlo en una hora.", 429);
    const i = ctx.in;
    const servicioId = textoEntrada(i.servicioId ?? i.servicio_id, 120);
    let titulo = "";
    const cantidad = Math.max(1, Math.min(1000, int(i.cantidad ?? 1)));
    if (!servicioId) fail("Servicio inválido.", 422);

    // Título y precio salen del catálogo; solo se admite la ruta oficial del chat.
    const visible = await filtroVisible(ctx);
    const tercero = (await listar("servicios-terceros")).find((s) => str(s.id) === servicioId && !s.oculto && visible(s));
    let proveedorId: string, proveedor: string, precioUnit = 0;
    if (tercero) {
      proveedorId = str(tercero.proveedor_id ?? tercero.owner_id);
      if (proveedorId === u.id) fail("No puedes solicitar tu propio servicio.", 422);
      proveedor = str(tercero.proveedor);
      titulo = cortar(str(tercero.titulo), 120);
      precioUnit = num(tercero.precio);
    } else {
      // La intermediación es un servicio oficial fijo: no siempre está guardado en «servicios».
      const oficial = (await listar("servicios")).find((s) => str(s.id) === servicioId)
        ?? (servicioId === str(INTERMEDIACION.id) ? INTERMEDIACION : undefined);
      if (!oficial || oficial.oculto || !visible(oficial)) fail("Servicio no encontrado.", 404);
      titulo = cortar(str(oficial.nombre), 120); precioUnit = num(oficial.precio);
      // «redcafe» (marketplace) o «redcafe_admin» (catálogo antiguo): el chat del admin depende de ello.
      proveedorId = str(oficial.proveedor_id) || (i.proveedorId === "redcafe_admin" ? "redcafe_admin" : "redcafe");
      proveedor = "Red Café Ecuador";
    }
    if ([...titulo].length < 2) fail("Servicio inválido.", 422);
    const total = precioUnit > 0 ? Math.round(precioUnit * cantidad * 100) / 100 : 0;
    const p: Doc = {
      nro: 0, tipo: "servicio", servicioId, servicio: titulo, proveedor, proveedor_id: proveedorId, cantidad, total,
      estado: "Solicitado", fecha: today(), origenRol: u.rol ?? "", solicitante: u.nombre, solicitante_id: u.id, created_at: nowIso(), ...aviso(i),
    };
    await mutar("pedidos", (todos) => conNumero(todos, p));
    if (proveedorId === "redcafe" || proveedorId === "redcafe_admin") {
      await notificarAdmins("pedido", `Nueva solicitud de servicio #${p.nro} de ${u.nombre}`, `${titulo} · ${cantidad} unidad(es).`, "/admin/");
    } else {
      await notificar(proveedorId, "pedido", `Nueva solicitud #${p.nro} de ${u.nombre}`, `${titulo} · ${cantidad} unidad(es). Revísala en tu panel.`, "/panel/");
    }
    await registrarActividad(ctx, "servicio-solicitado", { objeto_tipo: "pedido", objeto_id: String(p.nro), ref: "#" + p.nro, detalle: titulo, monto: total, contraparte: proveedor });
    return { pedido: p };
  },

  /** Carrito: varios lotes y servicios; un pedido por vendedor. */
  async create_carrito(ctx) {
    const u = await requiereUsuario(ctx);
    if (!(await cupo(ctx, "pedido_carrito", 15, 3600))) fail("Demasiados pedidos seguidos. Vuelve a intentarlo en una hora.", 429);
    const entrada = Array.isArray(ctx.in.items) ? (ctx.in.items as unknown[]) : [];
    if (entrada.length === 0) fail("Tu carrito está vacío.", 422);
    if (entrada.length > MAX_LINEAS) fail(`Máximo ${MAX_LINEAS} productos por pedido.`, 422);
    const nota = textoEntrada(ctx.in.nota, 500, true).trim();

    // Una línea por producto: si llega repetido se suman las cantidades.
    const pedidasMap = new Map<string, { tipo: "lote" | "servicio"; id: string; cantidad: number }>();
    for (const bruto of entrada) {
      const x = (bruto && typeof bruto === "object" ? bruto : {}) as Doc;
      const tipo = str(x.tipo) === "servicio" ? "servicio" : str(x.tipo) === "lote" ? "lote" : "";
      const id = textoEntrada(x.id, 120);
      const cantidad = num(x.cantidad);
      if (!tipo || !id) fail("Hay un producto inválido en el carrito.", 422);
      if (!(cantidad > 0) || cantidad > 10000) fail("Cantidad inválida en el carrito.", 422);
      const k = tipo + ":" + id;
      const prev = pedidasMap.get(k);
      pedidasMap.set(k, { tipo: tipo as "lote" | "servicio", id, cantidad: (prev?.cantidad ?? 0) + cantidad });
    }

    const visible = await filtroVisible(ctx);
    const pideLotes = [...pedidasMap.values()].some((x) => x.tipo === "lote");
    const pideServicios = [...pedidasMap.values()].some((x) => x.tipo === "servicio");
    const lotes = pideLotes ? await lotesTodos() : [];
    const terceros = pideServicios ? await listar("servicios-terceros") : [];
    const oficiales = pideServicios ? await listar("servicios") : [];
    const lineas: Linea[] = [];
    // Número de pedidos propio de un café o servicio (Legacy: cafés y tueste a un número, cursos a otro).
    const waLinea = new Map<Linea, string>();
    // Envío aparte e incluido desde un monto (cafés de Legacy: 100 USD).
    const envioLinea = new Map<Linea, number>();
    for (const it of pedidasMap.values()) {
      if (it.tipo === "lote") {
        const l = lotes.find((x) => str(x.id) === it.id);
        if (!l || l.oculto || !visible(l)) fail("Un café del carrito ya no está disponible: quítalo y vuelve a intentarlo.", 404);
        lineas.push(lineaLote(l, it.cantidad, u));
        if (str(l.whatsapp_pedidos)) waLinea.set(lineas[lineas.length - 1], whatsappDigitos(str(l.whatsapp_pedidos)));
        if (num(l.envio_gratis_desde) > 0) envioLinea.set(lineas[lineas.length - 1], num(l.envio_gratis_desde));
        continue;
      }
      const cantidad = Math.max(1, Math.min(1000, Math.round(it.cantidad)));
      const tercero = terceros.find((s) => str(s.id) === it.id && !s.oculto && visible(s));
      if (tercero) {
        const vid = str(tercero.proveedor_id ?? tercero.owner_id);
        if (vid === u.id) fail("No puedes solicitar tu propio servicio: quítalo del carrito.", 422);
        const gratis = !!tercero.gratis || tercero.plan === "gratis" || tercero.tipo_plan === "gratis";
        const precio = gratis ? 0 : num(tercero.precio);
        lineas.push({ tipo: "servicio", id: it.id, titulo: cortar(str(tercero.titulo), 120), detalle: "", cantidad,
          unidad: cortar(str(tercero.unidad), 40) || "servicio", precio, subtotal: precio > 0 ? Math.round(precio * cantidad * 100) / 100 : 0,
          vendedor_id: vid || "redcafe", vendedor: cortar(str(tercero.proveedor), 200), ...(gratis ? { gratis: true } : {}) });
        if (str(tercero.whatsapp_pedidos)) waLinea.set(lineas[lineas.length - 1], whatsappDigitos(str(tercero.whatsapp_pedidos)));
        continue;
      }
      const oficial = oficiales.find((s) => str(s.id) === it.id) ?? (it.id === str(INTERMEDIACION.id) ? INTERMEDIACION : undefined);
      if (!oficial || oficial.oculto || !visible(oficial)) fail("Un servicio del carrito ya no está disponible: quítalo y vuelve a intentarlo.", 404);
      const gratis = !!oficial.gratis || (num(oficial.precio) <= 0 && /gratis/i.test(str(oficial.unidad)));
      const precio = gratis ? 0 : num(oficial.precio);
      lineas.push({ tipo: "servicio", id: it.id, titulo: cortar(str(oficial.nombre ?? oficial.titulo), 120), detalle: "Red Café Ecuador", cantidad,
        unidad: cortar(str(oficial.unidad), 40) || "servicio", precio, subtotal: precio > 0 ? Math.round(precio * cantidad * 100) / 100 : 0,
        vendedor_id: "redcafe", vendedor: "Red Café Ecuador", ...(gratis ? { gratis: true } : {}) });
    }

    // Un pedido por vendedor, con todas sus líneas.
    // Un pedido por vendedor y número de WhatsApp: el número propio de una línea manda sobre el del perfil.
    const grupos = new Map<string, Linea[]>();
    for (const l of lineas) { const k = l.vendedor_id + "|" + (waLinea.get(l) ?? ""); grupos.set(k, [...(grupos.get(k) ?? []), l]); }
    const carritoId = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let origenRol = "comprador";
    for (const r of ["vendedor", "bar", "barista"]) if (tieneRol(ctx, u, r)) { origenRol = r; break; }
    const nuevos: Doc[] = [];
    const contactos = new Map<string, Awaited<ReturnType<typeof contactoVendedor>>>();
    const clavesNuevos: string[] = [];
    for (const [clave, items] of grupos) {
      const vid = items[0].vendedor_id, waPropio = waLinea.get(items[0]) ?? "";
      const contacto = { ...(await contactoVendedor(vid)) };
      if (waPropio) contacto.wa = waPropio;
      contactos.set(clave, contacto);
      clavesNuevos.push(clave);
      const total = Math.round(items.reduce((t, i) => t + i.subtotal, 0) * 100) / 100;
      const envioDesde = Math.max(0, ...items.map((i) => envioLinea.get(i) ?? 0));
      const conLotes = items.some((i) => i.tipo === "lote");
      const conServ = items.some((i) => i.tipo === "servicio");
      const vendedor = contacto.nombre || items[0].vendedor;
      const resumen = items.length === 1 ? items[0].titulo + (items[0].tipo === "lote" ? " · " + items[0].detalle : "") : `${items.length} productos: ` + items.map((i) => i.titulo).join(", ");
      nuevos.push({
        nro: 0, tipo: "carrito", carrito_id: carritoId, items, vendedor, vendedor_id: vid,
        finca: cortar(resumen, 200),
        ...(conLotes ? { productor_id: vid, productor: vendedor, loteId: items.find((i) => i.tipo === "lote")!.id } : {}),
        ...(conServ ? { proveedor_id: vid, proveedor: vendedor } : {}),
        sacos: items.filter((i) => i.tipo === "lote").reduce((t, i) => t + i.cantidad, 0),
        cantidad: items.reduce((t, i) => t + i.cantidad, 0),
        total, precio_a_convenir: items.some((i) => i.subtotal <= 0 && !i.gratis), nota,
        ...(envioDesde > 0 ? { envio: textoEnvio(total, envioDesde) } : {}),
        estado: "Solicitado", fecha: today(), origenRol, solicitante: u.nombre, solicitante_id: u.id, created_at: nowIso(), ...aviso(ctx.in),
      });
    }
    await mutar("pedidos", (todos) => {
      let lista = todos;
      for (const p of nuevos) lista = conNumero(lista, p);
      return lista;
    });
    const idsLotes = new Set(lineas.filter((l) => l.tipo === "lote").map((l) => l.id));
    if (idsLotes.size) await mutar("lotes", (ls) => ls.map((l) => (idsLotes.has(str(l.id)) ? { ...l, confirmacion_pendiente: true, ultimo_contacto: nowIso() } : l)));

    const respuesta: Doc[] = [];
    for (const [n, p] of nuevos.entries()) {
      const vid = str(p.vendedor_id), clave = clavesNuevos[n];
      const items = p.items as Linea[];
      const texto = items.map((i) => unidadTxt(i.cantidad, i.unidad) + " de " + i.titulo).join("; ") + (num(p.total) > 0 ? ` · $${plata(num(p.total))}` : " · precio a convenir");
      if (RED_IDS.includes(vid)) await notificarAdmins("pedido", `Nuevo pedido #${p.nro} de ${u.nombre}`, cortar(texto, 400), "/admin/");
      else {
        await notificar(vid, "pedido", `Nuevo pedido #${p.nro} de ${u.nombre}`, cortar(texto, 400) + ". Revísalo en tu panel.", "/panel/");
        await notificarAdmins("pedido", `Nuevo pedido #${p.nro} (carrito)`, `${u.nombre} → ${str(p.vendedor)}: ${cortar(texto, 300)}`, "/admin/", [u.id, vid]);
        const c = contactos.get(clave)!;
        if (c.email) await enviarCorreo("pedido", c.email, { nombre: c.nombre, nro: String(p.nro), cliente: u.nombre, total: num(p.total) > 0 ? "$" + plata(num(p.total)) : "A convenir" });
      }
      await registrarActividad(ctx, "pedido-creado", { objeto_tipo: "pedido", objeto_id: String(p.nro), ref: "#" + p.nro, detalle: cortar(texto, 200), monto: p.total, contraparte: str(p.vendedor) });
      const c = contactos.get(clave)!;
      respuesta.push({ nro: p.nro, vendedor: p.vendedor, total: p.total, precio_a_convenir: p.precio_a_convenir, items: p.items, whatsapp_link: c.wa, mensaje: mensajeCarrito(p, str(u.nombre)) });
    }
    const nros = nuevos.map((p) => "#" + p.nro).join(", ");
    await notificar(u.id, "pedido", nuevos.length === 1 ? `Tu pedido ${nros} quedó enviado` : `Tus pedidos ${nros} quedaron enviados`,
      nuevos.length === 1 ? "El vendedor lo revisará; sigue su estado en tu panel." : `Se dividió en ${nuevos.length} pedidos, uno por vendedor. Sigue cada uno en tu panel.`, "/panel/");
    return { carrito_id: carritoId, pedidos: respuesta };
  },

  async advance(ctx) {
    const u = await usuarioOAdmin(ctx);
    const nro = int(ctx.in.nro);
    if (!nro) fail("Número de pedido requerido.", 422);
    const objetivo = (await listar("pedidos")).find((p) => int(p.nro) === nro);
    if (!objetivo) fail("Pedido no encontrado.", 404);
    const admin = tieneRol(ctx, u, "admin");
    const dueno = (!!objetivo.productor_id && objetivo.productor_id === u.id) || (!!objetivo.proveedor_id && objetivo.proveedor_id === u.id);
    if (!admin && !dueno) fail("No autorizado: solo el productor dueño o un administrador puede avanzar.", 403);
    let act: Doc | null = null;
    await mutar("pedidos", (todos) => todos.map((p) => {
      if (int(p.nro) !== nro) return p;
      const actual = p.estado === "Pago en custodia (escrow)" ? "Solicitado" : str(p.estado);
      const ix = ESTADOS.indexOf(actual);
      if (ix < 0 || ix >= ESTADOS.length - 1) return p;
      act = { ...p, estado: ESTADOS[ix + 1], updated_at: nowIso(), updated_by: u.id };
      return act;
    }));
    if (!act) fail("Pedido no encontrado o ya en estado final.", 404);
    const a = act as Doc;
    await notificar(str(a.solicitante_id), "pedido-estado", `Tu pedido #${nro} pasó a «${a.estado}»`, `Lo actualizó ${u.nombre}.`, "/panel/");
    await registrarActividad(ctx, "pedido-estado", { objeto_tipo: "pedido", objeto_id: String(nro), ref: "#" + nro, detalle: "Nuevo estado: " + a.estado, monto: a.total ?? null, contraparte: str(a.solicitante) });
    return { pedido: a };
  },

  async cancelar(ctx) {
    const u = await usuarioOAdmin(ctx);
    const nro = int(ctx.in.nro ?? ctx.query.nro);
    if (!nro) fail("Número de pedido requerido.", 422);
    const motivo = str(ctx.in.motivo).trim();
    if ([...motivo].length > 300) fail("Motivo demasiado largo (máx 300).", 422);
    const objetivo = (await listar("pedidos")).find((p) => int(p.nro) === nro);
    if (!objetivo) fail("Pedido no encontrado.", 404);
    const autorizado = tieneRol(ctx, u, "admin") || [objetivo.solicitante_id, objetivo.productor_id, objetivo.proveedor_id].includes(u.id);
    if (!autorizado) fail("No autorizado: solo quien participa en el pedido puede cancelarlo.", 403);
    if (objetivo.estado === "Entregado") fail("Un pedido entregado no se puede cancelar.", 409);
    let act: Doc | null = null;
    await mutar("pedidos", (todos) => todos.map((p) => {
      if (int(p.nro) !== nro) return p;
      if (!tieneRol(ctx, u, "admin") && ![p.solicitante_id, p.productor_id, p.proveedor_id].includes(u.id)) fail("No autorizado para cancelar este pedido.", 403);
      if (p.estado === "Entregado") fail("Un pedido entregado no se puede cancelar.", 409);
      act = { ...p, estado: "Cancelado", updated_at: nowIso(), cancelled_by: u.id ?? "" };
      if (motivo) (act as Doc).motivo_cancelacion = motivo;
      return act;
    }));
    if (!act) fail("Pedido no encontrado.", 404);
    const a = act as Doc;
    for (const campo of ["solicitante_id", "productor_id", "proveedor_id"]) {
      const otro = str(a[campo]);
      if (otro && otro !== u.id) await notificar(otro, "pedido-estado", `Se canceló el pedido #${nro}`, motivo ? "Motivo: " + motivo : `Lo canceló ${u.nombre}.`, "/panel/");
    }
    await registrarActividad(ctx, "pedido-cancelado", { objeto_tipo: "pedido", objeto_id: String(nro), ref: "#" + nro, detalle: motivo || "Sin motivo indicado", monto: a.total ?? null });
    return { pedido: a };
  },

  async delete(ctx) {
    const u = await usuarioOAdmin(ctx);
    const nro = int(ctx.in.nro ?? ctx.query.nro);
    if (!nro) fail("Número de pedido requerido.", 422);
    const objetivo = (await listar("pedidos")).find((p) => int(p.nro) === nro);
    if (!objetivo) fail("Pedido no encontrado.", 404);
    const admin = tieneRol(ctx, u, "admin");
    if (!admin && objetivo.solicitante_id !== u.id) fail("No autorizado: solo quien hizo el pedido o un administrador puede eliminarlo.", 403);
    if (!admin && !["Solicitado", "Cancelado"].includes(str(objetivo.estado))) fail("Este pedido ya está en curso: cancélalo en vez de eliminarlo.", 409);
    await mutar("pedidos", (todos) => todos.filter((p) => int(p.nro) !== nro));
    await registrarActividad(ctx, "pedido-eliminado", { objeto_tipo: "pedido", objeto_id: String(nro), ref: "#" + nro, detalle: "Retirado por " + (admin ? "la administración" : "quien lo solicitó"), monto: objetivo.total ?? null });
    return { eliminado: nro };
  },

  async confirm_recepcion(ctx) {
    const u = await requiereUsuario(ctx);
    const nro = int(ctx.in.nro);
    if (!nro) fail("Número de pedido requerido.", 422);
    let act: Doc | null = null;
    await mutar("pedidos", (todos) => todos.map((p) => {
      if (int(p.nro) !== nro || p.solicitante_id !== u.id || ["Cancelado", "Entregado"].includes(str(p.estado))) return p;
      act = { ...p, estado: "Entregado", updated_at: nowIso(), confirmed_by: u.id };
      return act;
    }));
    if (!act) fail("Pedido no encontrado, ya cerrado (entregado o cancelado) o no eres el solicitante.", 404);
    const a = act as Doc;
    for (const campo of ["productor_id", "proveedor_id"]) {
      const otro = str(a[campo]);
      if (otro) await notificar(otro, "pedido-estado", `${u.nombre} confirmó la recepción del pedido #${nro}`, "La operación queda como entregada.", "/panel/");
    }
    await registrarActividad(ctx, "pedido-entregado", { objeto_tipo: "pedido", objeto_id: String(nro), ref: "#" + nro, detalle: "Recepción confirmada por el solicitante", monto: a.total ?? null });
    return { pedido: a };
  },
};

export const pedidos: Modulo = { acciones };
