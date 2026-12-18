// Pasaporte de café (gratis para todos los perfiles).
//
// Dos lados:
// · «Mi pasaporte»: cada usuario guarda los cafés que tomó o compró, con tres
//   calificaciones (café, ambiente, servicio). Privado por defecto.
// · «Mi negocio en el pasaporte»: cualquier usuario crea su local (cafetería,
//   tostador, finca, tienda), su carta de cafés, sus premios y su QR. Ve solo
//   cifras agregadas y opiniones; nunca la identidad de sus clientes, salvo
//   que el cliente marque «compartir mi nombre».
//
// Reglas: sellar exige sesión iniciada (sin sellos anónimos); el QR guarda la
// ubicación del local, nunca la del teléfono; solo los sellos verificados
// (QR o compra) cuentan para promedios, premios y referidos.
import { createHmac, randomBytes, randomInt } from "node:crypto";
import QRCode from "qrcode";
import { fail, type Ctx, type Modulo } from "../lib/http.js";
import { listar, mutar, type Doc } from "../lib/docs.js";
import { cupo } from "../lib/seguridad.js";
import { notificar, notificarAdmins, publicarAvisoComunidad } from "../lib/avisos.js";
import { aDoc, requiereAdmin, requiereUsuario, usuarioActual } from "../lib/usuarios.js";
import { provinciaEcuador } from "../lib/paises.js";
import { db } from "../lib/db.js";
import { bool, fechaMs, int, num, nowIso, str, textoEntrada, uid } from "../lib/util.js";

export const COL = {
  ajustes: "pasaporte-ajustes",
  puntos: "pasaporte-puntos",
  cafes: "pasaporte-cafes",
  entradas: "pasaporte-entradas",
  respuestas: "pasaporte-respuestas",
  premios: "pasaporte-premios",
  canjes: "pasaporte-canjes",
  referidos: "pasaporte-referidos",
  codigos: "pasaporte-codigos",
} as const;

export const CONSENTIMIENTO_VERSION = "pasaporte-v1";
export const TIPOS_NEGOCIO: Record<string, string> = {
  cafeteria: "Cafetería", tostador: "Tostador", finca: "Finca / productor", tienda: "Tienda / vendedor", otro: "Otro",
};
const METODOS = ["espresso", "americano", "capuchino", "latte", "v60", "chemex", "prensa", "aeropress", "moka", "cold-brew", "grano", "molido", "otro"];
const NOTAS = ["dulce", "floral", "frutal", "cítrico", "chocolate", "caramelo", "nuez", "especiado", "panela", "herbal", "ácido", "amargo"];
export const TIPOS_PREMIO: Record<string, string> = { sellos: "Tarjeta de sellos", primera: "Primera visita", referido: "Por recomendar" };
const VENTANA_SELLO_MS = 4 * 3600_000; // un sello verificado por local cada 4 h
const SELLOS_DIA = 3;
const REFERIDOS_ANIO = 20;
const DIAS_REFERIDO = 30;
const MAX_PUNTOS = 10, MAX_CAFES = 60, MAX_PREMIOS = 20;
const VERIFICADOS = new Set(["qr", "qr_dia", "pedido"]);

const t = (v: unknown, max: number) => textoEntrada(v, max).replace(/\s+/g, " ");
const tl = (v: unknown, max: number) => textoEntrada(v, max, true);
const estrellas = (v: unknown, requerido: boolean): number | null => {
  if ((v === undefined || v === null || v === "") && !requerido) return null;
  const n = int(v);
  if (n < 1 || n > 5) fail("Las calificaciones van de 1 a 5 estrellas.", 422);
  return n;
};
const coord = (v: unknown, lim: number): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = num(v);
  if (!Number.isFinite(n) || Math.abs(n) > lim) fail("Ubicación no válida.", 422);
  return Math.round(n * 1000) / 1000; // ~100 m: nunca la posición exacta
};
const codigoAleatorio = (bytes = 12) => randomBytes(bytes).toString("base64url");
const nombreCorto = (n: unknown) => str(n).trim().split(/\s+/)[0]?.slice(0, 30) || "Cliente";
const esVerificada = (e: Doc) => !!e.verificado && VERIFICADOS.has(str(e.origen));
// Sello con QR que el local aún no valida: cuenta para los límites anti-abuso, no para promedios ni premios.
const esPendiente = (e: Doc) => e.validacion === "pendiente";
const cuentaSello = (e: Doc) => esVerificada(e) || esPendiente(e);
// Una opinión reportada sigue visible hasta que la administración decida (el local no puede ocultar críticas solo con reportarlas).
const visible = (e: Doc) => e.estado !== "moderada" && e.estado !== "oculta";
const media = (l: number[]) => (l.length ? Math.round((l.reduce((s, x) => s + x, 0) / l.length) * 10) / 10 : null);

function dominio(): string {
  return (process.env.REDCAFE_DOMINIO || "redcafeecuador.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
}
export const urlSello = (codigo: string, token = "") => `https://${dominio()}/pasaporte/sellar/?c=${encodeURIComponent(codigo)}${token ? "&t=" + token : ""}`;
export const urlPasaporte = (token: string) => `https://${dominio()}/pasaporte/ver/?t=${encodeURIComponent(token)}`;
export const urlFicha = (puntoId: string, ref = "") => `https://${dominio()}/pasaporte/local/?id=${encodeURIComponent(puntoId)}${ref ? "&ref=" + encodeURIComponent(ref) : ""}`;

/** Código del «QR del día»: cambia cada minuto; vale el minuto actual y el anterior. */
export function tokenDia(secreto: string, ms = Date.now()): string {
  return createHmac("sha256", secreto).update(String(Math.floor(ms / 60_000))).digest("hex").slice(0, 10);
}
export function tokenDiaValido(secreto: string, token: string, ms = Date.now()): boolean {
  return !!token && (token === tokenDia(secreto, ms) || token === tokenDia(secreto, ms - 60_000));
}

/* ── Lecturas compartidas ─────────────────────────────────────────────── */

async function ajustesDe(id: string): Promise<Doc | null> {
  return (await listar(COL.ajustes)).find((a) => str(a.uid) === id) ?? null;
}
async function exigirActivo(u: Doc, ctx: Ctx): Promise<Doc> {
  const a = await ajustesDe(u.id);
  if (a?.activo) return a;
  if (bool(ctx.in.acepta)) return activarPara(u);
  fail("Activa tu pasaporte y acepta cómo usamos tus datos para empezar.", 428, { requiere_activar: true });
}
async function activarPara(u: Doc): Promise<Doc> {
  let r: Doc = {};
  await mutar(COL.ajustes, (l) => {
    const previo = l.find((a) => str(a.uid) === u.id);
    r = { id: u.id, uid: u.id, publico: false, ...(previo ?? {}), activo: true, version: CONSENTIMIENTO_VERSION, aceptado_at: nowIso() };
    return [...l.filter((a) => str(a.uid) !== u.id), r];
  });
  return r;
}
async function puntoPorCodigo(codigo: string): Promise<Doc> {
  const p = codigo ? (await listar(COL.puntos)).find((x) => str(x.codigo) === codigo) : undefined;
  if (!p) fail("Este QR no es válido o el local lo cambió.", 404);
  if (!p.activo) fail("Este local pausó su QR por ahora.", 410);
  return p;
}
async function puntoPropio(u: Doc, id: unknown): Promise<Doc> {
  const p = (await listar(COL.puntos)).find((x) => str(x.id) === str(id));
  if (!p || str(p.negocio_id) !== u.id) fail("Local no encontrado.", 404);
  return p;
}
const puntoPublico = (p: Doc) => ({
  id: p.id, nombre: p.nombre, tipo: p.tipo, tipo_etiqueta: TIPOS_NEGOCIO[str(p.tipo)] ?? "Negocio", descripcion: p.descripcion ?? "",
  direccion: p.direccion ?? "", ciudad: p.ciudad ?? "", provincia: p.provincia ?? "", lat: p.lat ?? null, lng: p.lng ?? null,
  horario: p.horario ?? "", redes: p.redes ?? "", foto: p.foto ?? "",
});
const cafePublico = (c: Doc) => ({
  id: c.id, nombre: c.nombre, origen: c.origen ?? "", variedad: c.variedad ?? "", proceso: c.proceso ?? "", tueste: c.tueste ?? "",
  precio: c.precio ?? null, lote_id: c.lote_id ?? "",
});
const premioPublico = (p: Doc) => ({
  id: p.id, tipo: p.tipo, tipo_etiqueta: TIPOS_PREMIO[str(p.tipo)] ?? "", nombre: p.nombre, descripcion: p.descripcion ?? "",
  sellos: p.sellos ?? null, hasta: p.hasta ?? "",
});
const premioVigente = (p: Doc, ms = Date.now()) => !!p.activo && (!p.desde || fechaMs(p.desde) <= ms) && (!p.hasta || fechaMs(p.hasta) + 86_400_000 > ms);

function promedios(l: Doc[]) {
  const v = l.filter((e) => esVerificada(e) && visible(e));
  const de = (k: string) => v.map((e) => e[k]).filter((x) => typeof x === "number") as number[];
  return { cafe: media(de("cafe")), ambiente: media(de("ambiente")), servicio: media(de("servicio")), calificaciones: v.length };
}
function opinionPublica(e: Doc, respuestas: Doc[]) {
  const r = respuestas.find((x) => str(x.entrada_id) === str(e.id));
  return {
    id: e.id, fecha: e.fecha, cafe_nombre: e.nombre_cafe, cafe: e.cafe ?? null, ambiente: e.ambiente ?? null, servicio: e.servicio ?? null,
    notas: e.notas ?? [], comentario: e.comentario ?? "", autor: e.compartir_nombre ? str(e.autor_corto) || "Cliente" : "Cliente anónimo",
    tipo: e.tipo, respuesta: r ? { texto: r.texto, fecha: r.fecha } : null,
  };
}

/* ── Premios y referidos ──────────────────────────────────────────────── */

function codigoCanje(existentes: Set<string>): string {
  for (;;) {
    const c = String(randomInt(100000, 1000000));
    if (!existentes.has(c)) return c;
  }
}
/** Premios ganados con este sello. Devuelve los canjes nuevos. */
async function evaluarPremios(u: Doc, punto: Doc, entrada: Doc, todas: Doc[], ref: string): Promise<Doc[]> {
  const negocio = str(punto.negocio_id);
  const premios = (await listar(COL.premios)).filter((p) => str(p.negocio_id) === negocio && premioVigente(p)
    && (!Array.isArray(p.puntos) || !p.puntos.length || p.puntos.map(str).includes(str(punto.id))));
  const mias = todas.filter((e) => str(e.uid) === u.id && str(e.negocio_id) === negocio && esVerificada(e));
  const primera = mias.length === 1; // incluye la entrada recién creada
  const nuevos: Doc[] = [];
  const ganados = (await listar(COL.canjes)).filter((c) => str(c.uid) === u.id);
  const nuevo = (p: Doc, para: Doc, motivo: string) => ({
    id: uid(), uid: para.id, uid_corto: nombreCorto(para.nombre), negocio_id: negocio, punto_id: punto.id, premio_id: p.id,
    premio_nombre: p.nombre, premio_descripcion: p.descripcion ?? "", negocio_nombre: punto.nombre, motivo,
    estado: "disponible", ganado: nowIso(), hasta: p.hasta ?? "",
  });
  for (const p of premios) {
    const yaDeEste = ganados.filter((c) => str(c.premio_id) === str(p.id)).length;
    const limite = int(p.limite_persona) || 0;
    if (limite && yaDeEste >= limite) continue;
    if (p.tipo === "primera" && primera) nuevos.push(nuevo(p, u, "Primera visita"));
    if (p.tipo === "sellos") {
      const n = int(p.sellos) || 0;
      const desde = fechaMs(p.creado);
      const cuenta = mias.filter((e) => fechaMs(e.creado) >= desde).length;
      if (n > 0 && cuenta > 0 && cuenta % n === 0) nuevos.push(nuevo(p, u, `${n} sellos`));
    }
  }
  // Referido: el invitado se registró, inició sesión y hace aquí su primer sello verificado.
  if (ref && primera) {
    const invitador = (await listar(COL.codigos)).find((c) => str(c.id) === ref);
    const inv = str(invitador?.uid);
    const cuentaNueva = Date.now() - fechaMs(u.created_at) <= DIAS_REFERIDO * 86_400_000;
    if (inv && inv !== u.id && inv !== negocio && cuentaNueva) {
      let premiar = false;
      await mutar(COL.referidos, (l) => {
        if (l.some((r) => str(r.invitado_id) === u.id && str(r.negocio_id) === negocio)) return l;
        const anio = l.filter((r) => str(r.invitador_id) === inv && r.premiado && Date.now() - fechaMs(r.fecha) < 365 * 86_400_000).length;
        premiar = anio < REFERIDOS_ANIO;
        return [...l, { id: uid(), codigo: ref, invitador_id: inv, invitado_id: u.id, negocio_id: negocio, punto_id: punto.id, estado: "activado", premiado: premiar, fecha: nowIso(), entrada_id: entrada.id }];
      });
      const pr = premios.find((p) => p.tipo === "referido");
      if (premiar && pr) {
        const fila = await db.usuario.findUnique({ where: { id: inv }, select: { id: true, nombre: true } });
        nuevos.push(nuevo(pr, u, "Llegaste por recomendación"));
        if (fila) nuevos.push(nuevo(pr, { id: fila.id, nombre: fila.nombre }, "Recomendaste este local"));
      }
      if (premiar) void notificar(inv, "sistema", "Tu recomendación funcionó", `Alguien que invitaste selló su pasaporte en ${punto.nombre}.`, "/pasaporte/");
    }
  }
  if (nuevos.length) {
    await mutar(COL.canjes, (l) => {
      const usados = new Set(l.map((c) => str(c.codigo)));
      for (const c of nuevos) { c.codigo = codigoCanje(usados); usados.add(c.codigo); }
      return [...l, ...nuevos];
    });
    for (const c of nuevos) if (c.uid !== u.id) void notificar(c.uid, "sistema", "Ganaste un premio: " + c.premio_nombre, c.negocio_nombre, "/pasaporte/#premios");
  }
  return nuevos.filter((c) => c.uid === u.id);
}

/* ── Acciones ─────────────────────────────────────────────────────────── */

function camposEntrada(i: Doc, tipo: string) {
  const notas = (Array.isArray(i.notas) ? i.notas : []).map((n: unknown) => str(n).toLowerCase()).filter((n: string) => NOTAS.includes(n)).slice(0, 6);
  const metodo = METODOS.includes(str(i.metodo)) ? str(i.metodo) : "";
  return {
    cafe: estrellas(i.cafe, true),
    ambiente: tipo === "consumido" ? estrellas(i.ambiente, false) : null,
    servicio: estrellas(i.servicio, false),
    notas, metodo, comentario: tl(i.comentario, 500), compartir_nombre: bool(i.compartir_nombre),
  };
}
const tipoValido = (v: unknown) => (str(v) === "comprado" ? "comprado" : "consumido");

async function porCalificar(uidU: string, entradas: Doc[]): Promise<Doc[]> {
  const hechas = new Set(entradas.filter((e) => e.pedido_nro !== undefined && e.pedido_nro !== null).map((e) => String(e.pedido_nro)));
  return (await listar("pedidos"))
    .filter((p) => str(p.solicitante_id) === uidU && p.estado === "Entregado" && !hechas.has(String(p.nro)))
    .map((p) => ({ nro: p.nro, titulo: str(p.lote_titulo ?? p.titulo ?? p.servicio ?? (Array.isArray(p.items) ? p.items.map((x: Doc) => x.titulo ?? x.nombre).filter(Boolean).join(", ") : "")) || `Pedido #${p.nro}`, vendedor: str(p.vendedor ?? p.productor ?? p.proveedor), fecha: p.updated_at ?? p.fecha ?? p.created_at ?? "" }))
    .slice(-20).reverse();
}

function resumen(entradas: Doc[]) {
  const provs = [...new Set(entradas.map((e) => str(e.provincia)).filter(Boolean))];
  return {
    cafes: entradas.length,
    verificados: entradas.filter(esVerificada).length,
    lugares: new Set(entradas.map((e) => str(e.negocio_id) || str(e.lugar).toLowerCase()).filter(Boolean)).size,
    provincias: provs,
    procesos: new Set(entradas.map((e) => str(e.proceso).toLowerCase()).filter(Boolean)).size,
  };
}

const acciones: Modulo["acciones"] = {
  /* Usuario */
  async mi_estado(ctx) {
    const u = await requiereUsuario(ctx);
    const a = await ajustesDe(u.id);
    return { activo: !!a?.activo, publico: !!a?.publico, url_publica: a?.publico && a?.token_publico ? urlPasaporte(str(a.token_publico)) : "", version: CONSENTIMIENTO_VERSION, nombre: u.nombre };
  },
  async activar(ctx) {
    const u = await requiereUsuario(ctx);
    if (!bool(ctx.in.acepta)) fail("Para activar el pasaporte acepta cómo usamos tus datos.", 422);
    const a = await activarPara(u);
    return { activo: true, version: a.version };
  },
  async desactivar(ctx) {
    const u = await requiereUsuario(ctx);
    const borrarTodo = bool(ctx.in.borrar);
    await mutar(COL.ajustes, (l) => l.map((a) => (str(a.uid) === u.id ? { ...a, activo: false, publico: false, token_publico: "", retirado_at: nowIso() } : a)));
    let borradas = 0;
    if (borrarTodo) {
      const ids = new Set<string>();
      await mutar(COL.entradas, (l) => l.filter((e) => (str(e.uid) === u.id ? (ids.add(str(e.id)), false) : true)));
      borradas = ids.size;
      await mutar(COL.respuestas, (l) => l.filter((r) => !ids.has(str(r.entrada_id))));
      await mutar(COL.canjes, (l) => l.filter((c) => !(str(c.uid) === u.id && c.estado === "disponible")));
    }
    return { activo: false, borradas };
  },
  /** Enlace público de MI pasaporte (opcional, apagado por defecto). Al apagarlo el enlace deja de funcionar. */
  async compartir_publico(ctx) {
    const u = await requiereUsuario(ctx);
    await exigirActivo(u, ctx);
    const publico = bool(ctx.in.publico);
    let r: Doc = {};
    await mutar(COL.ajustes, (l) => l.map((a) => {
      if (str(a.uid) !== u.id) return a;
      r = publico
        ? { ...a, publico: true, token_publico: str(a.token_publico) || codigoAleatorio(12), nombre_publico: nombreCorto(u.nombre), publico_at: nowIso() }
        : { ...a, publico: false, token_publico: "", nombre_publico: "" };
      return r;
    }));
    return { publico, url: publico ? urlPasaporte(str(r.token_publico)) : "" };
  },
  /** Vista pública de un pasaporte que su dueño decidió compartir: sin comentarios, ubicación ni ids. */
  async ver(ctx) {
    const t = str(ctx.in.t ?? ctx.query.t);
    const a = t.length >= 12 ? (await listar(COL.ajustes)).find((x) => x.publico && x.activo && str(x.token_publico) === t) : null;
    if (!a) fail("Este pasaporte no está compartido o el enlace cambió.", 404);
    const mias = (await listar(COL.entradas)).filter((e) => str(e.uid) === str(a.uid) && e.validacion !== "rechazada" && !esPendiente(e))
      .sort((x, y) => str(y.fecha).localeCompare(str(x.fecha)));
    return {
      nombre: str(a.nombre_publico) || "Amante del café", resumen: resumen(mias),
      entradas: mias.slice(0, 200).map((e) => ({
        cafe_nombre: e.nombre_cafe, lugar: e.lugar, provincia: e.provincia ?? "", fecha: str(e.fecha).slice(0, 10), tipo: e.tipo,
        cafe: e.cafe ?? null, ambiente: e.ambiente ?? null, servicio: e.servicio ?? null, notas: e.notas ?? [], verificado: esVerificada(e),
      })),
    };
  },
  async mis_entradas(ctx) {
    const u = await requiereUsuario(ctx);
    const a = await ajustesDe(u.id);
    const todas = (await listar(COL.entradas)).filter((e) => str(e.uid) === u.id).sort((x, y) => str(y.fecha).localeCompare(str(x.fecha)));
    const canjes = (await listar(COL.canjes)).filter((c) => str(c.uid) === u.id).sort((x, y) => str(y.ganado).localeCompare(str(x.ganado)))
      .map((c) => ({ id: c.id, codigo: c.estado === "disponible" ? c.codigo : "", premio: c.premio_nombre, descripcion: c.premio_descripcion, negocio: c.negocio_nombre, punto_id: c.punto_id, motivo: c.motivo, estado: c.estado, ganado: c.ganado, canjeado: c.canjeado ?? "", hasta: c.hasta ?? "" }));
    return {
      activo: !!a?.activo, entradas: todas, resumen: resumen(todas), premios: canjes,
      publico: !!a?.publico, url_publica: a?.publico && a?.token_publico ? urlPasaporte(str(a.token_publico)) : "", nombre_corto: nombreCorto(u.nombre),
      por_calificar: a?.activo ? await porCalificar(u.id, todas) : [],
      opciones: { metodos: METODOS, notas: NOTAS },
    };
  },
  async crear_entrada(ctx) {
    const u = await requiereUsuario(ctx);
    await exigirActivo(u, ctx);
    if (!(await cupo(ctx, "pasaporte_entrada", 20, 3600))) fail("Demasiados registros. Espera una hora.", 429);
    const i = ctx.in, tipo = tipoValido(i.tipo);
    const nombre = t(i.nombre_cafe, 120), lugar = t(i.lugar, 120);
    if (nombre.length < 2) fail("Escribe el nombre del café.", 422);
    if (lugar.length < 2) fail("Escribe dónde lo tomaste o compraste.", 422);
    const e = {
      id: uid(), uid: u.id, tipo, origen: "manual", verificado: false, nombre_cafe: nombre, lugar,
      provincia: provinciaEcuador(i.provincia), proceso: t(i.proceso, 40), lat: coord(i.lat, 90), lng: coord(i.lng, 180),
      ...camposEntrada(i, tipo), estado: "visible", fecha: nowIso(), creado: nowIso(),
    };
    await mutar(COL.entradas, (l) => [...l, e]);
    return { entrada: e };
  },
  async editar_entrada(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.id);
    let r: Doc | null = null;
    await mutar(COL.entradas, (l) => l.map((e) => {
      if (str(e.id) !== id || str(e.uid) !== u.id) return e;
      const base = camposEntrada({ ...e, ...ctx.in }, str(e.tipo));
      r = { ...e, ...base, editado: nowIso() };
      if (e.origen === "manual") { // los sellos con QR guardan el café y el local que dio el QR
        if (ctx.in.nombre_cafe !== undefined) r.nombre_cafe = t(ctx.in.nombre_cafe, 120) || e.nombre_cafe;
        if (ctx.in.lugar !== undefined) r.lugar = t(ctx.in.lugar, 120) || e.lugar;
        if (ctx.in.provincia !== undefined) r.provincia = provinciaEcuador(ctx.in.provincia);
      }
      return r;
    }));
    if (!r) fail("Entrada no encontrada.", 404);
    return { entrada: r };
  },
  async borrar_entrada(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.id);
    let habia = false;
    await mutar(COL.entradas, (l) => l.filter((e) => (str(e.id) === id && str(e.uid) === u.id ? ((habia = true), false) : true)));
    if (!habia) fail("Entrada no encontrada.", 404);
    await mutar(COL.respuestas, (l) => l.filter((r) => str(r.entrada_id) !== id));
    return { borrada: id };
  },
  async exportar(ctx) {
    const u = await requiereUsuario(ctx);
    const mio = (c: string, k = "uid") => listar(c).then((l) => l.filter((x) => str(x[k]) === u.id));
    return {
      generado: nowIso(), ajustes: await ajustesDe(u.id), entradas: await mio(COL.entradas), premios: await mio(COL.canjes),
      referidos_que_hiciste: await mio(COL.referidos, "invitador_id"),
      locales: await mio(COL.puntos, "negocio_id"),
    };
  },
  /** Datos del local para la pantalla «Sellar visita». No exige sesión (para mostrar quién es); sellar sí. */
  async resolver_qr(ctx) {
    const p = await puntoPorCodigo(str(ctx.in.c ?? ctx.query.c));
    const token = str(ctx.in.t ?? ctx.query.t);
    const cafes = (await listar(COL.cafes)).filter((c) => str(c.punto_id) === str(p.id) && c.activo !== false).sort((a, b) => int(a.orden) - int(b.orden));
    const premios = (await listar(COL.premios)).filter((x) => str(x.negocio_id) === str(p.negocio_id) && premioVigente(x));
    const u = await usuarioActual(ctx);
    return {
      punto: puntoPublico(p), cafes: cafes.map(cafePublico), premios: premios.map(premioPublico),
      qr_dia: tokenDiaValido(str(p.secreto), token), sesion: !!u, propio: !!u && u.id === str(p.negocio_id),
      activo: u ? !!(await ajustesDe(u.id))?.activo : false,
    };
  },
  async sellar(ctx) {
    const u = await requiereUsuario(ctx);
    await exigirActivo(u, ctx);
    if (!(await cupo(ctx, "pasaporte_entrada", 20, 3600))) fail("Demasiados registros. Espera una hora.", 429);
    const i = ctx.in;
    const p = await puntoPorCodigo(str(i.c));
    if (str(p.negocio_id) === u.id) fail("No puedes sellar ni calificar tu propio local.", 403);
    const tipo = tipoValido(i.tipo);
    const cafes = (await listar(COL.cafes)).filter((c) => str(c.punto_id) === str(p.id) && c.activo !== false);
    const cafe = cafes.find((c) => str(c.id) === str(i.cafe_id));
    const nombre = cafe ? str(cafe.nombre) : t(i.nombre_cafe, 120);
    if (nombre.length < 2) fail("Elige o escribe qué café tomaste.", 422);
    const ahora = Date.now();
    const campos = camposEntrada(i, tipo);
    if (campos.servicio === null) fail("Califica también el servicio.", 422);
    if (tipo === "consumido" && campos.ambiente === null) fail("Califica también el ambiente del local.", 422);
    const ref = str(i.ref).slice(0, 40);
    let entrada: Doc = {};
    let todas: Doc[] = [];
    await mutar(COL.entradas, (l) => {
      const aqui = l.filter((e) => str(e.uid) === u.id && str(e.punto_id) === str(p.id) && cuentaSello(e) && e.origen !== "pedido");
      if (aqui.some((e) => ahora - fechaMs(e.creado) < VENTANA_SELLO_MS)) fail("Ya sellaste aquí hace poco. Puedes volver a sellar en unas horas.", 429);
      if (l.filter((e) => str(e.uid) === u.id && cuentaSello(e) && e.origen !== "pedido" && ahora - fechaMs(e.creado) < 86_400_000).length >= SELLOS_DIA * 3) fail("Llegaste al máximo de sellos de hoy.", 429);
      if (aqui.filter((e) => ahora - fechaMs(e.creado) < 86_400_000).length >= SELLOS_DIA) fail("Llegaste al máximo de sellos de hoy en este local.", 429);
      entrada = {
        id: uid(), uid: u.id, autor_corto: nombreCorto(u.nombre), tipo, origen: tokenDiaValido(str(p.secreto), str(i.t)) ? "qr_dia" : "qr",
        // El local valida cada sello desde su panel: hasta entonces no suma a promedios ni a premios.
        verificado: false, validacion: "pendiente", ref,
        punto_id: p.id, negocio_id: p.negocio_id, cafe_id: cafe?.id ?? "", nombre_cafe: nombre, lugar: p.nombre, provincia: p.provincia ?? "",
        ciudad: p.ciudad ?? "", proceso: cafe?.proceso ?? "", lat: p.lat ?? null, lng: p.lng ?? null, ...campos, estado: "visible",
        fecha: nowIso(), creado: nowIso(),
      };
      todas = [...l, entrada];
      return todas;
    });
    void todas;
    void notificar(str(p.negocio_id), "sistema", `Sello por validar en ${p.nombre}`, `${nombreCorto(u.nombre)} · café ${campos.cafe}★ · servicio ${campos.servicio}★${campos.ambiente ? " · ambiente " + campos.ambiente + "★" : ""}`, "/pasaporte/negocio/#validar");
    return { entrada, pendiente: true, premios: [] };
  },
  async calificar_pedido(ctx) {
    const u = await requiereUsuario(ctx);
    await exigirActivo(u, ctx);
    const nro = int(ctx.in.nro);
    const p = (await listar("pedidos")).find((x) => int(x.nro) === nro);
    if (!p || str(p.solicitante_id) !== u.id) fail("Pedido no encontrado.", 404);
    if (p.estado !== "Entregado") fail("Podrás calificarlo cuando confirmes que lo recibiste.", 409);
    const campos = camposEntrada(ctx.in, "comprado");
    const vendedor = str(p.vendedor_id ?? p.productor_id ?? p.proveedor_id);
    const titulo = (await porCalificar(u.id, [])).find((x) => int(x.nro) === nro)?.titulo ?? `Pedido #${nro}`;
    let e: Doc = {};
    await mutar(COL.entradas, (l) => {
      if (l.some((x) => str(x.uid) === u.id && String(x.pedido_nro) === String(nro))) fail("Ya calificaste este pedido.", 409);
      e = {
        id: uid(), uid: u.id, autor_corto: nombreCorto(u.nombre), tipo: "comprado", origen: "pedido", verificado: true, pedido_nro: nro,
        negocio_id: vendedor, punto_id: "", nombre_cafe: titulo, lugar: "Marketplace Red Café" + (p.vendedor ? " · " + str(p.vendedor) : ""),
        provincia: "", ...campos, estado: "visible", fecha: nowIso(), creado: nowIso(),
      };
      return [...l, e];
    });
    return { entrada: e };
  },
  /** Enlace para recomendar un local (Copiar enlace / Compartir). */
  async mi_enlace(ctx) {
    const u = await requiereUsuario(ctx);
    const punto = (await listar(COL.puntos)).find((x) => str(x.id) === str(ctx.in.punto_id ?? ctx.query.punto_id) && x.activo);
    if (!punto) fail("Local no encontrado.", 404);
    let codigo = "";
    await mutar(COL.codigos, (l) => {
      const mio = l.find((c) => str(c.uid) === u.id);
      if (mio) { codigo = str(mio.id); return l; }
      codigo = codigoAleatorio(6);
      return [...l, { id: codigo, uid: u.id, creado: nowIso() }];
    });
    return { url: urlFicha(str(punto.id), codigo), codigo, texto: `Te recomiendo ${punto.nombre} en Red Café Ecuador. Crea tu pasaporte de café gratis y sella tu primera visita:` };
  },
  async mis_referidos(ctx) {
    const u = await requiereUsuario(ctx);
    const l = (await listar(COL.referidos)).filter((r) => str(r.invitador_id) === u.id);
    return { activados: l.length, premiados: l.filter((r) => r.premiado).length };
  },

  /* Público */
  async ficha(ctx) {
    const id = str(ctx.in.id ?? ctx.query.id);
    const p = (await listar(COL.puntos)).find((x) => str(x.id) === id);
    if (!p || !p.activo) fail("Local no encontrado.", 404);
    const entradas = (await listar(COL.entradas)).filter((e) => str(e.negocio_id) === str(p.negocio_id) && (str(e.punto_id) === id || !e.punto_id));
    const respuestas = await listar(COL.respuestas);
    const opiniones = entradas.filter((e) => esVerificada(e) && visible(e) && str(e.punto_id) === id)
      .sort((a, b) => str(b.fecha).localeCompare(str(a.fecha))).slice(0, 20).map((e) => opinionPublica(e, respuestas));
    const cafes = (await listar(COL.cafes)).filter((c) => str(c.punto_id) === id && c.activo !== false).sort((a, b) => int(a.orden) - int(b.orden));
    const premios = (await listar(COL.premios)).filter((x) => str(x.negocio_id) === str(p.negocio_id) && premioVigente(x));
    const u = await usuarioActual(ctx);
    return {
      punto: puntoPublico(p), cafes: cafes.map(cafePublico), premios: premios.map(premioPublico),
      promedios: promedios(entradas.filter((e) => str(e.punto_id) === id)), opiniones, sesion: !!u,
    };
  },
  /** Locales activos (para buscar uno al anotar a mano y para el directorio). */
  async locales() {
    const l = (await listar(COL.puntos)).filter((p) => p.activo);
    return { locales: l.map((p) => ({ id: p.id, nombre: p.nombre, tipo_etiqueta: TIPOS_NEGOCIO[str(p.tipo)] ?? "", ciudad: p.ciudad ?? "", provincia: p.provincia ?? "" })) };
  },

  /* Negocio (gratis para todos los perfiles) */
  async mis_puntos(ctx) {
    const u = await requiereUsuario(ctx);
    const puntos = (await listar(COL.puntos)).filter((p) => str(p.negocio_id) === u.id);
    const ids = new Set(puntos.map((p) => str(p.id)));
    return {
      puntos: puntos.map((p) => ({ ...puntoPublico(p), activo: !!p.activo, codigo: p.codigo, url_qr: urlSello(str(p.codigo)), url_ficha: urlFicha(str(p.id)), texto_cartel: p.texto_cartel ?? "" })),
      cafes: (await listar(COL.cafes)).filter((c) => ids.has(str(c.punto_id))).map((c) => ({ ...cafePublico(c), punto_id: c.punto_id, activo: c.activo !== false, orden: int(c.orden) })),
      premios: (await listar(COL.premios)).filter((x) => str(x.negocio_id) === u.id).map((x) => ({ ...premioPublico(x), desde: x.desde ?? "", activo: !!x.activo, limite_persona: x.limite_persona ?? 0, puntos: x.puntos ?? [] })),
      tipos: TIPOS_NEGOCIO, tipos_premio: TIPOS_PREMIO,
    };
  },
  async guardar_punto(ctx) {
    const u = await requiereUsuario(ctx);
    const i = ctx.in, id = str(i.id);
    const nombre = t(i.nombre, 100);
    if (nombre.length < 2) fail("Escribe el nombre del local.", 422);
    const todos: Doc = {
      nombre, tipo: TIPOS_NEGOCIO[str(i.tipo)] ? str(i.tipo) : "cafeteria", descripcion: tl(i.descripcion, 600), direccion: t(i.direccion, 160),
      ciudad: t(i.ciudad, 80), provincia: provinciaEcuador(i.provincia), lat: coord(i.lat, 90), lng: coord(i.lng, 180), horario: t(i.horario, 160),
      redes: t(i.redes, 200), texto_cartel: t(i.texto_cartel, 120),
    };
    // Al editar, lo que no se envía se conserva (p. ej. la ubicación del local).
    const datos: Doc = { actualizado: nowIso() };
    for (const k of Object.keys(todos)) if (!id || k === "nombre" || i[k] !== undefined) datos[k] = todos[k];
    let r: Doc = {};
    await mutar(COL.puntos, (l) => {
      if (id) {
        const previo = l.find((p) => str(p.id) === id);
        if (!previo || str(previo.negocio_id) !== u.id) fail("Local no encontrado.", 404);
        r = { ...previo, ...datos };
        return l.map((p) => (str(p.id) === id ? r : p));
      }
      if (l.filter((p) => str(p.negocio_id) === u.id).length >= MAX_PUNTOS) fail(`Puedes tener hasta ${MAX_PUNTOS} locales o sucursales.`, 422);
      r = { id: uid(), negocio_id: u.id, ...datos, codigo: codigoAleatorio(), secreto: randomBytes(16).toString("hex"), activo: true, creado: nowIso() };
      return [...l, r];
    });
    return { punto: { ...puntoPublico(r), activo: r.activo, codigo: r.codigo, url_qr: urlSello(str(r.codigo)), url_ficha: urlFicha(str(r.id)) } };
  },
  async borrar_punto(ctx) {
    const u = await requiereUsuario(ctx);
    const p = await puntoPropio(u, ctx.in.id);
    await mutar(COL.puntos, (l) => l.filter((x) => str(x.id) !== str(p.id)));
    await mutar(COL.cafes, (l) => l.filter((c) => str(c.punto_id) !== str(p.id)));
    return { borrado: p.id };
  },
  async activar_punto(ctx) {
    const u = await requiereUsuario(ctx);
    const p = await puntoPropio(u, ctx.in.id);
    const activo = bool(ctx.in.activo);
    await mutar(COL.puntos, (l) => l.map((x) => (str(x.id) === str(p.id) ? { ...x, activo } : x)));
    return { id: p.id, activo };
  },
  async regenerar_codigo(ctx) {
    const u = await requiereUsuario(ctx);
    const p = await puntoPropio(u, ctx.in.id);
    const codigo = codigoAleatorio();
    await mutar(COL.puntos, (l) => l.map((x) => (str(x.id) === str(p.id) ? { ...x, codigo, secreto: randomBytes(16).toString("hex") } : x)));
    return { id: p.id, codigo, url_qr: urlSello(codigo) };
  },
  /** SVG del QR (el impreso o el «QR del día», que cambia cada minuto). */
  async qr(ctx) {
    const u = await requiereUsuario(ctx);
    const p = await puntoPropio(u, ctx.in.id ?? ctx.query.id);
    const dia = bool(ctx.in.dia ?? ctx.query.dia);
    const url = urlSello(str(p.codigo), dia ? tokenDia(str(p.secreto)) : "");
    const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#3b1a0c", light: "#ffffff" } });
    return { url, svg, vence_en: dia ? 60 - Math.floor((Date.now() / 1000) % 60) : null };
  },
  async guardar_cafe(ctx) {
    const u = await requiereUsuario(ctx);
    const i = ctx.in;
    const p = await puntoPropio(u, i.punto_id);
    const nombre = t(i.nombre, 100);
    if (nombre.length < 2) fail("Escribe el nombre del café.", 422);
    const precio = i.precio === undefined || i.precio === null || i.precio === "" ? null : Math.max(0, Math.round(num(i.precio) * 100) / 100);
    const datos = {
      punto_id: p.id, negocio_id: u.id, nombre, origen: t(i.origen, 120), variedad: t(i.variedad, 60), proceso: t(i.proceso, 40), tueste: t(i.tueste, 40),
      precio, lote_id: t(i.lote_id, 40), activo: i.activo === undefined ? true : bool(i.activo), orden: int(i.orden),
    };
    let r: Doc = {};
    await mutar(COL.cafes, (l) => {
      const id = str(i.id);
      if (id) {
        const previo = l.find((c) => str(c.id) === id);
        if (!previo || str(previo.negocio_id) !== u.id) fail("Café no encontrado.", 404);
        r = { ...previo, ...datos };
        return l.map((c) => (str(c.id) === id ? r : c));
      }
      if (l.filter((c) => str(c.punto_id) === str(p.id)).length >= MAX_CAFES) fail(`Hasta ${MAX_CAFES} cafés por local.`, 422);
      r = { id: uid(), ...datos, creado: nowIso() };
      return [...l, r];
    });
    return { cafe: r };
  },
  async borrar_cafe(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.id);
    let habia = false;
    await mutar(COL.cafes, (l) => l.filter((c) => (str(c.id) === id && str(c.negocio_id) === u.id ? ((habia = true), false) : true)));
    if (!habia) fail("Café no encontrado.", 404);
    return { borrado: id };
  },
  async guardar_premio(ctx) {
    const u = await requiereUsuario(ctx);
    const i = ctx.in;
    const tipo = TIPOS_PREMIO[str(i.tipo)] ? str(i.tipo) : "";
    if (!tipo) fail("Elige el tipo de premio.", 422);
    const nombre = t(i.nombre, 80);
    if (nombre.length < 2) fail("Escribe qué gana el cliente (p. ej. «Un café gratis»).", 422);
    const sellos = tipo === "sellos" ? int(i.sellos) : null;
    if (tipo === "sellos" && (!sellos || sellos < 2 || sellos > 50)) fail("La tarjeta de sellos va de 2 a 50 sellos.", 422);
    const misPuntos = new Set((await listar(COL.puntos)).filter((p) => str(p.negocio_id) === u.id).map((p) => str(p.id)));
    if (!misPuntos.size) fail("Primero crea tu local.", 422);
    const puntos = (Array.isArray(i.puntos) ? i.puntos : []).map(str).filter((x: string) => misPuntos.has(x));
    const fecha = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : "");
    const datos = {
      negocio_id: u.id, tipo, nombre, descripcion: tl(i.descripcion, 300), sellos, desde: fecha(i.desde), hasta: fecha(i.hasta),
      limite_persona: Math.max(0, Math.min(100, int(i.limite_persona))), puntos, activo: i.activo === undefined ? true : bool(i.activo),
    };
    let r: Doc = {};
    await mutar(COL.premios, (l) => {
      const id = str(i.id);
      if (id) {
        const previo = l.find((x) => str(x.id) === id);
        if (!previo || str(previo.negocio_id) !== u.id) fail("Premio no encontrado.", 404);
        r = { ...previo, ...datos };
        return l.map((x) => (str(x.id) === id ? r : x));
      }
      if (l.filter((x) => str(x.negocio_id) === u.id).length >= MAX_PREMIOS) fail(`Hasta ${MAX_PREMIOS} premios.`, 422);
      r = { id: uid(), ...datos, creado: nowIso() };
      return [...l, r];
    });
    return { premio: r };
  },
  async borrar_premio(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.id);
    let habia = false;
    await mutar(COL.premios, (l) => l.filter((x) => (str(x.id) === id && str(x.negocio_id) === u.id ? ((habia = true), false) : true)));
    if (!habia) fail("Premio no encontrado.", 404);
    return { borrado: id };
  },
  /** Sellos de mis locales que esperan que el negocio los valide. */
  async por_validar(ctx) {
    const u = await requiereUsuario(ctx);
    const puntos = new Map((await listar(COL.puntos)).filter((p) => str(p.negocio_id) === u.id).map((p) => [str(p.id), str(p.nombre)]));
    const l = (await listar(COL.entradas)).filter((e) => str(e.negocio_id) === u.id && esPendiente(e))
      .sort((a, b) => str(b.creado).localeCompare(str(a.creado))).slice(0, 200);
    return {
      pendientes: l.map((e) => ({
        id: e.id, fecha: e.creado, cliente: str(e.autor_corto) || "Cliente", local: puntos.get(str(e.punto_id)) ?? e.lugar,
        cafe_nombre: e.nombre_cafe, tipo: e.tipo, cafe: e.cafe ?? null, ambiente: e.ambiente ?? null, servicio: e.servicio ?? null,
        comentario: e.comentario ?? "",
      })),
    };
  },
  /** El negocio confirma (aceptar) o rechaza un sello. Al validar se entregan los premios ganados. */
  async validar(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.entrada_id), aceptar = bool(ctx.in.aceptar);
    if (!(await cupo(ctx, "pasaporte_validar", 300, 3600))) fail("Demasiadas validaciones. Espera un poco.", 429);
    let entrada: Doc | null = null;
    let todas: Doc[] = [];
    await mutar(COL.entradas, (l) => {
      todas = l.map((e) => {
        if (str(e.id) !== id || str(e.negocio_id) !== u.id) return e;
        if (!esPendiente(e)) fail(e.validacion === "rechazada" ? "Este sello ya fue rechazado." : "Este sello ya fue validado.", 409);
        entrada = { ...e, verificado: aceptar, validacion: aceptar ? "validada" : "rechazada", validado: nowIso() };
        return entrada;
      });
      return todas;
    });
    if (!entrada) fail("Sello no encontrado en tus locales.", 404);
    const e = entrada as Doc;
    const punto = (await listar(COL.puntos)).find((p) => str(p.id) === str(e.punto_id));
    let ganados: Doc[] = [];
    if (aceptar && punto) {
      const fila = await db.usuario.findUnique({ where: { id: str(e.uid) } });
      if (fila) ganados = await evaluarPremios(aDoc(fila), punto, e, todas, str(e.ref));
    }
    const lugar = str(punto?.nombre ?? e.lugar);
    if (aceptar) void notificar(str(e.uid), "sistema", `${lugar} validó tu sello`, ganados.length ? "Ganaste: " + ganados.map((c) => c.premio_nombre).join(", ") : "Ya suma a tu pasaporte.", ganados.length ? "/pasaporte/#premios" : "/pasaporte/");
    else void notificar(str(e.uid), "sistema", `${lugar} no validó tu sello`, "Si fue un error, pide al local que lo revise.", "/pasaporte/");
    return { entrada_id: id, validacion: e.validacion, premios: ganados.map((c) => ({ premio: c.premio_nombre, cliente: c.uid_corto })) };
  },
  async estadisticas(ctx) {
    const u = await requiereUsuario(ctx);
    const punto = str(ctx.in.punto_id ?? ctx.query.punto_id);
    const desde = Date.now() - 30 * 86_400_000;
    const mias = (await listar(COL.entradas)).filter((e) => str(e.negocio_id) === u.id && (!punto || str(e.punto_id) === punto) && esVerificada(e) && visible(e));
    const recientes = mias.filter((e) => fechaMs(e.creado) >= desde);
    const porCliente = new Map<string, number>();
    for (const e of mias) porCliente.set(str(e.uid), (porCliente.get(str(e.uid)) ?? 0) + 1);
    const porCafe = new Map<string, Doc[]>();
    for (const e of mias) porCafe.set(str(e.nombre_cafe), [...(porCafe.get(str(e.nombre_cafe)) ?? []), e]);
    const canjes = (await listar(COL.canjes)).filter((c) => str(c.negocio_id) === u.id);
    return {
      sellos_30: recientes.length, sellos_total: mias.length, clientes: porCliente.size,
      por_validar: (await listar(COL.entradas)).filter((e) => str(e.negocio_id) === u.id && esPendiente(e)).length,
      clientes_que_vuelven: [...porCliente.values()].filter((n) => n >= 2).length,
      promedios: promedios(mias),
      cafes: [...porCafe.entries()].map(([nombre, l]) => ({ nombre, sellos: l.length, promedio: media(l.map((e) => e.cafe).filter((x) => typeof x === "number")) }))
        .sort((a, b) => b.sellos - a.sellos).slice(0, 10),
      referidos: (await listar(COL.referidos)).filter((r) => str(r.negocio_id) === u.id).length,
      premios_ganados: canjes.length, premios_canjeados: canjes.filter((c) => c.estado === "canjeado").length,
    };
  },
  async opiniones(ctx) {
    const u = await requiereUsuario(ctx);
    const respuestas = await listar(COL.respuestas);
    const l = (await listar(COL.entradas)).filter((e) => str(e.negocio_id) === u.id && esVerificada(e) && e.estado !== "moderada")
      .sort((a, b) => str(b.fecha).localeCompare(str(a.fecha))).slice(0, 100);
    const puntos = new Map((await listar(COL.puntos)).map((p) => [str(p.id), str(p.nombre)]));
    return { opiniones: l.map((e) => ({ ...opinionPublica(e, respuestas), local: puntos.get(str(e.punto_id)) ?? e.lugar, reportada: e.estado === "reportada" })) };
  },
  async responder(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.entrada_id), texto = tl(ctx.in.texto, 400);
    const e = (await listar(COL.entradas)).find((x) => str(x.id) === id);
    if (!e || str(e.negocio_id) !== u.id) fail("Opinión no encontrada.", 404);
    if (!(await cupo(ctx, "pasaporte_respuesta", 30, 3600))) fail("Demasiadas respuestas. Espera un poco.", 429);
    await mutar(COL.respuestas, (l) => {
      const resto = l.filter((r) => str(r.entrada_id) !== id);
      return texto ? [...resto, { id: "r-" + id, entrada_id: id, negocio_id: u.id, texto, fecha: nowIso() }] : resto;
    });
    if (texto) void notificar(str(e.uid), "sistema", "El local respondió tu opinión", texto.slice(0, 120), "/pasaporte/");
    return { entrada_id: id, respuesta: texto || null };
  },
  async reportar(ctx) {
    const u = await requiereUsuario(ctx);
    const id = str(ctx.in.entrada_id), motivo = t(ctx.in.motivo, 200);
    let hay = false;
    await mutar(COL.entradas, (l) => l.map((e) => (str(e.id) === id && str(e.negocio_id) === u.id ? ((hay = true), { ...e, estado: "reportada", reporte: { motivo, fecha: nowIso() } }) : e)));
    if (!hay) fail("Opinión no encontrada.", 404);
    void notificarAdmins("reporte", "Opinión del pasaporte reportada", motivo || "Sin motivo", "/admin/");
    return { reportada: id };
  },
  async canjear(ctx) {
    const u = await requiereUsuario(ctx);
    const codigo = str(ctx.in.codigo).replace(/\D/g, "");
    if (!(await cupo(ctx, "pasaporte_canje", 30, 600))) fail("Demasiados intentos. Espera unos minutos.", 429);
    let r: Doc | null = null;
    await mutar(COL.canjes, (l) => l.map((c) => {
      if (str(c.codigo) !== codigo || str(c.negocio_id) !== u.id) return c;
      if (c.estado !== "disponible") fail("Este premio ya fue canjeado.", 409);
      if (c.hasta && fechaMs(c.hasta) + 86_400_000 < Date.now()) fail("Este premio venció.", 410);
      r = { ...c, estado: "canjeado", canjeado: nowIso() };
      return r;
    }));
    if (!r) fail("Código no encontrado en tus locales.", 404);
    const c = r as Doc;
    return { premio: c.premio_nombre, cliente: c.uid_corto, canjeado: c.canjeado };
  },

  /* Administración */
  async admin_reportadas(ctx) {
    requiereAdmin(ctx);
    return { opiniones: (await listar(COL.entradas)).filter((e) => e.estado === "reportada").map((e) => ({ id: e.id, comentario: e.comentario, lugar: e.lugar, reporte: e.reporte })) };
  },
  async admin_moderar(ctx) {
    requiereAdmin(ctx);
    const id = str(ctx.in.id), estado = str(ctx.in.estado) === "moderada" ? "moderada" : "visible";
    await mutar(COL.entradas, (l) => l.map((e) => (str(e.id) === id ? { ...e, estado } : e)));
    return { id, estado };
  },
};

/** Aviso de lanzamiento en Comunidad (y por tanto en la burbuja de novedades). Idempotente. */
export function publicarAvisoPasaporte() {
  return publicarAvisoComunidad("servicio", {
    id: "pasaporte-cafe", oficial_redcafe: true, titulo: "Pasaporte de café (gratis)",
    texto_aviso: "Guarda los cafés que tomas y compras, califica café, ambiente y servicio, y gana premios. Si tienes cafetería o vendes café, crea tu QR gratis.",
    enlace_aviso: "/pasaporte/",
  });
}

export const pasaporte: Modulo = { acciones, noValida: { mensaje: "Acción no válida.", codigo: 400 } };
