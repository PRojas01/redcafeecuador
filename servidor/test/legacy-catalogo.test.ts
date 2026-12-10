import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/db.js", () => ({ db: {}, Prisma: {} }));
const { productosLegacy, WHATSAPP_PEDIDOS_LEGACY } = await import("../src/lib/legacy-catalogo.js");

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
    expect(p["legacy-clasico-400g"].ventaMinima).toBe("1 paquete");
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
});
