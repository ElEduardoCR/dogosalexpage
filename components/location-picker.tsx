"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { APILoadingStatus, APIProvider, Map, useApiLoadingStatus, useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { Crosshair, Loader2, MapPin } from "lucide-react";
import { RESTAURANT_LOCATION } from "@/lib/zone";

export interface LatLng {
  lat: number;
  lng: number;
}

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
const DEFAULT_CENTER: LatLng = RESTAURANT_LOCATION;

/**
 * Ubicación de entrega en Google Maps: el cliente mueve el mapa hasta que
 * el pin quede en su casa (o usa "Mi ubicación"). Se guarda lat/lng para que
 * el repartidor abra la ruta en Google Maps; la dirección escrita va aparte.
 * Sin API key: usa el GPS del teléfono y una vista previa de Google Maps.
 */
export function LocationPicker({
  value,
  onChange,
  onAddressSuggestion,
}: {
  value: LatLng | null;
  onChange: (v: LatLng) => void;
  onAddressSuggestion?: (address: string) => void;
}) {
  return KEY ? (
    <APIProvider apiKey={KEY} language="es" region="MX">
      <GooglePicker value={value} onChange={onChange} onAddressSuggestion={onAddressSuggestion} />
    </APIProvider>
  ) : (
    <FallbackPicker value={value} onChange={onChange} />
  );
}

function useGeolocate(onFound: (v: LatLng) => void) {
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setError("Tu navegador no permite obtener la ubicación.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onFound({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setError("No pudimos obtener tu ubicación. Activa el GPS o mueve el mapa.");
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  }, [onFound]);
  return { locate, locating, error };
}

function GooglePicker({
  value,
  onChange,
  onAddressSuggestion,
}: {
  value: LatLng | null;
  onChange: (v: LatLng) => void;
  onAddressSuggestion?: (address: string) => void;
}) {
  // Si Google Maps no carga (sin red, clave mal configurada), queda el GPS del teléfono
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return <FallbackPicker value={value} onChange={onChange} />;
  }
  return (
    <div>
      <div className="relative mt-1.5 h-56 overflow-hidden rounded-2xl border-2 border-ink-200">
        <Map
          defaultCenter={value ?? DEFAULT_CENTER}
          defaultZoom={value ? 17 : 14}
          gestureHandling="greedy"
          disableDefaultUI
          clickableIcons={false}
          className="h-full w-full"
        >
          <CenterTracker value={value} onChange={onChange} onAddressSuggestion={onAddressSuggestion} />
        </Map>
        {/* Pin fijo al centro */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
          <MapPin className="h-10 w-10 fill-brand-500 text-ink-900 drop-shadow-lg" />
        </div>
      </div>
    </div>
  );
}

function CenterTracker({
  value,
  onChange,
  onAddressSuggestion,
}: {
  value: LatLng | null;
  onChange: (v: LatLng) => void;
  onAddressSuggestion?: (address: string) => void;
}) {
  const map = useMap();
  const geocoding = useMapsLibrary("geocoding");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useRef(Boolean(value));
  // Último punto que el propio mapa reportó (para no "regresar" el mapa a donde ya está)
  const lastReported = useRef<LatLng | null>(null);

  // La ubicación guardada puede llegar después de crear el mapa: centrarlo ahí
  // para que lo que ve el cliente sea lo que se envía.
  useEffect(() => {
    if (!map || !value) return;
    const lr = lastReported.current;
    if (lr && lr.lat === value.lat && lr.lng === value.lng) return; // vino del mapa: no tocar
    const c = map.getCenter();
    if (c && Math.abs(c.lat() - value.lat) < 1e-5 && Math.abs(c.lng() - value.lng) < 1e-5) return;
    touched.current = true;
    map.panTo(value);
    map.setZoom(17);
  }, [map, value]);

  const report = useCallback(
    (c: LatLng) => {
      lastReported.current = c;
      onChange(c);
      if (!geocoding || !onAddressSuggestion) return;
      new geocoding.Geocoder()
        .geocode({ location: c })
        .then((r) => {
          const addr = r.results?.[0]?.formatted_address;
          if (addr) onAddressSuggestion(addr.replace(/, México$/, ""));
        })
        .catch(() => {});
    },
    [geocoding, onAddressSuggestion, onChange],
  );

  const { locate, locating, error } = useGeolocate(
    useCallback(
      (v: LatLng) => {
        touched.current = true;
        map?.panTo(v);
        map?.setZoom(18);
        report(v);
      },
      [map, report],
    ),
  );

  useEffect(() => {
    if (!map) return;
    const cancel = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    const start = map.addListener("dragstart", cancel); // empezó a mover otra vez: no reportar el punto viejo
    const l = map.addListener("dragend", () => {
      touched.current = true;
    });
    const idle = map.addListener("idle", () => {
      if (!touched.current) return;
      cancel();
      timer.current = setTimeout(() => {
        const c = map.getCenter(); // el centro al momento de reportar, no el de antes
        if (c) report({ lat: c.lat(), lng: c.lng() });
      }, 250);
    });
    return () => {
      cancel();
      start.remove();
      l.remove();
      idle.remove();
    };
  }, [map, report]);

  return (
    <div className="absolute bottom-2 left-2 right-2 flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={locate}
        className="flex items-center gap-1.5 rounded-full bg-ink-900 px-3.5 py-2 text-xs font-bold text-cream shadow-lg"
      >
        {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
        Usar mi ubicación
      </button>
      {error && <span className="rounded-lg bg-white/95 px-2 py-1 text-xs text-red-600 shadow">{error}</span>}
    </div>
  );
}

function FallbackPicker({ value, onChange }: { value: LatLng | null; onChange: (v: LatLng) => void }) {
  const { locate, locating, error } = useGeolocate(onChange);
  return (
    <div className="mt-1.5 space-y-2">
      <button
        type="button"
        onClick={locate}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-400 bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-700"
      >
        {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
        {value ? "Volver a tomar mi ubicación" : "Compartir mi ubicación (GPS)"}
      </button>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {value && (
        <iframe
          title="Tu ubicación"
          className="h-48 w-full rounded-2xl border-2 border-ink-200"
          loading="lazy"
          src={`https://maps.google.com/maps?q=${value.lat},${value.lng}&z=17&output=embed`}
        />
      )}
    </div>
  );
}
