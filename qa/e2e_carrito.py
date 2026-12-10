"""Carrito del Marketplace contra el servidor real (base de pruebas local).

Publica un producto de cada tipo (café verde por saco, solo por quintal, a
convenir, tostado, semillas, plántulas, agotado) y servicios de cada clase
(de pago, gratis, a convenir, oficiales de la Red) con varios vendedores; el
comprador pide TODO lo que el listado ofrece en un solo carrito y se comprueba
que llega un pedido por vendedor, con precios del servidor, a su panel.
Uso: python3 qa/e2e_carrito.py http://127.0.0.1:PUERTO <sitio> [salida.json]
"""
import json, secrets, sys
from _http import cliente, pedir, js

RES = []
def caso(desc, ok, det=""):
    RES.append((desc, bool(ok), str(det)[:200]))

S = secrets.token_hex(3)
PASS = "Prueba-" + secrets.token_hex(6)
BASE_U = {"pass": PASS, "provincia": "Loja", "acepta_terminos": True, "acepta_privacidad": True, "acepta_uso_datos": True}

def cedula():
    # Cédula ecuatoriana válida y distinta en cada ejecución (dígito verificador módulo 10).
    while True:
        b = "%02d" % secrets.choice(range(1, 25)) + str(secrets.choice(range(6))) + "".join(secrets.choice("0123456789") for _ in range(6))
        t = sum((v * 2 - 9 if v * 2 > 9 else v * 2) if i % 2 == 0 else v for i, v in enumerate(map(int, b)))
        return b + str((10 - t % 10) % 10)

def cuenta(nombre, rol, tel, _ced=None):
    ced = cedula()
    tel = "099" + "".join(secrets.choice("0123456789") for _ in range(7))
    c = cliente()
    u = dict(BASE_U, nombre=nombre, email=f"{nombre.split()[-1].lower()}.{S}@ejemplo.test", rol=rol, roles=[rol], telefono=tel, cedula=ced)
    st, _, r = pedir(c, "/api/auth.php?action=register", u)
    if not js(r).get("ok"):
        print("registro", nombre, st, js(r).get("error")); sys.exit(1)
    pedir(c, "/api/auth.php?action=logout", {})
    pedir(c, "/api/auth.php?action=login", {"email": u["email"], "pass": PASS})
    me = (js(pedir(c, "/api/auth.php?action=me")[2]).get("data") or {}).get("user") or {}
    return c, me.get("id", ""), u

prod_a, id_a, _ = cuenta("Productora Ana", "productor", "0990000011", "1710000009")
prod_c, id_c, _ = cuenta("Productor Carlos", "productor", "0990000013", "0102030405")
tost_b, id_b, _ = cuenta("Tostador Beto", "vendedor", "0990000012", "1100000007")
serv_d, id_d, _ = cuenta("Asesora Dora", "asesor", "0990000014", "0912345675")
comp, id_comp, comp_u = cuenta("Compradora Carla", "comprador", "0990000015", "1712345674")

def lote(op, datos):
    st, _, r = pedir(op, "/api/lotes.php?action=publish", dict({"provincia": "Loja", "acepta_derechos": True}, **datos))
    lid = ((js(r).get("data") or {}).get("lote") or {}).get("id", "")
    caso("publica " + datos["finca"], lid, f"HTTP {st} {js(r).get('error','')}")
    return lid

L = {
    "verde_saco": lote(prod_a, {"finca": "A saco", "variedad": "Typica", "proceso": "Lavado", "precioSaco": 250, "stockSacos": 10, "categoria": "verde"}),
    "verde_quintal": lote(prod_a, {"finca": "A quintal", "variedad": "Bourbon", "proceso": "Natural", "precioSaco": 0, "precioQuintal": 180, "stockQuintales": 8, "categoria": "verde"}),
    "verde_convenir": lote(prod_c, {"finca": "C convenir", "variedad": "Caturra", "proceso": "Honey", "precioSaco": 0, "stockSacos": 4, "categoria": "verde"}),
    "agotado": lote(prod_c, {"finca": "C agotado", "variedad": "Sidra", "proceso": "Lavado", "precioSaco": 300, "stockSacos": 0, "disponibilidad": "agotado", "categoria": "verde"}),
    "tostado": lote(tost_b, {"finca": "B tostado", "variedad": "Geisha", "categoria": "terminado", "precioUnidad": 12.5, "unidades": 30, "pesoGramos": 340, "tueste": "medio"}),
    "semilla": lote(prod_c, {"finca": "C semillas", "variedad": "Castillo", "estado": "semilla", "precioUnidad": 0.1, "unidades": 1000}),
    "plantula": lote(prod_c, {"finca": "C plantas", "variedad": "Castillo", "estado": "plantula", "precioUnidad": 0.6, "unidades": 500}),
}

def servicio(op, datos):
    st, _, r = pedir(op, "/api/marketplace-servicios.php?action=publish", dict({"descripcion": "Servicio de prueba del carrito.", "provincia": "Loja", "cobertura": "Loja", "visibilidad": "publico", "acepta_derechos": True}, **datos))
    sid = ((js(r).get("data") or {}).get("servicio") or {}).get("id", "")
    caso("publica servicio " + datos["titulo"], sid, f"HTTP {st} {js(r).get('error','')}")
    return sid

SV = {
    "pago": servicio(serv_d, {"titulo": "Asesoría de cosecha " + S, "categoria": "asesoria", "precio": 30, "unidad": "hora"}),
    "convenir": servicio(tost_b, {"titulo": "Tueste a maquila " + S, "categoria": "otro", "precio": 0, "unidad": "lote"}),
}

# Servicios oficiales de la Red: uno de pago y uno gratis (la administración).
adm = cliente()
st, _, r = pedir(adm, "/api/auth.php?action=admin_login", {"pass": sys.argv[4] if len(sys.argv) > 4 else "Admin-Prueba-Local-1234"})
caso("entra la administración", js(r).get("ok"), f"HTTP {st} {js(r).get('error','')}")
for datos in ({"nombre": "Informe de catación " + S, "precio": 25, "unidad": "muestra", "categoria": "catacion"},
              {"nombre": "Charla de bienvenida " + S, "precio": 0, "gratis": True, "unidad": "gratis", "categoria": "capacitacion"}):
    st, _, r = pedir(adm, "/api/marketplace-servicios.php?action=admin_save", datos)
    caso("servicio oficial " + datos["nombre"], js(r).get("ok"), f"HTTP {st} {js(r).get('error','')}")

# Lo que ve el comprador en el Marketplace
lotes = (js(pedir(comp, "/api/lotes.php?action=list")[2]).get("data") or {}).get("lotes") or []
servs = (js(pedir(comp, "/api/marketplace-servicios.php?action=list")[2]).get("data") or {}).get("servicios") or []
ids_l = {l["id"] for l in lotes}
caso("todos los lotes publicados están en el listado", all(v in ids_l for v in L.values()), "")
ids_s = {s["id"] for s in servs}
caso("todos los servicios publicados están en el listado", all(v in ids_s for v in SV.values()), "")
oficiales = [s for s in servs if s.get("oficial_redcafe")]
caso("hay servicios oficiales de la Red en el listado", oficiales, len(oficiales))

# Carrito con TODO lo que se puede comprar (sin demo ni agotados)
comprables = [l for l in lotes if not (l.get("ejemplo") or l.get("demo")) and l.get("disponibilidad") != "agotado"]
items = [{"tipo": "lote", "id": l["id"], "cantidad": 2} for l in comprables] + [{"tipo": "servicio", "id": s["id"], "cantidad": 1} for s in servs]
st, _, r = pedir(comp, "/api/pedidos.php?action=create_carrito", {"items": items, "nota": "Prueba e2e", "aviso_aceptado": True})
d = js(r)
peds = (d.get("data") or {}).get("pedidos") or []
caso("envío del carrito completo", st == 200 and d.get("ok"), f"HTTP {st} {d.get('error','')} · {len(items)} líneas")
vendedores = {id_a, id_b, id_c, id_d, "redcafe"}
por_vend = {p["vendedor"]: p for p in peds}
esperados = {l.get("productor_id") or l.get("published_by") for l in comprables} | {(s.get("proveedor_id") or s.get("owner_id") or "redcafe") for s in servs}
caso(f"un pedido por vendedor ({len(esperados)} vendedores, incluidos Ana, Beto, Carlos, Dora y Red Café)", len(peds) == len(esperados) and {id_a, id_b, id_c, id_d, "redcafe"} <= esperados, [p["vendedor"] for p in peds])
caso("todas las líneas llegaron", sum(len(p["items"]) for p in peds) == len(items), f"{sum(len(p['items']) for p in peds)}/{len(items)}")

def linea(id_):
    for p in peds:
        for it in p["items"]:
            if it["id"] == id_: return it, p
    return None, None

it, _ = linea(L["verde_saco"]); caso("café por saco: 2 × 250", it and it["unidad"] == "saco" and it["subtotal"] == 500, it)
it, _ = linea(L["verde_quintal"]); caso("café solo por quintal: 2 × 180 por quintal", it and it["unidad"] == "quintal" and it["subtotal"] == 360, it)
it, p = linea(L["verde_convenir"]); caso("café sin precio: a convenir", it and it["subtotal"] == 0 and p["precio_a_convenir"], it)
it, _ = linea(L["tostado"]); caso("café tostado por unidad de 340 g: 2 × 12,5", it and it["unidad"] == "unidad de 340 g" and it["subtotal"] == 25, it)
it, _ = linea(L["semilla"]); caso("semillas: 2 × 0,10", it and it["unidad"] == "semilla" and abs(it["subtotal"] - 0.2) < 1e-9, it)
it, _ = linea(L["plantula"]); caso("plántulas: 2 × 0,60", it and it["unidad"] == "planta" and abs(it["subtotal"] - 1.2) < 1e-9, it)
caso("el lote agotado no está en el carrito", linea(L["agotado"])[0] is None, "")
it, _ = linea(SV["pago"]); caso("servicio de pago: 30", it and it["subtotal"] == 30, it)
gratis_lista = {s["id"] for s in oficiales if s.get("gratis")}
gratis_ped = {it["id"] for p in peds for it in p["items"] if it.get("gratis")}
caso("servicios gratis de la Red llegan como gratis (no «a convenir»)", gratis_lista == gratis_ped, f"lista {sorted(gratis_lista)} · pedido {sorted(gratis_ped)}")
it, _ = linea(SV["convenir"]); caso("servicio sin precio: a convenir", it and it["subtotal"] == 0 and not it.get("gratis"), it)
red = next((p for p in peds if p["vendedor"] == "Red Café Ecuador"), None)
caso("servicios oficiales van a Red Café con su WhatsApp", red and red["whatsapp_link"] and len(red["items"]) == len(oficiales), red and red["whatsapp_link"])
caso("cada vendedor trae su WhatsApp y el mensaje del pedido", all(p.get("whatsapp_link") and f"#{p['nro']}" in p["mensaje"] for p in peds), "")
caso("mensaje con plural y nota", any("2 sacos" in p["mensaje"] and "Nota: Prueba e2e" in p["mensaje"] for p in peds), "")

# Cada propietario lo ve en su panel y puede avanzarlo; los demás no.
for nombre, op, uid in (("Ana", prod_a, id_a), ("Beto", tost_b, id_b), ("Carlos", prod_c, id_c), ("Dora", serv_d, id_d)):
    lista = (js(pedir(op, "/api/pedidos.php?action=list")[2]).get("data") or {}).get("pedidos") or []
    mios = [x for x in lista if x.get("tipo") == "carrito" and x.get("vendedor_id") == uid]
    ajenos = [x for x in lista if x.get("tipo") == "carrito" and x.get("vendedor_id") != uid and x.get("solicitante_id") != uid]
    caso(f"{nombre} ve su pedido (y solo el suyo) en el panel", len(mios) == 1 and not ajenos, f"{len(mios)} propios, {len(ajenos)} ajenos")
    if mios:
        st, _, r = pedir(op, "/api/pedidos.php?action=advance", {"nro": mios[0]["nro"]})
        caso(f"{nombre} avanza el estado", js(r).get("ok") and (js(r).get("data") or {}).get("pedido", {}).get("estado") == "Aceptado", js(r).get("error", ""))
    avisos = (js(pedir(op, "/api/notificaciones.php?action=list")[2]).get("data") or {})
    texto = json.dumps(avisos, ensure_ascii=False)
    caso(f"{nombre} tiene el aviso en la campana", "Nuevo pedido #" in texto, "")
lista_c = (js(pedir(comp, "/api/pedidos.php?action=list")[2]).get("data") or {}).get("pedidos") or []
caso(f"la compradora ve sus {len(peds)} pedidos", len([x for x in lista_c if x.get("tipo") == "carrito"]) == len(peds), len(lista_c))

# Rechazos
st, _, r = pedir(prod_a, "/api/pedidos.php?action=create_carrito", {"items": [{"tipo": "lote", "id": L["verde_saco"], "cantidad": 1}], "aviso_aceptado": True})
caso("no se puede pedir el propio lote", st == 422, st)
st, _, r = pedir(comp, "/api/pedidos.php?action=create_carrito", {"items": [{"tipo": "lote", "id": L["agotado"], "cantidad": 1}], "aviso_aceptado": True})
caso("un lote agotado se rechaza", st == 409, st)
st, _, r = pedir(comp, "/api/pedidos.php?action=create_carrito", {"items": [{"tipo": "lote", "id": L["verde_saco"], "cantidad": 999}], "aviso_aceptado": True})
caso("no se piden más sacos de los que hay", st == 422, st)
st, _, r = pedir(cliente(), "/api/pedidos.php?action=create_carrito", {"items": [{"tipo": "lote", "id": L["verde_saco"], "cantidad": 1}]})
caso("sin sesión no se envía", st == 401, st)

fallos = [x for x in RES if not x[1]]
for d_, ok, det in RES:
    print(("OK   " if ok else "FALLA"), d_, "" if ok else det)
print(f"\n{len(RES) - len(fallos)}/{len(RES)} correctos")
if len(sys.argv) > 3:
    json.dump({"email": comp_u["email"], "pass": PASS}, open(sys.argv[3], "w"))
sys.exit(1 if fallos else 0)
