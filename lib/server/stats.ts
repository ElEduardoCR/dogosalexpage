import "server-only";
import { db } from "./db";

/**
 * Estadísticas de pedidos web y envíos del repartidor.
 * El envío ($35) no entra a caja: se lo queda el repartidor, pero aquí se lleva la cuenta.
 * "Día de negocio": abrimos de noche y cerramos de madrugada, así que lo que pasa
 * antes de las 6:00 cuenta para el día anterior (hora de Chihuahua).
 */
const TZ = "America/Chihuahua";
const BUSINESS_DAY = `((coalesce(delivered_at, created_at) at time zone '${TZ}') - interval '6 hours')::date`;

// El cargo se obtiene del importe guardado. No se recalcula para ventas anteriores.
const FEE_TOTALS = `
  coalesce(sum(total - subtotal - delivery_fee), 0)::float8 as service_fees,
  coalesce(sum(delivery_fee) filter (
    where fulfillment = 'delivery' and payment_method = 'online' and payment_status = 'paid'
  ), 0)::float8 as online_delivery_fees`;

export interface PeriodStats {
  key: "today" | "week" | "month" | "all";
  label: string;
  deliveries: number;
  paidDeliveries: number;
  freeDeliveries: number;
  deliveryFees: number;
  onlineDeliveryFees: number;
  serviceFees: number;
  pickups: number;
  webSales: number;
}

export interface DayStats {
  day: string;
  deliveries: number;
  paidDeliveries: number;
  deliveryFees: number;
  onlineDeliveryFees: number;
  serviceFees: number;
  pickups: number;
  webSales: number;
}

export async function getStats(): Promise<{ periods: PeriodStats[]; days: DayStats[] }> {
  const periodSql = `
    with d as (
      select *, ${BUSINESS_DAY} as bday,
             ((now() at time zone '${TZ}') - interval '6 hours')::date as today
        from web_orders
       where status = 'delivered'
    )
    select p.key,
           count(*) filter (where fulfillment = 'delivery')::int as deliveries,
           count(*) filter (where fulfillment = 'delivery' and delivery_fee > 0)::int as paid_deliveries,
           count(*) filter (where fulfillment = 'delivery' and delivery_fee = 0)::int as free_deliveries,
           coalesce(sum(delivery_fee) filter (where fulfillment = 'delivery'), 0)::float8 as delivery_fees,
           count(*) filter (where fulfillment = 'pickup')::int as pickups,
           ${FEE_TOTALS},
           coalesce(sum(subtotal), 0)::float8 as web_sales
      from (values ('today'), ('week'), ('month'), ('all')) as p(key)
      left join d on case p.key
             when 'today' then d.bday = d.today
             when 'week'  then d.bday > d.today - 7
             when 'month' then date_trunc('month', d.bday) = date_trunc('month', d.today)
             else true end
     group by p.key`;
  const daySql = `
    select ${BUSINESS_DAY}::text as day,
           count(*) filter (where fulfillment = 'delivery')::int as deliveries,
           count(*) filter (where fulfillment = 'delivery' and delivery_fee > 0)::int as paid_deliveries,
           coalesce(sum(delivery_fee) filter (where fulfillment = 'delivery'), 0)::float8 as delivery_fees,
           count(*) filter (where fulfillment = 'pickup')::int as pickups,
           ${FEE_TOTALS},
           coalesce(sum(subtotal), 0)::float8 as web_sales
      from web_orders
     where status = 'delivered'
       and coalesce(delivered_at, created_at) > now() - interval '45 days'
     group by 1
     order by 1 desc
     limit 31`;
  const [p, d] = await Promise.all([db().query(periodSql), db().query(daySql)]);
  const labels: Record<PeriodStats["key"], string> = {
    today: "Hoy", week: "Últimos 7 días", month: "Este mes", all: "Total",
  };
  const order: PeriodStats["key"][] = ["today", "week", "month", "all"];
  const byKey = new Map(p.rows.map((r) => [r.key, r]));
  return {
    periods: order.map((key) => {
      const r = byKey.get(key) ?? {};
      return {
        key,
        label: labels[key],
        deliveries: r.deliveries ?? 0,
        paidDeliveries: r.paid_deliveries ?? 0,
        freeDeliveries: r.free_deliveries ?? 0,
        deliveryFees: r.delivery_fees ?? 0,
        onlineDeliveryFees: r.online_delivery_fees ?? 0,
        serviceFees: r.service_fees ?? 0,
        pickups: r.pickups ?? 0,
        webSales: r.web_sales ?? 0,
      };
    }),
    days: d.rows.map((r) => ({
      day: r.day,
      deliveries: r.deliveries,
      paidDeliveries: r.paid_deliveries,
      deliveryFees: r.delivery_fees,
      onlineDeliveryFees: r.online_delivery_fees,
      serviceFees: r.service_fees,
      pickups: r.pickups,
      webSales: r.web_sales,
    })),
  };
}
