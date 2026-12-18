// Arranque del servidor Red Café Ecuador.
import "./entorno.js";
import { serve } from "@hono/node-server";
import { crearApp } from "./app.js";
import { asegurarEsquema } from "./lib/esquema.js";
import { respaldarSubidasEnBase } from "./lib/archivos.js";
import { config } from "./lib/config.js";
import { purgarSesiones } from "./lib/sesion.js";
import { purgarIntentos } from "./lib/seguridad.js";
import { programarPrecios } from "./modulos/precios.js";
import { programarRespaldos } from "./modulos/respaldo.js";
import { programarSalud } from "./lib/salud.js";
import { restablecerPassAdminDesdeEntorno } from "./lib/admin.js";
import { actualizarSolicitudesCata } from "./lib/cata-legacy.js";
import { publicarCatalogoLegacy, publicarServiciosLegacy } from "./lib/legacy-catalogo.js";
import { publicarAvisoPasaporte } from "./modulos/pasaporte.js";
import { publicarAvisoPlanSiembra } from "./modulos/plan-siembra.js";

const app = crearApp();

for (const v of ["DATABASE_URL", "REDCAFE_CLAVE_DATOS"]) {
  if (!process.env[v]) console.warn(`[config] Falta ${v}: el sitio se sirve, pero la API responderá 503 hasta configurarla (ver servidor/DESPLIEGUE.md).`);
}

// La primera vez, crea las tablas. En segundo plano: el servidor empieza a
// escuchar enseguida aunque la base tarde o falle (la API avisará).
void asegurarEsquema()
  .then(() => restablecerPassAdminDesdeEntorno())
  // Solicitudes de cata anteriores → servicio de muestras de Legacy (una sola vez, reversible).
  .then(() => actualizarSolicitudesCata().then((n) => n && console.log(`[cata] ${n} solicitudes de cata pasadas al servicio de Legacy.`), (e) => console.error("[cata]", e?.message ?? e)))
  // Catálogo de cafés de Legacy en su cuenta (cada producto una sola vez).
  .then(() => publicarCatalogoLegacy().then((ids) => ids.length && console.log(`[legacy] ${ids.length} cafés del catálogo publicados.`), (e) => console.error("[legacy]", e?.message ?? e)))
  .then(() => publicarServiciosLegacy().then((ids) => ids.length && console.log(`[legacy] ${ids.length} servicios publicados.`), (e) => console.error("[legacy]", e?.message ?? e)))
  // Aviso «Nuevo en Red Café: Pasaporte de café» en Comunidad y la burbuja (una sola vez).
  .then(() => publicarAvisoPasaporte().catch((e) => console.error("[pasaporte]", e?.message ?? e)))
  // Aviso «Plan Siembra 2027» en Comunidad y la burbuja (una sola vez).
  .then(() => publicarAvisoPlanSiembra().catch((e) => console.error("[plan-siembra]", e?.message ?? e)))
  .then(() => respaldarSubidasEnBase().then((n) => n && console.log(`[archivos] ${n} fotos/documentos copiados a la base.`), (e) => console.error("[archivos] Respaldo en la base:", e?.message ?? e))).catch((e) => console.error("[esquema] No se pudieron crear las tablas:", e?.message ?? e));

serve({ fetch: app.fetch, port: config.puerto, // Si la plataforma fija PORT (GoDaddy, Render…), hay que escuchar en todas las interfaces.
  hostname: process.env.PORT ? "0.0.0.0" : process.env.HOST || "127.0.0.1" }, (info) => {
  console.log(`Red Café Ecuador · servidor en http://${info.address}:${info.port} · sitio ${config.sitio} · entorno ${config.entorno}`);
});

// Limpieza cada hora (sesiones caducadas e intentos viejos).
setInterval(() => {
  purgarSesiones().catch(() => {});
  purgarIntentos().catch(() => {});
}, 3600_000).unref();

// Precio del café: se refresca solo cada 6 h (fuera de pruebas).
if (process.env.REDCAFE_ENTORNO !== "prueba") {
  programarPrecios();
  programarRespaldos();
  programarSalud();
}
