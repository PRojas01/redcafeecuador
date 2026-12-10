import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  listar: vi.fn(), mutar: vi.fn(), usuario: vi.fn(), cupo: vi.fn(), visible: vi.fn(), lotes: vi.fn(), notificar: vi.fn(), admins: vi.fn(), correo: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock("../src/lib/db.js", () => ({ db: { usuario: { findUnique: m.findUnique } } }));
vi.mock("../src/lib/docs.js", () => ({ listar: m.listar, mutar: m.mutar }));
vi.mock("../src/lib/seguridad.js", () => ({ cupo: m.cupo }));
vi.mock("../src/lib/usuarios.js", () => ({ requiereUsuario: m.usuario, usuarioActual: m.usuario, filtroVisible: m.visible, tieneRol: () => false }));
vi.mock("../src/lib/avisos.js", () => ({ AVISO_PAGOS_VERSION: "prueba", notificar: m.notificar, notificarAdmins: m.admins, registrarActividad: vi.fn(), nombreMiembro: vi.fn() }));
vi.mock("../src/lib/correo.js", () => ({ enviarCorreo: m.correo }));
vi.mock("../src/modulos/lotes.js", () => ({ esSiembra: () => false, lotesTodos: m.lotes }));
vi.mock("../src/modulos/marketplace-servicios.js", () => ({ INTERMEDIACION: { id: "intermediacion-compraventa", nombre: "Intermediación", precio: 0 } }));
import { pedidos } from "../src/modulos/pedidos.js";

const ctx = (input: any): any => ({ in: input, query: {}, ses: { d: {} }, cache: new Map(), ip: "local", metodo: "POST", cabecera: () => "" });
let guardados: any[] = [];
const LOTES = [
  { id: "l1", finca: "Finca Uno", productor: "Ana", productor_id: "ana", variedad: "Typica", proceso: "Lavado", precioSaco: 250, stockSacos: 5 },
  { id: "l2", finca: "Finca Dos", productor: "Ana", productor_id: "ana", variedad: "Bourbon", precioSaco: 0, stockSacos: 3 },
  { id: "l3", finca: "Tostadora", productor: "Beto", productor_id: "beto", categoria: "terminado", variedad: "Sidra", tueste: "medio", presentacion: "funda 340 g", precioUnidad: 12.5, unidades: 20 },
  { id: "demo", finca: "Demo", productor_id: "ana", demo: true, precioSaco: 1, stockSacos: 1 },
];
beforeEach(() => {
  vi.clearAllMocks();
  guardados = [{ nro: 7, estado: "Solicitado" }];
  m.usuario.mockResolvedValue({ id: "comp", nombre: "Carla" });
  m.cupo.mockResolvedValue(true);
  m.visible.mockResolvedValue(() => true);
  m.lotes.mockResolvedValue(LOTES);
  m.listar.mockImplementation(async (col: string) => col === "servicios-terceros" ? [{ id: "s1", titulo: "Catación", proveedor: "Beto", proveedor_id: "beto", precio: 40, unidad: "muestra" }] : []);
  m.mutar.mockImplementation(async (col: string, fn: any) => { if (col === "pedidos") guardados = fn(guardados); return []; });
  m.findUnique.mockImplementation(async ({ where }: any) => ({ ana: { nombre: "Ana P.", email: "ana@ejemplo.test", whatsapp: "0991234567", telefono: "" }, beto: { nombre: "Beto T.", email: "", whatsapp: "", telefono: "+593 98 765 4321" } } as any)[where.id] ?? null);
});

describe("carrito", () => {
  it("divide por vendedor, recalcula precios y avisa a cada propietario", async () => {
    const r: any = await pedidos.acciones.create_carrito(ctx({
      nota: "Entrega en Quito",
      items: [{ tipo: "lote", id: "l1", cantidad: 2, precio: 1 }, { tipo: "lote", id: "l2", cantidad: 1 }, { tipo: "lote", id: "l3", cantidad: 4 }, { tipo: "servicio", id: "s1", cantidad: 1 }, { tipo: "lote", id: "l1", cantidad: 1 }],
    }));
    expect(r.pedidos).toHaveLength(2);
    const [ana, beto] = r.pedidos;
    expect(ana).toMatchObject({ nro: 8, vendedor: "Ana P.", total: 750, precio_a_convenir: true });
    expect(ana.items.map((i: any) => [i.id, i.cantidad])).toEqual([["l1", 3], ["l2", 1]]);
    expect(beto).toMatchObject({ nro: 9, total: 90 });
    expect(beto.whatsapp_link).toMatch(/987654321$/);
    expect(ana.mensaje).toContain("pedido #8");
    expect(ana.mensaje).toContain("Nota: Entrega en Quito");
    const p9 = guardados.find((p) => p.nro === 9);
    expect(p9).toMatchObject({ tipo: "carrito", productor_id: "beto", proveedor_id: "beto", solicitante_id: "comp" });
    expect(guardados).toHaveLength(3);
    expect(m.notificar).toHaveBeenCalledWith("ana", "pedido", expect.stringContaining("#8"), expect.any(String), "/panel/");
    expect(m.notificar).toHaveBeenCalledWith("beto", "pedido", expect.stringContaining("#9"), expect.any(String), "/panel/");
    expect(m.correo).toHaveBeenCalledTimes(1);
  });
  it("rechaza carrito vacío, demo, propio, agotado o cantidades de más", async () => {
    await expect(pedidos.acciones.create_carrito(ctx({ items: [] }))).rejects.toMatchObject({ codigo: 422 });
    await expect(pedidos.acciones.create_carrito(ctx({ items: [{ tipo: "lote", id: "demo", cantidad: 1 }] }))).rejects.toMatchObject({ codigo: 422 });
    await expect(pedidos.acciones.create_carrito(ctx({ items: [{ tipo: "lote", id: "l1", cantidad: 6 }] }))).rejects.toMatchObject({ codigo: 422 });
    await expect(pedidos.acciones.create_carrito(ctx({ items: [{ tipo: "lote", id: "nada", cantidad: 1 }] }))).rejects.toMatchObject({ codigo: 404 });
    m.usuario.mockResolvedValue({ id: "ana", nombre: "Ana" });
    await expect(pedidos.acciones.create_carrito(ctx({ items: [{ tipo: "lote", id: "l1", cantidad: 1 }] }))).rejects.toMatchObject({ codigo: 422 });
    expect(guardados).toHaveLength(1);
  });
});
