/**
 * Zona de entrega (se usa en el navegador y en el servidor, sin llamar a ninguna API).
 * Regla del negocio: sólo Cd. Delicias, hasta 10 km del local, y NO a Rosales ni a Meoqui.
 *
 * Como Rosales (8.9 km) y Meoqui (8.7 km) quedan dentro de 10 km, un círculo no basta:
 *   entrega si  distancia ≤ 5.5 km                       (toda la ciudad, incluidas las
 *                                                         colonias del poniente que el
 *                                                         INEGI marca como Rosales)
 *        o si   distancia ≤ 10 km  y  dentro del municipio de Delicias.
 */
import { DELICIAS_MUNICIPIO } from "./zone-delicias";

export interface LatLngLike {
  lat: number;
  lng: number;
}

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== "" ? n : fallback;
};

// Local: Calle 3a Oriente s/n, Plaza AMDA (3a Ote. / Av. Río Conchos / Av. Agricultura), Cd. Delicias.
export const RESTAURANT_LOCATION: LatLngLike = {
  lat: num(process.env.NEXT_PUBLIC_RESTAURANT_LAT, 28.19469),
  lng: num(process.env.NEXT_PUBLIC_RESTAURANT_LNG, -105.46573),
};

export const DELIVERY_MAX_KM = num(process.env.NEXT_PUBLIC_DELIVERY_MAX_KM, 10);
/** Radio en el que siempre entregamos (la mancha urbana de Delicias). */
export const CITY_RADIUS_KM = 5.5;

/** Sólo para elegir el mensaje cuando rechazamos una ubicación. */
const NEARBY_TOWNS: { name: string; center: LatLngLike; radiusKm: number }[] = [
  { name: "Rosales", center: { lat: 28.18778, lng: -105.55607 }, radiusKm: 3.5 },
  { name: "Meoqui", center: { lat: 28.27135, lng: -105.48051 }, radiusKm: 3.5 },
];

export function haversineKm(a: LatLngLike, b: LatLngLike): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Punto dentro de polígono (ray casting). El polígono viene como [lng, lat]. */
export function insideDelicias(p: LatLngLike): boolean {
  let inside = false;
  const poly = DELICIAS_MUNICIPIO;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export type ZoneCheck =
  | { ok: true; km: number }
  | { ok: false; km: number; reason: "too_far" | "excluded"; area?: string; message: string };

export function checkDeliveryZone(p: LatLngLike): ZoneCheck {
  const km = haversineKm(RESTAURANT_LOCATION, p);
  if (km <= CITY_RADIUS_KM) return { ok: true, km };
  if (km <= DELIVERY_MAX_KM && insideDelicias(p)) return { ok: true, km };

  const town = NEARBY_TOWNS.find((t) => haversineKm(t.center, p) <= t.radiusKm);
  if (town) {
    return {
      ok: false,
      km,
      reason: "excluded",
      area: town.name,
      message: `Lo sentimos, no tenemos entrega a ${town.name}. Sólo entregamos en Cd. Delicias.`,
    };
  }
  if (km <= DELIVERY_MAX_KM) {
    return {
      ok: false,
      km,
      reason: "excluded",
      message: "Lo sentimos, esa ubicación queda fuera del municipio de Delicias. Sólo entregamos en Cd. Delicias.",
    };
  }
  return {
    ok: false,
    km,
    reason: "too_far",
    message: `Lo sentimos, tu ubicación está a ${km.toFixed(1)} km. Entregamos hasta ${DELIVERY_MAX_KM} km del local en Cd. Delicias.`,
  };
}
