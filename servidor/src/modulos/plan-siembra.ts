// Plan Siembra 2027: semilla y plántulas de café verificadas, provincia por provincia.
//
// · Viveros y semilleristas se anotan como proveedores (variedades, provincia,
//   capacidad, registro GUIA de Agrocalidad).
// · Quien va a sembrar anota su intención (provincia, altura, variedades,
//   plantas, mes): arma el mapa de demanda y puede pedir plantas a un vivero.
// · Anotarse exige cuenta de Red Café con sesión iniciada.
//
// Red Café NO certifica semilla (lo hace la Autoridad Agraria, Ley Orgánica de
// Agrobiodiversidad, art. 39–40). Los niveles son de VERIFICACIÓN y los pone la
// administración:
//   1 Registrado · 2 Documentos verificados (RUC + certificado GUIA vigente)
//   3 Vivero verificado Red Café (visita) · 4 Semilla certificada oficial
// Cada nivel ≥ 2 vence al año; vencido, se muestra como 1.
import { fail, type Modulo } from "../lib/http.js";
import { listar, mutar, type Doc } from "../lib/docs.js";
import { cupo } from "../lib/seguridad.js";
import { notificar, notificarAdmins, publicarAvisoComunidad } from "../lib/avisos.js";
import { nombreDe, requiereAdmin, requiereUsuario, usuarioActual } from "../lib/usuarios.js";
import { provinciaEcuador, PROVINCIAS_EC } from "../lib/paises.js";
import { bool, fechaMs, int, nowIso, str, textoEntrada, uid, whatsappDigitos } from "../lib/util.js";

export const COL = {
  proveedores: "siembra-proveedores",
  interesados: "siembra-interesados",
  solicitudes: "siembra-solicitudes",
  ajustes: "siembra-ajustes",
} as const;

export const CONSENTIMIENTO_VERSION = "siembra-v1";
export const VARIEDADES: Record<string, string> = {
  sidra: "Sidra", "tipica-mejorada": "Típica Mejorada", tipica: "Típica", geisha: "Geisha", caturra: "Caturra", bourbon: "Bourbon",
  pacamara: "Pacamara", "sarchimor-4260": "Sarchimor 4260", "sarchimor-1669": "Sarchimor 1669", catucai: "Catucaí", acawa: "Acawa",
  "robusta-np": "Robusta clonal INIAP (NP-2024, NP-3013, NP-3056)", conilon: "Robusta Conilon", otra: "Otra variedad",
};
export const TIPOS: Record<string, string> = {
  semilla: "Semilla", plantula: "Plántula en funda", chapola: "Chapola", clon: "Clon (esqueje o injerto)",
};
export const NIVELES: Record<number, string> = {
  1: "Registrado (sin verificar)", 2: "Documentos verificados", 3: "Vivero verificado Red Café", 4: "Semilla certificada oficial",
};
export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const AÑO_MS = 365 * 86_400_000;
/** Etapa del plan. «registros» (por defecto): solo anotarse. La administración abre el directorio
 *  público y los pedidos de plantas («abierta») desde /admin/. */
export async function etapa(): Promise<"registros" | "abierta"> {
  const a = (await listar(COL.ajustes)).find((x) => x.id === "etapa");
  return a?.valor === "abierta" ? "abierta" : "registros";
}
async function exigirAbierta() {
  if ((await etapa()) !== "abierta") fail("Estamos en la etapa de registros. Los pedidos de plantas se abren pronto.", 409, { etapa: "registros" });
}

const t = (v: unknown, max: number) => textoEntrada(v, max).replace(/\s+/g, " ");
const tl = (v: unknown, max: number) => textoEntrada(v, max, true);
const lista = (v: unknown, val: Record<string, string>, nombre: string, requerido = true): string[] => {
  const l = (Array.isArray(v) ? v : str(v).split(",")).map((x) => str(x).trim()).filter(Boolean);
  const r = [...new Set(l)].filter((x) => x in val);
  if (requerido && !r.length) fail(`Elige al menos una opción en «${nombre}».`, 422);
  return r;
};
const entero = (v: unknown, min: number, max: number, nombre: string, requerido = false): number | null => {
  if ((v === undefined || v === null || v === "") && !requerido) return null;
  const n = int(v);
  if (!Number.isFinite(n) || n < min || n > max) fail(`${nombre}: escribe un número entre ${min} y ${max}.`, 422);
  return n;
};
const provincia = (v: unknown): string => {
  const p = provinciaEcuador(v);
  if (!p) fail("Elige una provincia de Ecuador.", 422);
  return p;
};

/** Nivel que se muestra: los niveles 2–4 vencen al año de verificarse. */
export function nivelVigente(p: Doc, ahora = Date.now()): number {
  const n = Math.min(4, Math.max(1, int(p.nivel) || 1));
  if (n >= 2 && (!p.nivel_vence || fechaMs(p.nivel_vence) < ahora)) return 1;
  return n;
}
const activo = (p: Doc) => p.estado !== "pausado" && p.estado !== "suspendido";

const proveedorPublico = (p: Doc, conContacto: boolean) => {
  const nivel = nivelVigente(p);
  return {
    id: p.id, nombre: p.nombre, provincia: p.provincia, canton: p.canton ?? "", altura: p.altura ?? null,
    variedades: p.variedades ?? [], tipos: p.tipos ?? [], capacidad_mes: p.capacidad_mes ?? null,
    precio: p.precio ?? "", descripcion: p.descripcion ?? "", origen: p.origen ?? "",
    nivel, nivel_nombre: NIVELES[nivel], verificado_at: nivel >= 2 ? p.verificado_at ?? null : null,
    // El WhatsApp del vivero solo se muestra a usuarios con sesión (el vivero lo aceptó al anotarse).
    whatsapp: conContacto ? p.whatsapp ?? "" : "",
  };
};
const ordenar = (a: Doc, b: Doc) => nivelVigente(b) - nivelVigente(a) || str(a.nombre).localeCompare(str(b.nombre), "es");

async function proveedorDe(uidU: string): Promise<Doc | null> {
  return (await listar(COL.proveedores)).find((p) => str(p.uid) === uidU) ?? null;
}
async function interesDe(uidU: string): Promise<Doc | null> {
  return (await listar(COL.interesados)).find((p) => str(p.uid) === uidU) ?? null;
}

/** Cobertura por provincia y demanda por variedad (solo cifras, sin datos personales). */
async function resumen() {
  const prov = (await listar(COL.proveedores)).filter(activo);
  const int_ = await listar(COL.interesados);
  const porProvincia = PROVINCIAS_EC.map((nombre) => {
    const l = prov.filter((p) => p.provincia === nombre);
    const d = int_.filter((i) => i.provincia === nombre);
    return {
      provincia: nombre, proveedores: l.length, verificados: l.filter((p) => nivelVigente(p) >= 2).length,
      nivel_max: l.reduce((m, p) => Math.max(m, nivelVigente(p)), 0),
      interesados: d.length, plantas: d.reduce((s, i) => s + (int(i.plantas) || 0), 0),
    };
  });
  const demanda = Object.keys(VARIEDADES).map((v) => ({
    variedad: v, nombre: VARIEDADES[v],
    interesados: int_.filter((i) => (i.variedades ?? []).includes(v)).length,
    proveedores: prov.filter((p) => (p.variedades ?? []).includes(v)).length,
  })).filter((x) => x.interesados || x.proveedores).sort((a, b) => b.interesados - a.interesados || b.proveedores - a.proveedores);
  return {
    proveedores: prov.length, verificados: prov.filter((p) => nivelVigente(p) >= 2).length,
    provincias_con_proveedor: porProvincia.filter((p) => p.proveedores).length,
    provincias_verificadas: porProvincia.filter((p) => p.verificados).length,
    interesados: int_.length, plantas: int_.reduce((s, i) => s + (int(i.plantas) || 0), 0),
    por_provincia: porProvincia, demanda, etapa: await etapa(),
    variedades: VARIEDADES, tipos: TIPOS, niveles: NIVELES, provincias: PROVINCIAS_EC, meses: MESES,
  };
}

const acciones: Modulo["acciones"] = {
  async resumen() {
    return resumen();
  },
  /** Directorio público de viveros activos, con filtros por provincia y variedad. */
  async listar(ctx) {
    const u = await usuarioActual(ctx);
    if ((await etapa()) !== "abierta") return { proveedores: [], sesion: !!u, etapa: "registros" };
    const pv = provinciaEcuador(ctx.query.provincia ?? ctx.in.provincia);
    const va = str(ctx.query.variedad ?? ctx.in.variedad);
    const l = (await listar(COL.proveedores)).filter(activo)
      .filter((p) => !pv || p.provincia === pv)
      .filter((p) => !va || (p.variedades ?? []).includes(va))
      .sort(ordenar);
    return { proveedores: l.map((p) => proveedorPublico(p, !!u)), sesion: !!u, etapa: "abierta" };
  },
  /** Lo mío: ficha de vivero, intención de siembra y solicitudes enviadas y recibidas. */
  async mio(ctx) {
    const u = await requiereUsuario(ctx);
    const p = await proveedorDe(u.id);
    const i = await interesDe(u.id);
    const sol = await listar(COL.solicitudes);
    return {
      proveedor: p ? { ...p, nivel_vigente: nivelVigente(p), nivel_nombre: NIVELES[nivelVigente(p)] } : null,
      interes: i,
      recibidas: p ? sol.filter((s) => str(s.vendedor_id) === u.id).sort((a, b) => str(b.creado).localeCompare(str(a.creado))) : [],
      enviadas: sol.filter((s) => str(s.comprador_id) === u.id).sort((a, b) => str(b.creado).localeCompare(str(a.creado))),
    };
  },
  async guardar_proveedor(ctx) {
    const u = await requiereUsuario(ctx);
    if (!bool(ctx.in.acepta)) fail("Acepta que publiquemos la ficha de tu vivero para continuar.", 428);
    if (!(await cupo(ctx, "siembra_guardar", 30, 3600))) fail("Demasiados cambios seguidos. Espera un poco.", 429);
    const nombre = t(ctx.in.nombre, 80);
    if (nombre.length < 3) fail("Escribe el nombre del vivero o semillero.", 422);
    const ruc = str(ctx.in.ruc).replace(/\D/g, "");
    if (ruc && ruc.length !== 13) fail("El RUC tiene 13 dígitos.", 422);
    const wa = whatsappDigitos(ctx.in.whatsapp);
    if (!wa || wa.length < 9) fail("Escribe un WhatsApp para que los compradores te escriban.", 422);
    const datos: Doc = {
      nombre, ruc, provincia: provincia(ctx.in.provincia), canton: t(ctx.in.canton, 60),
      altura: entero(ctx.in.altura, 0, 3500, "Altura (m s. n. m.)"),
      variedades: lista(ctx.in.variedades, VARIEDADES, "Variedades"), tipos: lista(ctx.in.tipos, TIPOS, "Qué ofreces"),
      capacidad_mes: entero(ctx.in.capacidad_mes, 1, 5_000_000, "Capacidad por mes"),
      precio: t(ctx.in.precio, 60), origen: tl(ctx.in.origen, 300), descripcion: tl(ctx.in.descripcion, 500),
      guia: t(ctx.in.guia, 40), whatsapp: wa,
    };
    let r: Doc = {}, nuevo = false, bajo = false;
    await mutar(COL.proveedores, (l) => {
      const previo = l.find((p) => str(p.uid) === u.id);
      nuevo = !previo;
      // Si cambian los papeles que se verificaron, vuelve a «Registrado» hasta revisarlos de nuevo.
      bajo = !!previo && int(previo.nivel) >= 2 && (previo.ruc !== datos.ruc || previo.guia !== datos.guia);
      r = {
        id: previo?.id ?? "sv-" + uid(), uid: u.id, nivel: 1, estado: "activo", creado: nowIso(), ...(previo ?? {}), ...datos,
        ...(bajo ? { nivel: 1, nivel_vence: null, nivel_nota: "Cambiaron el RUC o el registro GUIA: falta revisarlos de nuevo." } : {}),
        consentimiento: CONSENTIMIENTO_VERSION, actualizado: nowIso(),
      };
      return [...l.filter((p) => str(p.uid) !== u.id), r];
    });
    if (nuevo || bajo) void notificarAdmins("sistema", nuevo ? "Plan Siembra: nuevo vivero por verificar" : "Plan Siembra: vivero cambió sus papeles",
      `${nombre} · ${datos.provincia}`, "/admin/#redcafe-admin-siembra");
    return { proveedor: { ...r, nivel_vigente: nivelVigente(r), nivel_nombre: NIVELES[nivelVigente(r)] }, nuevo };
  },
  async pausar_proveedor(ctx) {
    const u = await requiereUsuario(ctx);
    const pausar = bool(ctx.in.pausar);
    let hay = false;
    await mutar(COL.proveedores, (l) => l.map((p) => {
      if (str(p.uid) !== u.id) return p;
      hay = true;
      if (p.estado === "suspendido") fail("La administración suspendió tu ficha. Escríbenos para revisarla.", 409);
      return { ...p, estado: pausar ? "pausado" : "activo", actualizado: nowIso() };
    }));
    if (!hay) fail("Aún no tienes ficha de vivero.", 404);
    return { estado: pausar ? "pausado" : "activo" };
  },
  async borrar_proveedor(ctx) {
    const u = await requiereUsuario(ctx);
    await mutar(COL.proveedores, (l) => l.filter((p) => str(p.uid) !== u.id));
    return { borrado: true };
  },
  async guardar_interes(ctx) {
    const u = await requiereUsuario(ctx);
    if (!(await cupo(ctx, "siembra_guardar", 30, 3600))) fail("Demasiados cambios seguidos. Espera un poco.", 429);
    const recomienden = bool(ctx.in.recomienden);
    const mes = str(ctx.in.mes);
    const datos: Doc = {
      provincia: provincia(ctx.in.provincia), canton: t(ctx.in.canton, 60),
      altura: entero(ctx.in.altura, 0, 3500, "Altura de la finca (m s. n. m.)"),
      plantas: entero(ctx.in.plantas, 1, 5_000_000, "Número de plantas", true),
      hectareas: ctx.in.hectareas === "" || ctx.in.hectareas == null ? null : Math.round(Math.min(10_000, Math.max(0, Number(ctx.in.hectareas) || 0)) * 10) / 10,
      variedades: lista(ctx.in.variedades, VARIEDADES, "Variedades", !recomienden), recomienden,
      mes: MESES.includes(mes) ? mes : "", financiamiento: bool(ctx.in.financiamiento), comentario: tl(ctx.in.comentario, 400),
    };
    let r: Doc = {};
    await mutar(COL.interesados, (l) => {
      const previo = l.find((i) => str(i.uid) === u.id);
      r = { id: previo?.id ?? "si-" + uid(), uid: u.id, creado: nowIso(), ...(previo ?? {}), ...datos, actualizado: nowIso() };
      return [...l.filter((i) => str(i.uid) !== u.id), r];
    });
    return { interes: r };
  },
  async borrar_interes(ctx) {
    const u = await requiereUsuario(ctx);
    await mutar(COL.interesados, (l) => l.filter((i) => str(i.uid) !== u.id));
    return { borrado: true };
  },
  /** Pedir plantas a un vivero: le llega un aviso y el comprador recibe el enlace de WhatsApp. */
  async solicitar(ctx) {
    const u = await requiereUsuario(ctx);
    await exigirAbierta();
    if (!(await cupo(ctx, "siembra_solicitud", 20, 86_400))) fail("Llegaste al máximo de pedidos por hoy.", 429);
    const p = (await listar(COL.proveedores)).find((x) => str(x.id) === str(ctx.in.proveedor_id));
    if (!p || !activo(p)) fail("Este vivero no está disponible.", 404);
    if (str(p.uid) === u.id) fail("No puedes pedirte plantas a ti mismo.", 422);
    const variedad = str(ctx.in.variedad);
    if (variedad && !(p.variedades ?? []).includes(variedad)) fail("Este vivero no ofrece esa variedad.", 422);
    const s: Doc = {
      id: "ss-" + uid(), proveedor_id: p.id, vendedor_id: p.uid, vivero: p.nombre, comprador_id: u.id,
      comprador: str(u.nombre).trim().split(/\s+/).slice(0, 2).join(" ") || "Usuario",
      variedad, variedad_nombre: VARIEDADES[variedad] ?? "", plantas: entero(ctx.in.plantas, 1, 5_000_000, "Número de plantas", true),
      mes: MESES.includes(str(ctx.in.mes)) ? str(ctx.in.mes) : "", mensaje: tl(ctx.in.mensaje, 400),
      // El contacto del comprador solo si él lo escribe para este pedido.
      contacto: t(ctx.in.contacto, 80), estado: "nueva", creado: nowIso(),
    };
    await mutar(COL.solicitudes, (l) => [...l, s].slice(-5000));
    void notificar(str(p.uid), "pedido", "Plan Siembra: te piden plantas", `${s.comprador} · ${s.plantas} plantas${s.variedad_nombre ? " de " + s.variedad_nombre : ""}`, "/plan-siembra/#mio");
    const texto = `Hola, vi su vivero ${p.nombre} en Plan Siembra 2027 de Red Café Ecuador. Me interesan ${s.plantas} plantas${s.variedad_nombre ? " de " + s.variedad_nombre : ""}${s.mes ? " para sembrar en " + s.mes : ""}.`;
    return { solicitud: s, whatsapp_link: p.whatsapp ? `https://wa.me/${str(p.whatsapp)}?text=${encodeURIComponent(texto)}` : "" };
  },
  async solicitud_estado(ctx) {
    const u = await requiereUsuario(ctx);
    const estado = ["nueva", "atendida", "descartada"].includes(str(ctx.in.estado)) ? str(ctx.in.estado) : "atendida";
    let hay = false;
    await mutar(COL.solicitudes, (l) => l.map((s) => (str(s.id) === str(ctx.in.id) && str(s.vendedor_id) === u.id ? ((hay = true), { ...s, estado, actualizado: nowIso() }) : s)));
    if (!hay) fail("Pedido no encontrado.", 404);
    return { id: ctx.in.id, estado };
  },

  /* Administración: revisar papeles y poner el nivel de verificación. */
  async admin_listar(ctx) {
    requiereAdmin(ctx);
    const l = (await listar(COL.proveedores)).sort((a, b) => nivelVigente(a) - nivelVigente(b) || str(b.creado).localeCompare(str(a.creado)));
    const i = (await listar(COL.interesados)).sort((a, b) => str(b.creado).localeCompare(str(a.creado)));
    const nombres = new Map<string, string>();
    for (const x of [...l, ...i]) if (!nombres.has(str(x.uid))) nombres.set(str(x.uid), await nombreDe(str(x.uid)));
    return {
      etapa: await etapa(),
      proveedores: l.map((p) => ({ ...p, usuario: nombres.get(str(p.uid)) ?? "", nivel_vigente: nivelVigente(p) })),
      interesados: i.map((x) => ({ ...x, usuario: nombres.get(str(x.uid)) ?? "" })),
      solicitudes: (await listar(COL.solicitudes)).length,
    };
  },
  /** Abre o cierra la etapa: «registros» (solo anotarse) o «abierta» (directorio y pedidos). */
  async admin_etapa(ctx) {
    requiereAdmin(ctx);
    const valor = str(ctx.in.etapa) === "abierta" ? "abierta" : "registros";
    await mutar(COL.ajustes, (l) => [...l.filter((x) => x.id !== "etapa"), { id: "etapa", valor, fecha: nowIso() }]);
    return { etapa: valor };
  },
  async admin_borrar(ctx) {
    requiereAdmin(ctx);
    const id = str(ctx.in.id), col = str(ctx.in.tipo) === "interesado" ? COL.interesados : COL.proveedores;
    let hay = false;
    await mutar(col, (l) => l.filter((x) => (str(x.id) === id ? ((hay = true), false) : true)));
    if (!hay) fail("No encontrado.", 404);
    return { borrado: id };
  },
  async admin_nivel(ctx) {
    requiereAdmin(ctx);
    const nivel = entero(ctx.in.nivel, 1, 4, "Nivel", true) as number;
    const estado = ["activo", "suspendido"].includes(str(ctx.in.estado)) ? str(ctx.in.estado) : "";
    const nota = tl(ctx.in.nota, 300);
    let r: Doc | null = null;
    await mutar(COL.proveedores, (l) => l.map((p) => {
      if (str(p.id) !== str(ctx.in.id)) return p;
      r = {
        ...p, nivel, nivel_nota: nota, ...(estado ? { estado } : {}),
        verificado_at: nivel >= 2 ? nowIso() : null, nivel_vence: nivel >= 2 ? new Date(Date.now() + AÑO_MS).toISOString() : null,
      };
      return r;
    }));
    if (!r) fail("Vivero no encontrado.", 404);
    const p = r as Doc;
    void notificar(str(p.uid), "sistema", `Plan Siembra: tu vivero quedó en «${NIVELES[nivel]}»`, nota || "Gracias por mantener tus papeles al día.", "/plan-siembra/#mio");
    return { proveedor: { ...p, nivel_vigente: nivelVigente(p) } };
  },
};

/** Aviso de lanzamiento en Comunidad (y en la burbuja de novedades). Idempotente. */
export function publicarAvisoPlanSiembra() {
  return publicarAvisoComunidad("servicio", {
    id: "plan-siembra-2027", oficial_redcafe: true, titulo: "Plan Siembra 2027",
    texto_aviso: "¿Vas a sembrar café o tienes vivero? Anótate gratis: viveros verificados por provincia y las variedades más buscadas de Ecuador.",
    enlace_aviso: "/plan-siembra/",
  });
}

export const planSiembra: Modulo = { acciones, noValida: { mensaje: "Acción no válida.", codigo: 400 } };
