// Catálogo de cafés de Legacy Coffee (catálogo 2026 y lista de PVP que dio Pedro, 10-dic-2026).
//
// Se publica en el Marketplace como café tostado de la cuenta de Legacy, la que
// la administración eligió en /admin/ (cursos → asignar_legacy). Mientras no haya
// cuenta asignada no se publica nada.
//
// Cada producto se crea una sola vez (queda anotado en aliados.legacy.lotes_creados):
// si Legacy lo edita, se respetan sus cambios; si lo borra, no vuelve a aparecer.
//
// Regla de Pedro: en la web solo el precio normal (PVP). Los descuentos por
// volumen se mencionan sin cifras; Legacy los informa por WhatsApp. Pedido mínimo: un paquete
// (o 1 kg a granel).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { config } from "./config.js";
import { listar, mutar, type Doc } from "./docs.js";
import { guardarSubida } from "./archivos.js";
import { publicarAvisoComunidad } from "./avisos.js";
import { str, whatsappDigitos, whatsappDisplay } from "./util.js";
import { miembroRoles, aDoc } from "./usuarios.js";

const MARCA = "Legacy Coffee";
/** Los pedidos de café van al contacto del perfil de Legacy (Pedro, 10-dic-2026), no al WhatsApp de los cursos. */
export const WHATSAPP_PEDIDOS_LEGACY = "593998569355";
/** Pedro (10-dic-2026): desde una funda, envío aparte; desde 100 USD de pedido el envío va incluido. */
export const ENVIO_GRATIS_DESDE = 100;
const ENVIO = "Envío aparte, a coordinar con Legacy; desde 100 USD de pedido el envío va incluido.";
const DESCUENTOS = "¿Compras por volumen? Escríbele a Legacy por WhatsApp y te informa los descuentos.";

type Linea = { id: string; nombre: string; foto: string; texto: string; precios: Record<number, number>; granelKilo: number };

/** Textos del catálogo de Legacy; precios = PVP por presentación (gramos → USD).
 *  Pedro (10-dic-2026): de los paquetes, solo la presentación resaltada en su lista, la de 400 g. */
export const LINEAS_LEGACY: Linea[] = [
  {
    id: "specialty", nombre: "Specialty", foto: "legacy-specialty.jpg",
    texto: "Cafés exóticos de origen ecuatoriano, con balance neutro de acidez y amargor, un secado y tueste que resaltan el dulzor en taza para una experiencia suave y con gran aroma.",
    precios: { 400: 22 }, granelKilo: 37,
  },
  {
    id: "balanceado", nombre: "Balanceado", foto: "legacy-balanceado.jpg",
    texto: "Un blend de granos seleccionados y tostados para dar un sabor y aroma con excelente balance entre amargor, acidez y dulzor en taza. Muy adaptable a todos los gustos y tipos de extracción.",
    precios: { 400: 22 }, granelKilo: 37,
  },
  {
    id: "clasico", nombre: "Clásico", foto: "legacy-clasico.jpg",
    texto: "Un café con aroma y sabor fuertes y marcados; el amargor y el dulzor lo caracterizan, con cuerpo alto y una presencia fuerte en taza.",
    precios: { 400: 15 }, granelKilo: 22.5,
  },
];
/** Fotos de las bolsas del catálogo (Pedro: la foto principal es el paquete de cada presentación). */
const FOTO_BOLSA_400G = "legacy-bolsa-400g.jpg", FOTO_BOLSA_GRANEL = "legacy-bolsa-granel.jpg";
/** Existencias iniciales: el Marketplace marca «agotado» un café tostado sin unidades. Legacy las ajusta. */
const UNIDADES_INICIALES = 50;

const peso = (g: number) => (g >= 1000 ? `${g / 1000} kg` : `${g} g`);
const urlFoto = (f: string) => `/uploads/user-content/${f}`;

/** Los productos del catálogo, sin dueño todavía (id estable por producto). */
export function productosLegacy(): Doc[] {
  const out: Doc[] = [];
  for (const l of LINEAS_LEGACY) {
    for (const [g, precio] of Object.entries(l.precios)) {
      out.push({
        id: `legacy-${l.id}-${g}g`, variedad: l.nombre, pesoGramos: Number(g), precioUnidad: precio,
        descripcion: `${l.texto} Presentación de ${peso(Number(g))}, tostado por ${MARCA}. Se vende desde una funda. ${ENVIO} ${DESCUENTOS}`,
        ventaMinima: "1 funda",
        imagenes: [urlFoto(FOTO_BOLSA_400G), urlFoto(l.foto)],
      });
    }
    out.push({
      id: `legacy-${l.id}-granel`, variedad: `${l.nombre} a granel`, pesoGramos: 1000, precioUnidad: l.granelKilo,
      descripcion: `${l.texto} Café a granel, precio por kilo, para cafeterías y negocios, desde 1 kg. ${ENVIO} ${DESCUENTOS}`,
      imagenes: [urlFoto(FOTO_BOLSA_GRANEL), urlFoto(l.foto)], ventaMinima: "1 kg",
    });
  }
  return out;
}

/** Fotos de las asesorías que ya se crean al asignar la cuenta (legacy-aliado.ts), tomadas de legacy-academics.com. */
const FOTOS_ASESORIAS: Record<string, string> = {
  "legacy-asesoria-procesamiento-maquila": "legacy-servicio-procesamiento.jpg",
  "legacy-asesoria-cafeteria": "legacy-servicio-cafeteria.jpg",
};

/** Copia las fotos del catálogo a /uploads (y a la base, para que sobrevivan a cada despliegue). */
async function copiarFotos() {
  const dir = fileURLToPath(new URL("../datos/legacy-catalogo/", import.meta.url));
  for (const f of [...LINEAS_LEGACY.map((l) => l.foto), FOTO_BOLSA_400G, FOTO_BOLSA_GRANEL,
    ...SERVICIOS_CATALOGO_LEGACY.map((x) => x.foto), ...Object.values(FOTOS_ASESORIAS)]) {
    const destino = path.join(config.uploads, "user-content", f);
    if (fs.existsSync(destino)) continue;
    await guardarSubida(destino, fs.readFileSync(path.join(dir, f)));
  }
}

/** Publica en la cuenta de Legacy los productos que aún no se crearon. Devuelve los ids creados. */
export async function publicarCatalogoLegacy(): Promise<string[]> {
  const aliado = (await listar("aliados")).find((a) => a.id === "legacy");
  const uid = str(aliado?.usuario_id);
  if (!uid) return [];
  const yaCreados: string[] = Array.isArray(aliado!.lotes_creados) ? aliado!.lotes_creados : [];
  const pendientes = productosLegacy().filter((p) => !yaCreados.includes(str(p.id)));
  if (!pendientes.length) return [];
  const fila = await db.usuario.findUnique({ where: { id: uid } });
  if (!fila || !fila.activo || fila.estado !== "activo") return [];

  await copiarFotos();
  // Orden del catálogo en el Marketplace (más reciente primero): Specialty 400 g … Clásico a granel.
  const t0 = Date.now(), orden = productosLegacy().map((p) => p.id);
  const ahora = new Date(t0).toISOString(), creados: string[] = [];
  await mutar("lotes", (items) => {
    for (const p of pendientes) {
      if (items.some((x) => x.id === p.id)) { creados.push(str(p.id)); continue; }
      items.push({
        ...p, categoria: "terminado", estado: "tostado", finca: MARCA, marca: MARCA,
        productor: "Legacy", productor_id: uid, published_by: uid,
        provincia: "Pichincha", canton: "Quito", proceso: "", altura: null, score: null,
        precioSaco: 0, precioQuintal: 0, pesoSacoLb: null, stockSacos: 0, stockQuintales: 0,
        unidades: UNIDADES_INICIALES, certificacion: "", emoji: "☕", ventaMinima: p.ventaMinima ?? "",
        visibilidad: "publico", verificado: false, ejemplo: false, oculto: false,
        lat: -0.2004, lng: -78.4329, // Cumbayá (La Tejedora), dirección pública del catálogo
        catalogo_legacy: true, whatsapp_pedidos: WHATSAPP_PEDIDOS_LEGACY, envio_gratis_desde: ENVIO_GRATIS_DESDE, created_at: new Date(t0 - 1000 * orden.indexOf(p.id)).toISOString(), creado_por: "admin",
      });
      creados.push(str(p.id));
    }
    return items;
  });
  await mutar("aliados", (l) => l.map((a) => (a.id === "legacy" ? { ...a, lotes_creados: [...new Set([...yaCreados, ...creados])] } : a)));
  // Un solo aviso en las novedades de la Red, no uno por presentación.
  if (!yaCreados.length) {
    const p = productosLegacy().find((x) => x.id === "legacy-specialty-400g")!;
    await publicarAvisoComunidad("lote", { ...p, categoria: "terminado", estado: "tostado", finca: MARCA, productor: "Legacy", provincia: "Pichincha", created_at: ahora });
  }
  return creados;
}

/* ── Servicios del perfil de Legacy (tueste, maquila y cursos de pago) ── */

/** WhatsApp de los cursos de Legacy (el mismo de plataforma_cafe/lib/legacyOferta.ts). */
const WHATSAPP_CURSOS = "593963291887";

type ServicioCat = { id: string; titulo: string; descripcion: string; categoria: string; precio: number; unidad: string; wa: string; foto: string; curso?: string };

/** Sin precio inventado: 0 = «A convenir». Cursos al precio normal de legacyOferta.ts, sin descuentos. */
export const SERVICIOS_CATALOGO_LEGACY: ServicioCat[] = [
  { id: "legacy-tueste", foto: "legacy-servicio-tueste.jpg", titulo: "Servicio de tueste de café", categoria: "otro", precio: 0, unidad: "según volumen", wa: WHATSAPP_PEDIDOS_LEGACY,
    descripcion: "Legacy tuesta tu café verde con el perfil que buscas, en Cumbayá (Quito). Volumen mínimo, perfil de tueste, fechas y precio se acuerdan directamente con Legacy." },
  { id: "legacy-maquila-marca-propia", foto: "legacy-servicio-maquila.jpg", titulo: "Maquila de café: crea tu propia marca", categoria: "otro", precio: 0, unidad: "según volumen", wa: WHATSAPP_PEDIDOS_LEGACY,
    descripcion: "Legacy produce tu café con tu propia marca: selección del grano, tueste, molienda y empaque. Volumen mínimo, presentación, fechas y precio se acuerdan directamente con Legacy." },
  { id: "legacy-curso-barismo-profesional", foto: "legacy-curso-barismo-profesional.jpg", curso: "legacy-barismo-profesional", titulo: "Curso Barismo Profesional (Legacy)", categoria: "capacitacion", precio: 399, unidad: "persona", wa: WHATSAPP_CURSOS,
    descripcion: "El curso completo de barismo: 25 h presenciales y práctica en barra en la cafetería de Legacy. Programa, fechas y lo que incluye en la ficha del curso en la Academia." },
  { id: "legacy-curso-barista-en-casa", foto: "legacy-curso-barista-en-casa.jpg", curso: "legacy-barista-en-casa", titulo: "Curso Barista en Casa (Legacy)", categoria: "capacitacion", precio: 159, unidad: "persona (grupal)", wa: WHATSAPP_CURSOS,
    descripcion: "Tu inicio en el mundo del café: 8 horas presenciales para preparar buen café en casa. Programa y fechas en la ficha del curso en la Academia." },
  { id: "legacy-curso-barista-avanzado", foto: "legacy-curso-barista-avanzado.jpg", curso: "legacy-barista-avanzado", titulo: "Curso Barista Avanzado (Legacy)", categoria: "capacitacion", precio: 599, unidad: "persona", wa: WHATSAPP_CURSOS,
    descripcion: "Cafeología aplicada: 27 horas y prácticas en tostadora. Programa, requisitos y fechas en la ficha del curso en la Academia." },
];

/** Crea en la cuenta de Legacy los servicios que aún no se crearon (una sola vez cada uno). */
export async function publicarServiciosLegacy(): Promise<string[]> {
  const aliado = (await listar("aliados")).find((a) => a.id === "legacy");
  const uid = str(aliado?.usuario_id);
  if (!uid) return [];
  const yaCreados: string[] = Array.isArray(aliado!.servicios_catalogo_creados) ? aliado!.servicios_catalogo_creados : [];
  const pendientes = SERVICIOS_CATALOGO_LEGACY.filter((x) => !yaCreados.includes(x.id));
  const fotosPuestas = !!aliado!.fotos_asesorias_at;
  if (!pendientes.length && fotosPuestas) return [];
  const fila = await db.usuario.findUnique({ where: { id: uid } });
  if (!fila || !fila.activo || fila.estado !== "activo") return [];
  const u = aDoc(fila), t0 = Date.now(), creados: string[] = [];
  await copiarFotos();
  await mutar("servicios-terceros", (items) => {
    // Una sola vez: foto a las asesorías que aún no tienen (si Legacy ya puso la suya, se respeta).
    if (!fotosPuestas) for (const y of items) {
      const f = FOTOS_ASESORIAS[str(y.id)];
      if (f && str(y.proveedor_id) === uid && !(Array.isArray(y.imagenes) && y.imagenes.length)) y.imagenes = [urlFoto(f)];
    }
    pendientes.forEach((x, n) => {
      creados.push(x.id);
      if (items.some((y) => y.id === x.id)) return;
      items.push({
        id: x.id, titulo: x.titulo, descripcion: x.descripcion, categoria: x.categoria, precio: x.precio, unidad: x.unidad,
        provincia: "Pichincha", cobertura: "Ecuador", imagenes: [urlFoto(x.foto)], ...(x.curso ? { curso: x.curso, enlace: `/academia/${x.curso}/` } : {}),
        proveedor: "Legacy", proveedor_id: uid, proveedor_rol: u.rol, proveedor_roles: miembroRoles(u),
        whatsapp: whatsappDisplay(x.wa), whatsapp_link: whatsappDigitos(x.wa), whatsapp_pedidos: x.wa, email: "",
        visibilidad: "publico", verificado: false, oculto: false, catalogo_legacy: true,
        created_at: new Date(t0 - 1000 * n).toISOString(), creado_por: "admin",
      });
    });
    return items;
  });
  await mutar("aliados", (l) => l.map((a) => (a.id === "legacy"
    ? { ...a, servicios_catalogo_creados: [...new Set([...yaCreados, ...creados])], fotos_asesorias_at: a.fotos_asesorias_at ?? new Date(t0).toISOString() } : a)));
  return creados;
}
