import type { ReactNode } from "react";

export const metadata = {
  title: "Comprar café ecuatoriano directo del productor",
  description: "Compra y vende café ecuatoriano directo del productor: lotes de café verde, pergamino y tostado por provincia, variedad, proceso y precio.",
  // El canonical="/marketplace/" lo heredan también las fichas /marketplace/<id>/.
 // Eso NO es un defecto: mientras .htaccess:27 siga sirviendo index.html para
 // toda URL de lote, esas URL muestran exactamente el índice, yles está diciendo
 // la verdad al buscador. El defecto real es la reescritura de .htaccess:27, que
 // está pendiente de decidir.
 //
 // Cuando se haga el prerender por lote (o el renderizado en servidor), este
 // layout deja de ser el padre de las fichas y entonces sí habrá que mover el
 // canonical a app/marketplace/[id]/ con un generateMetadata por ficha.
 alternates: { canonical: "/marketplace/" },
 openGraph: {
    title: "Comprar café ecuatoriano directo del productor · Red Café Ecuador",
    description: "Compra y vende café ecuatoriano directo del productor: lotes de café verde, pergamino y tostado por provincia, variedad, proceso y precio.",
    url: "/marketplace/",
  },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
