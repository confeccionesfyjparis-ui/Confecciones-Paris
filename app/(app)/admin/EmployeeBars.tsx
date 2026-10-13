"use client";

import { useState, useTransition } from "react";
import { getEmployeeWork, type EmployeeWork } from "@/lib/actions/employee-work";

const money = (n: number) => "$" + Math.round(n || 0).toLocaleString("es-CO");
function dayLabel(iso: string) {
  return new Date(iso + "T00:00:00").toLocaleDateString("es-CO", { weekday: "long", day: "2-digit", month: "short" });
}

export function EmployeeBars({ employees }: { employees: { id: string; name: string; total: number }[] }) {
  const [work, setWork] = useState<EmployeeWork | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [openDays, setOpenDays] = useState<Set<string>>(new Set());

  function open(id: string) {
    setError(null);
    setLoadingId(id);
    startTransition(async () => {
      try {
        const w = await getEmployeeWork(id);
        setWork(w);
        // el día más reciente con registros arranca abierto
        const first = w.days.find((d) => d.records.length > 0);
        setOpenDays(new Set(first ? [first.date] : []));
      } catch (e: any) {
        setError(e.message || "No se pudo cargar el detalle.");
      } finally {
        setLoadingId(null);
      }
    });
  }

  const toggleDay = (d: string) =>
    setOpenDays((prev) => {
      const n = new Set(prev);
      n.has(d) ? n.delete(d) : n.add(d);
      return n;
    });

  return (
    <>
      <div className="max-h-64 overflow-y-auto pr-1">
        {employees.map((e) => (
          <button
            key={e.id}
            className="block w-full text-left mt-3 first:mt-0 rounded hover:bg-[#F7F1E3] px-1 -mx-1 py-0.5"
            onClick={() => open(e.id)}
            title="Ver su trabajo día a día"
          >
            <div className="flex justify-between text-[12.5px] mb-1">
              <span className="underline decoration-dotted">{e.name}{loadingId === e.id ? " …" : ""}</span>
              <span className="text-[var(--muted)] font-semibold">{money(e.total)}</span>
            </div>
            <div className="h-1.5 bg-[#EEECE3] rounded overflow-hidden">
              <div className="h-full bg-[var(--mustard)] rounded" style={{ width: `${(e.total / employees[0].total) * 100}%` }} />
            </div>
          </button>
        ))}
        <div className="text-[11px] text-[var(--muted)] mt-3">Toca un nombre para ver su trabajo día a día.</div>
      </div>
      {error && <div className="text-xs text-[var(--red)] mt-2">{error}</div>}

      {work && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={() => setWork(null)}>
          <div
            className="bg-white w-full sm:max-w-xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-4"
            onClick={(ev) => ev.stopPropagation()}
          >
            <div className="flex justify-between items-start mb-3">
              <div>
                <div className="text-[15px] font-semibold text-[var(--navy)]">{work.employeeName}</div>
                <div className="text-xs text-[var(--muted)]">
                  Corte actual · {work.totalUnits.toLocaleString("es-CO")} unidades · {money(work.totalAmount)}
                </div>
              </div>
              <button className="border border-[var(--card-border)] rounded-lg px-3 py-1.5 text-sm" onClick={() => setWork(null)}>Cerrar</button>
            </div>

            {work.days.length === 0 && <div className="text-sm text-[var(--muted)] py-4 text-center">No hay un corte abierto.</div>}

            {work.days.map((d) => {
              const isOpen = openDays.has(d.date);
              const empty = d.records.length === 0;
              return (
                <div key={d.date} className="border border-[var(--card-border)] rounded-lg mb-2 overflow-hidden">
                  <button
                    className="w-full flex justify-between items-center px-3 py-2.5 text-left"
                    style={{ background: empty ? "#FAFAF7" : "#F7F1E3" }}
                    onClick={() => !empty && toggleDay(d.date)}
                  >
                    <div>
                      <div className="text-[13px] font-semibold capitalize">{dayLabel(d.date)}</div>
                      <div className="text-[11.5px] text-[var(--muted)]">
                        {empty ? "Sin registros" : `${d.units.toLocaleString("es-CO")} unidades · ${d.records.length} registros`}
                      </div>
                    </div>
                    <div className="text-[13px] font-semibold">{empty ? "—" : money(d.total)}</div>
                  </button>
                  {isOpen && !empty && (
                    <div className="px-3 py-1">
                      {d.records.map((r) => (
                        <div key={r.id} className="grid grid-cols-[1fr_auto] gap-2 py-1.5 border-t border-[var(--card-border)] first:border-t-0 text-[12.5px]">
                          <div>
                            <div>{r.operationName}</div>
                            <div className="text-[11px] text-[var(--muted)]">{r.time} · {r.orderNumber} · {r.garmentName}</div>
                          </div>
                          <div className="text-right">
                            <div className="font-medium">{money(r.total)}</div>
                            <div className="text-[11px] text-[var(--muted)]">{r.qty} u × {money(r.rate)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
