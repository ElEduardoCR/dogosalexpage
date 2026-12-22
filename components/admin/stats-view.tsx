"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { DayStats, PeriodStats } from "@/lib/server/stats";
import { formatMXN } from "@/lib/menu";
import { cn } from "@/lib/utils";

/** Conteo de envíos del repartidor (el envío no entra a caja) y ventas web. */
export function StatsView() {
  const [data, setData] = useState<{ periods: PeriodStats[]; days: DayStats[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState<PeriodStats["key"]>("today");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/stats", { cache: "no-store" });
        if (res.status === 401) return window.location.reload();
        if (!res.ok) return setFailed(true);
        setData(await res.json());
      } catch {
        setFailed(true);
      }
    })();
  }, []);

  const p = data?.periods.find((x) => x.key === sel);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-6">
      <div className="flex items-center gap-3">
        <Link href="/repartidor" className="rounded-full bg-white p-2 shadow-sm" aria-label="Volver">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="font-display text-3xl text-ink-900">Estadísticas</h1>
      </div>

      {!data ? (
        <p className="py-20 text-center text-ink-500">
          {failed ? "No se pudieron cargar las estadísticas. Recarga la página." : "Cargando…"}
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-4 gap-1 rounded-full bg-white p-1 text-xs font-bold shadow-sm sm:text-sm">
            {data.periods.map((x) => (
              <button
                key={x.key}
                onClick={() => setSel(x.key)}
                className={cn("rounded-full py-2", sel === x.key ? "bg-brand-500 text-white" : "text-ink-600")}
              >
                {x.label}
              </button>
            ))}
          </div>

          {p && (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Tile label="Envíos para el repartidor" value={formatMXN(p.deliveryFees)} hint={p.paidDeliveries === 1 ? "1 envío cobrado" : `${p.paidDeliveries} envíos cobrados`} accent />
              <Tile label="Envíos pagados en línea" value={formatMXN(p.onlineDeliveryFees)} hint="Parte de los envíos que el negocio paga al repartidor" />
              <Tile label="Entregas a domicilio" value={String(p.deliveries)} hint={`${p.freeDeliveries} gratis (pedido de $200 o más)`} />
              <Tile label="Pedidos para recoger" value={String(p.pickups)} />
              <Tile label="Venta web (productos)" value={formatMXN(p.webSales)} hint="Solo productos y extras" />
              <Tile label="Cargos por servicio" value={formatMXN(p.serviceFees)} hint="Ingresan a caja" />
            </div>
          )}

          <h2 className="mt-8 text-sm font-bold uppercase tracking-wider text-ink-500">Por día</h2>
          {data.days.length === 0 ? (
            <p className="py-10 text-center text-ink-500">Aún no hay pedidos entregados.</p>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-3xl bg-white shadow-sm ring-1 ring-ink-100">
              <table className="w-full text-sm">
                <thead className="bg-ink-50 text-left text-xs uppercase tracking-wider text-ink-500">
                  <tr>
                    <th className="px-4 py-3">Día</th>
                    <th className="px-4 py-3 text-right">Entregas</th>
                    <th className="px-4 py-3 text-right">Envíos cobrados</th>
                    <th className="px-4 py-3 text-right">Total de envíos</th>
                    <th className="px-4 py-3 text-right">De estos, en línea</th>
                    <th className="px-4 py-3 text-right">Recoger</th>
                    <th className="px-4 py-3 text-right">Productos</th>
                    <th className="px-4 py-3 text-right">Cargos por servicio</th>
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.day} className="border-t border-ink-100">
                      <td className="px-4 py-3 font-semibold">
                        {new Date(`${d.day}T12:00:00`).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" })}
                      </td>
                      <td className="px-4 py-3 text-right">{d.deliveries}</td>
                      <td className="px-4 py-3 text-right">{d.paidDeliveries}</td>
                      <td className="px-4 py-3 text-right font-bold text-brand-700">{formatMXN(d.deliveryFees)}</td>
                      <td className="px-4 py-3 text-right">{formatMXN(d.onlineDeliveryFees)}</td>
                      <td className="px-4 py-3 text-right">{d.pickups}</td>
                      <td className="px-4 py-3 text-right">{formatMXN(d.webSales)}</td>
                      <td className="px-4 py-3 text-right">{formatMXN(d.serviceFees)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 text-xs text-ink-500">
            Cuenta sólo pedidos entregados. El día cierra a las 6:00 a. m. (hora de Chihuahua).
          </p>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, hint, accent = false }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className={cn("rounded-3xl p-4 shadow-sm ring-1", accent ? "bg-brand-500 text-white ring-brand-600" : "bg-white ring-ink-100")}>
      <div className={cn("text-xs font-semibold", accent ? "text-white/80" : "text-ink-500")}>{label}</div>
      <div className="mt-1 break-words font-display text-2xl leading-none sm:text-3xl">{value}</div>
      {hint && <div className={cn("mt-1 text-xs", accent ? "text-white/80" : "text-ink-500")}>{hint}</div>}
    </div>
  );
}
