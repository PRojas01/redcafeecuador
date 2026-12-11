// Base de contactos para campañas por perfil (descarga CSV desde /admin/).
// Usa los mismos filtros que los mensajes masivos (audiencia.ts) y añade el
// filtro de consentimiento. LOPDP: las cuentas cerradas o suspendidas nunca
// salen (filtrarMiembros solo devuelve activas) y quien se dio de baja de
// novedades queda fuera salvo que el admin lo pida a propósito; cada fila
// dice qué consentimiento dio el contacto y cuándo.
import { aceptaNovedades, aceptaWhatsapp, filtrarMiembros, leerFiltros, siNo, telefonoInternacional, whatsappDe, type Filtros } from "./audiencia.js";
import type { Doc } from "./docs.js";
import { miembroRoles } from "./usuarios.js";
import { celdaCsv, emailValido, str } from "./util.js";

export const CONSENTIMIENTOS = ["alguno", "correo", "whatsapp", "todos"] as const;
export type Consentimiento = (typeof CONSENTIMIENTOS)[number];
export type FiltrosContactos = Filtros & { consentimiento: Consentimiento; incluir_bajas: boolean };

const ETIQUETA_ROL: Record<string, string> = {
  productor: "Productor", vendedor: "Vendedor / tostador", comprador: "Comprador", bar: "Bar / cafetería",
  barista: "Barista", certificador: "Certificador / catador", transportista: "Transportista", pilador: "Pilador",
  exportador: "Exportador", proveedor: "Proveedor", amante: "Amante del café", asesor: "Asesor",
};

export function leerFiltrosContactos(i: Doc): FiltrosContactos {
  // En la URL los perfiles llegan como «roles=productor,barista».
  const roles = typeof i.roles === "string" ? i.roles.split(",") : i.roles;
  const c = str(i.consentimiento) as Consentimiento;
  return {
    ...leerFiltros({ ...i, roles }),
    consentimiento: CONSENTIMIENTOS.includes(c) ? c : "alguno",
    incluir_bajas: siNo(i.incluir_bajas, false),
  };
}

/** Retiró un consentimiento después de registrarse (enlace del correo, «Mi cuenta» o admin). */
export function seDioDeBaja(m: Doc): boolean {
  const c = m.consentimientos ?? {};
  const retirado = (x: Doc | undefined) => !!x && x.aceptado === false && !/^v\d+$/.test(str(x.version));
  return retirado(c.marketing) || retirado(c.whatsapp);
}

const fechaCorta = (v: unknown) => str(v).slice(0, 10);
/** Código de país, espacio y número: con el espacio Excel lo deja como texto (no lo pasa a 5,9E+11 ni quita ceros). */
const tel = (d: string) => (d ? `${d.slice(0, 3)} ${d.slice(3)}` : "");

export async function contactosFiltrados(f: FiltrosContactos, miembros?: Doc[]) {
  const filas: Doc[] = [];
  let bajas = 0;
  for (const m of await filtrarMiembros(f, miembros)) {
    const correo = aceptaNovedades(m), wa = aceptaWhatsapp(m);
    if (seDioDeBaja(m) && !f.incluir_bajas) { bajas++; continue; }
    if (f.consentimiento === "alguno" && !correo && !wa) continue;
    if (f.consentimiento === "correo" && !correo) continue;
    if (f.consentimiento === "whatsapp" && !wa) continue;
    filas.push(m);
  }
  return { filas, bajas_excluidas: bajas };
}

export const CABECERA = [
  "Nombre", "Perfil principal", "Otros perfiles", "Provincia", "País", "Correo", "Teléfono", "WhatsApp",
  "Fecha de registro", "Acepta correos", "Fecha consentimiento correo", "Acepta WhatsApp", "Fecha consentimiento WhatsApp", "Se dio de baja",
];

export function filaContacto(m: Doc): string[] {
  const roles = miembroRoles(m).map((r) => ETIQUETA_ROL[r] ?? r);
  const c = m.consentimientos ?? {};
  const email = str(m.email).trim();
  return [
    str(m.nombre), roles[0] ?? "", roles.slice(1).join(", "), str(m.provincia), str(m.pais).toUpperCase() || "EC",
    emailValido(email) ? email : "", tel(telefonoInternacional(m.telefono)) || str(m.telefono), tel(whatsappDe(m)),
    fechaCorta(m.created_at),
    aceptaNovedades(m) ? "Sí" : "No", fechaCorta(c.marketing?.fecha),
    aceptaWhatsapp(m) ? "Sí" : "No", fechaCorta(c.whatsapp?.fecha),
    seDioDeBaja(m) ? "Sí" : "No",
  ];
}

/** CSV con BOM y «;» para que Excel en español lo abra con tildes y columnas. */
export function csvContactos(ms: Doc[]): string {
  return "﻿" + [CABECERA, ...ms.map(filaContacto)].map((f) => f.map(celdaCsv).join(";")).join("\r\n") + "\r\n";
}
