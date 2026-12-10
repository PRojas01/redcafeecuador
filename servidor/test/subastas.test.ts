import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ listar: vi.fn(), mutar: vi.fn(), cupo: vi.fn(), admins: vi.fn() }));
vi.mock("../src/lib/docs.js", () => ({ listar: m.listar, mutar: m.mutar }));
vi.mock("../src/lib/seguridad.js", () => ({ cupo: m.cupo }));
vi.mock("../src/lib/avisos.js", () => ({ notificarAdmins: m.admins }));
vi.mock("../src/modulos/cursos.js", () => ({ celdaCsv: (v: string) => (/^[=+\-@]/.test(v) ? "'" + v : v) }));
import { subastas } from "../src/modulos/subastas.js";

const ctx = (input: any, admin = false): any => ({ in: input, query: {}, ses: { d: { admin } }, ip: "local", metodo: "POST", cabecera: () => "" });
let guardadas: any[] = [];
const base = { tipo: "productor", nombre: "Ana", whatsapp: "0991234567", ciudad: "Loja", consentimiento: true };

beforeEach(() => {
  vi.clearAllMocks();
  guardadas = [];
  m.cupo.mockResolvedValue(true);
  m.mutar.mockImplementation(async (_c: string, fn: any) => { guardadas = fn(guardadas); return guardadas; });
  m.listar.mockImplementation(async () => guardadas);
});

describe("reserva de puesto en la subasta", () => {
  it("guarda la reserva y avisa al admin", async () => {
    const r: any = await subastas.acciones.reservar(ctx(base));
    expect(r.repetida).toBe(false);
    expect(guardadas[0]).toMatchObject({ tipo: "productor", ciudad: "Loja", estado: "interes" });
    expect(guardadas[0].whatsapp).toMatch(/^593\d{9}$/);
    expect(m.admins).toHaveBeenCalledOnce();
  });
  it("no duplica la misma persona y tipo", async () => {
    await subastas.acciones.reservar(ctx(base));
    const r: any = await subastas.acciones.reservar(ctx(base));
    expect(r.repetida).toBe(true);
    expect(guardadas).toHaveLength(1);
    expect(m.admins).toHaveBeenCalledOnce();
  });
  it("exige contacto, ciudad, tipo válido y consentimiento", async () => {
    await expect(subastas.acciones.reservar(ctx({ ...base, whatsapp: "" }))).rejects.toThrow(/WhatsApp o tu correo/);
    await expect(subastas.acciones.reservar(ctx({ ...base, ciudad: "" }))).rejects.toThrow(/ciudad/);
    await expect(subastas.acciones.reservar(ctx({ ...base, tipo: "otro" }))).rejects.toThrow(/asistirías/);
    await expect(subastas.acciones.reservar(ctx({ ...base, consentimiento: false }))).rejects.toThrow(/autorización/);
  });
  it("resumen y CSV solo para administración", async () => {
    expect(() => subastas.guardia!(ctx({}), "exportar")).toThrow();
    expect(() => subastas.guardia!(ctx({}), "reservar")).not.toThrow();
    await subastas.acciones.reservar(ctx({ ...base, nombre: "=HYPERLINK(1)" }));
    const res: any = await subastas.acciones.resumen(ctx({}, true));
    expect(res.total).toBe(1);
    expect(res.por_tipo.productor).toBe(1);
    const csv: any = await subastas.acciones.exportar(ctx({}, true));
    expect(String(csv.cuerpo)).toContain("'=HYPERLINK(1)");
  });
});
