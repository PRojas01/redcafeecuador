import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ cols: {} as Record<string, any[]>, usuario: vi.fn(), notificar: vi.fn(), admins: vi.fn(), aviso: vi.fn() }));
vi.mock("../src/lib/docs.js", () => ({
  listar: async (c: string) => structuredClone(m.cols[c] ?? []),
  mutar: async (c: string, fn: any) => { m.cols[c] = await fn(structuredClone(m.cols[c] ?? [])); return m.cols[c]; },
}));
vi.mock("../src/lib/seguridad.js", () => ({ cupo: async () => true }));
vi.mock("../src/lib/avisos.js", () => ({ notificar: m.notificar, notificarAdmins: m.admins, publicarAvisoComunidad: m.aviso }));
vi.mock("../src/lib/usuarios.js", () => ({
  requiereUsuario: async () => { const u = m.usuario(); if (!u) { const e: any = new Error("No autenticado."); e.codigo = 401; throw e; } return u; },
  usuarioActual: async () => m.usuario() ?? null,
  nombreDe: async (id: string) => ({ viv: "Rosa Vivero", ana: "Ana María Pérez" } as any)[id] ?? "",
  requiereAdmin: (ctx: any) => { if (!ctx.ses.d.admin) { const e: any = new Error("Solo administradores."); e.codigo = 403; throw e; } },
}));
import { planSiembra, nivelVigente, publicarAvisoPlanSiembra } from "../src/modulos/plan-siembra.js";

const A = planSiembra.acciones;
const ctx = (input: any = {}, admin = false, query: any = {}): any => ({ in: input, query, ses: { d: { admin } }, cache: new Map(), ip: "local", metodo: "POST", cabecera: () => "" });
const como = (u: any) => m.usuario.mockReturnValue(u);
const VIV = { id: "viv", nombre: "Rosa Vivero" };
const ANA = { id: "ana", nombre: "Ana María Pérez" };
// Teléfono ficticio al azar (el vigilante de datos rechaza números literales).
const TEL = "09" + String(10_000_000 + Math.floor(Math.random() * 89_999_999));
const WA = "593" + TEL.slice(1);
const FICHA = { nombre: "Vivero El Cafetal", ruc: "1104567890001", provincia: "loja", canton: "Quilanga", altura: 1600, variedades: ["sidra", "sarchimor-4260", "inventada"],
  tipos: ["plantula"], capacidad_mes: 5000, precio: "USD 0,45 por planta", guia: "GUIA-123", whatsapp: TEL, acepta: true };

beforeEach(() => { m.cols = {}; vi.clearAllMocks(); m.cols["siembra-ajustes"] = [{ id: "etapa", valor: "abierta" }]; });

describe("Plan Siembra 2027", () => {
  it("anotarse exige sesión y, para vivero, consentimiento", async () => {
    como(null);
    await expect(A.guardar_proveedor(ctx(FICHA))).rejects.toMatchObject({ codigo: 401 });
    await expect(A.guardar_interes(ctx({ provincia: "Loja", plantas: 100, variedades: ["sidra"] }))).rejects.toMatchObject({ codigo: 401 });
    como(VIV);
    await expect(A.guardar_proveedor(ctx({ ...FICHA, acepta: false }))).rejects.toMatchObject({ codigo: 428 });
  });

  it("guarda el vivero en nivel 1, normaliza provincia y variedades y avisa a la administración", async () => {
    como(VIV);
    const r: any = await A.guardar_proveedor(ctx(FICHA));
    expect(r.nuevo).toBe(true);
    expect(r.proveedor).toMatchObject({ uid: "viv", provincia: "Loja", variedades: ["sidra", "sarchimor-4260"], nivel: 1, nivel_vigente: 1, whatsapp: WA });
    expect(m.admins).toHaveBeenCalledWith("sistema", expect.stringContaining("nuevo vivero"), expect.stringContaining("Loja"), "/admin/#redcafe-admin-siembra");
    await expect(A.guardar_proveedor(ctx({ ...FICHA, provincia: "Narnia" }))).rejects.toMatchObject({ codigo: 422 });
    await expect(A.guardar_proveedor(ctx({ ...FICHA, ruc: "123" }))).rejects.toMatchObject({ codigo: 422 });
    await expect(A.guardar_proveedor(ctx({ ...FICHA, variedades: [] }))).rejects.toMatchObject({ codigo: 422 });
    // Un usuario = una ficha (se actualiza, no se duplica).
    await A.guardar_proveedor(ctx({ ...FICHA, capacidad_mes: 8000 }));
    expect(m.cols["siembra-proveedores"]).toHaveLength(1);
    expect(m.cols["siembra-proveedores"][0].capacidad_mes).toBe(8000);
  });

  it("solo la administración pone niveles; vencen al año y bajan si cambian los papeles", async () => {
    como(VIV);
    const { proveedor }: any = await A.guardar_proveedor(ctx(FICHA));
    await expect(A.admin_nivel(ctx({ id: proveedor.id, nivel: 3 }))).rejects.toMatchObject({ codigo: 403 });
    const r: any = await A.admin_nivel(ctx({ id: proveedor.id, nivel: 3, nota: "Visita 20-ene" }, true));
    expect(r.proveedor).toMatchObject({ nivel: 3, nivel_vigente: 3 });
    expect(m.notificar).toHaveBeenCalledWith("viv", "sistema", expect.stringContaining("Vivero verificado Red Café"), "Visita 20-ene", "/plan-siembra/#mio");
    expect(nivelVigente({ nivel: 3, nivel_vence: "2020-01-01T00:00:00Z" })).toBe(1);
    expect(nivelVigente({ nivel: 4 })).toBe(1);
    // Mismos papeles: conserva el nivel. Otro registro GUIA: vuelve a 1 y avisa.
    await A.guardar_proveedor(ctx({ ...FICHA, precio: "USD 0,50" }));
    expect(m.cols["siembra-proveedores"][0].nivel).toBe(3);
    m.admins.mockClear();
    await A.guardar_proveedor(ctx({ ...FICHA, guia: "GUIA-999" }));
    expect(m.cols["siembra-proveedores"][0].nivel).toBe(1);
    expect(m.admins).toHaveBeenCalledWith("sistema", expect.stringContaining("cambió sus papeles"), expect.any(String), "/admin/#redcafe-admin-siembra");
  });

  it("el directorio filtra, ordena por nivel y muestra WhatsApp solo con sesión", async () => {
    como(VIV);
    const { proveedor }: any = await A.guardar_proveedor(ctx(FICHA));
    como({ id: "otro" });
    await A.guardar_proveedor(ctx({ ...FICHA, nombre: "Semillas Amazonía", provincia: "Orellana", variedades: ["robusta-np"] }));
    await A.admin_nivel(ctx({ id: proveedor.id, nivel: 2 }, true));
    como(null);
    const pub: any = await A.listar(ctx({}, false, {}));
    expect(pub.proveedores.map((p: any) => p.nombre)).toEqual(["Vivero El Cafetal", "Semillas Amazonía"]);
    expect(pub.proveedores[0]).toMatchObject({ nivel: 2, whatsapp: "" });
    expect(pub.proveedores[0].ruc).toBeUndefined();
    expect(pub.proveedores[0].uid).toBeUndefined();
    expect((await A.listar(ctx({}, false, { provincia: "Orellana" })) as any).proveedores).toHaveLength(1);
    expect((await A.listar(ctx({}, false, { variedad: "sidra" })) as any).proveedores).toHaveLength(1);
    como(ANA);
    expect(((await A.listar(ctx({}, false, {}))) as any).proveedores[0].whatsapp).toBe(WA);
  });

  it("intención de siembra, resumen por provincia y pedido de plantas al vivero", async () => {
    como(VIV);
    const { proveedor }: any = await A.guardar_proveedor(ctx(FICHA));
    como(ANA);
    await expect(A.guardar_interes(ctx({ provincia: "Loja", plantas: 0, variedades: ["sidra"] }))).rejects.toMatchObject({ codigo: 422 });
    await expect(A.guardar_interes(ctx({ provincia: "Loja", plantas: 100 }))).rejects.toMatchObject({ codigo: 422 });
    const i: any = await A.guardar_interes(ctx({ provincia: "Loja", plantas: 3000, recomienden: true, mes: "febrero" }));
    expect(i.interes).toMatchObject({ uid: "ana", provincia: "Loja", plantas: 3000, recomienden: true, variedades: [], mes: "febrero" });
    await A.guardar_interes(ctx({ provincia: "Loja", plantas: 2000, variedades: ["sidra"] }));
    expect(m.cols["siembra-interesados"]).toHaveLength(1);
    const res: any = await A.resumen(ctx());
    expect(res).toMatchObject({ proveedores: 1, verificados: 0, provincias_con_proveedor: 1, interesados: 1, plantas: 2000 });
    expect(res.por_provincia.find((p: any) => p.provincia === "Loja")).toMatchObject({ proveedores: 1, interesados: 1, plantas: 2000 });
    expect(res.demanda[0]).toMatchObject({ variedad: "sidra", interesados: 1, proveedores: 1 });
    expect(JSON.stringify(res)).not.toMatch(/"uid"|"ana"/);

    await expect(A.solicitar(ctx({ proveedor_id: proveedor.id, plantas: 500, variedad: "geisha" }))).rejects.toMatchObject({ codigo: 422 });
    const s: any = await A.solicitar(ctx({ proveedor_id: proveedor.id, plantas: 500, variedad: "sidra", mes: "febrero" }));
    expect(s.solicitud).toMatchObject({ vendedor_id: "viv", comprador_id: "ana", comprador: "Ana María", plantas: 500, estado: "nueva" });
    expect(s.whatsapp_link).toMatch(new RegExp("^https://wa\\.me/" + WA + "\\?text="));
    expect(m.notificar).toHaveBeenCalledWith("viv", "pedido", "Plan Siembra: te piden plantas", expect.stringContaining("500 plantas de Sidra"), "/plan-siembra/#mio");
    como(VIV);
    await expect(A.solicitar(ctx({ proveedor_id: proveedor.id, plantas: 5 }))).rejects.toMatchObject({ codigo: 422 });
    const mio: any = await A.mio(ctx());
    expect(mio.recibidas).toHaveLength(1);
    await A.solicitud_estado(ctx({ id: mio.recibidas[0].id, estado: "atendida" }));
    expect(m.cols["siembra-solicitudes"][0].estado).toBe("atendida");
    como(ANA);
    await expect(A.solicitud_estado(ctx({ id: mio.recibidas[0].id }))).rejects.toMatchObject({ codigo: 404 });
  });

  it("pausar oculta el vivero del directorio; borrar quita la ficha", async () => {
    como(VIV);
    await A.guardar_proveedor(ctx(FICHA));
    await A.pausar_proveedor(ctx({ pausar: true }));
    expect(((await A.listar(ctx())) as any).proveedores).toHaveLength(0);
    await A.pausar_proveedor(ctx({ pausar: false }));
    expect(((await A.listar(ctx())) as any).proveedores).toHaveLength(1);
    await A.borrar_proveedor(ctx());
    expect(m.cols["siembra-proveedores"]).toHaveLength(0);
  });

  it("en la etapa de registros solo se anota: sin directorio público ni pedidos", async () => {
    m.cols["siembra-ajustes"] = [];
    como(VIV);
    const { proveedor }: any = await A.guardar_proveedor(ctx(FICHA));
    como(ANA);
    await A.guardar_interes(ctx({ provincia: "Loja", plantas: 100, variedades: ["sidra"] }));
    expect(await A.listar(ctx())).toMatchObject({ proveedores: [], etapa: "registros" });
    await expect(A.solicitar(ctx({ proveedor_id: proveedor.id, plantas: 5 }))).rejects.toMatchObject({ codigo: 409 });
    expect(await A.resumen(ctx())).toMatchObject({ etapa: "registros", proveedores: 1, interesados: 1 });
    // Solo la administración abre la etapa; y puede gestionar (ver, borrar) proveedores e interesados.
    await expect(A.admin_etapa(ctx({ etapa: "abierta" }))).rejects.toMatchObject({ codigo: 403 });
    await A.admin_etapa(ctx({ etapa: "abierta" }, true));
    expect(((await A.listar(ctx())) as any).proveedores).toHaveLength(1);
    const adm: any = await A.admin_listar(ctx({}, true));
    expect(adm).toMatchObject({ etapa: "abierta" });
    expect(adm.proveedores[0]).toMatchObject({ usuario: "Rosa Vivero", ruc: "1104567890001" });
    expect(adm.interesados[0]).toMatchObject({ usuario: "Ana María Pérez", plantas: 100 });
    await A.admin_borrar(ctx({ id: adm.interesados[0].id, tipo: "interesado" }, true));
    await A.admin_borrar(ctx({ id: proveedor.id }, true));
    expect(m.cols["siembra-proveedores"]).toHaveLength(0);
    expect(m.cols["siembra-interesados"]).toHaveLength(0);
  });

  it("publica el aviso de lanzamiento una vez, como servicio oficial", async () => {
    await publicarAvisoPlanSiembra();
    expect(m.aviso).toHaveBeenCalledWith("servicio", expect.objectContaining({ id: "plan-siembra-2027", oficial_redcafe: true, enlace_aviso: "/plan-siembra/" }));
  });
});
