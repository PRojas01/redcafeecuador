import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ cols: {} as Record<string, any[]>, usuario: vi.fn(), notificar: vi.fn(), admins: vi.fn(), aviso: vi.fn(), findUnique: vi.fn() }));
vi.mock("../src/lib/db.js", () => ({ db: { usuario: { findUnique: m.findUnique } } }));
vi.mock("../src/lib/docs.js", () => ({
  listar: async (c: string) => structuredClone(m.cols[c] ?? []),
  mutar: async (c: string, fn: any) => { m.cols[c] = await fn(structuredClone(m.cols[c] ?? [])); return m.cols[c]; },
}));
vi.mock("../src/lib/seguridad.js", () => ({ cupo: async () => true }));
vi.mock("../src/lib/avisos.js", () => ({ notificar: m.notificar, notificarAdmins: m.admins, publicarAvisoComunidad: m.aviso }));
vi.mock("../src/lib/usuarios.js", () => ({
  requiereUsuario: async () => { const u = m.usuario(); if (!u) { const e: any = new Error("No autenticado."); e.codigo = 401; throw e; } return u; },
  usuarioActual: async () => m.usuario() ?? null,
  requiereAdmin: (ctx: any) => { if (!ctx.ses.d.admin) { const e: any = new Error("Solo administradores."); e.codigo = 403; throw e; } },
}));
import { pasaporte, tokenDia, tokenDiaValido, publicarAvisoPasaporte } from "../src/modulos/pasaporte.js";

const A = pasaporte.acciones;
const ctx = (input: any = {}, admin = false): any => ({ in: input, query: {}, ses: { d: { admin } }, cache: new Map(), ip: "local", metodo: "POST", cabecera: () => "" });
const como = (u: any) => m.usuario.mockReturnValue(u);
const NEG = { id: "neg", nombre: "Lucía Café", created_at: "2026-01-01T00:00:00Z" };
const ANA = { id: "ana", nombre: "Ana Pérez", created_at: new Date().toISOString() };
const BETO = { id: "beto", nombre: "Beto Ruiz", created_at: new Date().toISOString() };

async function montarLocal() {
  como(NEG);
  const p: any = (await A.guardar_punto(ctx({ nombre: "Café La Plaza", tipo: "cafeteria", provincia: "loja", ciudad: "Loja", lat: -3.99312345, lng: -79.2045678 }))).punto;
  const c: any = (await A.guardar_cafe(ctx({ punto_id: p.id, nombre: "Típica lavado", origen: "Finca El Mirador", proceso: "Lavado" }))).cafe;
  return { p, c, codigo: m.cols["pasaporte-puntos"][0].codigo, secreto: m.cols["pasaporte-puntos"][0].secreto };
}
const sello = (codigo: string, extra: any = {}) => A.sellar(ctx({ c: codigo, tipo: "consumido", nombre_cafe: "Espresso de la casa", cafe: 5, ambiente: 4, servicio: 5, acepta: true, ...extra }));

beforeEach(() => { m.cols = { pedidos: [] }; vi.clearAllMocks(); });

describe("pasaporte de café", () => {
  it("sellar exige sesión y activar el pasaporte con consentimiento", async () => {
    const { codigo } = await montarLocal();
    como(null);
    await expect(A.sellar(ctx({ c: codigo, cafe: 5 }))).rejects.toMatchObject({ codigo: 401 });
    como(ANA);
    await expect(A.sellar(ctx({ c: codigo, tipo: "consumido", cafe: 5, ambiente: 4, servicio: 5 }))).rejects.toMatchObject({ codigo: 428 });
    const r: any = await sello(codigo);
    expect(r.entrada).toMatchObject({ uid: "ana", verificado: true, origen: "qr", cafe: 5, ambiente: 4, servicio: 5, provincia: "Loja", lugar: "Café La Plaza" });
    expect(r.entrada.lat).toBe(-3.993); // ubicación del local, redondeada
    expect(m.cols["pasaporte-ajustes"][0]).toMatchObject({ uid: "ana", activo: true, version: "pasaporte-v1" });
    expect(m.notificar).toHaveBeenCalledWith("neg", "sistema", expect.stringContaining("Café La Plaza"), expect.any(String), "/pasaporte/negocio/");
  });

  it("pide las tres calificaciones (ambiente solo si lo tomó en el local) y no deja sellar el propio local", async () => {
    const { codigo, c } = await montarLocal();
    como(ANA);
    await expect(sello(codigo, { ambiente: undefined })).rejects.toMatchObject({ codigo: 422 });
    await expect(sello(codigo, { servicio: undefined })).rejects.toMatchObject({ codigo: 422 });
    await expect(sello(codigo, { cafe: 6 })).rejects.toMatchObject({ codigo: 422 });
    const r: any = await sello(codigo, { tipo: "comprado", ambiente: 3, cafe_id: c.id });
    expect(r.entrada).toMatchObject({ tipo: "comprado", ambiente: null, nombre_cafe: "Típica lavado", proceso: "Lavado" });
    como(NEG);
    await expect(sello(codigo)).rejects.toMatchObject({ codigo: 403 });
  });

  it("limita a un sello por local cada 4 h y reconoce el QR del día", async () => {
    const { codigo, secreto } = await montarLocal();
    como(ANA);
    await sello(codigo);
    await expect(sello(codigo)).rejects.toMatchObject({ codigo: 429 });
    m.cols["pasaporte-entradas"][0].creado = new Date(Date.now() - 5 * 3600_000).toISOString();
    const r: any = await sello(codigo, { t: tokenDia(secreto) });
    expect(r.entrada.origen).toBe("qr_dia");
    expect(tokenDiaValido(secreto, tokenDia(secreto, Date.now() - 60_000))).toBe(true);
    expect(tokenDiaValido(secreto, tokenDia(secreto, Date.now() - 180_000))).toBe(false);
  });

  it("tarjeta de sellos y primera visita: códigos de canje que solo el local canjea una vez", async () => {
    const { codigo } = await montarLocal();
    await A.guardar_premio(ctx({ tipo: "sellos", nombre: "Café gratis", sellos: 2 }));
    await A.guardar_premio(ctx({ tipo: "primera", nombre: "10 % primera visita" }));
    m.cols["pasaporte-premios"].forEach((x: any) => { x.creado = new Date(Date.now() - 24 * 3600_000).toISOString(); });
    como(ANA);
    let r: any = await sello(codigo);
    expect(r.premios.map((x: any) => x.premio)).toEqual(["10 % primera visita"]);
    m.cols["pasaporte-entradas"].forEach((e: any) => { e.creado = new Date(Date.now() - 5 * 3600_000).toISOString(); });
    r = await sello(codigo);
    expect(r.premios.map((x: any) => x.premio)).toEqual(["Café gratis"]);
    const cod = r.premios[0].codigo;
    expect(cod).toMatch(/^\d{6}$/);
    como(BETO);
    await expect(A.canjear(ctx({ codigo: cod }))).rejects.toMatchObject({ codigo: 404 });
    como(NEG);
    expect(await A.canjear(ctx({ codigo: cod }))).toMatchObject({ premio: "Café gratis", cliente: "Ana" });
    await expect(A.canjear(ctx({ codigo: cod }))).rejects.toMatchObject({ codigo: 409 });
  });

  it("referido: premia a los dos cuando el invitado sella por primera vez con el enlace del perfil", async () => {
    const { p, codigo } = await montarLocal();
    await A.guardar_premio(ctx({ tipo: "referido", nombre: "Café de cortesía" }));
    m.findUnique.mockResolvedValue({ id: "ana", nombre: "Ana Pérez" });
    como(ANA);
    await sello(codigo);
    const enlace: any = await A.mi_enlace(ctx({ punto_id: p.id }));
    expect(enlace.url).toContain("/pasaporte/local/?id=" + p.id + "&ref=");
    como(BETO);
    const r: any = await sello(codigo, { ref: enlace.codigo });
    expect(r.premios.map((x: any) => x.premio)).toEqual(["Café de cortesía"]);
    expect(m.cols["pasaporte-canjes"].filter((c: any) => c.premio_nombre === "Café de cortesía").map((c: any) => c.uid).sort()).toEqual(["ana", "beto"]);
    expect(m.cols["pasaporte-referidos"][0]).toMatchObject({ invitador_id: "ana", invitado_id: "beto", premiado: true });
    // Su propio código no cuenta.
    como(ANA);
    const otro: any = await A.mis_referidos(ctx());
    expect(otro).toEqual({ activados: 1, premiados: 1 });
  });

  it("el local edita todo lo suyo y no lo ajeno; su ficha no muestra quién calificó", async () => {
    const { p, c, codigo } = await montarLocal();
    await A.guardar_punto(ctx({ id: p.id, nombre: "Café La Plaza Centro", horario: "8–20" }));
    await A.guardar_cafe(ctx({ id: c.id, punto_id: p.id, nombre: "Típica lavado 2026", activo: false }));
    como(ANA);
    await expect(A.guardar_punto(ctx({ id: p.id, nombre: "Robado" }))).rejects.toMatchObject({ codigo: 404 });
    await expect(A.borrar_cafe(ctx({ id: c.id }))).rejects.toMatchObject({ codigo: 404 });
    await sello(codigo, { nombre_cafe: "Espresso", comentario: "Muy rico" });
    const f: any = await A.ficha(ctx({ id: p.id }));
    expect(f.punto.nombre).toBe("Café La Plaza Centro");
    expect(f.cafes).toHaveLength(0); // oculto
    expect(f.promedios).toMatchObject({ cafe: 5, ambiente: 4, servicio: 5, calificaciones: 1 });
    expect(f.opiniones[0]).toMatchObject({ autor: "Cliente anónimo", comentario: "Muy rico" });
    expect(JSON.stringify(f)).not.toMatch(/ana|secreto|codigo/i);
    como(NEG);
    const op: any = await A.opiniones(ctx());
    await A.responder(ctx({ entrada_id: op.opiniones[0].id, texto: "¡Gracias!" }));
    expect(m.notificar).toHaveBeenCalledWith("ana", "sistema", "El local respondió tu opinión", "¡Gracias!", "/pasaporte/");
    const est: any = await A.estadisticas(ctx());
    expect(est).toMatchObject({ sellos_30: 1, clientes: 1, clientes_que_vuelven: 0 });
    await A.borrar_punto(ctx({ id: p.id }));
    expect(m.cols["pasaporte-cafes"]).toHaveLength(0);
  });

  it("anotar a mano queda sin verificar y no cuenta en el local; compras entregadas se califican una vez", async () => {
    await montarLocal();
    como(ANA);
    await expect(A.crear_entrada(ctx({ nombre_cafe: "Moka", lugar: "Casa", cafe: 4 }))).rejects.toMatchObject({ codigo: 428 });
    await A.activar(ctx({ acepta: true }));
    const e: any = (await A.crear_entrada(ctx({ nombre_cafe: "Moka", lugar: "Casa", provincia: "Pichincha", cafe: 4, lat: -0.180653, lng: -78.467834 }))).entrada;
    expect(e).toMatchObject({ verificado: false, origen: "manual", provincia: "Pichincha", lat: -0.181 });
    m.cols.pedidos = [{ nro: 7, solicitante_id: "ana", estado: "Entregado", vendedor_id: "neg", vendedor: "Lucía Café", items: [{ titulo: "Bourbon 340 g" }] }, { nro: 8, solicitante_id: "ana", estado: "Solicitado" }];
    let mis: any = await A.mis_entradas(ctx());
    expect(mis.por_calificar.map((x: any) => x.nro)).toEqual([7]);
    await expect(A.calificar_pedido(ctx({ nro: 8, cafe: 5 }))).rejects.toMatchObject({ codigo: 409 });
    await A.calificar_pedido(ctx({ nro: 7, cafe: 5, servicio: 4 }));
    await expect(A.calificar_pedido(ctx({ nro: 7, cafe: 5 }))).rejects.toMatchObject({ codigo: 409 });
    mis = await A.mis_entradas(ctx());
    expect(mis.por_calificar).toHaveLength(0);
    expect(mis.resumen).toMatchObject({ cafes: 2, verificados: 1 });
    const ex: any = await A.exportar(ctx());
    expect(ex.entradas).toHaveLength(2);
    await A.desactivar(ctx({ borrar: true }));
    expect(m.cols["pasaporte-entradas"]).toHaveLength(0);
  });

  it("publica el aviso de lanzamiento como servicio nuevo de la Red", async () => {
    await publicarAvisoPasaporte();
    expect(m.aviso).toHaveBeenCalledWith("servicio", expect.objectContaining({ id: "pasaporte-cafe", oficial_redcafe: true, enlace_aviso: "/pasaporte/" }));
  });
});
