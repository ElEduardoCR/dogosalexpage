import "server-only";
import { db } from "./db";
import { orderHours } from "./order-hours";
import {
  CATEGORY_FALLBACK_IMAGE,
  POS_CATEGORY_MAP,
  PRESENTATION,
  type MenuExtra,
  type MenuItem,
} from "@/lib/menu";

/** Fila cruda de menu_items del sistema (lo que va al snapshot del pedido). */
export interface PosMenuRow {
  id: string;
  name: string;
  category: string;
  price: number;
  available: boolean;
  ingredients: string[];
  preparation_time: number;
  display_order: number | null;
  recipe: { inventoryItemId: string; qty: number }[];
}

export interface PosExtraRow {
  id: string;
  name: string;
  price: number;
  available: boolean;
}

export interface StoreStatus {
  open: boolean; // hay un día abierto en el sistema (caja abierta)
  acceptingOrders: boolean;
  onlineRequired: boolean;
  changesInMs: number | null;
}

export interface WebMenu {
  items: MenuItem[];
  extras: MenuExtra[];
  status: StoreStatus;
}

export async function fetchPosMenu(): Promise<{
  rows: PosMenuRow[];
  extras: PosExtraRow[];
  stock: Record<string, number> | null;
  openedAt: Date | null;
}> {
  const pool = db();
  const [menuRes, extrasRes, dayRes] = await Promise.all([
    pool.query(
      `select id, name, category, price::float8 as price, available,
              coalesce(ingredients, '{}') as ingredients,
              coalesce(preparation_time, 5) as preparation_time,
              display_order, coalesce(recipe, '[]'::jsonb) as recipe
         from menu_items
        order by display_order nulls last, name`,
    ),
    pool.query(
      `select id, name, price::float8 as price, available
         from extras order by name`,
    ),
    pool.query(
      `select current_stock, start_time from daily_inventory
        where end_time is null order by start_time desc limit 1`,
    ),
  ]);
  const dayOpen = dayRes.rows.length > 0;
  return {
    rows: menuRes.rows as PosMenuRow[],
    extras: extrasRes.rows as PosExtraRow[],
    stock: dayOpen ? ((dayRes.rows[0].current_stock ?? {}) as Record<string, number>) : null,
    openedAt: dayRes.rows[0]?.start_time ?? null,
  };
}

export function isSoldOut(row: PosMenuRow, stock: Record<string, number> | null): boolean {
  if (!stock || !Array.isArray(row.recipe)) return false;
  return row.recipe.some((r) => {
    const v = stock[r.inventoryItemId];
    return typeof v === "number" && v < (r.qty || 1);
  });
}

/** Falta de insumos para TODO el pedido (suma las cantidades de todas las líneas). */
export function missingStock(
  lines: { row: PosMenuRow; qty: number }[],
  stock: Record<string, number> | null,
): PosMenuRow | null {
  if (!stock) return null;
  const need = new Map<string, number>();
  for (const { row, qty } of lines) {
    for (const r of Array.isArray(row.recipe) ? row.recipe : []) {
      need.set(r.inventoryItemId, (need.get(r.inventoryItemId) ?? 0) + (r.qty || 1) * qty);
    }
  }
  for (const { row } of lines) {
    for (const r of Array.isArray(row.recipe) ? row.recipe : []) {
      const v = stock[r.inventoryItemId];
      if (typeof v === "number" && v < (need.get(r.inventoryItemId) ?? 0)) return row;
    }
  }
  return null;
}

export async function currentStoreStatus(): Promise<StoreStatus> {
  const { rows } = await db().query(
    "select start_time from daily_inventory where end_time is null order by start_time desc limit 1",
  );
  return storeStatus(rows[0]?.start_time ?? null);
}

export function storeStatus(openedAt: Date | null, now = Date.now()): StoreStatus {
  const override = process.env.NODE_ENV !== "production" && process.env.ALLOW_ORDERS_WHEN_CLOSED === "true";
  const { midnight, onlineAt, closesAt, onlineRequired, afterClose } = orderHours(now);
  // Una caja que quedó abierta al pasar medianoche no reactiva los pedidos al día siguiente.
  const currentShift = !!openedAt && openedAt.getTime() >= midnight && openedAt.getTime() <= now;
  const acceptingOrders = (currentShift || override) && !afterClose;
  return {
    open: !!openedAt,
    acceptingOrders,
    onlineRequired,
    changesInMs: acceptingOrders ? (onlineRequired ? closesAt : onlineAt) - now : null,
  };
}

export function toWebItem(row: PosMenuRow, stock: Record<string, number> | null): MenuItem | null {
  const category = POS_CATEGORY_MAP[row.category];
  const p = PRESENTATION[row.id] ?? {};
  if (!category || p.hidden) return null;
  return {
    id: row.id,
    name: p.name ?? row.name,
    description:
      p.description ?? (row.ingredients?.length ? row.ingredients.join(", ") : ""),
    price: Number(row.price),
    image: p.image ?? CATEGORY_FALLBACK_IMAGE[category],
    badge: p.badge,
    category,
    soldOut: isSoldOut(row, stock),
    allowsExtras: category !== "bebidas",
  };
}

export async function getWebMenu(): Promise<WebMenu> {
  const { rows, extras, stock, openedAt } = await fetchPosMenu();
  const items = rows
    .filter((r) => r.available)
    .map((r) => toWebItem(r, stock))
    .filter((x): x is MenuItem => x !== null);
  return {
    items,
    extras: extras
      .filter((e) => e.available)
      .map((e) => ({ id: e.id, name: e.name, price: Number(e.price) })),
    status: storeStatus(openedAt),
  };
}
