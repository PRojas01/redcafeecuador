// Cuenta de Legacy (aliado): dueña de sus cursos y servicios.
//
// La administración elige la cuenta desde /admin/ (cursos → asignar_legacy).
// No se asigna sola por correo: el registro no verifica el correo y cualquiera
// podría registrarse con el de Legacy antes que Legacy.
import { db } from "./db.js";
import { listar, mutar, mutarMapa, type Doc } from "./docs.js";
import { fail } from "./http.js";
import { publicarAvisoComunidad, retirarAvisosComunidad } from "./avisos.js";
import { aDoc, miembroRoles } from "./usuarios.js";
import { nowIso, str, whatsappDigitos, whatsappDisplay } from "./util.js";
import { publicarCatalogoLegacy, publicarServiciosLegacy } from "./legacy-catalogo.js";

/** El mismo WhatsApp de los cursos (plataforma_cafe/lib/legacyOferta.ts). test/legacy-aliado.test.ts comprueba que coincidan. */
export const WHATSAPP_LEGACY = "593963291887";
const PREFIJO = "legacy-";
/** Nombre con el que Legacy aparece en las novedades de la Red. */
export const NOMBRE_LEGACY = "Legacy";

/* Sin precio ni alcance inventados: 0 se muestra como «A convenir» y Legacy completa la ficha. */
export const SERVICIOS_LEGACY = [
  { id: "legacy-asesoria-procesamiento-maquila", titulo: "Asesoría en procesamiento de café y maquila",
    descripcion: "Asesoría de Legacy en procesamiento de café y maquila. El alcance, las fechas y el precio se acuerdan directamente con Legacy." },
  { id: "legacy-asesoria-cafeteria", titulo: "Asesoría para montar tu cafetería",
    descripcion: "Asesoría de Legacy para montar tu cafetería. El alcance, las fechas y el precio se acuerdan directamente con Legacy." },
];

/** Id de la cuenta de Legacy, o "" si la administración aún no la eligió. */
export async function idCuentaLegacy(): Promise<string> {
  return str((await listar("aliados")).find((a) => a.id === "legacy")?.usuario_id);
}

export async function asignarLegacy(ident: string) {
  const clave = ident.trim();
  const fila = (await db.usuario.findUnique({ where: { id: clave } })) ?? (await db.usuario.findUnique({ where: { email: clave.toLowerCase() } }));
  if (!fila) fail("Miembro no encontrado. Legacy debe crear su cuenta primero.", 404);
  if (!fila.activo || fila.estado !== "activo") fail("Esa cuenta no está activa.", 422);
  const u = aDoc(fila), uid = str(u.id), ahora = nowIso();

  const aliado = (await listar("aliados")).find((a) => a.id === "legacy");
  const anterior = str(aliado?.usuario_id);
  if (anterior && anterior !== uid) fail("Legacy ya tiene otra cuenta asignada. Para cambiarla hay que revisarla antes.", 409);

  const asignados: string[] = [], deOtros: string[] = [];
  await mutar("contenido-cursos", (cs) => cs.map((c) => {
    const id = str(c.id);
    if (!id.startsWith(PREFIJO) || str(c.autor_id) === uid) return c;
    // Solo los que no tienen dueño: nunca se le quita un curso a otra persona.
    if (str(c.autor_id)) { deOtros.push(id); return c; }
    asignados.push(id);
    return { ...c, autor_id: uid, autor_asignado_at: ahora };
  }));

  // Quien se matriculó antes no sabía que Legacy vería su correo y teléfono.
  let contactosOcultos = 0;
  if (asignados.length) await mutarMapa("inscripciones-cursos", (m) => {
    for (const i of Object.values<Doc>(m)) {
      if (!i || typeof i !== "object" || !asignados.includes(str(i.curso)) || i.contacto_visible_autor === false) continue;
      i.contacto_visible_autor = false; i.contacto_oculto_por = "asignacion-legacy"; contactosOcultos++;
    }
    return m;
  });

  await db.usuario.update({ where: { id: uid }, data: { whatsapp: WHATSAPP_LEGACY } });

  // Cada servicio se crea una sola vez: si Legacy lo borra, no vuelve a aparecer.
  const yaCreados: string[] = Array.isArray(aliado?.servicios_creados) ? aliado!.servicios_creados : [];
  const creados: string[] = [];
  await mutar("servicios-terceros", (items) => {
    for (const s of items) {
      if (str(s.proveedor_id) === uid) Object.assign(s, { whatsapp: whatsappDisplay(WHATSAPP_LEGACY), whatsapp_link: whatsappDigitos(WHATSAPP_LEGACY) });
    }
    for (const s of SERVICIOS_LEGACY) {
      if (yaCreados.includes(s.id) || items.some((x) => x.id === s.id)) continue;
      items.push({
        ...s, categoria: "asesoria", provincia: str(u.provincia), cobertura: "", precio: 0, unidad: "servicio", imagenes: [],
        proveedor: u.nombre, proveedor_id: uid, proveedor_rol: u.rol, proveedor_roles: miembroRoles(u),
        whatsapp: whatsappDisplay(WHATSAPP_LEGACY), whatsapp_link: whatsappDigitos(WHATSAPP_LEGACY), email: u.email ?? "",
        visibilidad: "publico", verificado: false, oculto: false, created_at: ahora, creado_por: "admin",
      });
      creados.push(s.id);
    }
    return items;
  });

  await mutar("aliados", (l) => [
    ...l.filter((a) => a.id !== "legacy"),
    { ...(aliado ?? {}), id: "legacy", usuario_id: uid, servicios_creados: [...new Set([...yaCreados, ...creados])], asignado_at: aliado?.asignado_at ?? ahora },
  ]);
  // Novedades de la Red: la primera vez, Legacy entra como registro nuevo (con su nombre de
  // escuela, no el de la persona que abrió la cuenta) y sus servicios como servicios nuevos.
  if (!anterior) {
    await retirarAvisosComunidad([uid]);
    await publicarAvisoComunidad("miembro", { ...u, nombre: NOMBRE_LEGACY, created_at: ahora });
    for (const s of SERVICIOS_LEGACY) {
      if (creados.includes(s.id)) await publicarAvisoComunidad("servicio", { ...s, categoria: "asesoria", provincia: str(u.provincia), proveedor: NOMBRE_LEGACY, created_at: ahora });
    }
  }
  const cafes = await publicarCatalogoLegacy();
  const serviciosCatalogo = await publicarServiciosLegacy();
  return { miembro: u.nombre, cafes, servicios_catalogo: serviciosCatalogo, cursos: asignados, cursos_de_otros: deOtros, servicios: creados, contactos_ocultos: contactosOcultos };
}
