/**
 * Menú de la página.
 *
 * Precios, nombres y disponibilidad vienen del SISTEMA Dogos El Alex
 * (tabla menu_items). Aquí sólo vive la PRESENTACIÓN web: foto,
 * descripción, badge y qué productos ocultar. Si el sistema agrega un
 * producto nuevo, aparece solo con una foto genérica de su categoría.
 */
export type CategoryId = "dogos" | "burgers" | "burritos" | "bebidas";

export interface MenuExtra {
  id: string;
  name: string;
  price: number;
}

export interface MenuItem {
  id: string; // id del producto en el sistema (menu_items.id)
  name: string;
  description: string;
  price: number;
  image: string;
  badge?: "Bestseller" | "Signature" | "Nuevo";
  category: CategoryId;
  soldOut?: boolean;
  allowsExtras: boolean;
}

export interface Category {
  id: CategoryId;
  label: string;
  blurb: string;
  emoji: string;
}

export const CATEGORIES: Category[] = [
  { id: "dogos", label: "Dogos", blurb: "Salchicha de pavo, tocino gourmet y aderezos de la casa.", emoji: "🌭" },
  { id: "burgers", label: "Burgers", blurb: "Carne 100% de res a la parrilla con pan brioche dorado.", emoji: "🍔" },
  { id: "burritos", label: "Burritos", blurb: "Sirloin marinado con la receta de la casa.", emoji: "🌯" },
  { id: "bebidas", label: "Bebidas", blurb: "Para acompañar como se debe.", emoji: "🥤" },
];

/** Categoría del sistema → categoría web. Las no listadas no se muestran. */
export const POS_CATEGORY_MAP: Record<string, CategoryId> = {
  dogo: "dogos",
  dogo_especial: "dogos",
  hamburguesa: "burgers",
  burrito: "burritos",
  bebida: "bebidas",
};

export const CATEGORY_FALLBACK_IMAGE: Record<CategoryId, string> = {
  dogos: "/images/dogo-clasico.jpg",
  burgers: "/images/burger-sencilla.jpg",
  burritos: "/images/burrito-especial.jpg",
  bebidas: "/images/bebida-agua.svg",
};

export interface Presentation {
  name?: string; // nombre a mostrar (el sistema conserva el suyo)
  description?: string;
  image?: string;
  badge?: MenuItem["badge"];
  hidden?: boolean;
}

/** Presentación por id del sistema (menu_items.id). */
export const PRESENTATION: Record<string, Presentation> = {
  // ─── DOGOS ─────────────────────────────────────────────
  "1": {
    name: "Dogo Clásico",
    description: "Salchicha de pavo, tocino gourmet, tomate y aderezos. El que todos se llevan desde 1990.",
    image: "/images/dogo-clasico.jpg",
    badge: "Bestseller",
  },
  "1764465831206": {
    name: "Dogotote",
    description: "Nuestro hot dog XL signature. Para los que piden sin miedo. Generoso, contundente, inolvidable.",
    image: "/images/dogotote.jpg",
    badge: "Signature",
  },
  // ─── BURRITOS ──────────────────────────────────────────
  "1751431990248": {
    description: "Carne de bistec marinada con la receta de la casa, con lechuga, tomate y aguacate.",
    image: "/images/burrito-especial.jpg",
  },
  // ─── BURGERS ───────────────────────────────────────────
  "2": {
    description: "Carne 100% de res, queso amarillo, tomate, lechuga y aderezos.",
    image: "/images/burger-sencilla.jpg",
  },
  "1751422829112": {
    description: "Lo mejor de la Sencilla, con más tocino gourmet.",
    image: "/images/burger-tocino.jpg",
  },
  "1751422978414": {
    description: "Carne 100% de res, queso, salchicha de pavo, tocino gourmet, tomate, lechuga y aderezos. La favorita de la casa.",
    image: "/images/burger-especial.jpg",
    badge: "Bestseller",
  },
  "1751431902397": {
    description: "Carne 100% de res bañada en salsa BBQ, tocino gourmet, queso, tomate, lechuga y aderezos.",
    image: "/images/burger-bbq.jpg",
  },
  "1751431925582": {
    description: "Carne 100% de res, queso, jamón, piña en trocitos, tomate, lechuga y aderezos.",
    image: "/images/burger-hawaii.jpg",
  },
  "1754799368740": {
    description: "Carne 100% de res, queso, aguacate, tocino gourmet, tomate, lechuga y aderezos.",
    image: "/images/burger-aguacatosa.jpg",
    badge: "Bestseller",
  },
  "1752360111697": {
    description: "Carne 100% de res envuelta en lechuga fresca, sin pan.",
    image: "/images/burger-sencilla.jpg",
  },
  "1751431956231": {
    description: "Doble carne 100% de res a la parrilla, queso, tomate, lechuga y aderezos.",
    image: "/images/burger-especial.jpg",
  },
  "1751431972515": {
    description: "La Especial con doble carne. Para el hambre seria.",
    image: "/images/burger-especial.jpg",
  },
  "1754799342673": {
    description: "Todas las hamburguesas en una: doble carne, doble queso, tocino, salchicha, piña, jamón, BBQ, aguacate y más.",
    image: "/images/burger-monster.jpg",
    badge: "Signature",
  },
  // Componentes sueltos del sistema: no se venden solos en la página
  "1754799400107": { hidden: true }, // Carne sola
  "1754799416624": { hidden: true }, // Winnie solo
  // ─── BEBIDAS ───────────────────────────────────────────
  "1751432076532": { description: "Bien fría, 600 ml.", image: "/images/bebida-coca.svg" },
  "1751432149883": { description: "Coca-Cola chica, bien fría.", image: "/images/bebida-coca.svg" },
  "1751432086232": { description: "El sabor de la nostalgia, bien fría.", image: "/images/bebida-manzana.svg" },
  "1751432107471": { description: "Refrescante y dulce, 600 ml.", image: "/images/bebida-elite.svg" },
  "1751761081220": { description: "Refrescante y dulce, 600 ml.", image: "/images/bebida-elite.svg" },
  "1751761092403": { description: "Refrescante y dulce, 600 ml.", image: "/images/bebida-elite.svg" },
  "1751432140883": { description: "Para refrescar el momento.", image: "/images/bebida-agua.svg" },
  "1751432129616": { description: "Jugo con pulpa, bien frío.", image: "/images/bebida-agua.svg" },
  "1751432118099": { description: "Té helado, bien frío.", image: "/images/bebida-agua.svg" },
};

export function formatMXN(n: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 0,
  }).format(n);
}
