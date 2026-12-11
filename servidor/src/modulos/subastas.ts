// Subastas Red Café Ecuador: reserva de puesto (solo interés) para la
// Primera Subasta Nacional de RedCaféEcuador (2027). Sin pago ni entrada y
// sin cupo garantizado mientras no haya sede ni fecha. El administrador ve
// el resumen y descarga las reservas en CSV.
import { Cruda, fail, type Ctx, type Modulo } from "../lib/http.js";
import { listar, mutar } from "../lib/docs.js";
import { cupo } from "../lib/seguridad.js";
import { notificarAdmins } from "../lib/avisos.js";
import { requiereAdmin } from "../lib/usuarios.js";
import { cortar, emailValido, largo, nowIso, str, uid, whatsappDigitos } from "../lib/util.js";
import { celdaCsv } from "./cursos.js";

export const EVENTO = "primera-subasta-nacional-2027";
export const TIPOS: Record<string, string> = {
  productor: "Productor",
  comprador: "Comprador",
  profesional: "Profesional del café",
  publico: "Público",
  feria: "Negocio en la feria",
  aliado: "Aliado",
  auspiciante: "Auspiciante",
};

const t = (v: unknown, max: number) => cortar(str(v).replace(/\s+/g, " ").trim(), max);

async function reservar(ctx: Ctx) {
  const tipo = str(ctx.in.tipo), nombre = t(ctx.in.nombre, 100), ciudad = t(ctx.in.ciudad, 80);
  const email = t(ctx.in.email, 160).toLowerCase(), whatsapp = whatsappDigitos(ctx.in.whatsapp).slice(0, 15);
  const empresa = t(ctx.in.empresa, 120);
  if (!TIPOS[tipo]) fail("Elige cómo asistirías.", 422);
  if (largo(nombre) < 2) fail("Escribe tu nombre.", 422);
  if (!email && !whatsapp) fail("Deja tu WhatsApp o tu correo.", 422);
  if (email && !emailValido(email)) fail("Revisa tu correo electrónico.", 422);
  if (whatsapp && whatsapp.length < 9) fail("Revisa tu número de WhatsApp.", 422);
  if (largo(ciudad) < 2) fail("Escribe tu ciudad.", 422);
  if (ctx.in.consentimiento !== true && str(ctx.in.consentimiento) !== "1") fail("Necesitamos tu autorización para guardar tus datos.", 422);
  if (!(await cupo(ctx, "subasta_reserva", 5, 600))) fail("Demasiados envíos. Espera unos minutos.", 429);
  const id = uid();
  let repetida = false;
  await mutar("reservas-subasta", (l) => {
    repetida = l.some((x) => str(x.evento) === EVENTO && str(x.tipo) === tipo &&
      ((email && str(x.email) === email) || (whatsapp && str(x.whatsapp) === whatsapp)));
    if (repetida) return l;
    return [...l, {
      id, evento: EVENTO, tipo, nombre, ...(empresa ? { empresa } : {}), email, whatsapp, ciudad,
      consentimiento: nowIso(), estado: "interes", origen: cortar(str(ctx.in.origen), 60), ts: nowIso(),
    }];
  });
  if (!repetida) {
    void notificarAdmins("sistema", "Nueva reserva para la subasta 2027", `${TIPOS[tipo]} · ${nombre} · ${ciudad}`, "/admin/#redcafe-admin-subastas");
  }
  return { id: repetida ? null : id, repetida };
}

async function reservasDelEvento() {
  return (await listar("reservas-subasta")).filter((x) => str(x.evento) === EVENTO);
}

export const subastas: Modulo = {
  acciones: {
    reservar,
    async resumen() {
      const l = await reservasDelEvento();
      const por_tipo: Record<string, number> = {};
      for (const k of Object.keys(TIPOS)) por_tipo[k] = 0;
      for (const r of l) por_tipo[str(r.tipo)] = (por_tipo[str(r.tipo)] ?? 0) + 1;
      const ultima = l.reduce((m, r) => (str(r.ts) > m ? str(r.ts) : m), "");
      return { total: l.length, por_tipo, etiquetas: TIPOS, ultima };
    },
    /** Lista para ver en /admin/: la más reciente primero. */
    async listar() {
      const l = (await reservasDelEvento()).slice().sort((a, b) => (str(b.ts) > str(a.ts) ? 1 : str(b.ts) < str(a.ts) ? -1 : 0));
      return {
        reservas: l.map((r) => ({
          fecha: str(r.ts), tipo: TIPOS[str(r.tipo)] ?? str(r.tipo), nombre: str(r.nombre), empresa: str(r.empresa),
          ciudad: str(r.ciudad), whatsapp: str(r.whatsapp), email: str(r.email), estado: str(r.estado),
        })),
      };
    },
    async exportar() {
      const l = await reservasDelEvento();
      const filas: string[][] = [["Fecha", "Tipo", "Nombre", "Empresa", "Ciudad", "WhatsApp", "Correo", "Estado"]];
      for (const r of l) filas.push([str(r.ts).slice(0, 10), TIPOS[str(r.tipo)] ?? str(r.tipo), str(r.nombre), str(r.empresa), str(r.ciudad), str(r.whatsapp), str(r.email), str(r.estado)]);
      const csv = "﻿" + filas.map((f) => f.map(celdaCsv).join(";")).join("\r\n") + "\r\n";
      const hoy = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      return new Cruda(csv, "text/csv; charset=utf-8", 200, { "Content-Disposition": `attachment; filename="redcafe-reservas-subasta-${hoy}.csv"`, "Cache-Control": "no-store" });
    },
  },
  // Reservar es público; ver y descargar, solo administración.
  guardia: (ctx, accion) => { if (accion !== "reservar") requiereAdmin(ctx); },
  noValida: { mensaje: "Acción no válida.", codigo: 400 },
};
