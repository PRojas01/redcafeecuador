/* Red Café Ecuador — Mis cursos: estudiantes
   ------------------------------------------------------------------
   El autor de un curso necesita ver quién está dentro: nombres, avance,
   pendientes de aprobar y cómo contactar a quien ya está matriculado.
   Esta sección vive en /panel/ y se monta solo si quien entra tiene al
   menos un curso propio (action=mine). Por cada curso muestra la tabla de
   estudiantes, el modo de acceso, los botones de exportar y de avisar a
   los inactivos, y el filtro rápido.

   Privacidad que no se negocia: el correo y el teléfono solo se pintan
   cuando la persona está matriculada en ESE curso (estado matriculado o
   aprobado) y su consentimiento no dice lo contrario. Aquí se pide al
   servidor contacto_visible y, por si acaso, se vuelve a comprobar antes
   de pintar: defensa en dos capas, no en una.

   Todo este bloque es propio (data-redcafe-propio): redcafe-ruta.js lo
   retira al cambiar de página y lo vuelve a montar si se vuelve.
   No toca nodos de React: solo crea los suyos.
*/
(function () {
  "use strict";

  if (window.__redcafeCursosAutor) return;
  window.__redcafeCursosAutor = true;

  function enPanel() { return location.pathname.indexOf("/panel") === 0; }
  // En /admin/ la administración revisa las matrículas de todos los cursos
  // (todos=1). En el panel cada usuario ve solo las de sus propios cursos.
  function enAdmin() { return location.pathname.indexOf("/admin") === 0 && location.pathname.indexOf("/admin/importar") !== 0; }
  function todosQ() { return enAdmin() ? "&todos=1" : ""; }

  function esc(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? String(n) : "0";
  }

  function json(url, opciones) {
    return fetch(url, Object.assign({ credentials: "include", cache: "no-store" }, opciones || {}))
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false }; });
  }

  function fechaCorta(v) {
    var s = String(v || "");
    return s.slice(0, 10);
  }

  // Solo quien está matriculado en este curso (y consintió) ve los datos de
  // contacto. El servidor ya lo filtró; aquí se confirma antes de pintar.
  function conContacto(e) {
    return e && e.contacto_visible === true &&
      (e.estado === "matriculado" || e.estado === "aprobado");
  }

  function estadoEtiqueta(estado) {
    var mapa = {
      pendiente: "Pendiente", matriculado: "Matriculado",
      aprobado: "Aprobado", rechazado: "Rechazado"
    };
    return mapa[estado] || esc(estado);
  }

  function accionesFila(cursoAcceso, e) {
    var es = esc(e.estado);
    var puedeResolver = cursoAcceso === "aprobacion" && es === "pendiente";
    var contacto = conContacto(e);
    var botones = [];

    if (puedeResolver) {
      botones.push('<button type="button" class="redcafe-autor-btn es-ok" data-decision="aprobado">Aprobar</button>');
      botones.push('<button type="button" class="redcafe-autor-btn es-no" data-decision="rechazado">Rechazar</button>');
    }

    botones.push('<a class="redcafe-autor-btn es-link" href="/chat/?user=' + esc(e.usuario_id) + '">Escribir</a>');

    if (contacto && e.email) {
      botones.push('<a class="redcafe-autor-btn es-link" href="mailto:' + esc(e.email) +
        '?subject=' + encodeURIComponent("Red Café Ecuador — ") + '">Correo</a>');
    }
    if (contacto && e.whatsapp) {
      botones.push('<a class="redcafe-autor-btn es-wa" target="_blank" rel="noreferrer" href="https://wa.me/' +
        esc(e.whatsapp) + '?text=' + encodeURIComponent("Hola " + (e.nombre || "") + ", te escribo desde Red Café Ecuador por el curso.") + '">WhatsApp</a>');
    }

    return botones.join("");
  }

  function filaHtml(cursoId, cursoAcceso, e) {
    var avance = num(e.avance_pct);
    var filtro = e.estado === "pendiente" ? "pendientes"
      : avance === "100" ? "terminados"
      : avance === "0" ? "sin-avanzar" : "todos";
    return '<article class="redcafe-autor-fila" data-usuario="' + esc(e.usuario_id) + '"' +
      ' data-filtro="' + filtro + '" data-estado="' + esc(e.estado) + '">' +
      '<div class="redcafe-autor-quien">' +
        '<strong class="redcafe-autor-nombre">' + esc(e.nombre) + '</strong>' +
        (e.perfil ? '<span class="redcafe-autor-perfil">' + esc(e.perfil) + '</span>' : '') +
        (e.provincia ? '<span class="redcafe-autor-provincia">' + esc(e.provincia) + '</span>' : '') +
      '</div>' +
      '<span class="redcafe-autor-chip es-' + esc(e.estado) + '">' + estadoEtiqueta(e.estado) + '</span>' +
      '<div class="redcafe-autor-avance" role="progressbar" aria-valuenow="' + avance +
        '" aria-valuemin="0" aria-valuemax="100" aria-label="Avance">' +
        '<div class="redcafe-avance-barra mini"><span style="width:' + avance + '%"></span></div>' +
        '<span class="redcafe-autor-avance-txt">' + avance + ' % · ' + fechaCorta(e.ultima_actividad) + '</span>' +
      '</div>' +
      '<div class="redcafe-autor-fecha">Matriculado el ' + fechaCorta(e.fecha) + '</div>' +
      '<div class="redcafe-autor-acciones">' + accionesFila(cursoAcceso, e) + '</div>' +
    '</article>';
  }

  function metros(estudiantes) {
    var m = { matriculados: 0, pendientes: 0, sinAvanzar: 0, terminados: 0, suma: 0 };
    estudiantes.forEach(function (e) {
      if (e.estado === "pendiente") m.pendientes++;
      if (e.estado === "rechazado") return;
      m.matriculados++;
      var a = num(e.avance_pct);
      if (a === "100") m.terminados++;
      if (a === "0") m.sinAvanzar++;
      m.suma += Number(a) || 0;
    });
    m.avanceMedio = m.matriculados > 0 ? String(Math.round(m.suma / m.matriculados)) : "0";
    return m;
  }

  function selectorModo(c) {
    // Los cursos de la Red los mantiene la administración abiertos a todos:
    // ahí no hay selector, no se toca su modo por accidente.
    if (!c.autor_id || !c.puede_gestionar_asociados) return "";
    var opciones = [
      ["abierto", "Abierto a cualquier usuario"],
      ["aprobacion", "Con aprobación del autor"]
    ].map(function (o) {
      return '<option value="' + o[0] + '"' + (c.acceso === o[0] ? " selected" : "") + '>' + esc(o[1]) + '</option>';
    }).join("");
    return '<label class="redcafe-autor-modo"><span>Acceso del curso</span>' +
      '<select data-autor-modo="' + esc(c.curso) + '">' + opciones + '</select></label>';
  }

  function asociadosHtml(c) {
    if (!c.puede_gestionar_asociados) return "";
    var asociados = c.asociados || [];
    var filas = asociados.map(function (a) {
      return '<li class="redcafe-autor-asociado" data-asociado-id="' + esc(a.id) + '">' +
        '<span><strong>' + esc(a.nombre || a.id) + '</strong>' +
        (a.email ? '<small>' + esc(a.email) + '</small>' : '') + '</span>' +
        '<button type="button" class="redcafe-autor-btn es-no" data-asociado-quitar="' + esc(a.id) + '">Quitar</button>' +
      '</li>';
    }).join("");
    return '<section class="redcafe-autor-asociados">' +
      '<h4>Personas asociadas a este curso</h4>' +
      '<ul>' + (filas || '<li class="redcafe-autor-asociado-vacio">Sin personas asociadas.</li>') + '</ul>' +
      '<div class="redcafe-autor-asociar-form">' +
        '<input type="email" inputmode="email" autocomplete="email" data-asociado-input placeholder="correo@ejemplo.com">' +
        '<button type="button" class="redcafe-autor-btn es-ok" data-asociado-agregar>Asociar</button>' +
      '</div>' +
    '</section>';
  }

  function cursoHtml(c) {
    var rows = (c.estudiantes || []).map(function (e) {
      return filaHtml(c.curso, c.acceso, e);
    }).join("");
    var m = metros(c.estudiantes || []);
    var filtros = [
      ["todos", "Todos"],
      ["pendientes", "Pendientes"],
      ["sin-avanzar", "Sin avanzar"],
      ["terminados", "Terminados"]
    ].map(function (f) {
      return '<button type="button" class="redcafe-autor-filtro' + (f[0] === "todos" ? " is-activo" : "") +
        '" data-autor-filtro="' + f[0] + '">' + f[1] + '</button>';
    }).join("");

    return '<div class="redcafe-autor-curso" data-curso="' + esc(c.curso) + '">' +
      '<header class="redcafe-autor-cab">' +
        '<h3 class="redcafe-autor-titulo">' + esc(c.titulo) + '</h3>' +
        '<div class="redcafe-autor-metricas">' +
          '<span class="redcafe-autor-metrica"><strong>'+ m.matriculados +'</strong> ' + (m.matriculados === 1 ? 'matriculado' : 'matriculados') + '</span>' +
          '<span class="redcafe-autor-metrica"><strong>' + m.pendientes + '</strong> pendientes de aprobar</span>' +
          '<span class="redcafe-autor-metrica"><strong>' + m.avanceMedio + ' %</strong> avance medio</span>' +
        '</div>' +
        '<label class="redcafe-derechos"><input type="checkbox" name="acepta_derechos" required> Declaro que tengo los derechos sobre este contenido y asumo la responsabilidad ante cualquier reclamo de terceros.</label>' +
        selectorModo(c) +
        '<span class="redcafe-autor-estado" role="status" aria-live="polite"></span>' +
      '</header>' +
      '<div class="redcafe-autor-barra-acciones">' +
        '<div class="redcafe-autor-filtros">' + filtros + '</div>' +
        '<div class="redcafe-autor-curso-botones">' +
          (c.puede_gestionar_asociados ? '<button type="button" class="redcafe-autor-btn es-ok" data-autor-editar aria-expanded="false">Editar textos</button>' : '') +
          '<a class="redcafe-autor-btn" href="/api/cursos.php?action=exportar&amp;curso=' + esc(c.curso) + (enAdmin() ? '&amp;todos=1' : '') + '">Exportar CSV</a>' +
          (c.puede_gestionar_asociados ? '<button type="button" class="redcafe-autor-btn es-avisar" data-autor-avisar="' + esc(c.curso) + '">Avisar a los inactivos (30 días)</button>' : '') +
        '</div>' +
      '</div>' +
      asociadosHtml(c) +
      '<div class="redcafe-autor-tabla">' + (rows || '<p class="redcafe-autor-vacio">Todavía no hay estudiantes en este curso.</p>') + '</div>' +
      '<p class="redcafe-autor-aviso-contacto">Correo y teléfono solo de quien está matriculado en este curso.</p>' +
    '</div>';
  }

  function pintar(seccion, data) {
    var cursos = data.cursos || [];
    seccion.innerHTML =
      '<div class="redcafe-pub-wrap">' +
        '<p class="redcafe-pub-rotulo">Academia</p>' +
        '<h2 class="redcafe-pub-titulo">Mis cursos: estudiantes</h2>' +
        '<p class="redcafe-pub-intro">Revisa quién está matriculado, aprueba o rechaza peticiones y retoma el hilo con los que llevan un tiempo sin avanzar.</p>' +
        cursos.map(cursoHtml).join("") +
      '</div>';
  }

  function refrescarCurso(cursoEl, c) {
    var rows = (c.estudiantes || []).map(function (e) {
      return filaHtml(c.curso, c.acceso, e);
    }).join("");
    cursoEl.querySelector(".redcafe-autor-tabla").innerHTML =
      rows || '<p class="redcafe-autor-vacio">Todavía no hay estudiantes en este curso.</p>';
    var m = metros(c.estudiantes || []);
    var mets = cursoEl.querySelector(".redcafe-autor-metricas");
    if (mets) {
      mets.innerHTML =
        '<span class="redcafe-autor-metrica"><strong>' + m.matriculados + '</strong> ' + (m.matriculados === 1 ? 'matriculado' : 'matriculados') + '</span>' +
        '<span class="redcafe-autor-metrica"><strong>' + m.pendientes + '</strong> pendientes de aprobar</span>' +
        '<span class="redcafe-autor-metrica"><strong>' + m.avanceMedio + ' %</strong> avance medio</span>';
    }
    cursoEl.estadoDatos = c;
  }

  function refrescarAsociados(cursoEl, asociados) {
    if (!cursoEl || !cursoEl.estadoDatos) return;
    cursoEl.estadoDatos.asociados = asociados || [];
    var bloque = cursoEl.querySelector(".redcafe-autor-asociados");
    if (!bloque) return;
    var tmp = document.createElement("div");
    tmp.innerHTML = asociadosHtml(cursoEl.estadoDatos);
    var nuevo = tmp.firstChild;
    if (nuevo) bloque.replaceWith(nuevo);
  }

  // Tras resolver una petición se pide de nuevo el curso: así los totales, las
  // filas y los botones quedan al día sin inventar nada en el navegador.
  function refrescarCursoTrasResolver(seccion, cursoId) {
    json("/api/cursos.php?action=matriculados&curso=" + encodeURIComponent(cursoId) + todosQ()).then(function (r) {
      if (!r || !r.ok) return;
      var nuevo = r.data && r.data.cursos && r.data.cursos[0];
      if (!nuevo) return;
      var el = seccion.querySelector('.redcafe-autor-curso[data-curso="' + esc(cursoId) + '"]');
      if (el) refrescarCurso(el, nuevo);
    });
  }

  /* ── Editor de textos del curso ─────────────────────────────────────────
     Solo cambia textos: fotos, videos, enlaces y materiales se conservan tal
     cual. Envía únicamente lo que cambió y la versión que se abrió; si el curso
     cambió mientras tanto, el servidor no guarda nada y lo avisa. */
  function nodo(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function campoTexto(padre, etiqueta, valor, max, filas) {
    var l = nodo("label", "redcafe-editor-campo");
    l.appendChild(nodo("span", "", etiqueta));
    var c = nodo(filas ? "textarea" : "input");
    if (filas) c.rows = filas; else c.type = "text";
    c.maxLength = max; c.value = valor || "";
    l.appendChild(c); padre.appendChild(l);
    return c;
  }
  function abrirEditor(cont, boton) {
    var previo = cont.querySelector(".redcafe-editor");
    if (previo) {
      if (previo.__cambios && previo.__cambios() && !window.confirm("Hay cambios sin guardar. ¿Cerrar el editor?")) return;
      previo.remove(); boton.textContent = "Editar textos"; boton.setAttribute("aria-expanded", "false"); return;
    }
    var id = cont.getAttribute("data-curso");
    boton.disabled = true;
    json("/api/cursos.php?action=get&id=" + encodeURIComponent(id)).then(function (r) {
      boton.disabled = false;
      if (cont.querySelector(".redcafe-editor")) return;
      var ed = nodo("div", "redcafe-editor");
      boton.closest(".redcafe-autor-barra-acciones").after(ed);
      if (!r || !r.ok || !r.data || !r.data.curso || !r.data.puede_editar) {
        ed.appendChild(nodo("p", "redcafe-autor-estado is-error", (r && r.error) || "No se pudo abrir el curso.")); return;
      }
      boton.textContent = "Cerrar editor"; boton.setAttribute("aria-expanded", "true");
      var curso = r.data.curso;
      var base = curso.updated_at || "";
      var simples = {
        titulo: campoTexto(ed, "Título", curso.titulo, 140),
        descripcion: campoTexto(ed, "Descripción corta", curso.descripcion, 600, 3),
        duracion: campoTexto(ed, "Duración", curso.duracion, 40),
        introduccion: campoTexto(ed, "Introducción", curso.introduccion, 1200, 5)
      };
      var objetivos = campoTexto(ed, "Objetivos (uno por línea)", (curso.objetivos || []).join("\n"), 3700, 5);
      var modulos = (curso.modulos || []).map(function (m, i) {
        var d = nodo("details", "redcafe-editor-modulo");
        d.appendChild(nodo("summary", "", "Módulo " + (i + 1) + ": " + (m.titulo || "")));
        var x = { titulo: campoTexto(d, "Título del módulo", m.titulo, 140), resumen: campoTexto(d, "Resumen", m.resumen, 800, 3) };
        if (m.ejercicio) x.ejercicio = campoTexto(d, "Ejercicio", m.ejercicio, 1500, 3);
        x.lecciones = (m.lecciones || []).map(function (l, k) {
          var f = nodo("fieldset", "redcafe-editor-leccion");
          f.appendChild(nodo("legend", "", "Lección " + (k + 1)));
          var y = { titulo: campoTexto(f, "Título", l.titulo, 140), contenido: campoTexto(f, "Texto", l.contenido, 6000, 5), bloques: [] };
          (l.bloques || []).forEach(function (b, n) {
            if (b.tipo === "texto") y.bloques.push({ n: n, c: campoTexto(f, b.titulo || "Texto adicional", b.texto, 8000, 4) });
          });
          d.appendChild(f);
          return y;
        });
        ed.appendChild(d);
        return x;
      });
      simples.cierre = campoTexto(ed, "Cierre", curso.cierre, 1200, 3);
      var der = nodo("label", "redcafe-derechos");
      var ok = nodo("input"); ok.type = "checkbox";
      der.appendChild(ok);
      der.appendChild(document.createTextNode(" Declaro que tengo los derechos sobre este contenido y asumo la responsabilidad ante cualquier reclamo de terceros."));
      ed.appendChild(der);
      var g = nodo("button", "redcafe-autor-btn es-ok redcafe-editor-guardar", "Guardar textos"); g.type = "button"; g.disabled = true;
      ok.addEventListener("change", function () { g.disabled = !ok.checked; });
      ed.appendChild(g);
      var st = nodo("span", "redcafe-autor-estado"); st.setAttribute("role", "status"); st.setAttribute("aria-live", "polite");
      ed.appendChild(st);

      function lineas(v) { return v.split("\n").map(function (s) { return s.trim(); }).filter(Boolean); }
      function cambios() {
        var c = {}, hay = false;
        Object.keys(simples).forEach(function (k) { if (simples[k].value !== (curso[k] || "")) { c[k] = simples[k].value; hay = true; } });
        var o = lineas(objetivos.value);
        if (JSON.stringify(o) !== JSON.stringify(lineas((curso.objetivos || []).join("\n")))) { c.objetivos = o; hay = true; }
        var copia = JSON.parse(JSON.stringify(curso.modulos || [])), mod = false;
        function poner(obj, k, campo) { if (campo && campo.value !== (obj[k] || "")) { obj[k] = campo.value; mod = true; } }
        modulos.forEach(function (x, i) {
          poner(copia[i], "titulo", x.titulo); poner(copia[i], "resumen", x.resumen); poner(copia[i], "ejercicio", x.ejercicio);
          x.lecciones.forEach(function (y, k) {
            var l = copia[i].lecciones[k];
            poner(l, "titulo", y.titulo); poner(l, "contenido", y.contenido);
            y.bloques.forEach(function (b) { poner(l.bloques[b.n], "texto", b.c); });
          });
        });
        if (mod) { c.modulos = copia; hay = true; }
        return hay ? c : null;
      }
      ed.__cambios = cambios;
      function aviso(texto, clase) { st.textContent = texto; st.className = "redcafe-autor-estado" + (clase ? " " + clase : ""); }
      g.addEventListener("click", function () {
        var c = cambios();
        if (!c) { aviso("No hay cambios por guardar."); return; }
        // Un título vacío borraría el módulo o la lección: se pide completarlo.
        var sinTitulo = !simples.titulo.value.trim() || modulos.some(function (x) {
          return !x.titulo.value.trim() || x.lecciones.some(function (y) { return !y.titulo.value.trim(); });
        });
        if (sinTitulo) { aviso("El curso, los módulos y las lecciones necesitan título.", "is-error"); return; }
        c.id = id; c.base_updated_at = base; c.acepta_derechos = true;
        g.disabled = true; aviso("Guardando…");
        json("/api/cursos.php?action=update", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c)
        }).then(function (res) {
          g.disabled = !ok.checked;
          if (res && res.ok && res.data && res.data.curso) {
            var n = res.data.curso;
            base = n.updated_at || "";
            Object.keys(c).forEach(function (k) { if (k in n) curso[k] = n[k]; });
            Object.keys(simples).forEach(function (k) { if (k in c) simples[k].value = curso[k] || ""; });
            cont.querySelector(".redcafe-autor-titulo").textContent = n.titulo;
            aviso("Textos guardados. Ya se ven en la ficha del curso.", "is-ok");
          } else aviso((res && res.error) || "No se pudo guardar.", "is-error");
        });
      });
    });
  }

  /* Solo en /admin/: pasa los cursos y servicios de Legacy a su cuenta. */
  function bloqueLegacy() {
    var d = nodo("div", "redcafe-autor-curso redcafe-legacy-asignar");
    d.appendChild(nodo("h3", "redcafe-autor-titulo", "Cuenta de Legacy"));
    d.appendChild(nodo("p", "", "Comprueba que la cuenta sea de Legacy. Recibirá sus cursos y sus dos asesorías, y podrá editarlos. Su WhatsApp será el mismo de los cursos. No verá los contactos de quienes ya estaban matriculados."));
    var i = campoTexto(d, "Correo de la cuenta", "", 254); i.type = "email";
    var b = nodo("button", "redcafe-autor-btn es-ok", "Asignar a Legacy"); b.type = "button"; d.appendChild(b);
    var st = nodo("span", "redcafe-autor-estado"); st.setAttribute("role", "status"); d.appendChild(st);
    b.addEventListener("click", function () {
      var v = i.value.trim();
      if (!v) { st.textContent = "Escribe el correo."; st.className = "redcafe-autor-estado is-error"; return; }
      if (!window.confirm("¿Asignar los cursos y servicios de Legacy a " + v + "?")) return;
      b.disabled = true;
      json("/api/cursos.php?action=asignar_legacy", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ miembro: v })
      }).then(function (r) {
        b.disabled = false;
        var ok = r && r.ok;
        st.className = "redcafe-autor-estado " + (ok ? "is-ok" : "is-error");
        st.textContent = !ok ? (r && r.error) || "No se pudo asignar."
          : "Listo: " + r.data.cursos.length + " cursos y " + r.data.servicios.length + " servicios asignados a " + r.data.miembro + "." +
            (r.data.cursos_de_otros.length ? " No se tocaron (ya tienen otro autor): " + r.data.cursos_de_otros.join(", ") + "." : "");
      });
    });
    return d;
  }

  function montar() {
    if (!enPanel() && !enAdmin()) return;
    var main = document.getElementById("redcafe-capa") || document.querySelector("main");
    if (!main) return;
    if (document.getElementById("redcafe-cursos-autor")) return;

    // GATE: en el panel, solo si quien entra tiene al menos un curso propio.
    // En /admin/ el servidor solo responde a una sesión de administración.
    var gate = enAdmin() ? Promise.resolve({ ok: true, data: { cursos: [1] } }) : json("/api/cursos.php?action=mine");
    gate.then(function (m) {
      if (!m || !m.ok || !m.data) return;
      var mios = m.data.cursos || [];
      if (!mios.length) return;

      json("/api/cursos.php?action=matriculados" + (enAdmin() ? "&todos=1" : "")).then(function (r) {
        // En /admin/ el bloque de Legacy se muestra aunque no haya matrículas que listar.
        if ((!r || !r.ok || !r.data) && enAdmin() && !document.querySelector('input[name="admin-password"]')) r = { ok: true, data: { cursos: [] } };
        if (!r || !r.ok || !r.data) return;
        if (document.getElementById("redcafe-cursos-autor")) return;
        var datos = r.data;
        var seccion = document.createElement("section");
        seccion.id = "redcafe-cursos-autor";
        seccion.className = "redcafe-pub-seccion";
        seccion.setAttribute("data-redcafe-propio", "1");
        pintar(seccion, datos);
        main.appendChild(seccion);
        if (enAdmin()) seccion.querySelector(".redcafe-pub-wrap").appendChild(bloqueLegacy());

        // Referencia viva para refrescar cada curso tras resolver acceso.
        datos.cursos.forEach(function (c) {
          var el = seccion.querySelector('.redcafe-autor-curso[data-curso="' + esc(c.curso) + '"]');
          if (el) { el.estadoDatos = c; }
        });

        seccion.addEventListener("click", function (ev) {
          var t = ev.target;
          if (!t || !t.closest) return;

          var editar = t.closest("[data-autor-editar]");
          if (editar) { abrirEditor(editar.closest(".redcafe-autor-curso"), editar); return; }

          var resolver = t.closest("[data-decision]");
          if (resolver) {
            var fila = resolver.closest(".redcafe-autor-fila");
            var cursoEl = resolver.closest(".redcafe-autor-curso");
            var estado = cursoEl.querySelector(".redcafe-autor-estado");
            var decision = resolver.getAttribute("data-decision");
            resolver.disabled = true;
            if (estado) { estado.textContent = "Guardando…"; estado.className = "redcafe-autor-estado"; }
            json("/api/cursos.php?action=resolver_acceso", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                curso: cursoEl.getAttribute("data-curso"),
                usuario: fila.getAttribute("data-usuario"),
                decision: decision
              })
            }).then(function (r) {
              resolver.disabled = false;
              if (r && r.ok) {
                refrescarCursoTrasResolver(seccion, cursoEl.getAttribute("data-curso"));
                if (estado) estado.textContent = decision === "aprobado" ? "Acceso concedido." : "Petición rechazada.";
              } else if (estado) {
                estado.textContent = (r && r.error) || "No se pudo guardar.";
                estado.className = "redcafe-autor-estado is-error";
              }
            });
            return;
          }

          var avisar = t.closest("[data-autor-avisar]");
          if (avisar) {
            var cursoId2 = avisar.getAttribute("data-autor-avisar");
            var cont = avisar.closest(".redcafe-autor-curso");
            var st = cont.querySelector(".redcafe-autor-estado");
            if (!window.confirm("¿Enviar un aviso interno a quienes llevan más de 30 días sin avanzar en este curso?")) return;
            avisar.disabled = true;
            if (st) { st.textContent = "Enviando…"; st.className = "redcafe-autor-estado"; }
            json("/api/cursos.php?action=recordar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ curso: cursoId2, dias: 30 })
            }).then(function (r) {
              avisar.disabled = false;
              if (r && r.ok) {
                var n = r.data && r.data.avisados;
                if (st) {
                  st.textContent = n > 0 ? "Se avisó a " + n + " persona" + (n === 1 ? "" : "s") + "." : "Nadie lleva más de 30 días sin avanzar.";
                  st.className = "redcafe-autor-estado is-ok";
                }
              } else if (st) {
                st.textContent = (r && r.error) || "No se pudo avisar.";
                st.className = "redcafe-autor-estado is-error";
              }
            });
            return;
          }

          var agregarAsociado = t.closest("[data-asociado-agregar]");
          if (agregarAsociado) {
            var cursoElA = agregarAsociado.closest(".redcafe-autor-curso");
            var input = cursoElA.querySelector("[data-asociado-input]");
            var estadoA = cursoElA.querySelector(".redcafe-autor-estado");
            var valor = input ? input.value.trim() : "";
            if (!valor) {
              if (estadoA) { estadoA.textContent = "Escribe el correo del usuario."; estadoA.className = "redcafe-autor-estado is-error"; }
              return;
            }
            agregarAsociado.disabled = true;
            if (estadoA) { estadoA.textContent = "Asociando…"; estadoA.className = "redcafe-autor-estado"; }
            json("/api/cursos.php?action=asociar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ curso: cursoElA.getAttribute("data-curso"), miembro: valor })
            }).then(function (r) {
              agregarAsociado.disabled = false;
              if (r && r.ok) {
                if (input) input.value = "";
                refrescarAsociados(cursoElA, (r.data && r.data.asociados) || []);
                if (estadoA) { estadoA.textContent = "Persona asociada."; estadoA.className = "redcafe-autor-estado is-ok"; }
              } else if (estadoA) {
                estadoA.textContent = (r && r.error) || "No se pudo asociar.";
                estadoA.className = "redcafe-autor-estado is-error";
              }
            });
            return;
          }

          var quitarAsociado = t.closest("[data-asociado-quitar]");
          if (quitarAsociado) {
            var cursoElQ = quitarAsociado.closest(".redcafe-autor-curso");
            var estadoQ = cursoElQ.querySelector(".redcafe-autor-estado");
            var miembro = quitarAsociado.getAttribute("data-asociado-quitar");
            if (!window.confirm("¿Quitar a esta persona asociada del curso?")) return;
            quitarAsociado.disabled = true;
            if (estadoQ) { estadoQ.textContent = "Quitando…"; estadoQ.className = "redcafe-autor-estado"; }
            json("/api/cursos.php?action=desasociar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ curso: cursoElQ.getAttribute("data-curso"), miembro: miembro })
            }).then(function (r) {
              quitarAsociado.disabled = false;
              if (r && r.ok) {
                refrescarAsociados(cursoElQ, (r.data && r.data.asociados) || []);
                if (estadoQ) { estadoQ.textContent = "Persona retirada."; estadoQ.className = "redcafe-autor-estado is-ok"; }
              } else if (estadoQ) {
                estadoQ.textContent = (r && r.error) || "No se pudo quitar.";
                estadoQ.className = "redcafe-autor-estado is-error";
              }
            });
            return;
          }

          var filtro = t.closest("[data-autor-filtro]");
          if (filtro) {
            var cont2 = filtro.closest(".redcafe-autor-curso");
            var grupo = filtro.getAttribute("data-autor-filtro");
            Array.prototype.slice.call(cont2.querySelectorAll(".redcafe-autor-filtro")).forEach(function (b) {
              b.classList.toggle("is-activo", b === filtro);
            });
            Array.prototype.slice.call(cont2.querySelectorAll(".redcafe-autor-fila")).forEach(function (f) {
              var ok = grupo === "todos" || f.getAttribute("data-filtro") === grupo;
              f.style.display = ok ? "" : "none";
            });
          }
        });

        seccion.querySelectorAll('.redcafe-derechos input').forEach(function (input) {
          var selector = input.closest('.redcafe-autor-curso').querySelector('[data-autor-modo]');
          if (!selector) return;
          selector.disabled = true;
          input.addEventListener('change', function () { selector.disabled = !input.checked; });
        });
        seccion.addEventListener("change", function (ev) {
          var sel = ev.target;
          if (!sel || !sel.getAttribute || sel.getAttribute("data-autor-modo") === null) return;
          var cursoId = sel.getAttribute("data-autor-modo");
          var cont = sel.closest(".redcafe-autor-curso");
          var st = cont.querySelector(".redcafe-autor-modo-estado");
          if (st) { st.textContent = "Guardando…"; st.className = "redcafe-autor-estado"; }
          json("/api/cursos.php?action=update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: cursoId, acceso: sel.value, acepta_derechos: true })
          }).then(function (r) {
            if (r && r.ok) {
              cont.setAttribute("data-acceso", sel.value);
              var datos = cont.estadoDatos;
              if (datos) datos.acceso = sel.value;
              if (st) st.textContent = sel.value === "abierto"
                ? "Ahora cualquier usuario puede matricularte."
                : "Ahora hay que aprobar cada matrícula.";
            } else if (st) {
              st.textContent = (r && r.error) || "No se pudo cambiar el acceso.";
              st.className = "redcafe-autor-estado is-error";
            }
          });
        });
      });
    });
  }

  /* /admin/: recuadro arriba «Importar datos a cuentas». Un clic carga en la cuenta
     de Legacy sus cafés, servicios y cursos (cursos.php?action=asignar_legacy). */
  function importarArriba() {
    if (!enAdmin() || document.getElementById("redcafe-importar-cuentas")) return;
    if (document.querySelector('input[name="admin-password"]')) return;
    var main = document.querySelector("main");
    if (!main) return;
    var caja = document.createElement("section");
    caja.id = "redcafe-importar-cuentas";
    caja.setAttribute("data-redcafe-propio", "1");
    caja.style.cssText = "max-width:72rem;margin:1rem auto 0;padding:0 1rem";
    caja.innerHTML =
      '<div style="background:#fff;border:2px solid #8C3604;border-radius:10px;padding:1rem 1.25rem;box-shadow:0 4px 14px rgba(60,30,0,.12)">' +
        '<h2 style="margin:0 0 .25rem;font-size:1.15rem;font-weight:700;color:#3b1a0c">Importar datos a cuentas</h2>' +
        '<p style="margin:0 0 .75rem;color:#4a3a30;font-size:.95rem">Legacy: 6 cafés, 5 servicios (tueste, maquila y cursos) y sus cursos de la Academia.</p>' +
        '<div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center">' +
          '<input type="email" aria-label="Correo de la cuenta de Legacy" placeholder="Correo de la cuenta de Legacy" style="flex:1 1 18rem;min-height:44px;padding:.5rem .75rem;border:1px solid #c9b8a8;border-radius:6px">' +
          '<button type="button" style="min-height:44px;padding:.5rem 1.1rem;border:0;border-radius:6px;background:#2f6b45;color:#fff;font-weight:700;cursor:pointer">Cargar datos de Legacy</button>' +
        '</div>' +
        '<p role="status" style="margin:.6rem 0 0;font-size:.95rem;color:#3b1a0c"></p>' +
      '</div>';
    main.insertBefore(caja, main.firstChild);
    var input = caja.querySelector("input"), boton = caja.querySelector("button"), st = caja.querySelector("[role=status]");
    function aviso(t, error) { st.textContent = t; st.style.color = error ? "#9b1c1c" : "#2f6b45"; }
    json("/api/cursos.php?action=legacy_estado").then(function (r) {
      if (!r || !r.ok || !r.data) return;
      var a = r.data.asignada, c = (r.data.candidatas || []).filter(function (x) { return x && x.activa; });
      if (a) {
        input.value = a.email; input.readOnly = true;
        st.style.color = "#3b1a0c";
        st.textContent = "Cuenta asignada: " + a.nombre + (a.activa ? "." : " (no está activa: debe poner su contraseña y aceptar los términos).") + " Pulsa el botón para cargar lo que falte.";
      } else if (c.length) {
        input.value = c[0].email;
        st.style.color = "#3b1a0c";
        st.textContent = "Encontré esta cuenta de Legacy: " + c[0].nombre + ". Revisa el correo y pulsa el botón.";
      } else {
        st.style.color = "#3b1a0c";
        st.textContent = "No encontré una cuenta activa de Legacy. Legacy debe terminar su registro (contraseña y términos); luego escribe aquí su correo.";
      }
    });
    boton.addEventListener("click", function () {
      var v = input.value.trim();
      if (!v) { aviso("Escribe el correo de la cuenta de Legacy.", true); return; }
      boton.disabled = true; aviso("Cargando…");
      json("/api/cursos.php?action=asignar_legacy", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ miembro: v })
      }).then(function (r) {
        boton.disabled = false;
        if (!r || !r.ok || !r.data) { aviso((r && r.error) || "No se pudo cargar.", true); return; }
        var d = r.data, nuevos = (d.cafes || []).length + (d.servicios_catalogo || []).length + (d.servicios || []).length + (d.cursos || []).length;
        input.readOnly = true;
        aviso(nuevos
          ? "Listo en la cuenta de " + d.miembro + ": " + (d.cafes || []).length + " cafés, " + ((d.servicios_catalogo || []).length + (d.servicios || []).length) + " servicios y " + (d.cursos || []).length + " cursos nuevos. Ya se ven en el Marketplace."
          : "Todo estaba cargado ya en la cuenta de " + d.miembro + ". Lo que Legacy borró no se vuelve a crear.");
      });
    });
  }

  function iniciar() {
    try { importarArriba(); } catch (e) { /* no estropear el panel por esto */ }
    try { montar(); } catch (e) { /* no estropear el panel por esto */ }
  }

  // En /admin/ el acceso se hace sin recargar la página: cuando desaparece el
  // formulario de contraseña se vuelve a montar (la primera vez no había sesión).
  if (enAdmin()) {
    var reintentos = 0;
    var vigia = setInterval(function () {
      if ((document.getElementById("redcafe-cursos-autor") && document.getElementById("redcafe-importar-cuentas")) || ++reintentos > 600) { clearInterval(vigia); return; }
      if (document.querySelector('input[name="admin-password"]')) return;
      if (reintentos % 5 === 1) iniciar();
    }, 2000);
  }

  if (document.readyState === "complete") setTimeout(iniciar, 1600);
  else window.addEventListener("load", function () { setTimeout(iniciar, 1600); }, { once: true });
  document.addEventListener("redcafe:ruta", function () { setTimeout(iniciar, 1200); });
})();
