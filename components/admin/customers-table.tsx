"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, BadgeCheck, Search } from "lucide-react";
import type { CustomerRow } from "@/lib/server/orders";
import { formatMXN } from "@/lib/menu";
import { formatPhone } from "@/lib/pricing";

/** Base de datos de números guardados y nombres asociados. */
export function CustomersTable() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<CustomerRow[] | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/customers?q=${encodeURIComponent(q)}`, { cache: "no-store" });
      if (res.status === 401) return window.location.reload();
      const d = await res.json();
      setRows(d.customers ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="mx-auto max-w-4xl px-4 pb-20 pt-6">
      <div className="flex items-center gap-3">
        <Link href="/repartidor" className="rounded-full bg-white p-2 shadow-sm" aria-label="Volver">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="font-display text-3xl text-ink-900">Clientes</h1>
        {rows && <span className="text-sm text-ink-500">{rows.length}</span>}
      </div>
      <div className="relative mt-4">
        <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre o celular"
          className="w-full rounded-full border-2 border-ink-200 bg-white py-3 pl-11 pr-4 outline-none focus:border-brand-500"
        />
      </div>

      <div className="mt-4 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-ink-100">
        {rows === null ? (
          <p className="p-8 text-center text-ink-500">Cargando…</p>
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-ink-500">Sin clientes todavía.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-ink-900">
                    {c.name ?? <span className="text-ink-400">Sin nombre</span>}
                    {c.verified && <BadgeCheck className="h-4 w-4 text-green-600" aria-label="Celular confirmado" />}
                  </div>
                  <a href={`tel:+52${c.phone}`} className="text-sm text-brand-600">{formatPhone(c.phone)}</a>
                  {c.lastAddress && <div className="truncate text-xs text-ink-500">{c.lastAddress}</div>}
                </div>
                <div className="text-right text-sm">
                  <div className="font-semibold">{c.ordersCount} {c.ordersCount === 1 ? "pedido" : "pedidos"} · {formatMXN(c.totalSpent)}</div>
                  <div className="text-xs text-ink-500">
                    {c.lastOrderAt ? `Último: ${new Date(c.lastOrderAt).toLocaleDateString("es-MX")}` : "Sin pedidos"}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
