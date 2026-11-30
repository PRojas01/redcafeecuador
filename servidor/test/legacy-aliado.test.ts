import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("../src/lib/db.js", () => ({ db: {}, Prisma: {} }));
const { WHATSAPP_LEGACY } = await import("../src/lib/legacy-aliado.js");
const { conservarLoNoTocado } = await import("../src/lib/perfil-base.js");

describe("cuenta de Legacy", () => {
  it("usa el mismo WhatsApp que los cursos", () => {
    const oferta = fs.readFileSync(path.join(__dirname, "../../plataforma_cafe/lib/legacyOferta.ts"), "utf8");
    expect(/WHATSAPP_LEGACY = "(\d+)"/.exec(oferta)?.[1]).toBe(WHATSAPP_LEGACY);
  });
});

describe("perfil: no pisar cambios más recientes", () => {
  const actual = { nombre: "Nuevo", telefono: "1", whatsapp: "0990000001", provincia: "Loja" };
  const base = { nombre: "Viejo", telefono: "1", whatsapp: "", provincia: "Loja" };
  it("conserva lo que no se tocó y guarda lo que sí", () => {
    const r = conservarLoNoTocado({ nombre: "Viejo", telefono: "2", whatsapp: "", provincia: "Loja", base }, actual);
    expect(r).toMatchObject({ nombre: "Nuevo", telefono: "2", whatsapp: "0990000001", provincia: "Loja" });
  });
  it("permite borrar a propósito un dato al día", () => {
    expect(conservarLoNoTocado({ whatsapp: "", base: { whatsapp: "0990000001" } }, actual).whatsapp).toBe("");
  });
  it("avisa si el mismo campo cambió en dos lados", () => {
    expect(() => conservarLoNoTocado({ whatsapp: "0990000002", base }, actual)).toThrow(/WhatsApp/);
  });
  it("sin «base» funciona como antes", () => {
    expect(conservarLoNoTocado({ nombre: "Viejo" }, actual).nombre).toBe("Viejo");
  });
});
