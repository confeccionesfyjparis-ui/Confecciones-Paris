"use server";

import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export type ReferenceProfit = {
  orderId: string;
  orderNumber: string;
  garmentName: string;
  salePrice: number | null;
  unitsFinished: number;
  revenue: number;
  laborCost: number;
  profit: number;
};

export type PeriodProfit = {
  periodId: string;
  startDate: string;
  endDate: string;
  status: string;
  unitsFinished: number;
  revenue: number;
  laborCost: number; // producción por destajo
  manualCost: number; // liquidaciones manuales / personal fijo
  totalCost: number;
  profit: number;
  marginPct: number | null;
  references: ReferenceProfit[];
  missingPriceGarments: string[];
};

export type ReferenceTotal = {
  orderId: string;
  orderNumber: string;
  garmentName: string;
  status: string;
  salePrice: number | null;
  initialQty: number;
  unitsFinished: number;
  revenue: number;
  laborCost: number;
  profit: number;
  marginPct: number | null;
  costPerFinished: number | null;
  perPeriod: { periodId: string; startDate: string; endDate: string; unitsFinished: number; revenue: number; laborCost: number; profit: number }[];
};

type Ctx = {
  periods: any[];
  orders: any[];
  opsByOrder: Map<string, string[]>;
  cum: (opId: string, limit: string | null, strictlyBefore: boolean) => number;
  costByPeriodOrder: Map<string, number>; // `${periodId}|${orderId}`
};

async function loadContext(): Promise<Ctx> {
  const periods = (
    await pool.query(
      `SELECT id, start_date::text AS start_date, end_date::text AS end_date, status
       FROM production_periods ORDER BY start_date DESC`
    )
  ).rows;

  const orders = (
    await pool.query(
      `SELECT po.id, po.number, po.status, po.initial_qty, g.name AS garment_name, g.sale_price
       FROM production_orders po JOIN garments g ON g.id = po.garment_id`
    )
  ).rows;
  const ops = (await pool.query(`SELECT id, order_id FROM order_operations`)).rows;
  const opsByOrder = new Map<string, string[]>();
  for (const o of ops) {
    if (!opsByOrder.has(o.order_id)) opsByOrder.set(o.order_id, []);
    opsByOrder.get(o.order_id)!.push(o.id);
  }

  // producción diaria por operación de orden (excluye eliminados/corregidos)
  const daily = (
    await pool.query(
      `SELECT order_operation_id, registered_at::date::text AS d, SUM(qty)::int AS qty
       FROM production_records
       WHERE status IN ('activo','liquidado')
       GROUP BY order_operation_id, registered_at::date`
    )
  ).rows;
  const dailyByOp = new Map<string, { d: string; qty: number }[]>();
  for (const r of daily) {
    if (!dailyByOp.has(r.order_operation_id)) dailyByOp.set(r.order_operation_id, []);
    dailyByOp.get(r.order_operation_id)!.push({ d: r.d, qty: Number(r.qty) });
  }
  const cum = (opId: string, limit: string | null, strictlyBefore: boolean) => {
    let s = 0;
    for (const r of dailyByOp.get(opId) || []) {
      if (limit === null || (strictlyBefore ? r.d < limit : r.d <= limit)) s += r.qty;
    }
    return s;
  };

  const costByPeriodOrder = new Map<string, number>();
  const costs = (
    await pool.query(
      `SELECT period_id, order_id, SUM(total) AS total
       FROM production_records
       WHERE status IN ('activo','liquidado')
       GROUP BY period_id, order_id`
    )
  ).rows;
  for (const c of costs) costByPeriodOrder.set(`${c.period_id}|${c.order_id}`, Number(c.total));

  return { periods, orders, opsByOrder, cum, costByPeriodOrder };
}

/** Prendas terminadas (todas las operaciones) de una orden dentro de un período. */
function finishedInPeriod(ctx: Ctx, orderId: string, period: any): number {
  const opIds = ctx.opsByOrder.get(orderId) || [];
  if (opIds.length === 0) return 0;
  const endLimit = period.status === "abierto" ? null : period.end_date;
  const minEnd = Math.min(...opIds.map((id) => ctx.cum(id, endLimit, false)));
  const minBefore = Math.min(...opIds.map((id) => ctx.cum(id, period.start_date, true)));
  return Math.max(0, minEnd - minBefore);
}

export async function getProfitabilityByPeriod(): Promise<PeriodProfit[]> {
  await requireAdmin();
  const ctx = await loadContext();
  if (ctx.periods.length === 0) return [];

  const manualByPeriod = new Map<string, number>(
    (
      await pool.query(
        `SELECT period_id, SUM(total) AS total FROM settlements WHERE is_manual = true GROUP BY period_id`
      )
    ).rows.map((r) => [r.period_id, Number(r.total)])
  );

  const result: PeriodProfit[] = [];
  for (const p of ctx.periods) {
    const references: ReferenceProfit[] = [];
    for (const order of ctx.orders) {
      const finished = finishedInPeriod(ctx, order.id, p);
      const laborCost = ctx.costByPeriodOrder.get(`${p.id}|${order.id}`) || 0;
      if (finished === 0 && laborCost === 0) continue;
      const price = order.sale_price ? Number(order.sale_price) : null;
      const revenue = price ? finished * price : 0;
      references.push({
        orderId: order.id,
        orderNumber: order.number,
        garmentName: order.garment_name,
        salePrice: price,
        unitsFinished: finished,
        revenue,
        laborCost,
        profit: revenue - laborCost,
      });
    }
    references.sort((a, b) => b.revenue - a.revenue || b.laborCost - a.laborCost);

    const revenue = references.reduce((s, g) => s + g.revenue, 0);
    const laborCost = references.reduce((s, g) => s + g.laborCost, 0);
    const manualCost = manualByPeriod.get(p.id) || 0;
    const totalCost = laborCost + manualCost;
    result.push({
      periodId: p.id,
      startDate: p.start_date,
      endDate: p.end_date,
      status: p.status,
      unitsFinished: references.reduce((s, g) => s + g.unitsFinished, 0),
      revenue,
      laborCost,
      manualCost,
      totalCost,
      profit: revenue - totalCost,
      marginPct: revenue > 0 ? ((revenue - totalCost) / revenue) * 100 : null,
      references,
      missingPriceGarments: Array.from(
        new Set(references.filter((r) => r.unitsFinished > 0 && !r.salePrice).map((r) => r.garmentName))
      ),
    });
  }
  return result;
}

/** Rentabilidad acumulada de cada referencia (orden) a lo largo de toda su vida, con el detalle por corte. */
export async function getProfitabilityByReference(): Promise<ReferenceTotal[]> {
  await requireAdmin();
  const ctx = await loadContext();

  const out: ReferenceTotal[] = [];
  for (const order of ctx.orders) {
    const opIds = ctx.opsByOrder.get(order.id) || [];
    const unitsFinished = opIds.length ? Math.min(...opIds.map((id) => ctx.cum(id, null, false))) : 0;
    const price = order.sale_price ? Number(order.sale_price) : null;

    const perPeriod = [];
    let laborCost = 0;
    for (const p of ctx.periods) {
      const fin = finishedInPeriod(ctx, order.id, p);
      const cost = ctx.costByPeriodOrder.get(`${p.id}|${order.id}`) || 0;
      laborCost += cost;
      if (fin === 0 && cost === 0) continue;
      const rev = price ? fin * price : 0;
      perPeriod.push({
        periodId: p.id,
        startDate: p.start_date,
        endDate: p.end_date,
        unitsFinished: fin,
        revenue: rev,
        laborCost: cost,
        profit: rev - cost,
      });
    }
    if (laborCost === 0 && unitsFinished === 0) continue;

    const revenue = price ? unitsFinished * price : 0;
    out.push({
      orderId: order.id,
      orderNumber: order.number,
      garmentName: order.garment_name,
      status: order.status,
      salePrice: price,
      initialQty: Number(order.initial_qty),
      unitsFinished,
      revenue,
      laborCost,
      profit: revenue - laborCost,
      marginPct: revenue > 0 ? ((revenue - laborCost) / revenue) * 100 : null,
      costPerFinished: unitsFinished > 0 ? laborCost / unitsFinished : null,
      perPeriod,
    });
  }
  // las órdenes con más actividad reciente primero: por número descendente como respaldo
  out.sort((a, b) => (a.status === b.status ? (a.orderNumber < b.orderNumber ? 1 : -1) : a.status === "cerrada" ? 1 : -1));
  return out;
}
