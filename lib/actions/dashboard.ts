"use server";

import { pool } from "@/lib/db";
import { requireAdmin, requireAdminOrViewer } from "@/lib/auth";
import { todayISO } from "@/lib/dates";

export async function getInventoryAlerts() {
  await requireAdminOrViewer();
  const alertsRes = await pool.query(
    `SELECT po.number, oo.operation_name, oo.total_qty, oo.processed_qty
     FROM order_operations oo
     JOIN production_orders po ON po.id = oo.order_id
     WHERE po.status != 'cerrada' AND oo.total_qty > 0
       AND (oo.processed_qty::float / oo.total_qty) >= 0.9
       AND oo.processed_qty < oo.total_qty`
  );
  return alertsRes.rows.map(
    (a) =>
      `${a.number} · ${a.operation_name}: ${Math.round((a.processed_qty / a.total_qty) * 100)}% procesado, casi agotado`
  );
}

export async function getDashboardData() {
  await requireAdmin();
  const today = todayISO();

  const periodRes = await pool.query(
    `SELECT id, start_date::text AS start_date, end_date::text AS end_date
     FROM production_periods WHERE status = 'abierto' LIMIT 1`
  );
  const period = periodRes.rows[0] || null;

  const totalTodayRes = await pool.query(
    `SELECT COALESCE(SUM(total),0) AS total FROM production_records WHERE registered_at::date = $1 AND status = 'activo'`,
    [today]
  );
  const totalToday = Number(totalTodayRes.rows[0].total);

  let totalPeriod = 0;
  let unitsPeriod = 0;
  let topEmployees: { id: string; name: string; total: number }[] = [];
  let topOperations: { name: string; processed: number; total: number }[] = [];
  let revenuePeriod = 0;
  let missingPriceGarments: string[] = [];

  if (period) {
    const periodRecordsRes = await pool.query(
      `SELECT pr.employee_id, e.name AS employee_name, pr.operation_name, pr.qty, pr.total, pr.order_id
       FROM production_records pr
       JOIN employees e ON e.id = pr.employee_id
       WHERE pr.period_id = $1 AND pr.status = 'activo'`,
      [period.id]
    );

    for (const r of periodRecordsRes.rows) {
      totalPeriod += Number(r.total);
      unitsPeriod += r.qty;
    }

    const byEmployee = new Map<string, number>();
    const employeeIds = new Map<string, string>();
    const byOperation = new Map<string, number>();
    for (const r of periodRecordsRes.rows) {
      byEmployee.set(r.employee_name, (byEmployee.get(r.employee_name) || 0) + Number(r.total));
      employeeIds.set(r.employee_name, r.employee_id);
      byOperation.set(r.operation_name, (byOperation.get(r.operation_name) || 0) + r.qty);
    }
    topEmployees = Array.from(byEmployee.entries())
      .map(([name, total]) => ({ id: employeeIds.get(name)!, name, total }))
      .sort((a, b) => b.total - a.total);

    // Para "Operaciones con mayor producción" mostramos producido/disponible
    // (sumando todas las órdenes activas con esa operación), no solo lo
    // producido en este corte — así se ve el avance real, no solo el ranking.
    const topOperationNames = Array.from(byOperation.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name);

    if (topOperationNames.length > 0) {
      const opTotalsRes = await pool.query(
        `SELECT oo.operation_name, SUM(oo.total_qty) AS total, SUM(oo.processed_qty) AS processed
         FROM order_operations oo
         JOIN production_orders po ON po.id = oo.order_id
         WHERE po.status != 'cerrada' AND oo.operation_name = ANY($1)
         GROUP BY oo.operation_name`,
        [topOperationNames]
      );
      const totalsMap = new Map(
        opTotalsRes.rows.map((r) => [r.operation_name, { total: Number(r.total), processed: Number(r.processed) }])
      );
      topOperations = topOperationNames.map((name) => ({
        name,
        processed: totalsMap.get(name)?.processed ?? 0,
        total: totalsMap.get(name)?.total ?? 0,
      }));
    }

    // --- Utilidad del corte: solo cuenta prendas que terminaron TODAS sus operaciones ---
    const ordersRes = await pool.query(
      `SELECT po.id, g.name AS garment_name, g.sale_price
       FROM production_orders po
       JOIN garments g ON g.id = po.garment_id`
    );
    const opsRes = await pool.query(
      `SELECT id, order_id, processed_qty FROM order_operations`
    );
    const beforePeriodRes = await pool.query(
      `SELECT order_operation_id, COALESCE(SUM(qty),0) AS qty
       FROM production_records
       WHERE registered_at::date < $1::date AND status = 'activo'
       GROUP BY order_operation_id`,
      [period.start_date]
    );
    const beforeMap = new Map<string, number>();
    for (const row of beforePeriodRes.rows) beforeMap.set(row.order_operation_id, Number(row.qty));

    const missing = new Set<string>();
    for (const order of ordersRes.rows) {
      const ops = opsRes.rows.filter((o) => o.order_id === order.id);
      if (ops.length === 0) continue;
      const minNow = Math.min(...ops.map((o) => o.processed_qty));
      const minBefore = Math.min(...ops.map((o) => beforeMap.get(o.id) || 0));
      const finishedThisPeriod = Math.max(0, minNow - minBefore);
      if (finishedThisPeriod > 0) {
        if (!order.sale_price) {
          missing.add(order.garment_name);
        } else {
          revenuePeriod += finishedThisPeriod * Number(order.sale_price);
        }
      }
    }
    missingPriceGarments = Array.from(missing);
  }

  const activeEmployeesRes = await pool.query(`SELECT COUNT(*) FROM employees WHERE active = true AND fixed_salary IS NULL`);
  const activeEmployees = Number(activeEmployeesRes.rows[0].count);

  const alertsRes = await pool.query(
    `SELECT po.number, oo.operation_name, oo.total_qty, oo.processed_qty
     FROM order_operations oo
     JOIN production_orders po ON po.id = oo.order_id
     WHERE po.status != 'cerrada' AND oo.total_qty > 0
       AND (oo.processed_qty::float / oo.total_qty) >= 0.9
       AND oo.processed_qty < oo.total_qty`
  );
  const inventoryAlerts = alertsRes.rows.map(
    (a) =>
      `${a.number} · ${a.operation_name}: ${Math.round((a.processed_qty / a.total_qty) * 100)}% procesado, casi agotado`
  );

  // --- Prendas totales en producción y terminadas (todas las órdenes activas, no solo este corte) ---
  const allActiveOrdersRes = await pool.query(
    `SELECT po.id, po.initial_qty, po.status
     FROM production_orders po
     WHERE po.status != 'cerrada'`
  );
  const allOpsRes = await pool.query(
    `SELECT order_id, processed_qty FROM order_operations`
  );
  let totalUnitsFinished = 0;
  let totalUnitsInProduction = 0;
  for (const order of allActiveOrdersRes.rows) {
    const ops = allOpsRes.rows.filter((o) => o.order_id === order.id);
    const finished = ops.length > 0 ? Math.min(...ops.map((o) => o.processed_qty)) : 0;
    totalUnitsFinished += finished;
    totalUnitsInProduction += order.initial_qty - finished;
  }

  return {
    period,
    totalToday,
    totalPeriod,
    unitsPeriod,
    activeEmployees,
    topEmployees,
    topOperations,
    inventoryAlerts,
    revenuePeriod,
    profitPeriod: revenuePeriod - totalPeriod,
    missingPriceGarments,
    totalUnitsFinished,
    totalUnitsInProduction,
  };
}
