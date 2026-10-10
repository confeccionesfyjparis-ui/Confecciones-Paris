"use server";

import { pool } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export type GarmentProfit = {
  garmentName: string;
  unitsFinished: number;
  salePrice: number | null;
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
  manualCost: number; // liquidaciones manuales (prestación de servicios)
  totalCost: number;
  profit: number;
  marginPct: number | null;
  garments: GarmentProfit[];
  missingPriceGarments: string[];
};

export async function getProfitabilityByPeriod(): Promise<PeriodProfit[]> {
  await requireAdmin();

  const periods = (
    await pool.query(
      `SELECT id, start_date::text AS start_date, end_date::text AS end_date, status
       FROM production_periods ORDER BY start_date DESC`
    )
  ).rows;
  if (periods.length === 0) return [];

  const orders = (
    await pool.query(
      `SELECT po.id, g.name AS garment_name, g.sale_price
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
  // acumulado de una operación: strictlyBefore => fecha < limit ; si no, fecha <= limit
  const cum = (opId: string, limit: string | null, strictlyBefore: boolean) => {
    let s = 0;
    for (const r of dailyByOp.get(opId) || []) {
      if (limit === null || (strictlyBefore ? r.d < limit : r.d <= limit)) s += r.qty;
    }
    return s;
  };

  const costByPeriodGarment = (
    await pool.query(
      `SELECT pr.period_id, g.name AS garment_name, SUM(pr.total) AS total
       FROM production_records pr
       JOIN production_orders po ON po.id = pr.order_id
       JOIN garments g ON g.id = po.garment_id
       WHERE pr.status IN ('activo','liquidado')
       GROUP BY pr.period_id, g.name`
    )
  ).rows;
  const manualByPeriod = new Map<string, number>(
    (
      await pool.query(
        `SELECT period_id, SUM(total) AS total FROM settlements WHERE is_manual = true GROUP BY period_id`
      )
    ).rows.map((r) => [r.period_id, Number(r.total)])
  );

  const result: PeriodProfit[] = [];
  for (const p of periods) {
    const isOpen = p.status === "abierto";
    const endLimit = isOpen ? null : p.end_date;
    const garmentMap = new Map<string, GarmentProfit>();
    const ensure = (name: string, price: number | null) => {
      if (!garmentMap.has(name))
        garmentMap.set(name, { garmentName: name, unitsFinished: 0, salePrice: price, revenue: 0, laborCost: 0, profit: 0 });
      return garmentMap.get(name)!;
    };

    for (const order of orders) {
      const opIds = opsByOrder.get(order.id) || [];
      if (opIds.length === 0) continue;
      const minEnd = Math.min(...opIds.map((id) => cum(id, endLimit, false)));
      const minBefore = Math.min(...opIds.map((id) => cum(id, p.start_date, true)));
      const finished = Math.max(0, minEnd - minBefore);
      if (finished > 0) {
        const price = order.sale_price ? Number(order.sale_price) : null;
        const g = ensure(order.garment_name, price);
        g.unitsFinished += finished;
        if (price) g.revenue += finished * price;
      }
    }
    for (const c of costByPeriodGarment) {
      if (c.period_id !== p.id) continue;
      ensure(c.garment_name, null).laborCost += Number(c.total);
    }

    const garments = Array.from(garmentMap.values()).map((g) => ({ ...g, profit: g.revenue - g.laborCost }));
    garments.sort((a, b) => b.revenue - a.revenue);
    const revenue = garments.reduce((s, g) => s + g.revenue, 0);
    const laborCost = garments.reduce((s, g) => s + g.laborCost, 0);
    const manualCost = manualByPeriod.get(p.id) || 0;
    const totalCost = laborCost + manualCost;
    result.push({
      periodId: p.id,
      startDate: p.start_date,
      endDate: p.end_date,
      status: p.status,
      unitsFinished: garments.reduce((s, g) => s + g.unitsFinished, 0),
      revenue,
      laborCost,
      manualCost,
      totalCost,
      profit: revenue - totalCost,
      marginPct: revenue > 0 ? ((revenue - totalCost) / revenue) * 100 : null,
      garments,
      missingPriceGarments: garments.filter((g) => g.unitsFinished > 0 && !g.salePrice).map((g) => g.garmentName),
    });
  }
  return result;
}
