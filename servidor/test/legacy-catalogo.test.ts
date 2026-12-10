import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/db.js", () => ({ db: {}, Prisma: {} }));
const { productosLegacy, WHATSAPP_PEDIDOS_LEGACY, SERVICIOS_CATALOGO_LEGACY } = await import("../src/lib/legacy-catalogo.js");

describe("catálogo de cafés de Legacy", () => {
  const p = Object.fromEntries(productosLegacy().map((x) => [x.id, x]));
  it("solo el paquete de 400 g de cada línea y los 3 a granel", () => {
    expect(Object.keys(p).sort()).toEqual(["balanceado", "clasico", "specialty"].flatMap((l) => [`legacy-${l}-400g`, `legacy-${l}-granel`]).sort());
  });
  it("usa los PVP de la lista de Legacy", () => {
    expect(p["legacy-specialty-400g"].precioUnidad).toBe(22);
    expect(p["legacy-balanceado-400g"].precioUnidad).toBe(22);
    expect(p["legacy-clasico-400g"].precioUnidad).toBe(15);
    expect(p["legacy-clasico-granel"].precioUnidad).toBe(22.5);
    expect(p["legacy-specialty-granel"].precioUnidad).toBe(37);
  });
  it("se pide desde un paquete (o 1 kg a granel)", () => {
    expect(p["legacy-clasico-400g"].ventaMinima).toBe("1 funda");
    expect(p["legacy-clasico-granel"].ventaMinima).toBe("1 kg");
  });
  it("los pedidos van al contacto del perfil, no al de los cursos", async () => {
    const { WHATSAPP_LEGACY } = await import("../src/lib/legacy-aliado.js");
    expect(WHATSAPP_PEDIDOS_LEGACY).toBe("593998569355");
    expect(WHATSAPP_PEDIDOS_LEGACY).not.toBe(WHATSAPP_LEGACY);
  });
  it("no publica cifras de descuento", () => {
    for (const x of Object.values(p)) expect(String(x.descripcion)).not.toMatch(/\d+\s*%|dscto/i);
  });

  it("servicios: tueste y maquila a convenir al número de pedidos; cursos al precio normal, con enlace y al WhatsApp de cursos", async () => {
    const { WHATSAPP_LEGACY } = await import("../src/lib/legacy-aliado.js");
    const sv = Object.fromEntries(SERVICIOS_CATALOGO_LEGACY.map((x) => [x.id, x]));
    expect(sv["legacy-tueste"]).toMatchObject({ precio: 0, wa: WHATSAPP_PEDIDOS_LEGACY });
    expect(sv["legacy-maquila-marca-propia"]).toMatchObject({ precio: 0, wa: WHATSAPP_PEDIDOS_LEGACY });
    expect(sv["legacy-curso-barismo-profesional"]).toMatchObject({ precio: 399, wa: WHATSAPP_LEGACY, curso: "legacy-barismo-profesional" });
    expect(sv["legacy-curso-barista-en-casa"].precio).toBe(159);
    expect(sv["legacy-curso-barista-avanzado"].precio).toBe(599);
  });

  it("envío: aparte y a coordinar, incluido desde 100 USD", async () => {
    const { textoEnvio } = await import("../src/modulos/pedidos.js");
    expect(textoEnvio(44, 100)).toMatch(/aparte, a coordinar/);
    expect(textoEnvio(100, 100)).toMatch(/^incluido/);
    for (const x of Object.values(p)) expect(String(x.descripcion)).toMatch(/desde 100 USD de pedido el envío va incluido/);
  });
});
