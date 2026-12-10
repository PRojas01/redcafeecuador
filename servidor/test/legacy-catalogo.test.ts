import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/db.js", () => ({ db: {}, Prisma: {} }));
const { productosLegacy } = await import("../src/lib/legacy-catalogo.js");

describe("catálogo de cafés de Legacy", () => {
  const p = Object.fromEntries(productosLegacy().map((x) => [x.id, x]));
  it("tiene 12 presentaciones empacadas y 3 a granel", () => {
    expect(Object.keys(p)).toHaveLength(15);
  });
  it("usa los PVP de la lista de Legacy", () => {
    expect(p["legacy-specialty-400g"].precioUnidad).toBe(22);
    expect(p["legacy-balanceado-2000g"].precioUnidad).toBe(88);
    expect(p["legacy-clasico-250g"].precioUnidad).toBe(11.5);
    expect(p["legacy-clasico-granel"].precioUnidad).toBe(22.5);
    expect(p["legacy-specialty-granel"].precioUnidad).toBe(37);
  });
  it("se pide desde un paquete (o 1 kg a granel)", () => {
    expect(p["legacy-clasico-250g"].ventaMinima).toBe("1 paquete");
    expect(p["legacy-clasico-granel"].ventaMinima).toBe("1 kg");
  });
  it("no publica cifras de descuento", () => {
    for (const x of Object.values(p)) expect(String(x.descripcion)).not.toMatch(/\d+\s*%|dscto/i);
  });
});
