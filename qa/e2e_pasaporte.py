"""Pasaporte de café contra el servidor real (base de pruebas local).

Recorre los dos lados con cuentas de todos los perfiles: una cafetería (bar),
un tostador (vendedor) y un productor crean su local, carta, premios y QR;
una amante del café, un comprador y una barista sellan con QR, califican
café, ambiente y servicio, ganan y canjean premios, recomiendan el perfil
del local (referido), califican una compra entregada del Marketplace y una
de ellas cierra su cuenta (baja LOPDP: su pasaporte desaparece).
Uso: python3 qa/e2e_pasaporte.py http://127.0.0.1:PUERTO <sitio> [salida.json]
"""
import json, re, secrets, sys, urllib.parse
from _http import cliente, pedir, js

RES = []
def caso(desc, ok, det=""):
    RES.append((desc, bool(ok), str(det)[:240]))

S = secrets.token_hex(3)
PASS = "Prueba-" + secrets.token_hex(6)
BASE_U = {"pass": PASS, "provincia": "Loja", "acepta_terminos": True, "acepta_privacidad": True, "acepta_uso_datos": True}

def cedula():
    while True:
        b = "%02d" % secrets.choice(range(1, 25)) + str(secrets.choice(range(6))) + "".join(secrets.choice("0123456789") for _ in range(6))
        t = sum((v * 2 - 9 if v * 2 > 9 else v * 2) if i % 2 == 0 else v for i, v in enumerate(map(int, b)))
        return b + str((10 - t % 10) % 10)

def cuenta(nombre, rol):
    c = cliente()
    tel = "099" + "".join(secrets.choice("0123456789") for _ in range(7))
    u = dict(BASE_U, nombre=nombre, email=f"{nombre.split()[-1].lower()}.{S}@ejemplo.test", rol=rol, roles=[rol], telefono=tel, cedula=cedula())
    st, _, r = pedir(c, "/api/auth.php?action=register", u)
    if not js(r).get("ok"):
        print("registro", nombre, st, js(r).get("error")); sys.exit(1)
    pedir(c, "/api/auth.php?action=logout", {})
    pedir(c, "/api/auth.php?action=login", {"email": u["email"], "pass": PASS})
    me = (js(pedir(c, "/api/auth.php?action=me")[2]).get("data") or {}).get("user") or {}
    return c, me.get("id", ""), u

def api(c, accion, datos=None, metodo=None):
    ruta = "/api/pasaporte.php?action=" + accion
    if metodo == "GET" and datos:
        ruta += "&" + urllib.parse.urlencode(datos); datos = None
    st, _, r = pedir(c, ruta, datos, metodo)
    j = js(r)
    return st, j.get("data") or {}, j.get("error", "")

# Páginas servidas
anon = cliente()
for ruta in ("/pasaporte/", "/pasaporte/sellar/?c=x", "/pasaporte/negocio/", "/pasaporte/local/?id=x", "/pasaporte/pasaporte.js", "/pasaporte/pasaporte.css"):
    st, cab, body = pedir(anon, ruta)
    caso("sirve " + ruta, st == 200 and len(body) > 200, st)
st, _, body = pedir(anon, "/sitemap.xml")
caso("sitemap incluye /pasaporte/", b"/pasaporte/" in body, st)

# Aviso de lanzamiento en Comunidad (y por tanto en la burbuja)
posts = (js(pedir(anon, "/api/comunidad.php?action=list")[2]).get("data") or {}).get("posts") or []
av = [p for p in posts if p.get("tipo") == "aviso" and p.get("objeto_id") == "pasaporte-cafe"]
caso("aviso «Nuevo en Red Café: Pasaporte de café» en Comunidad", len(av) == 1 and av[0].get("enlace") == "/pasaporte/" and av[0].get("aviso") == "servicio", av[:1])

# Cuentas: todos los perfiles pueden usarlo gratis
caf, id_caf, _ = cuenta("Cafeteria Lucia", "bar")
tos, id_tos, _ = cuenta("Tostador Beto", "vendedor")
pro, id_pro, _ = cuenta("Productora Rosa", "productor")
ama, id_ama, ama_u = cuenta("Amante Ana", "amante")
com, id_com, com_u = cuenta("Comprador Carlos", "comprador")
bar, id_bar, _ = cuenta("Barista Dani", "barista")

# Lado del negocio: local, carta, premios, QR
st, d, e = api(caf, "guardar_punto", {"nombre": "Café La Plaza " + S, "tipo": "cafeteria", "direccion": "Bolívar y 10 de Agosto", "ciudad": "Loja", "provincia": "Loja", "horario": "8:00–20:00", "lat": -3.99312, "lng": -79.20456})
P = d.get("punto") or {}
caso("cafetería crea su local", st == 200 and P.get("id") and "/pasaporte/sellar/?c=" in P.get("url_qr", ""), e)
codigo = re.search(r"c=([A-Za-z0-9_-]+)", P.get("url_qr", "") or "x=y")
codigo = codigo.group(1) if codigo else ""
st, d, e = api(caf, "guardar_punto", {"id": P.get("id"), "nombre": "Café La Plaza " + S, "tipo": "cafeteria", "ciudad": "Loja", "provincia": "Loja", "descripcion": "Café de especialidad de Loja.", "horario": "7:30–21:00"})
caso("cafetería edita su local", st == 200 and d.get("punto", {}).get("horario") == "7:30–21:00", e)
st, d2, e = api(caf, "guardar_punto", {"nombre": "Café La Plaza Sucursal " + S, "tipo": "cafeteria", "ciudad": "Catamayo", "provincia": "Loja"})
SUC = d2.get("punto") or {}
caso("cafetería agrega una sucursal con su propio QR", st == 200 and SUC.get("codigo") and SUC.get("codigo") != codigo, e)
st, d, e = api(caf, "guardar_cafe", {"punto_id": P.get("id"), "nombre": "Típica lavado", "origen": "Finca El Mirador", "proceso": "Lavado", "precio": "2.50"})
CAFE = d.get("cafe") or {}
caso("cafetería agrega café a la carta", st == 200 and CAFE.get("precio") == 2.5, e)
st, d, e = api(caf, "guardar_cafe", {"punto_id": P.get("id"), "nombre": "Geisha honey", "proceso": "Honey"})
st, d, e = api(caf, "guardar_cafe", {"id": d.get("cafe", {}).get("id"), "punto_id": P.get("id"), "nombre": "Geisha honey", "proceso": "Honey", "activo": False})
caso("cafetería oculta un café de la carta", st == 200 and d.get("cafe", {}).get("activo") is False, e)
for pr in ({"tipo": "primera", "nombre": "10 % en tu primera visita"}, {"tipo": "sellos", "nombre": "Un café gratis", "sellos": 2}, {"tipo": "referido", "nombre": "Café de cortesía por recomendar"}):
    st, d, e = api(caf, "guardar_premio", pr)
    caso("cafetería crea premio " + pr["tipo"], st == 200 and d.get("premio", {}).get("id"), e)
st, d, e = api(caf, "guardar_premio", {"tipo": "sellos", "nombre": "x", "sellos": 1})
caso("tarjeta de sellos con 1 sello se rechaza", st == 422, st)
st, d, e = api(caf, "qr", {"id": P.get("id")}, "GET")
caso("QR del mostrador en SVG", st == 200 and d.get("svg", "").startswith("<svg") and codigo in d.get("url", ""), e)
st, d, e = api(caf, "qr", {"id": P.get("id"), "dia": "1"}, "GET")
token = (re.search(r"t=([a-f0-9]+)", d.get("url", "")) or [None, ""])[1]
caso("QR del día con código que cambia", st == 200 and len(token) == 10 and 0 < (d.get("vence_en") or 0) <= 60, d.get("url"))
st, d, e = api(tos, "qr", {"id": P.get("id")}, "GET")
caso("otro negocio no ve el QR ajeno", st == 404, st)
st, d, e = api(tos, "guardar_punto", {"id": P.get("id"), "nombre": "Robado"})
caso("otro negocio no edita el local ajeno", st == 404, st)

# Tostador y productora también crean su negocio (gratis para todos)
st, d, e = api(tos, "guardar_punto", {"nombre": "Tostaduría Beto " + S, "tipo": "tostador", "ciudad": "Quito", "provincia": "Pichincha"})
TOS = d.get("punto") or {}
caso("tostador crea su local", st == 200 and TOS.get("id"), e)
st, d, e = api(pro, "guardar_punto", {"nombre": "Finca Rosa " + S, "tipo": "finca", "ciudad": "Zamora", "provincia": "Zamora Chinchipe"})
FIN = d.get("punto") or {}
caso("productora crea su finca", st == 200 and FIN.get("id"), e)

# Sin sesión: se ve el local pero no se sella
st, d, e = api(anon, "resolver_qr", {"c": codigo}, "GET")
caso("sin sesión el QR muestra el local, la carta visible y los premios", st == 200 and d.get("punto", {}).get("nombre", "").startswith("Café La Plaza") and len(d.get("cafes", [])) == 1 and len(d.get("premios", [])) == 3 and d.get("sesion") is False, e)
st, d, e = api(anon, "sellar", {"c": codigo, "cafe": 5, "servicio": 5, "ambiente": 5, "nombre_cafe": "x"})
caso("sin sesión no se puede sellar", st == 401, st)
st, d, e = api(anon, "resolver_qr", {"c": "no-existe-123"}, "GET")
caso("QR inexistente da 404", st == 404, st)

# Amante: activar con consentimiento, tres calificaciones
st, d, e = api(ama, "sellar", {"c": codigo, "tipo": "consumido", "cafe_id": CAFE.get("id"), "cafe": 5, "ambiente": 4, "servicio": 5})
caso("sin activar el pasaporte pide consentimiento", st == 428, st)
st, d, e = api(ama, "sellar", {"c": codigo, "tipo": "consumido", "cafe_id": CAFE.get("id"), "cafe": 5, "servicio": 5, "acepta": True})
caso("falta calificar el ambiente", st == 422 and "ambiente" in e, e)
st, d, e = api(ama, "sellar", {"c": codigo, "t": token, "tipo": "consumido", "cafe_id": CAFE.get("id"), "cafe": 5, "ambiente": 4, "servicio": 5, "notas": ["floral", "panela"], "comentario": "Muy limpio", "acepta": True})
E1 = d.get("entrada") or {}
caso("amante sella con el QR del día: queda «por validar» y sin premio todavía", st == 200 and E1.get("origen") == "qr_dia" and E1.get("verificado") is False and E1.get("validacion") == "pendiente" and d.get("pendiente") is True and d.get("premios") == [] and E1.get("ambiente") == 4, e)
st, d, e = api(tos, "validar", {"entrada_id": E1.get("id"), "aceptar": True})
caso("otro negocio no puede validar el sello", st == 404, st)
st, d, e = api(caf, "por_validar", None, "GET")
caso("la cafetería ve el sello por validar (cliente, café y calificaciones)", st == 200 and [x.get("id") for x in d.get("pendientes", [])] == [E1.get("id")] and d["pendientes"][0].get("cliente") == "Amante" and d["pendientes"][0].get("servicio") == 5, d)
st, d, e = api(caf, "validar", {"entrada_id": E1.get("id"), "aceptar": True})
caso("la cafetería valida el sello y la amante gana el premio de primera visita", st == 200 and d.get("validacion") == "validada" and [p.get("premio") for p in d.get("premios", [])] == ["10 % en tu primera visita"], d)
st, d, e = api(caf, "validar", {"entrada_id": E1.get("id"), "aceptar": True})
caso("un sello no se valida dos veces", st == 409, st)
st, d, e = api(ama, "mis_entradas", None, "GET")
COD_PRIMERA = next((p.get("codigo", "") for p in d.get("premios", []) if p.get("premio") == "10 % en tu primera visita"), "")
caso("el código del premio (6 dígitos) aparece en su pasaporte y el sello ya está verificado", re.fullmatch(r"\d{6}", COD_PRIMERA or "") and any(x.get("id") == E1.get("id") and x.get("verificado") for x in d.get("entradas", [])), d.get("premios"))
avisos = json.dumps(js(pedir(ama, "/api/notificaciones.php?action=list")[2]), ensure_ascii=False)
caso("la amante recibe el aviso «validó tu sello»", "validó tu sello" in avisos, "")
caso("la entrada guarda la ubicación del local, no la del teléfono", E1.get("lat") == -3.993 and E1.get("provincia") == "Loja", (E1.get("lat"), E1.get("provincia")))
st, d, e = api(ama, "sellar", {"c": codigo, "tipo": "consumido", "nombre_cafe": "Espresso", "cafe": 5, "ambiente": 5, "servicio": 5})
caso("no se puede sellar dos veces seguidas el mismo local", st == 429, st)
st, d, e = api(caf, "sellar", {"c": codigo, "tipo": "consumido", "nombre_cafe": "x", "cafe": 5, "ambiente": 5, "servicio": 5, "acepta": True})
caso("el local no puede sellarse a sí mismo", st == 403, st)

# Recomendar el perfil del local (Copiar enlace / Compartir)
st, d, e = api(ama, "mi_enlace", {"punto_id": P.get("id")}, "GET")
ref = d.get("codigo", "")
caso("amante obtiene el enlace del perfil del local con su código", st == 200 and d.get("url", "").endswith("/pasaporte/local/?id=" + P.get("id", "") + "&ref=" + ref), d.get("url"))
st, d, e = api(com, "sellar", {"c": codigo, "tipo": "comprado", "nombre_cafe": "Bolsa Típica 340 g", "cafe": 4, "servicio": 5, "ref": ref, "compartir_nombre": True, "acepta": True})
sin_amb = st == 200 and d.get("entrada", {}).get("ambiente") is None
st, d, e = api(caf, "validar", {"entrada_id": d.get("entrada", {}).get("id"), "aceptar": True})
nombres = sorted(p.get("premio") for p in d.get("premios", []))
caso("comprador invitado sella (compra para llevar, sin ambiente); al validarlo gana primera visita + referido", sin_amb and nombres == ["10 % en tu primera visita", "Café de cortesía por recomendar"], (st, e, nombres))
st, d, e = api(ama, "mis_entradas", None, "GET")
caso("la amante también gana el premio por recomendar", any(p.get("premio") == "Café de cortesía por recomendar" and p.get("estado") == "disponible" for p in d.get("premios", [])), d.get("premios"))
st, d, e = api(ama, "mis_referidos", None, "GET")
caso("la amante ve su referido activado", d == {"activados": 1, "premiados": 1}, d)
st, d, e = api(bar, "sellar", {"c": codigo, "tipo": "consumido", "nombre_cafe": "Capuchino", "cafe": 3, "ambiente": 3, "servicio": 2, "ref": ref, "acepta": True})
st, d, e = api(caf, "validar", {"entrada_id": d.get("entrada", {}).get("id"), "aceptar": True})
caso("barista con el mismo enlace también cuenta como referido", st == 200 and len(d.get("premios", [])) == 2, d.get("premios"))
st, d, e = api(tos, "sellar", {"c": codigo, "tipo": "consumido", "nombre_cafe": "Espresso", "cafe": 1, "ambiente": 1, "servicio": 1, "acepta": True})
st, d, e = api(caf, "validar", {"entrada_id": d.get("entrada", {}).get("id"), "aceptar": False})
caso("la cafetería rechaza un sello que no reconoce (no cuenta ni da premios)", st == 200 and d.get("validacion") == "rechazada" and d.get("premios") == [], d)

# Sellos en la sucursal y en la finca: provincias del pasaporte
st, d, e = api(ama, "sellar", {"c": FIN.get("codigo"), "tipo": "comprado", "nombre_cafe": "Café verde Rosa", "cafe": 5, "servicio": 5})
st, d, e = api(pro, "validar", {"entrada_id": d.get("entrada", {}).get("id"), "aceptar": True})
caso("amante sella en la finca de la productora (Zamora Chinchipe) y la productora lo valida", st == 200 and d.get("validacion") == "validada", e)

# Anotar a mano: sin verificar
st, d, e = api(ama, "crear_entrada", {"nombre_cafe": "Moka en casa", "lugar": "Mi cocina", "provincia": "Pichincha", "tipo": "consumido", "metodo": "moka", "cafe": 4})
caso("anotar a mano queda sin verificar", st == 200 and d.get("entrada", {}).get("verificado") is False, e)
MAN = d.get("entrada", {}).get("id")
st, d, e = api(ama, "editar_entrada", {"id": MAN, "cafe": 3, "comentario": "Algo amargo", "notas": ["amargo"]})
caso("editar una entrada propia", st == 200 and d.get("entrada", {}).get("cafe") == 3, e)
st, d, e = api(com, "editar_entrada", {"id": MAN, "cafe": 1})
caso("no se edita la entrada ajena", st == 404, st)
st, d, e = api(ama, "mis_entradas", None, "GET")
r = d.get("resumen", {})
caso("resumen del pasaporte: 3 cafés, 2 verificados, 3 provincias", r.get("cafes") == 3 and r.get("verificados") == 2 and sorted(r.get("provincias", [])) == ["Loja", "Pichincha", "Zamora Chinchipe"], r)

# Enlace público del pasaporte (opcional)
st, d, e = api(ama, "compartir_publico", {"publico": True})
url_pub = d.get("url", "")
caso("la amante crea el enlace público de su pasaporte", st == 200 and "/pasaporte/ver/?t=" in url_pub, e)
st, d, e = api(anon, "ver", {"t": url_pub.split("t=")[-1]}, "GET")
txt = json.dumps(d, ensure_ascii=False)
caso("el pasaporte público se ve sin sesión, sin comentarios ni ubicación", st == 200 and d.get("nombre") == "Amante" and d.get("resumen", {}).get("cafes", 0) >= 2 and "Muy limpio" not in txt and "lat" not in txt and id_ama not in txt, txt[:200])
st, d, e = api(ama, "compartir_publico", {"publico": False})
st, d, e = api(anon, "ver", {"t": url_pub.split("t=")[-1]}, "GET")
caso("al desactivarlo el enlace deja de funcionar", st == 404, st)

# Compra del Marketplace entregada → calificar
st, _, rl = pedir(tos, "/api/lotes.php?action=publish", {"finca": "Tostado Beto " + S, "variedad": "Bourbon", "categoria": "terminado", "precioUnidad": 9.5, "unidades": 20, "pesoGramos": 340, "tueste": "medio", "provincia": "Pichincha"})
lote = ((js(rl).get("data") or {}).get("lote") or {}).get("id", "")
st, _, rc = pedir(com, "/api/pedidos.php?action=create_carrito", {"items": [{"tipo": "lote", "id": lote, "cantidad": 1}], "aviso_aceptado": True})
nro = (((js(rc).get("data") or {}).get("pedidos") or [{}])[0]).get("nro")
caso("comprador compra en el Marketplace", st == 200 and nro, js(rc).get("error"))
st, d, e = api(com, "calificar_pedido", {"nro": nro, "cafe": 5, "servicio": 4})
caso("no se califica antes de recibirlo", st == 409, st)
pedir(com, "/api/pedidos.php?action=confirm_recepcion", {"nro": nro})
st, d, e = api(com, "mis_entradas", None, "GET")
caso("la compra entregada aparece «por calificar»", [x.get("nro") for x in d.get("por_calificar", [])] == [nro], d.get("por_calificar"))
st, d, e = api(com, "calificar_pedido", {"nro": nro, "cafe": 5, "servicio": 4, "comentario": "Llegó rápido"})
caso("comprador califica la compra (✓ Compra en Red Café)", st == 200 and d.get("entrada", {}).get("origen") == "pedido" and d.get("entrada", {}).get("negocio_id") == id_tos, e)
st, d, e = api(com, "calificar_pedido", {"nro": nro, "cafe": 5})
caso("no se califica dos veces la misma compra", st == 409, st)

# Negocio: estadísticas, opiniones, respuesta, canje
st, d, e = api(caf, "estadisticas", {"punto_id": P.get("id")}, "GET")
caso("estadísticas del local: 3 sellos, 3 promedios, 2 referidos", st == 200 and d.get("sellos_30") == 3 and d.get("referidos") == 2 and d.get("promedios", {}).get("ambiente") == 3.5 and d.get("promedios", {}).get("servicio") == 4, d)
st, d, e = api(caf, "opiniones", None, "GET")
ops = d.get("opiniones", [])
txt = json.dumps(ops, ensure_ascii=False)
caso("opiniones sin datos personales; nombre solo si lo compartió", len(ops) == 3 and "Comprador" in txt and "Amante" not in txt and "@" not in txt and id_ama not in txt, txt[:200])
op_ana = next((o for o in ops if o.get("comentario") == "Muy limpio"), {})
st, d, e = api(caf, "responder", {"entrada_id": op_ana.get("id"), "texto": "¡Gracias por venir!"})
caso("el local responde una opinión", st == 200 and d.get("respuesta") == "¡Gracias por venir!", e)
avisos = json.dumps(js(pedir(ama, "/api/notificaciones.php?action=list")[2]), ensure_ascii=False)
caso("la amante recibe el aviso de la respuesta", "El local respondió tu opinión" in avisos, "")
st, d, e = api(tos, "canjear", {"codigo": COD_PRIMERA})
caso("otro negocio no canjea el premio", st == 404, st)
st, d, e = api(caf, "canjear", {"codigo": COD_PRIMERA})
caso("la cafetería canjea el premio de la amante", st == 200 and d.get("cliente") == "Amante", d)
st, d, e = api(caf, "canjear", {"codigo": COD_PRIMERA})
caso("un código no se canjea dos veces", st == 409, st)
st, d, e = api(caf, "reportar", {"entrada_id": next((o.get("id") for o in ops if o.get("servicio") == 2), ""), "motivo": "Prueba de reporte"})
caso("el local reporta una opinión", st == 200, e)

# Ficha pública
st, d, e = api(anon, "ficha", {"id": P.get("id")}, "GET")
txt = json.dumps(d, ensure_ascii=False)
caso("ficha pública con carta, promedios y opiniones, sin datos privados", st == 200 and d.get("promedios", {}).get("calificaciones") == 3 and "secreto" not in txt and codigo not in txt and id_ama not in txt and "¡Gracias por venir!" in txt, txt[:200])

# Borrar y pausar
st, d, e = api(caf, "activar_punto", {"id": SUC.get("id"), "activo": False})
st, d, e = api(ama, "resolver_qr", {"c": SUC.get("codigo")}, "GET")
caso("QR en pausa no sella", st == 410, st)
st, d, e = api(caf, "regenerar_codigo", {"id": P.get("id")})
st2, _, _ = api(anon, "resolver_qr", {"c": codigo}, "GET")
caso("al cambiar el QR el anterior deja de funcionar", st == 200 and st2 == 404, (st, st2))
st, d, e = api(caf, "borrar_punto", {"id": SUC.get("id")})
caso("cafetería borra la sucursal", st == 200, e)

# Exportar y baja LOPDP de la amante
st, d, e = api(ama, "exportar", None, "GET")
caso("exportar mis datos del pasaporte", st == 200 and len(d.get("entradas", [])) == 3 and d.get("ajustes", {}).get("activo"), e)
st, _, rb = pedir(ama, "/api/moderacion.php?action=baja", {"confirmacion": "ELIMINAR", "pass": PASS, "motivo": "prueba"})
caso("la amante cierra su cuenta", js(rb).get("ok"), js(rb).get("error"))
st, d, e = api(caf, "opiniones", None, "GET")
caso("tras la baja sus opiniones desaparecen del local", all(o.get("comentario") != "Muy limpio" for o in d.get("opiniones", [])) and len(d.get("opiniones", [])) == 2, len(d.get("opiniones", [])))

fallos = [x for x in RES if not x[1]]
for d_, ok, det in RES:
    print(("OK   " if ok else "FALLA"), d_, "" if ok else det)
for d_, ok, det in fallos:
    print("RESUMEN FALLA", d_, det)
print(f"\n{len(RES) - len(fallos)}/{len(RES)} correctos")
sys.exit(1 if fallos else 0)
