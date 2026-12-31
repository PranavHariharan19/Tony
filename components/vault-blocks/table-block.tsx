"use client";

import { useMemo, useState } from "react";
import {
  sanitizeSafeHttpUrl,
  type TableColumn,
  type TableColumnType,
  type TableRow,
  type VaultTableData,
} from "@/lib/vault-types";

interface TableBlockProps {
  data: VaultTableData;
  onChange: (next: VaultTableData) => void;
  saving?: boolean;
  exportFilename?: string;
}

const COLUMN_TYPES: { value: TableColumnType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "status", label: "Status" },
  { value: "url", label: "URL" },
];

const STATUS_OPTIONS = ["Pending", "In Progress", "Done", "Paid", "Active", "Rejected"];

function statusPillClass(val: string): string {
  switch (val.toLowerCase()) {
    case "done":
    case "paid":
    case "active":
      return "bg-[#00A19B]/15 text-[#00A19B] border-[#00A19B]/30";
    case "in progress":
      return "bg-amber-500/15 text-amber-800 border-amber-500/30";
    case "rejected":
      return "bg-[#D56B68]/15 text-[#D56B68] border-[#D56B68]/30";
    default:
      return "bg-[#17211f]/8 text-[#17211f]/70 border-[#17211f]/12";
  }
}

function escapeCsvCell(value: string): string {
  const safe = value ?? "";
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function TableBlock({
  data,
  onChange,
  saving = false,
  exportFilename = "vault-table",
}: TableBlockProps) {
  const [newColLabel, setNewColLabel] = useState("");
  const [newColType, setNewColType] = useState<TableColumnType>("text");
  const [showColComposer, setShowColComposer] = useState(false);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [sortState, setSortState] = useState<{ colId: string; dir: "asc" | "desc" } | null>(
    null
  );

  const columns = useMemo(() => data.columns ?? [], [data.columns]);
  const rows = useMemo(() => data.rows ?? [], [data.rows]);

  const sortedRows = useMemo(() => {
    if (!sortState) return rows;
    const col = columns.find((c) => c.id === sortState.colId);
    if (!col) return rows;
    const factor = sortState.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = (a.cells[col.id] ?? "").trim();
      const bv = (b.cells[col.id] ?? "").trim();
      if (col.type === "number") {
        const an = Number(av.replace(/,/g, ""));
        const bn = Number(bv.replace(/,/g, ""));
        if (!Number.isNaN(an) && !Number.isNaN(bn)) {
          return (an - bn) * factor;
        }
      }
      return av.localeCompare(bv) * factor;
    });
  }, [columns, rows, sortState]);

  const columnTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const col of columns) {
      if (col.type !== "number" || !col.showTotal) continue;
      let sum = 0;
      for (const row of rows) {
        const raw = (row.cells[col.id] ?? "").replace(/,/g, "").trim();
        const num = Number(raw);
        if (raw && !Number.isNaN(num)) {
          sum += num;
        }
      }
      totals[col.id] = sum;
    }
    return totals;
  }, [columns, rows]);

  const hasAnyTotal = Object.keys(columnTotals).length > 0;

  const handleAddColumn = () => {
    const label = newColLabel.trim();
    if (!label) return;
    const nextCol: TableColumn = {
      id: `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      type: newColType,
      ...(newColType === "number" ? { showTotal: true } : {}),
    };
    onChange({ columns: [...columns, nextCol], rows });
    setNewColLabel("");
    setNewColType("text");
    setShowColComposer(false);
  };

  const handleRenameColumn = (colId: string, label: string) => {
    onChange({
      columns: columns.map((c) => (c.id === colId ? { ...c, label } : c)),
      rows,
    });
  };

  const handleToggleColumnTotal = (colId: string) => {
    onChange({
      columns: columns.map((c) =>
        c.id === colId ? { ...c, showTotal: !c.showTotal } : c
      ),
      rows,
    });
  };

  const handleMoveColumn = (colId: string, dir: -1 | 1) => {
    const idx = columns.findIndex((c) => c.id === colId);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= columns.length) return;
    const copy = [...columns];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    onChange({ columns: copy, rows });
  };

  const handleDeleteColumn = (colId: string) => {
    if (columns.length <= 1) return;
    if (!window.confirm("Delete this column and its cell values?")) return;
    onChange({
      columns: columns.filter((c) => c.id !== colId),
      rows: rows.map((r) => {
        const nextCells = { ...r.cells };
        delete nextCells[colId];
        return { ...r, cells: nextCells };
      }),
    });
  };

  const handleAddRow = () => {
    const cells: Record<string, string> = {};
    for (const c of columns) {
      cells[c.id] = c.type === "status" ? "Pending" : "";
    }
    const nextRow: TableRow = {
      id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      cells,
    };
    onChange({ columns, rows: [...rows, nextRow] });
  };

  const handleCellChange = (rowId: string, colId: string, value: string) => {
    onChange({
      columns,
      rows: rows.map((r) =>
        r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r
      ),
    });
  };

  const handleDeleteRow = (rowId: string) => {
    onChange({ columns, rows: rows.filter((r) => r.id !== rowId) });
  };

  const handleToggleSort = (colId: string) => {
    setSortState((prev) => {
      if (!prev || prev.colId !== colId) return { colId, dir: "asc" };
      if (prev.dir === "asc") return { colId, dir: "desc" };
      return null;
    });
  };

  const handleExportCsv = () => {
    const header = columns.map((c) => escapeCsvCell(c.label)).join(",");
    const body = sortedRows
      .map((r) => columns.map((c) => escapeCsvCell(r.cells[c.id] ?? "")).join(","))
      .join("\n");
    const csv = `${header}\n${body}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportFilename.replace(/[^a-z0-9-_]/gi, "_") || "vault-table"}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleAddRow}
            className="rounded-full bg-[#00A19B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer"
          >
            + Row
          </button>
          <button
            type="button"
            onClick={() => setShowColComposer((prev) => !prev)}
            className="rounded-full border border-[#17211f]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#17211f]/75 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
          >
            + Column
          </button>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="rounded-full border border-[#17211f]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#17211f]/70 hover:text-[#17211f] transition-colors cursor-pointer"
            >
              Export CSV
            </button>
          )}
        </div>
        <div className="text-[11px] font-semibold text-[#17211f]/50">
          {saving ? "Saving…" : `${rows.length} row${rows.length === 1 ? "" : "s"}`}
        </div>
      </div>

      {/* Add Column Form */}
      {showColComposer && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#00A19B]/30 bg-white/90 p-3">
          <input
            type="text"
            value={newColLabel}
            onChange={(e) => setNewColLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddColumn();
              }
            }}
            placeholder="Column name (e.g. Due Date, Company)"
            className="flex-1 min-w-[160px] rounded-xl border border-[#17211f]/15 bg-[#f7f2ea]/60 px-3 py-1.5 text-xs font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none"
          />
          <select
            value={newColType}
            onChange={(e) => setNewColType(e.target.value as TableColumnType)}
            aria-label="Column type"
            className="rounded-xl border border-[#17211f]/15 bg-[#f7f2ea]/60 px-2.5 py-1.5 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none cursor-pointer"
          >
            {COLUMN_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddColumn}
            className="rounded-xl bg-[#00A19B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#008984] cursor-pointer"
          >
            Add
          </button>
        </div>
      )}

      {/* Table Scroll Container */}
      <div className="overflow-x-auto rounded-2xl border border-[#17211f]/12 bg-white/90 shadow-2xs">
        <table className="w-full min-w-[460px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#17211f]/10 bg-[#f7f2ea]/90">
              {columns.map((col, idx) => (
                <th
                  key={col.id}
                  className="px-2.5 py-2 text-left align-top min-w-[130px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    {editingColId === col.id ? (
                      <input
                        autoFocus
                        type="text"
                        value={col.label}
                        onChange={(e) => handleRenameColumn(col.id, e.target.value)}
                        onBlur={() => setEditingColId(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === "Escape") {
                            setEditingColId(null);
                          }
                        }}
                        className="w-full rounded border border-[#00A19B] bg-white px-1.5 py-0.5 text-xs font-bold text-[#17211f] focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleSort(col.id)}
                        onDoubleClick={() => setEditingColId(col.id)}
                        className="inline-flex items-center gap-1 font-bold text-[#17211f] hover:text-[#00A19B] cursor-pointer truncate"
                        title="Click to sort · Double-click to rename"
                      >
                        <span className="truncate">{col.label}</span>
                        {sortState?.colId === col.id && (
                          <span className="text-[#00A19B]">
                            {sortState.dir === "asc" ? "↑" : "↓"}
                          </span>
                        )}
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 shrink-0">
                      {col.type === "number" && (
                        <button
                          type="button"
                          onClick={() => handleToggleColumnTotal(col.id)}
                          className={`rounded px-1 text-[10px] font-bold cursor-pointer ${
                            col.showTotal
                              ? "bg-[#00A19B]/15 text-[#00A19B]"
                              : "text-[#17211f]/35 hover:text-[#17211f]"
                          }`}
                          title="Toggle column sum"
                        >
                          Σ
                        </button>
                      )}
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => handleMoveColumn(col.id, -1)}
                          className="rounded px-0.5 text-[10px] text-[#17211f]/35 hover:text-[#17211f] cursor-pointer"
                          title="Move column left"
                          aria-label={`Move ${col.label} left`}
                        >
                          ‹
                        </button>
                      )}
                      {idx < columns.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleMoveColumn(col.id, 1)}
                          className="rounded px-0.5 text-[10px] text-[#17211f]/35 hover:text-[#17211f] cursor-pointer"
                          title="Move column right"
                          aria-label={`Move ${col.label} right`}
                        >
                          ›
                        </button>
                      )}
                      {columns.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteColumn(col.id)}
                          className="rounded px-0.5 text-[10px] text-[#17211f]/35 hover:text-[#D56B68] cursor-pointer"
                          title="Delete column"
                          aria-label={`Delete ${col.label} column`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                </th>
              ))}
              <th className="w-8 px-1.5 py-2" aria-label="Row actions" />
            </tr>
          </thead>

          <tbody className="divide-y divide-[#17211f]/8">
            {sortedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-4 py-6 text-center text-xs font-medium text-[#17211f]/50"
                >
                  No rows yet. Tap &ldquo;+ Row&rdquo; to start tracking.
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => (
                <tr key={row.id} className="hover:bg-[#f7f2ea]/40 transition-colors">
                  {columns.map((col) => {
                    const value = row.cells[col.id] ?? "";
                    const safeUrl =
                      col.type === "url" ? sanitizeSafeHttpUrl(value) : null;

                    return (
                      <td key={col.id} className="px-2 py-1.5 align-middle">
                        {col.type === "status" ? (
                          <select
                            value={value || "Pending"}
                            onChange={(e) =>
                              handleCellChange(row.id, col.id, e.target.value)
                            }
                            className={`w-full rounded-full border px-2 py-1 text-[11px] font-bold focus:outline-none cursor-pointer ${statusPillClass(
                              value || "Pending"
                            )}`}
                          >
                            {STATUS_OPTIONS.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : col.type === "url" ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="url"
                              value={value}
                              onChange={(e) =>
                                handleCellChange(row.id, col.id, e.target.value)
                              }
                              placeholder="https://..."
                              className="w-full min-w-[90px] rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-[#17211f] focus:border-[#00A19B] focus:bg-white focus:outline-none"
                            />
                            {safeUrl && (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 rounded-full bg-[#00A19B]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white"
                                title="Open URL"
                              >
                                ↗
                              </a>
                            )}
                          </div>
                        ) : (
                          <input
                            type={
                              col.type === "number"
                                ? "number"
                                : col.type === "date"
                                ? "date"
                                : "text"
                            }
                            step={col.type === "number" ? "any" : undefined}
                            value={value}
                            onChange={(e) =>
                              handleCellChange(row.id, col.id, e.target.value)
                            }
                            placeholder="—"
                            className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs font-medium text-[#17211f] focus:border-[#00A19B] focus:bg-white focus:outline-none"
                          />
                        )}
                      </td>
                    );
                  })}
                  <td className="px-1.5 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleDeleteRow(row.id)}
                      aria-label="Delete row"
                      title="Delete row"
                      className="rounded-full p-1 text-[#17211f]/35 hover:bg-[#D56B68]/15 hover:text-[#D56B68] cursor-pointer"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>

          {hasAnyTotal && (
            <tfoot>
              <tr className="border-t border-[#17211f]/12 bg-[#f7f2ea]/80 font-bold text-[#17211f]">
                {columns.map((col, idx) => (
                  <td key={col.id} className="px-3 py-2 text-xs">
                    {col.id in columnTotals
                      ? columnTotals[col.id].toLocaleString("en-IN", {
                          maximumFractionDigits: 2,
                        })
                      : idx === 0
                      ? "Total"
                      : ""}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
