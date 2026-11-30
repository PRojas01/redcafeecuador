// Guardar el perfil sin pisar cambios más recientes.
//
// El formulario puede estar abierto con datos viejos (otra pestaña, otro
// teléfono). Envía en «base» lo que mostraba al abrirse y aquí se compara:
//  - campo que la persona no tocó → se conserva lo que hay en la base de datos;
//  - campo que tocó y que además cambió en otro lado → 409, no se guarda nada.
// Sin «base» (páginas guardadas en caché) todo funciona como antes.
import type { Doc } from "./docs.js";
import { fail } from "./http.js";
import { str } from "./util.js";

const CAMPOS: Record<string, string> = { nombre: "el nombre", email: "el correo", telefono: "el teléfono", whatsapp: "el WhatsApp", provincia: "la provincia", pais: "el país" };
const limpio = (k: string, v: unknown) => {
  const s = str(v).trim();
  return k === "email" ? s.toLowerCase() : k === "pais" ? s || "EC" : s;
};

export function conservarLoNoTocado(entrada: Doc, actual: Doc): Doc {
  const base = entrada.base;
  if (!base || typeof base !== "object" || Array.isArray(base)) return entrada;
  const res: Doc = { ...entrada }, chocan: string[] = [];
  for (const [k, nombre] of Object.entries(CAMPOS)) {
    if (!(k in base) || !(k in entrada)) continue;
    const nuevo = limpio(k, entrada[k]), abierto = limpio(k, base[k]), guardado = limpio(k, actual[k]);
    if (nuevo === abierto) res[k] = guardado;
    else if (guardado !== abierto && guardado !== nuevo) chocan.push(nombre);
  }
  if (chocan.length) fail(`Desde otro dispositivo o pestaña cambió ${chocan.join(" y ")}. Recarga la página para ver lo último; no se guardó nada.`, 409);
  return res;
}
