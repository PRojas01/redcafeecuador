import { beforeEach, describe, expect, it, vi } from "vitest";

// Datos de prueba ficticios (dominio .test): nunca miembros reales.
const m = vi.hoisted(() => ({ cols: {} as Record<string, any> }));
vi.mock("../src/lib/db.js", () => ({ db: {}, Prisma: {} }));
vi.mock("../src/lib/docs.js", () => ({
  listar: vi.fn(async (c: string) => structuredClone(m.cols[c] ?? [])),
  mapa: vi.fn(async (c: string) => structuredClone(m.cols[c] ?? {})),
}));
vi.mock("../src/lib/usuarios.js", async () => {
  const real = await vi.importActual<any>("../src/lib/usuarios.js");
  return { ROLES_MIEMBRO: real.ROLES_MIEMBRO, miembroRoles: real.miembroRoles, todosLosMiembros: vi.fn(async () => structuredClone(m.cols.miembros)) };
});

const { contactosFiltrados, csvContactos, leerFiltrosContactos, seDioDeBaja } = await import("../src/lib/contactos.js");

const movil = (resto: string) => "09" + resto;
const cons = (correo: boolean, wa: boolean, version = "v2") => ({
  acepta_marketing: correo,
  consentimientos: { marketing: { aceptado: correo, fecha: "2026-11-02T10:00:00Z", version }, whatsapp: { aceptado: wa, fecha: "2026-11-02T10:00:00Z", version } },
});
beforeEach(() => {
  m.cols = {
    miembros: [
      { id: "a", nombre: "Ana Prueba", rol: "productor", roles: ["productor", "vendedor"], provincia: "Loja", email: "a@ejemplo.test", whatsapp: movil("91234567"), created_at: "2026-10-01T00:00:00Z", ...cons(true, true) },
      { id: "b", nombre: "Beto Prueba", rol: "barista", provincia: "Loja", email: "b@ejemplo.test", ...cons(true, false) },
      { id: "c", nombre: "Cata Prueba", rol: "productor", provincia: "Pichincha", email: "c@ejemplo.test", ...cons(false, false) },
      { id: "d", nombre: "Dani Prueba", rol: "productor", provincia: "Loja", email: "d@ejemplo.test", ...cons(false, false, "baja-correo") },
      { id: "e", nombre: "=HIPERVINCULO(1)", rol: "productor", provincia: "Loja", email: "e@ejemplo.test", activo: false, ...cons(true, true) },
      { id: "f", nombre: "Fede Prueba", rol: "comprador", provincia: "Loja", email: "f@ejemplo.test", pais: "co", estado: "suspendido", ...cons(true, true) },
    ],
  };
});

describe("base de contactos para campañas", () => {
  it("por defecto: solo cuentas activas con algún consentimiento, sin bajas", async () => {
    const r = await contactosFiltrados(leerFiltrosContactos({}));
    expect(r.filas.map((x) => x.id)).toEqual(["a", "b"]);
    expect(r.bajas_excluidas).toBe(1);
  });

  it("filtra por perfil (en la URL separados por coma), provincia y consentimiento", async () => {
    expect((await contactosFiltrados(leerFiltrosContactos({ roles: "productor,barista", provincia: "Loja", consentimiento: "whatsapp" }))).filas.map((x) => x.id)).toEqual(["a"]);
    expect((await contactosFiltrados(leerFiltrosContactos({ roles: "barista", consentimiento: "correo" }))).filas.map((x) => x.id)).toEqual(["b"]);
    expect((await contactosFiltrados(leerFiltrosContactos({ consentimiento: "todos" }))).filas.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect((await contactosFiltrados(leerFiltrosContactos({ consentimiento: "todos", incluir_bajas: "1" }))).filas.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("una baja es retirar el consentimiento después del registro, no no haberlo dado", () => {
    expect(seDioDeBaja(cons(false, false))).toBe(false);
    expect(seDioDeBaja(cons(false, false, "miembro"))).toBe(true);
    expect(seDioDeBaja({ consentimientos: { whatsapp: { aceptado: false, version: "admin" } } })).toBe(true);
  });

  it("CSV para Excel: BOM, «;», consentimiento visible y sin fórmulas", async () => {
    const csv = csvContactos([...(await contactosFiltrados(leerFiltrosContactos({}))).filas, m.cols.miembros[4]]);
    expect(csv.startsWith("﻿Nombre;Perfil principal;")).toBe(true);
    const lineas = csv.trim().split("\r\n");
    expect(lineas).toHaveLength(4);
    expect(lineas[1]).toBe(`Ana Prueba;Productor;Vendedor / tostador;Loja;EC;a@ejemplo.test;;593 ${"991234567"};2026-10-01;Sí;2026-11-02;Sí;2026-11-02;No`);
    expect(lineas[2]).toContain(";Sí;2026-11-02;No;2026-11-02;No");
    expect(lineas[3].startsWith("'=HIPERVINCULO(1)")).toBe(true);
  });
});
