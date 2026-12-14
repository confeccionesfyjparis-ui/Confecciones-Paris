"use server";

import { SettlementError } from "@/lib/errors";
import { pool, withTransaction } from "@/lib/db";
import { requireAdmin, hashSecret } from "@/lib/auth";
import { insertAudit } from "@/lib/audit";
import { ensureFixedSettlements, fixedLine } from "@/lib/fixed";
import { novedadSign } from "@/lib/constants";

export async function getFixedStaff() {
  await requireAdmin();
  const res = await pool.query(
    `SELECT id, name, active, fixed_salary FROM employees WHERE fixed_salary IS NOT NULL ORDER BY fixed_salary DESC, name`
  );
  return res.rows.map((r) => ({ ...r, fixed_salary: Number(r.fixed_salary) }));
}

/** Asegura que el período abierto tenga la liquidación del personal fijo (idempotente). */
export async function ensureFixedForOpenPeriod() {
  await requireAdmin();
  return withTransaction(async (client) => {
    const p = await client.query(`SELECT id FROM production_periods WHERE status = 'abierto' LIMIT 1`);
    if (p.rowCount === 0) return 0;
    return ensureFixedSettlements(client, p.rows[0].id);
  });
}

/** Agrega al período indicado las liquidaciones del personal fijo que falten. */
export async function addMissingFixedToPeriod(periodId: string) {
  const session = await requireAdmin();
  return withTransaction(async (client) => {
    const p = await client.query(`SELECT id FROM production_periods WHERE id = $1`, [periodId]);
    if (p.rowCount === 0) throw new SettlementError("Período no encontrado.");
    const created = await ensureFixedSettlements(client, periodId);
    if (created > 0) {
      await insertAudit(client, "admin", session.name, "Personal fijo agregado a período", `${created} liquidaciones`);
    }
    return created;
  });
}

/** Cambia el valor base del personal fijo; también actualiza la liquidación del corte abierto si aún no está sellada. */
export async function updateFixedBase(employeeId: string, amount: number) {
  const session = await requireAdmin();
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new SettlementError("El valor debe ser mayor a cero.");
  return withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE employees SET fixed_salary = $1 WHERE id = $2 AND fixed_salary IS NOT NULL RETURNING name`,
      [value, employeeId]
    );
    if (res.rowCount === 0) throw new SettlementError("Persona fija no encontrada.");

    const open = await client.query(
      `SELECT s.id, s.deductions FROM settlements s
       JOIN production_periods pp ON pp.id = s.period_id
       WHERE pp.status = 'abierto' AND s.employee_id = $1 AND s.is_manual = true AND s.sealed = false`,
      [employeeId]
    );
    for (const s of open.rows) {
      const delta = (s.deductions || []).reduce(
        (sum: number, d: any) => sum + Number(d.amount) * novedadSign(d.concept),
        0
      );
      await client.query(`UPDATE settlements SET total = $1, lines = $2, net_total = $3 WHERE id = $4`, [
        value,
        JSON.stringify(fixedLine(value)),
        value + delta,
        s.id,
      ]);
    }
    await insertAudit(client, "admin", session.name, "Valor base de personal fijo editado", `${res.rows[0].name}: ${value}`);
  });
}

export async function addFixedPerson(name: string, amount: number) {
  const session = await requireAdmin();
  const clean = name.trim();
  const value = Number(amount);
  if (!clean) throw new SettlementError("Escribe un nombre.");
  if (!Number.isFinite(value) || value <= 0) throw new SettlementError("El valor debe ser mayor a cero.");
  const pinHash = await hashSecret(`${Math.random()}-${Date.now()}`); // sin acceso: no inicia sesión
  return withTransaction(async (client) => {
    const dup = await client.query(`SELECT id FROM employees WHERE lower(btrim(name)) = lower($1)`, [clean]);
    if ((dup.rowCount ?? 0) > 0) throw new SettlementError("Ya existe una persona con ese nombre.");
    const res = await client.query(
      `INSERT INTO employees (name, pin_hash, active, fixed_salary) VALUES ($1,$2,true,$3) RETURNING id`,
      [clean, pinHash, value]
    );
    await ensureOpenFor(client, res.rows[0].id);
    await insertAudit(client, "admin", session.name, "Persona fija creada", `${clean}: ${value}`);
  });
}

async function ensureOpenFor(client: any, _employeeId: string) {
  const p = await client.query(`SELECT id FROM production_periods WHERE status = 'abierto' LIMIT 1`);
  if (p.rowCount > 0) await ensureFixedSettlements(client, p.rows[0].id);
}

/**
 * Elimina a una persona fija que ya no trabaja en el taller.
 * - La quita de la liquidación del corte abierto (si aún no está sellada) y borra sus novedades pendientes de ese corte.
 * - Si no tiene ningún otro historial, se borra del todo.
 * - Si tiene historial (liquidaciones de cortes anteriores), queda "retirada": no se agrega a nuevos cortes,
 *   pero sus liquidaciones pasadas se conservan para la contabilidad.
 */
export async function deleteFixedPerson(employeeId: string) {
  const session = await requireAdmin();
  return withTransaction(async (client) => {
    const emp = await client.query(
      `SELECT id, name FROM employees WHERE id = $1 AND fixed_salary IS NOT NULL FOR UPDATE`,
      [employeeId]
    );
    if (emp.rowCount === 0) throw new SettlementError("Persona fija no encontrada.");
    const name = emp.rows[0].name;

    const open = await client.query(`SELECT id FROM production_periods WHERE status = 'abierto' LIMIT 1`);
    if ((open.rowCount ?? 0) > 0) {
      const sealed = await client.query(
        `SELECT 1 FROM settlements WHERE period_id = $1 AND employee_id = $2 AND sealed = true`,
        [open.rows[0].id, employeeId]
      );
      if ((sealed.rowCount ?? 0) > 0) {
        throw new SettlementError(
          "Su liquidación del corte en curso ya tiene el PDF generado (sellada). Elimina esa liquidación primero."
        );
      }
      await client.query(`DELETE FROM settlements WHERE period_id = $1 AND employee_id = $2 AND is_manual = true`, [
        open.rows[0].id,
        employeeId,
      ]);
      await client.query(`DELETE FROM deductions WHERE period_id = $1 AND employee_id = $2`, [open.rows[0].id, employeeId]);
    }

    const history = await client.query(
      `SELECT (SELECT COUNT(*) FROM settlements WHERE employee_id = $1)
            + (SELECT COUNT(*) FROM production_records WHERE employee_id = $1)
            + (SELECT COUNT(*) FROM deductions WHERE employee_id = $1) AS n`,
      [employeeId]
    );
    const hasHistory = Number(history.rows[0].n) > 0;

    if (hasHistory) {
      await client.query(`UPDATE employees SET active = false WHERE id = $1`, [employeeId]);
    } else {
      await client.query(`DELETE FROM employees WHERE id = $1`, [employeeId]);
    }
    await insertAudit(
      client, "admin", session.name, "Persona fija eliminada",
      `${name}${hasHistory ? " (retirada, se conserva su historial)" : ""}`
    );
    return { deleted: !hasHistory };
  });
}

/** Activa / desactiva a una persona fija (las inactivas no se agregan a nuevos cortes). */
export async function toggleFixedActive(employeeId: string) {
  const session = await requireAdmin();
  return withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE employees SET active = NOT active WHERE id = $1 AND fixed_salary IS NOT NULL RETURNING name, active`,
      [employeeId]
    );
    if (res.rowCount === 0) throw new SettlementError("Persona fija no encontrada.");
    await insertAudit(
      client, "admin", session.name, "Persona fija actualizada",
      `${res.rows[0].name}: ${res.rows[0].active ? "activa" : "inactiva"}`
    );
    if (res.rows[0].active) await ensureOpenFor(client, employeeId);
  });
}
