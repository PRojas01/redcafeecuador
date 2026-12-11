/* Clase demostrativa de barismo de LEGACY, parte del curso «Café de
   especialidad: de la finca a la taza». El aviso completo sale al inicio de ese
   curso; la tarjeta de la burbuja solo lleva el mensaje corto y el enlace al
   curso (y suma 1 a su número). Para quitarla en todo el
   sitio, poner CLASE_DEMO = null. */
export type ClaseDemo = {
  curso: string;
  corto: string; // lo que dice la tarjeta de la burbuja
  rotulo: string;
  modalidad: string;
  fecha: string; // sin fecha fija: se consulta en el grupo (Pedro, 2026-12-10)
  parrafos: string[];
  antesDelBoton: string;
  boton: string;
  nota: string; // bajo el botón: qué decir al entrar al grupo
  href: string;
  despues: string[];
};

export const CLASE_DEMO: ClaseDemo | null = {
  curso: "cafe-de-especialidad-de-la-finca-a-la-taza",
  corto: "☕ Clase demostrativa gratis de barismo con LEGACY",
  rotulo: "Academia · Clase demostrativa",
  fecha: "Consulta la fecha y hora en el grupo de WhatsApp de la clase.",
  modalidad: "📍 Presencial en Cumbayá y 💻 online por Zoom, en la misma fecha y hora.",
  parrafos: [
    "☕ ¡Hola a todos!",
    "En LEGACY estamos organizando una nueva clase demostrativa de BARISMO y queremos invitarlos a participar.",
    "Hemos creado un nuevo grupo oficial para compartir toda la información de la clase, novedades y el enlace de acceso.",
    "📲 Para mantenerse informados y participar, les invitamos a unirse a nuestro nuevo grupo:",
  ],
  antesDelBoton: "🔗 Únanse aquí:",
  boton: "Registrarme en la clase de LEGACY (WhatsApp)",
  nota: "Al unirte, saluda diciendo que vienes de redcafeecuador.com y que te interesa el mundo del café de calidad y de especialidad.",
  href: "https://chat.whatsapp.com/Lt5S7VRZbb8D9bANdHAmoA?s=cl&p=i&iam=2",
  despues: [
    "¡Será una excelente oportunidad para conocer y aprender más sobre el mundo del café de especialidad!",
    "¡Los esperamos! ☕",
  ],
};

export const ENLACE_CLASE_DEMO_CURSO = CLASE_DEMO ? `/academia/${CLASE_DEMO.curso}/#clase-demostrativa` : "";
