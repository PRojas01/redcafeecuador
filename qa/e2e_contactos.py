"""Descarga de contactos para campañas (/admin/ → Mensajes) contra el servidor real.

Registra miembros FICTICIOS (dominio ejemplo.test) con distintos perfiles y
consentimientos, da de baja a uno, y comprueba la descarga CSV: solo admin,
filtros, exclusión de bajas y registro de la descarga en la actividad.
Uso: python3 qa/e2e_contactos.py http://127.0.0.1:PUERTO <sitio> [modo] [pass-admin]
"""
import secrets, sys
from _http import cliente, pedir, js

RES = []
def caso(desc, ok, det=""):
    RES.append((desc, bool(ok), str(det)[:200]))

S = secrets.token_hex(3)
PASS = "Prueba-" + secrets.token_hex(6)

def cedula():
    while True:
        b = "%02d" % secrets.choice(range(1, 25)) + str(secrets.choice(range(6))) + "".join(secrets.choice("0123456789") for _ in range(6))
        t = sum((v * 2 - 9 if v * 2 > 9 else v * 2) if i % 2 == 0 else v for i, v in enumerate(map(int, b)))
        return b + str((10 - t % 10) % 10)

def cuenta(nombre, rol, provincia, correo, whatsapp):
    c = cliente()
    tel = "099" + "".join(secrets.choice("0123456789") for _ in range(7))
    u = {"pass": PASS, "nombre": nombre, "email": f"{nombre.split()[0].lower().replace('á', 'a')}.{S}@ejemplo.test", "rol": rol, "roles": [rol],
         "provincia": provincia, "telefono": tel, "whatsapp": tel, "cedula": cedula(), "acepta_terminos": True, "acepta_privacidad": True,
         "acepta_uso_datos": True, "acepta_marketing": correo, "acepta_whatsapp": whatsapp}
    st, _, r = pedir(c, "/api/auth.php?action=register", u)
    if not js(r).get("ok"):
        print("registro", nombre, st, js(r).get("error")); sys.exit(1)
    return c

cuenta("Ana Productora", "productor", "Loja", True, True)
cuenta("Bruno Productor", "productor", "Zamora Chinchipe", True, False)
cuenta("Carla Barista", "barista", "Pichincha", False, True)
cuenta("Diego Comprador", "comprador", "Guayas", False, False)
baja = cuenta("Elena Tostadora", "vendedor", "Loja", True, True)
cuenta("Fabián Cafetería", "bar", "Azuay", True, True)
# Elena retira sus consentimientos desde «Mi cuenta».
st, _, r = pedir(baja, "/api/notificaciones.php?action=preferencias", {"correo": False, "whatsapp": False})
caso("baja desde Mi cuenta", js(r).get("ok"), r)

anon = cliente()
st, _, r = pedir(anon, "/api/difusion.php?action=contactos")
caso("sin sesión de admin: 403 y sin datos", st == 403 and b"ejemplo.test" not in r, st)
st, _, r = pedir(baja, "/api/difusion.php?action=contactos")
caso("un miembro no puede descargar", st == 403, st)

adm = cliente()
st, _, r = pedir(adm, "/api/auth.php?action=admin_login", {"pass": sys.argv[4] if len(sys.argv) > 4 else "Admin-Prueba-Local-1234"})
caso("admin entra", js(r).get("ok"), r)

def csv(q=""):
    st, cab, r = pedir(adm, "/api/difusion.php?action=contactos" + q)
    texto = r.decode("utf-8")
    filas = [l for l in texto.lstrip("﻿").split("\r\n")[1:] if S in l]
    return st, cab, texto, filas

st, cab, texto, filas = csv()
caso("CSV con BOM y «;»", texto.startswith("﻿Nombre;Perfil principal;"), texto[:60])
caso("tipo text/csv adjunto", "text/csv" in str(cab).lower() and "attachment" in str(cab).lower(), cab)
nombres = sorted(l.split(";")[0] for l in filas)
caso("por defecto: con algún consentimiento y sin bajas", nombres == ["Ana Productora", "Bruno Productor", "Carla Barista", "Fabián Cafetería"], nombres)
caso("consentimiento visible", any(l.startswith("Bruno Productor;") and ";Sí;" in l and ";No;" in l for l in filas), filas[:2])
_, _, _, f = csv("&roles=productor&consentimiento=whatsapp")
caso("perfil + WhatsApp", [l.split(";")[0] for l in f] == ["Ana Productora"], f)
_, _, _, f = csv("&provincia=Loja&consentimiento=todos")
caso("provincia Loja sin bajas", [l.split(";")[0] for l in f] == ["Ana Productora"], f)
_, _, _, f = csv("&provincia=Loja&consentimiento=todos&incluir_bajas=1")
caso("bajas solo si se piden", sorted(l.split(";")[0] for l in f) == ["Ana Productora", "Elena Tostadora"], f)
st, _, r = pedir(adm, "/api/difusion.php?action=contactos_resumen&roles=productor")
caso("resumen sin datos personales", js(r).get("ok") and "ejemplo.test" not in r.decode(), r[:200])
st, _, r = pedir(adm, "/api/actividad.php?action=list")
caso("cada descarga queda registrada", r.decode().count("contactos-descargados") >= 4 or r.decode().count("Descarga de") >= 4, r[:300])

mal = [x for x in RES if not x[1]]
for d, ok, det in RES:
    print(("OK  " if ok else "MAL ") + d + ("" if ok else "  · " + det))
print(f"{len(RES) - len(mal)}/{len(RES)} correctos")
sys.exit(1 if mal else 0)
