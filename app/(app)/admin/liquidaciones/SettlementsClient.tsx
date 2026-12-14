"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createManualSettlement, deleteManualSettlement, updateManualSettlementAmount } from "@/lib/actions/settlements";
import { updateFixedBase, addFixedPerson, toggleFixedActive, addMissingFixedToPeriod, deleteFixedPerson } from "@/lib/actions/fixed-staff";
import { addNovedad, addNovedadOpenPeriod, deleteDeduction } from "@/lib/actions/deductions";
import { NOVEDAD_CONCEPTS } from "@/lib/constants";

function fmtCOP(n: number) {
  return "$" + Math.round(n || 0).toLocaleString("es-CO");
}
function fmtDateHuman(iso: string) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

type Line = { operationName: string; garmentName?: string; orderNumber?: string; qty: number; rate: number; total: number };
type DeductionLine = { concept: string; amount: number; note: string | null };
type Settlement = {
  id: string;
  employee_id: string;
  employee_name: string;
  total: number;
  lines: Line[];
  deductions: DeductionLine[];
  net_total: number;
  is_manual: boolean;
  sealed: boolean;
  period_start: string;
  period_end: string;
};
type Employee = { id: string; name: string; active: boolean };
type FixedPerson = { id: string; name: string; active: boolean; fixed_salary: number };
type Period = { id: string; start_date: string; end_date: string; status: string };
type OpenNovedad = { id: string; employee_id: string; employee_name: string; concept: string; amount: number; note: string | null };

export function SettlementsClient({
  initialSettlements,
  employees,
  periods,
  openPeriod,
  initialOpenNovedades,
  fixedStaff,
}: {
  initialSettlements: Settlement[];
  employees: Employee[];
  periods: Period[];
  openPeriod: { id: string; start_date: string; end_date: string } | null;
  initialOpenNovedades: OpenNovedad[];
  fixedStaff: FixedPerson[];
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "error" } | null>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualEmployeeId, setManualEmployeeId] = useState("");
  const [manualPeriodId, setManualPeriodId] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualNote, setManualNote] = useState("");

  const [addingNovedadFor, setAddingNovedadFor] = useState<string | null>(null);
  const [novedadConcept, setNovedadConcept] = useState<string>(NOVEDAD_CONCEPTS[0].label);
  const [novedadAmount, setNovedadAmount] = useState("");
  const [novedadNote, setNovedadNote] = useState("");

  // Novedades del corte en curso (antes de cerrar)
  const [showOpenNovedadForm, setShowOpenNovedadForm] = useState(false);
  const [openEmployeeId, setOpenEmployeeId] = useState("");
  const [openConcept, setOpenConcept] = useState<string>(NOVEDAD_CONCEPTS[0].label);
  const [openAmount, setOpenAmount] = useState("");
  const [openNote, setOpenNote] = useState("");

  // Personal fijo
  const [showFixed, setShowFixed] = useState(false);
  const [showRetired, setShowRetired] = useState(false);
  const [baseEdits, setBaseEdits] = useState<Record<string, string>>({});
  const [newFixedName, setNewFixedName] = useState("");
  const [newFixedAmount, setNewFixedAmount] = useState("");
  const [amountEdits, setAmountEdits] = useState<Record<string, string>>({});

  const byPeriod = new Map<string, { label: string; periodId: string; items: Settlement[] }>();
  for (const s of initialSettlements) {
    const key = `${s.period_start}_${s.period_end}`;
    if (!byPeriod.has(key)) {
      byPeriod.set(key, {
        label: `${fmtDateHuman(s.period_start)} – ${fmtDateHuman(s.period_end)}${
          periods.find((p) => p.start_date === s.period_start && p.end_date === s.period_end)?.status === "abierto" ? " · en curso" : ""
        }`,
        periodId: periods.find((p) => p.start_date === s.period_start && p.end_date === s.period_end)?.id || "",
        items: [],
      });
    }
    byPeriod.get(key)!.items.push(s);
  }
  const periodKeys = Array.from(byPeriod.keys());
  const mostRecentKey = periodKeys[0];
  // solo el corte más reciente arranca visible; los anteriores quedan colapsados
  const [expandedPeriods, setExpandedPeriods] = useState<Set<string>>(
    new Set(mostRecentKey ? [mostRecentKey] : [])
  );

  function notify(msg: string, kind: "ok" | "error" = "ok") {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 4500);
  }

  function togglePeriod(key: string) {
    setExpandedPeriods((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function downloadPdf(id: string) {
    window.open(`/api/settlements/${id}/pdf`, "_blank");
    setTimeout(() => router.refresh(), 1200);
  }

  function downloadExcelForPeriod(periodId: string) {
    window.open(`/api/settlements/export?periodId=${periodId}`, "_blank");
  }

  function submitManualSettlement() {
    if (!manualEmployeeId || !manualPeriodId || !manualAmount) {
      notify("Completa colaborador, período y monto.", "error");
      return;
    }
    startTransition(async () => {
      try {
        await createManualSettlement({
          employeeId: manualEmployeeId,
          periodId: manualPeriodId,
          amount: Number(manualAmount),
          note: manualNote,
        });
        notify("Liquidación manual creada.");
        setManualEmployeeId("");
        setManualPeriodId("");
        setManualAmount("");
        setManualNote("");
        setShowManualForm(false);
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo crear la liquidación.", "error");
      }
    });
  }

  function removeManualSettlement(id: string) {
    if (!confirm("¿Eliminar esta liquidación manual? Esta acción no se puede deshacer.")) return;
    startTransition(async () => {
      try {
        await deleteManualSettlement(id);
        notify("Liquidación manual eliminada.");
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo eliminar.", "error");
      }
    });
  }

  function submitNovedad(settlementId: string) {
    if (!novedadAmount) {
      notify("Escribe el monto de la novedad.", "error");
      return;
    }
    startTransition(async () => {
      try {
        await addNovedad({
          settlementId,
          concept: novedadConcept,
          amount: Number(novedadAmount),
          note: novedadNote,
        });
        notify("Novedad agregada.");
        setAddingNovedadFor(null);
        setNovedadAmount("");
        setNovedadNote("");
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo agregar la novedad.", "error");
      }
    });
  }

  function removeNovedad(deductionId: string) {
    if (!confirm("¿Eliminar esta novedad?")) return;
    startTransition(async () => {
      try {
        await deleteDeduction(deductionId);
        notify("Novedad eliminada.");
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo eliminar la novedad.", "error");
      }
    });
  }

  function saveSettlementAmount(id: string) {
    const v = Number(amountEdits[id]);
    if (!v || v <= 0) {
      notify("Escribe un valor mayor a cero.", "error");
      return;
    }
    startTransition(async () => {
      try {
        await updateManualSettlementAmount(id, v);
        notify("Valor actualizado.");
        setAmountEdits((prev) => { const n = { ...prev }; delete n[id]; return n; });
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo actualizar el valor.", "error");
      }
    });
  }

  function saveBase(id: string) {
    const v = Number(baseEdits[id]);
    if (!v || v <= 0) {
      notify("Escribe un valor mayor a cero.", "error");
      return;
    }
    startTransition(async () => {
      try {
        await updateFixedBase(id, v);
        notify("Valor base actualizado (también en el corte en curso si aún no está sellado).");
        setBaseEdits((prev) => { const n = { ...prev }; delete n[id]; return n; });
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo actualizar.", "error");
      }
    });
  }

  function submitNewFixed() {
    if (!newFixedName.trim() || !Number(newFixedAmount)) {
      notify("Escribe el nombre y el valor.", "error");
      return;
    }
    startTransition(async () => {
      try {
        await addFixedPerson(newFixedName, Number(newFixedAmount));
        notify("Persona agregada al personal fijo.");
        setNewFixedName("");
        setNewFixedAmount("");
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo agregar.", "error");
      }
    });
  }

  function toggleFixed(id: string) {
    startTransition(async () => {
      try {
        await toggleFixedActive(id);
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo cambiar el estado.", "error");
      }
    });
  }

  function removeFixed(f: FixedPerson) {
    if (!window.confirm(`¿Eliminar a ${f.name} del personal fijo? Dejará de aparecer en los cortes (su historial pasado se conserva).`)) return;
    startTransition(async () => {
      try {
        const r = await deleteFixedPerson(f.id);
        notify(r.deleted ? `${f.name} eliminada.` : `${f.name} quedó retirada; sus liquidaciones pasadas se conservan.`);
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo eliminar.", "error");
      }
    });
  }

  function addMissingFixed(periodId: string) {
    startTransition(async () => {
      try {
        const n = await addMissingFixedToPeriod(periodId);
        notify(n > 0 ? `Se agregaron ${n} liquidaciones de personal fijo.` : "Todo el personal fijo ya está en este corte.");
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo agregar.", "error");
      }
    });
  }

  function submitOpenNovedad() {
    if (!openEmployeeId || !openAmount) {
      notify("Selecciona el colaborador y escribe el monto.", "error");
      return;
    }
    startTransition(async () => {
      try {
        await addNovedadOpenPeriod({
          employeeId: openEmployeeId,
          concept: openConcept,
          amount: Number(openAmount),
          note: openNote,
        });
        notify("Novedad registrada. Se le asignará a esta persona cuando cierres el corte.");
        setOpenEmployeeId("");
        setOpenAmount("");
        setOpenNote("");
        router.refresh();
      } catch (err: any) {
        notify(err.message || "No se pudo registrar la novedad.", "error");
      }
    });
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-2">
        <div className="text-[15px] font-semibold text-[var(--navy)]">Liquidaciones generadas</div>
        <button
          className="bg-[var(--navy)] text-white rounded-lg px-3.5 py-2 text-[13px] font-semibold"
          onClick={() => setShowManualForm((v) => !v)}
        >
          {showManualForm ? "Cancelar" : "Crear liquidación manual"}
        </button>
      </div>

      {toast && (
        <div className={`rounded-lg px-3.5 py-2.5 text-sm mb-3.5 ${toast.kind === "error" ? "bg-[var(--red-bg)] text-[var(--red)] border border-[#E3BBAB]" : "bg-[var(--green-bg)] text-[var(--green)] border border-[#BFDACB]"}`}>
          {toast.msg}
        </div>
      )}

      {showManualForm && (
        <div className="app-card p-4 mb-4">
          <div className="text-[13.5px] font-semibold text-[var(--navy)] mb-2">Liquidación manual — Prestación de servicios</div>
          <div className="text-xs text-[var(--muted)] mb-3">
            Para colaboradores de salario fijo, independiente de la producción por destajo.
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <select className="in" value={manualEmployeeId} onChange={(e) => setManualEmployeeId(e.target.value)}>
              <option value="">Selecciona colaborador</option>
              {employees.filter((e) => e.active).map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
            <select className="in" value={manualPeriodId} onChange={(e) => setManualPeriodId(e.target.value)}>
              <option value="">Selecciona período</option>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {fmtDateHuman(p.start_date)} – {fmtDateHuman(p.end_date)} {p.status === "abierto" ? "(abierto)" : ""}
                </option>
              ))}
            </select>
            <input type="number" className="in" placeholder="Monto" value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} />
            <input className="in" placeholder="Nota (opcional)" value={manualNote} onChange={(e) => setManualNote(e.target.value)} />
          </div>
          <button className="bg-[var(--navy)] text-white rounded-lg px-4 py-2 text-sm font-semibold mt-3" disabled={isPending} onClick={submitManualSettlement}>
            Crear liquidación
          </button>
        </div>
      )}

      <div className="app-card p-4 mb-4">
        <div className="flex justify-between items-center">
          <div>
            <div className="text-[13.5px] font-semibold text-[var(--navy)]">Personal fijo ({fixedStaff.filter((f) => f.active).length})</div>
            <div className="text-xs text-[var(--muted)] mt-0.5">
              Aparecen siempre en cada corte con su valor base. Cambia el valor base aquí, o edita el valor de un corte puntual dentro de su liquidación.
            </div>
          </div>
          <button className="ghost-btn" onClick={() => setShowFixed((v) => !v)}>{showFixed ? "Ocultar" : "Ver / editar"}</button>
        </div>
        {showFixed && (
          <div className="mt-3 flex flex-col gap-1.5">
            {fixedStaff.filter((f) => f.active || showRetired).map((f) => (
              <div key={f.id} className="flex justify-between items-center gap-2 px-3 py-2 rounded-lg" style={{ background: "#F7F1E3", opacity: f.active ? 1 : 0.55 }}>
                <div className="text-[13px] font-semibold">{f.name}{!f.active && " (inactiva)"}</div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    className="in"
                    style={{ width: 120, height: 34 }}
                    value={baseEdits[f.id] ?? String(f.fixed_salary)}
                    onChange={(e) => setBaseEdits((prev) => ({ ...prev, [f.id]: e.target.value }))}
                  />
                  {baseEdits[f.id] !== undefined && Number(baseEdits[f.id]) !== f.fixed_salary && (
                    <button className="bg-[var(--navy)] text-white rounded-lg px-3 py-1.5 text-[12.5px] font-semibold" disabled={isPending} onClick={() => saveBase(f.id)}>
                      Guardar
                    </button>
                  )}
                  {!f.active && (
                    <button className="ghost-btn" disabled={isPending} onClick={() => toggleFixed(f.id)}>Reactivar</button>
                  )}
                  <button
                    className="ghost-btn"
                    style={{ color: "var(--red)", borderColor: "var(--red)" }}
                    disabled={isPending}
                    onClick={() => removeFixed(f)}
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            ))}
            {fixedStaff.some((f) => !f.active) && (
              <button className="text-xs text-[var(--muted)] underline self-start" onClick={() => setShowRetired((v) => !v)}>
                {showRetired ? "Ocultar retirados" : `Ver retirados (${fixedStaff.filter((f) => !f.active).length})`}
              </button>
            )}
            <div className="grid grid-cols-[1fr_130px_auto] gap-2 mt-2">
              <input className="in" placeholder="Nueva persona fija" value={newFixedName} onChange={(e) => setNewFixedName(e.target.value)} />
              <input type="number" className="in" placeholder="Valor" value={newFixedAmount} onChange={(e) => setNewFixedAmount(e.target.value)} />
              <button className="bg-[var(--navy)] text-white rounded-lg px-3.5 text-[13px] font-semibold" disabled={isPending} onClick={submitNewFixed}>Agregar</button>
            </div>
          </div>
        )}
      </div>

      {openPeriod && (
        <div className="app-card p-4 mb-4">
          <div className="flex justify-between items-center mb-2">
            <div className="text-[13.5px] font-semibold text-[var(--navy)]">
              Novedades del corte en curso ({fmtDateHuman(openPeriod.start_date)} – {fmtDateHuman(openPeriod.end_date)})
            </div>
            <button className="ghost-btn" onClick={() => setShowOpenNovedadForm((v) => !v)}>
              {showOpenNovedadForm ? "Cancelar" : "+ Registrar novedad"}
            </button>
          </div>
          <div className="text-xs text-[var(--muted)] mb-3">
            Regístralas a medida que van surgiendo, sin esperar a que se cierre el corte. Se le
            asignan automáticamente a cada persona cuando cierres el período.
          </div>

          {showOpenNovedadForm && (
            <div className="mb-3 pb-3 border-b border-[var(--card-border)]">
              <div className="grid grid-cols-2 gap-2.5">
                <select className="in" value={openEmployeeId} onChange={(e) => setOpenEmployeeId(e.target.value)}>
                  <option value="">Selecciona colaborador</option>
                  {employees.filter((e) => e.active).map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
                <select className="in" value={openConcept} onChange={(e) => setOpenConcept(e.target.value)}>
                  {NOVEDAD_CONCEPTS.map((c) => (
                    <option key={c.label} value={c.label}>{c.label}</option>
                  ))}
                </select>
                <input type="number" className="in" placeholder="Monto" value={openAmount} onChange={(e) => setOpenAmount(e.target.value)} />
                <input className="in" placeholder="Nota (opcional)" value={openNote} onChange={(e) => setOpenNote(e.target.value)} />
              </div>
              <button className="bg-[var(--navy)] text-white rounded-lg px-4 py-2 text-sm font-semibold mt-3" disabled={isPending} onClick={submitOpenNovedad}>
                Guardar novedad
              </button>
            </div>
          )}

          {initialOpenNovedades.length === 0 ? (
            <div className="text-sm text-[var(--muted)] text-center py-2">Todavía no hay novedades registradas en este corte.</div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {initialOpenNovedades.map((n) => {
                const isPositive = NOVEDAD_CONCEPTS.find((c) => c.label === n.concept)?.sign === 1;
                return (
                  <div key={n.id} className="flex justify-between items-center px-3 py-2 rounded-lg" style={{ background: "#F7F1E3" }}>
                    <div>
                      <div className="text-[13px] font-semibold">{n.employee_name}</div>
                      <div className="text-xs text-[var(--muted)]">{n.concept}{n.note ? ` · ${n.note}` : ""}</div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-[13px] font-semibold" style={{ color: isPositive ? "var(--green)" : "var(--red)" }}>
                        {isPositive ? "+ " : "- "}{fmtCOP(n.amount)}
                      </span>
                      <button className="ghost-btn" onClick={() => removeNovedad(n.id)}>Eliminar</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {byPeriod.size === 0 ? (
        <div className="text-center text-sm text-[var(--muted)] py-6">Todavía no se ha cerrado ningún período.</div>
      ) : (
        Array.from(byPeriod.entries()).map(([key, group]) => {
          const isExpanded = expandedPeriods.has(key);
          const periodTotal = group.items.reduce((s, it) => s + Number(it.net_total ?? it.total), 0);
          return (
            <div key={key} className="app-card p-4 mb-3.5">
              <div className="flex justify-between items-center mb-2 cursor-pointer" onClick={() => togglePeriod(key)}>
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--navy)]">{group.label}</div>
                  {!isExpanded && (
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      {group.items.length} liquidaciones · {fmtCOP(periodTotal)} · toca para ver
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {group.periodId && isExpanded && (
                    <button className="ghost-btn" disabled={isPending} onClick={(e) => { e.stopPropagation(); addMissingFixed(group.periodId); }}>
                      Agregar personal fijo faltante
                    </button>
                  )}
                  {group.periodId && isExpanded && (
                    <button className="ghost-btn" onClick={(e) => { e.stopPropagation(); downloadExcelForPeriod(group.periodId); }}>
                      Descargar Excel de este período
                    </button>
                  )}
                  <button className="ghost-btn" onClick={(e) => { e.stopPropagation(); togglePeriod(key); }}>
                    {isExpanded ? "Ocultar" : "Ver"}
                  </button>
                </div>
              </div>
              {isExpanded &&
                group.items
                  .sort((a, b) => b.total - a.total)
                  .map((s) => {
                    const isOpen = openId === s.id;
                    return (
                      <div key={s.id} className="app-card mb-2.5 overflow-hidden">
                        <div className="flex justify-between items-center px-4 py-3 cursor-pointer" onClick={() => setOpenId(isOpen ? null : s.id)}>
                          <div>
                            <div className="text-sm font-semibold">{s.employee_name}</div>
                            <div className="flex gap-2 mt-0.5">
                              {s.is_manual && <div className="text-[11px] text-[var(--mustard-deep)] font-semibold">Manual · Prestación de servicios</div>}
                              {s.sealed && <div className="text-[11px] text-[var(--green)] font-semibold">Sellada · PDF generado</div>}
                            </div>
                          </div>
                          <div className="font-medium">{fmtCOP(s.net_total ?? s.total)}</div>
                        </div>
                        {isOpen && (
                          <div className="border-t border-[var(--card-border)] px-4 py-3">
                            {s.lines.map((l, i) => (
                              <div key={`${l.operationName}-${i}`} className="grid grid-cols-[1.6fr_1fr_auto] gap-2.5 py-1.5 text-[12.5px]">
                                <div>
                                  {l.operationName}
                                  {(l.garmentName || l.orderNumber) && (
                                    <div className="text-[11px] text-[var(--muted)]">
                                      {l.orderNumber ? `${l.orderNumber} · ` : ""}{l.garmentName}
                                    </div>
                                  )}
                                </div>
                                <div className="text-[var(--muted)]">{l.qty} u × {fmtCOP(l.rate)}</div>
                                <div className="font-medium">{fmtCOP(l.total)}</div>
                              </div>
                            ))}

                            {s.is_manual && !s.sealed && (
                              <div className="flex items-center gap-2 mt-2" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="number"
                                  className="in"
                                  style={{ width: 140, height: 34 }}
                                  placeholder="Nuevo valor"
                                  value={amountEdits[s.id] ?? ""}
                                  onChange={(e) => setAmountEdits((prev) => ({ ...prev, [s.id]: e.target.value }))}
                                />
                                <button className="ghost-btn" disabled={isPending} onClick={() => saveSettlementAmount(s.id)}>
                                  Cambiar valor
                                </button>
                              </div>
                            )}

                            {s.deductions && s.deductions.length > 0 && (
                              <div className="mt-2 pt-2 border-t border-[var(--card-border)]">
                                {s.deductions.map((d: any, i) => {
                                  const isPositive = NOVEDAD_CONCEPTS.find((c) => c.label === d.concept)?.sign === 1;
                                  return (
                                    <div key={i} className="flex justify-between items-center py-1 text-[12.5px]">
                                      <div className="text-[var(--muted)]">{d.concept}{d.note ? ` · ${d.note}` : ""}</div>
                                      <div className="flex items-center gap-2">
                                        <div className="font-medium" style={{ color: isPositive ? "var(--green)" : "var(--red)" }}>
                                          {isPositive ? "+ " : "- "}{fmtCOP(d.amount)}
                                        </div>
                                        {d.id && (
                                          <button
                                            className="text-[11px] underline"
                                            style={{ color: "var(--red)" }}
                                            onClick={(e) => { e.stopPropagation(); removeNovedad(d.id); }}
                                          >
                                            quitar
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                                <div className="flex justify-between pt-1.5 mt-1 border-t border-[var(--card-border)] text-[13px] font-semibold">
                                  <div>Total neto</div>
                                  <div>{fmtCOP(s.net_total ?? s.total)}</div>
                                </div>
                              </div>
                            )}

                            {addingNovedadFor === s.id ? (
                              <div className="mt-3 pt-3 border-t border-[var(--card-border)]">
                                <select className="in" value={novedadConcept} onChange={(e) => setNovedadConcept(e.target.value)}>
                                  {NOVEDAD_CONCEPTS.map((c) => (
                                    <option key={c.label} value={c.label}>{c.label}</option>
                                  ))}
                                </select>
                                <div className="flex gap-2 mt-2">
                                  <input type="number" className="in" placeholder="Monto" value={novedadAmount} onChange={(e) => setNovedadAmount(e.target.value)} />
                                  <input className="in" placeholder="Nota (opcional)" value={novedadNote} onChange={(e) => setNovedadNote(e.target.value)} />
                                </div>
                                <div className="flex gap-2 mt-2">
                                  <button
                                    className="bg-[var(--navy)] text-white rounded-lg px-3.5 py-2 text-[13px] font-semibold"
                                    onClick={(e) => { e.stopPropagation(); submitNovedad(s.id); }}
                                  >
                                    Guardar novedad
                                  </button>
                                  <button className="ghost-btn" onClick={(e) => { e.stopPropagation(); setAddingNovedadFor(null); }}>
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                className="ghost-btn mt-3"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAddingNovedadFor(s.id);
                                  setNovedadConcept(NOVEDAD_CONCEPTS[0].label);
                                  setNovedadAmount("");
                                  setNovedadNote("");
                                }}
                              >
                                + Agregar novedad
                              </button>
                            )}

                            <div className="flex gap-2 mt-3">
                              <button
                                className="flex-1 bg-[var(--navy)] text-white rounded-lg py-2.5 text-sm font-semibold"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  downloadPdf(s.id);
                                }}
                              >
                                {s.sealed ? "Volver a descargar PDF" : "Generar PDF y sellar liquidación"}
                              </button>
                              {s.is_manual && (
                                <button
                                  className="ghost-btn"
                                  style={{ color: "var(--red)", borderColor: "#E3BBAB" }}
                                  onClick={(e) => { e.stopPropagation(); removeManualSettlement(s.id); }}
                                >
                                  Eliminar
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
            </div>
          );
        })
      )}

      <style jsx global>{`
        .in { width: 100%; height: 40px; border-radius: 8px; border: 1px solid var(--card-border); padding: 0 10px; font-size: 14px; }
        .ghost-btn { background: transparent; color: var(--muted); border: 1px solid var(--card-border); border-radius: 7px; padding: 6px 10px; font-size: 12.5px; }
      `}</style>
    </div>
  );
}
