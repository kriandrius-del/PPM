// Services list: filters, bulk actions, booking, chase emails, quick log, QR scanner.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowUpDown, BookOpen, Calendar, CalendarCheck, CalendarPlus, Camera, CheckCircle2, CheckSquare, Copy, FileSpreadsheet, HardHat, LayoutGrid, List, Loader2, Mail, MapPin, MapPinned, MoreHorizontal, PauseCircle, Pencil, Pin, Printer, QrCode, Search, Send, ShieldAlert, ShieldCheck, Square, Tag, UserCheck, Users as UsersIcon, Wrench } from "lucide-react";
import { Badge, CategoryBadge, ConfirmDeleteButton, CustomFieldInputs, EmptyState, ExportButton, Field, Modal, PrimaryButton, Select, SignOffSection, TextArea, TextInput, ToggleButton } from "../components/ui.jsx";
import { ACTIVE_HIDE_MONEY, ACTIVE_CAN_EDIT, ACTIVE_CAN_MANAGE_ASSETS, ACTIVE_CURRENCY_CODE, ACTIVE_USERS, CATEGORY_KEYS, CATEGORY_META, siteInfoText } from "../lib/globals.js";
import { buildChaseEmail, printBulkStickers, printStickers } from "../lib/reports.js";
import { addDays, addMonths, appBaseUrl, orgParam, compressImage, currentBooking, daysUntil, downloadBlob, dueStatus, fmtDate, gbp, isDueThisMonth, isDueWithin30, isOverdueService, loadJsQR, missingRequiredFields, qrImageUrl, relativeDays, replacementYear, uid } from "../lib/utils.js";
import { CONDITION_GRADES, CRITICALITY, MONTH_NAMES } from "../lib/constants.js";
import { buildStyledSheet, excelColour, xlsxBlob } from "../lib/excelTemplate.js";

/* ---------------------------------------------------------
   Devices Tab
--------------------------------------------------------- */
const annualCost = (d) => (Number(d.budgetPerVisit) || 0) * (Number(d.serviceIntervalMonths) > 0 ? 12 / Number(d.serviceIntervalMonths) : Number(d.repeatEveryDays) > 0 ? Math.round(365 / Number(d.repeatEveryDays)) : 1);
export function DevicesTab({ plannedLines = [], yearByDevice = {}, lastVisitByDevice = {}, onCopySite, spares = [], onBookTogether, history = [], onRemindAll, onChaseAll, allSupplierList = [], locationName = "", pinned = [], onTogglePin, onDataHealth, onLibrary, faultsByDevice = {}, onImport, allLocations = [], onCopyTo, onBulkUpdate, allSuppliers = [], archivedDevices = [], onRestore, onBulkLog, onBook, prefs = { dueFilter: "todo", sortBy: "due", cat: "all" }, onPrefs = () => {}, devices, search, setSearch, onAdd, onEdit, onLogService, onAddWork, onDelete, onHistory, searchAllLocations, onToggleSearchAll, locationLabel, chaseDevices = [], supplierById = {}, onChased, currentUserName, onQuickLog, onScan }) {
  const [chaseFocus, setChaseFocus] = useState(null); // null = closed, "all" or a deviceId
  const overdueList = chaseDevices.filter((d) => { const n = daysUntil(d.nextServiceDate); return n !== null && n < 0; });
  const [qrFor, setQrFor] = useState(null);
  const dueFilter = prefs.dueFilter || "todo"; // 'todo' | 'overdue' | 'month' | 'done' | 'all'
  const setDueFilter = (v) => onPrefs({ dueFilter: v });
  const sortBy = prefs.sortBy || "due";
  const catFilter = prefs.cat || "all";
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkMore, setBulkMore] = useState(false);
  const [chaseAllOpen, setChaseAllOpen] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const [bookFor, setBookFor] = useState(null);
  const toggleSel = (id) => setSelected((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id]);
  const catsPresent = CATEGORY_KEYS.filter((k) => devices.some((d) => (d.serviceCategory || "maintenance") === k));
  const nowD = new Date();
  const isFinished = (d) => !d.nextServiceDate && !!d.lastServiceDate; // one-off, nothing left to schedule
  const doneThisMonth = (d) => {
    if (!d.lastServiceDate) return false;
    const dt = new Date(d.lastServiceDate + "T00:00:00");
    return dt.getFullYear() === nowD.getFullYear() && dt.getMonth() === nowD.getMonth();
  };
  // A recurring service counts as done once this month's visit is logged; it drops off
  // "To do" and reappears there automatically when the next month starts.
  const isDone = (d) => isFinished(d) || doneThisMonth(d);
  const byDue = (a, b) => (a.nextServiceDate || "9999").localeCompare(b.nextServiceDate || "9999");
  const sorters = {
    due: byDue,
    name: (a, b) => a.name.localeCompare(b.name),
    category: (a, b) => (CATEGORY_META[a.serviceCategory]?.label || "").localeCompare(CATEGORY_META[b.serviceCategory]?.label || "") || a.name.localeCompare(b.name),
    supplier: (a, b) => (supplierById[a.supplierId]?.name || "~").localeCompare(supplierById[b.supplierId]?.name || "~") || byDue(a, b),
    area: (a, b) => (a.area || "~").localeCompare(b.area || "~") || a.name.localeCompare(b.name),
    cost: (a, b) => annualCost(b) - annualCost(a) || byDue(a, b),
    spent: (a, b) => (yearByDevice[b.id]?.spent || 0) - (yearByDevice[a.id]?.spent || 0) || byDue(a, b),
    criticality: (a, b) => ((CRITICALITY[a.criticality || "normal"]?.rank ?? 2) - (CRITICALITY[b.criticality || "normal"]?.rank ?? 2)) || byDue(a, b),
    condition: (a, b) => (b.condition || "").localeCompare(a.condition || "") || byDue(a, b),
  };
  const mineOnly = !!prefs.mine;
  const groupBy = prefs.groupBy || "none";
  const compact = !!prefs.compact;
  const lastVisitOf = (id) => history.filter((v) => v.deviceId === id && !v.aborted && !v.skipped).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  const groupOf = (d) => groupBy === "area" ? (d.area || "No area") : groupBy === "category" ? (CATEGORY_META[d.serviceCategory]?.label || "Other") : groupBy === "supplier" ? (supplierById[d.supplierId]?.name || "No supplier") : "";
  const tagFilter = prefs.tag || "";
  const allTags = [...new Set(devices.flatMap((d) => d.tags || []))].sort();
  const filteredDevices = (dueFilter === "archived" ? archivedDevices : devices).filter((d) => !mineOnly || d.assignee === currentUserName).filter((d) => !tagFilter || (d.tags || []).includes(tagFilter)).filter((d) => catFilter === "all" || (catFilter === "__nobudget" ? !(Number(d.budgetPerVisit) > 0) : (d.serviceCategory || "maintenance") === catFilter)).filter((d) => {
    if (dueFilter === "all" || dueFilter === "archived") return true;
    if (dueFilter === "done") return isDone(d);
    if (dueFilter === "todo") return !isDone(d);
    const days = daysUntil(d.nextServiceDate);
    if (dueFilter === "overdue") return isOverdueService(d);
    if (dueFilter === "month") return isDueThisMonth(d, nowD);
    if (dueFilter === "soon") return isDueWithin30(d);
    return true;
  }).sort(sorters[sortBy] || byDue);
  return (
    <div>
      {(onQuickLog || onScan) && (
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          {ACTIVE_CAN_EDIT && onQuickLog && (
            <button onClick={onQuickLog} style={{ flex: 2, minHeight: 50, background: "#D97706", color: "var(--on-accent)", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 750, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Camera size={18} /> Quick log visit
            </button>
          )}
          {onScan && (
            <button onClick={onScan} style={{ flex: 1, minHeight: 50, background: "var(--head)", color: "var(--on-accent)", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>
              <QrCode size={18} /> Scan
            </button>
          )}
        </div>
      )}
      <div style={{ position: "relative", marginBottom: 8 }}>
        <Search size={16} color="#8A94A0" style={{ position: "absolute", left: 11, top: 11 }} />
        <TextInput placeholder="Search services, tags, categories…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: "100%", paddingLeft: 34 }} />
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10, cursor: "pointer", fontSize: 12, color: "var(--muted)", fontWeight: 600 }}>
        <input type="checkbox" checked={searchAllLocations} onChange={(e) => onToggleSearchAll(e.target.checked)} style={{ margin: 0 }} />
        Search all locations
      </label>
      {overdueList.length > 0 && (
        <button onClick={() => setChaseFocus("all")} style={{
          width: "100%", display: "flex", alignItems: "center", gap: 10, background: "var(--danger-soft)", border: "1px solid #F3C6C6",
          borderRadius: 10, padding: "10px 12px", marginBottom: 10, cursor: "pointer", fontFamily: "inherit", textAlign: "left",
        }}>
          <ShieldAlert size={16} color="#C53030" style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 12.5, color: "var(--danger)", fontWeight: 650 }}>
            {overdueList.length} job{overdueList.length === 1 ? "" : "s"} not completed on time — tap to chase suppliers
          </span>
          <Mail size={15} color="#9B2C2C" />
        </button>
      )}
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        <ToggleButton active={dueFilter === "todo"} onClick={() => setDueFilter("todo")}>To do ({devices.filter((d) => !isDone(d)).length})</ToggleButton>
        <ToggleButton active={dueFilter === "overdue"} onClick={() => setDueFilter("overdue")}>Overdue ({devices.filter(isOverdueService).length})</ToggleButton>
        <ToggleButton active={dueFilter === "month"} onClick={() => setDueFilter("month")}>Due this month ({devices.filter((d) => isDueThisMonth(d, nowD)).length})</ToggleButton>
        <ToggleButton active={dueFilter === "soon"} onClick={() => setDueFilter("soon")}>Due in 30 days ({devices.filter(isDueWithin30).length})</ToggleButton>
        <ToggleButton active={dueFilter === "done"} onClick={() => setDueFilter("done")}>Done ({devices.filter(isDone).length})</ToggleButton>
        <ToggleButton active={dueFilter === "all"} onClick={() => setDueFilter("all")}>All ({devices.length})</ToggleButton>
        {ACTIVE_USERS.length > 1 && devices.some((d) => d.assignee) && <ToggleButton active={mineOnly} onClick={() => onPrefs({ mine: !mineOnly })}>Mine</ToggleButton>}
        {archivedDevices.length > 0 && <ToggleButton active={dueFilter === "archived"} onClick={() => setDueFilter("archived")}>Archived ({archivedDevices.length})</ToggleButton>}
        {ACTIVE_CAN_EDIT && onBulkLog && dueFilter !== "archived" && (
          <ToggleButton active={selecting} onClick={() => { setSelecting((v) => !v); setSelected([]); }}>{selecting ? "Cancel select" : "Select…"}</ToggleButton>
        )}
      </div>
      {["overdue", "month", "soon"].includes(dueFilter) && (
        <div className="fm-sub" style={{ fontSize: 12, color: "var(--muted)", margin: "-6px 0 8px" }}>
          {dueFilter === "overdue" ? "Services whose next due date has passed." : dueFilter === "month" ? `Services due in ${nowD.toLocaleDateString("en-GB", { month: "long" })} whose visit for this month isn't logged yet.` : `Services due between today and ${fmtDate(addDays(nowD.toISOString().slice(0, 10), 30))} (overdue ones are under Overdue).`}
          {(mineOnly || tagFilter || catFilter !== "all") && " Other filters are on too, so some may be hidden."}
        </div>
      )}
      {dueFilter !== "archived" && !ACTIVE_HIDE_MONEY && (() => { const b = devices.filter((d) => annualCost(d) > 0); if (b.length < 2) return null; const tot = b.reduce((a, d) => a + annualCost(d), 0); return <div style={{ fontSize: 12, color: "var(--muted)", margin: "-4px 0 8px" }}><b style={{ color: "var(--text)", fontFamily: "'IBM Plex Mono', monospace" }}>{gbp(tot).replace(/\.00$/, "")}</b> a year across {b.length} budgeted service{b.length === 1 ? "" : "s"}{devices.length > b.length ? ` · ${devices.length - b.length} with no budget` : ""}</div>; })()}
      {ACTIVE_CAN_EDIT && onBookTogether && dueFilter !== "archived" && (() => { const g = {}; devices.forEach((d) => { const n = daysUntil(d.nextServiceDate); if (d.supplierId && n !== null && n <= 45 && !currentBooking(d)) g[d.supplierId] = (g[d.supplierId] || 0) + 1; }); return Object.values(g).some((n) => n >= 2) ? (
        <button onClick={onBookTogether} style={{ width: "100%", marginTop: -6, marginBottom: 10, background: "var(--ok-soft)", color: "var(--ok)", border: "none", borderRadius: 9, padding: "8px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <CalendarCheck size={14} /> Book a supplier's due visits together on one day
        </button>
      ) : null; })()}
      {ACTIVE_CAN_EDIT && onChaseAll && (() => { const od = devices.filter((d) => { const n = daysUntil(d.nextServiceDate); return n !== null && n < 0 && d.supplierId; }); return od.length > 1 ? (
        <button onClick={() => setChaseAllOpen(true)} style={{ width: "100%", marginTop: -6, marginBottom: 10, background: "var(--danger-soft)", color: "var(--danger)", border: "none", borderRadius: 9, padding: "8px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <Mail size={14} /> Chase all {od.length} overdue — one email per supplier
        </button>
      ) : null; })()}
      {ACTIVE_CAN_EDIT && onRemindAll && dueFilter !== "archived" && devices.some((d) => { const n = daysUntil(d.nextServiceDate); return n !== null && n >= 0 && n <= 14 && d.supplierId; }) && (
        <button onClick={() => setRemindOpen(true)} style={{ width: "100%", marginTop: -4, marginBottom: 10, background: "var(--accent-soft)", color: "var(--accent)", border: "none", borderRadius: 9, padding: "8px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <Send size={14} /> Remind suppliers of visits due in the next 14 days
        </button>
      )}
      {remindOpen && <ChaseAllModal mode="remind" devices={devices} suppliers={allSupplierList} locationName={locationName} userName={currentUserName} onClose={() => setRemindOpen(false)} onSent={() => {}} />}
      {chaseAllOpen && <ChaseAllModal devices={devices} suppliers={allSupplierList} locationName={locationName} userName={currentUserName} onClose={() => setChaseAllOpen(false)} onSent={(ids, sid) => onChaseAll(ids, sid)} />}
      <div style={{ display: "flex", gap: 8, marginTop: -6, marginBottom: 14 }}>
        <label style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "0 8px" }}>
          <ArrowUpDown size={13} color="#8A94A0" />
          <select value={sortBy} onChange={(e) => onPrefs({ sortBy: e.target.value })} style={{ flex: 1, border: "none", background: "none", fontSize: 12.5, padding: "7px 0", fontFamily: "inherit", color: "var(--text)", outline: "none" }}>
            <option value="due">Sort: next due first</option>
            <option value="name">Sort: name A–Z</option>
            <option value="category">Sort: category</option>
            <option value="supplier">Sort: supplier</option>
            <option value="area">Sort: area / room</option>
            <option value="criticality">Sort: most critical first</option>
            {!ACTIVE_HIDE_MONEY && <option value="cost">Sort: highest yearly budget first</option>}
            {!ACTIVE_HIDE_MONEY && <option value="spent">Sort: most spent this year</option>}
            <option value="condition">Sort: worst condition first</option>
          </select>
        </label>
        <select value={groupBy} onChange={(e) => onPrefs({ groupBy: e.target.value })} style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 8, background: groupBy !== "none" ? "var(--accent-soft)" : "var(--card)", fontSize: 12.5, padding: "7px 8px", fontFamily: "inherit", color: "var(--text)", outline: "none" }}>
          <option value="none">No grouping</option><option value="area">Group by area</option><option value="category">Group by category</option><option value="supplier">Group by supplier</option>
        </select>
        <button onClick={() => onPrefs({ compact: !compact })} title={compact ? "Card view" : "Compact list"} style={{ border: "1px solid var(--border)", borderRadius: 8, background: compact ? "var(--accent-soft)" : "var(--card)", padding: "0 10px", cursor: "pointer", display: "flex", alignItems: "center" }}>{compact ? <LayoutGrid size={15} color="var(--text-2)" /> : <List size={15} color="var(--text-2)" />}</button>
        {allTags.length > 0 && (
          <select value={tagFilter} onChange={(e) => onPrefs({ tag: e.target.value })} style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 8, background: tagFilter ? "var(--accent-soft)" : "var(--card)", fontSize: 12.5, padding: "7px 8px", fontFamily: "inherit", color: "var(--text)", outline: "none" }}>
            <option value="">All tags</option>
            {allTags.map((t) => <option key={t} value={t}>#{t}</option>)}
          </select>
        )}
        {catsPresent.length > 1 && (
          <select value={catFilter} onChange={(e) => onPrefs({ cat: e.target.value })} style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 8, background: catFilter === "all" ? "var(--card)" : "var(--accent-soft)", fontSize: 12.5, padding: "7px 8px", fontFamily: "inherit", color: "var(--text)", outline: "none" }}>
            <option value="all">All categories</option>
            {!ACTIVE_HIDE_MONEY && <option value="__nobudget">No budget set ({devices.filter((d) => !(Number(d.budgetPerVisit) > 0)).length})</option>}
            {catsPresent.map((k) => <option key={k} value={k}>{CATEGORY_META[k].label}</option>)}
          </select>
        )}
      </div>
      {devices.length === 0 ? (
        <EmptyState icon={Wrench} title="No services yet" body="Add the equipment or service you maintain at this location to start its history." actionLabel={ACTIVE_CAN_EDIT && ACTIVE_CAN_MANAGE_ASSETS && onAdd ? "Add a service" : undefined} onAction={onAdd || undefined} />
      ) : filteredDevices.length === 0 ? (
        <EmptyState icon={Wrench} title={dueFilter === "done" ? "Nothing done this month yet" : dueFilter === "todo" ? "All done for this month" : "Nothing matches this filter"} body={dueFilter === "done" ? "Services show here once this month's visit is logged, plus finished one-off jobs." : dueFilter === "todo" ? "Every service has had its visit logged this month. Tap Done or All to see them." : "Try a different filter or clear it to see everything."} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(groupBy !== "none" ? [...filteredDevices].sort((a, b) => groupOf(a).localeCompare(groupOf(b))) : filteredDevices).map((d, di, arr) => {
            const status = dueStatus(d.nextServiceDate, !!d.lastServiceDate);
            const heading = groupBy !== "none" && (di === 0 || groupOf(arr[di - 1]) !== groupOf(d)) ? <div key={`h-${groupOf(d)}`} style={{ fontSize: 12, fontWeight: 750, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: di ? "10px 0 0" : 0 }}>{groupOf(d)} <span style={{ fontWeight: 600 }}>({arr.filter((x) => groupOf(x) === groupOf(d)).length})</span></div> : null;
            const lv = lastVisitOf(d.id); const lvFails = lv ? (lv.checklistResults || []).filter((r) => r.result === "fail").length : 0;
            if (compact) return (
              <Fragment key={d.id}>{heading}
                <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 10px" }}>
                  {selecting && <button onClick={() => toggleSel(d.id)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex" }}>{selected.includes(d.id) ? <CheckSquare size={18} color="#2B4562" /> : <Square size={18} color="#A3ABB4" />}</button>}
                  <span style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, background: status.key === "overdue" ? "var(--danger)" : status.key === "soon" ? "var(--warn)" : "var(--ok)" }} />
                  <button onClick={() => onHistory(d.id)} style={{ flex: 1, minWidth: 0, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontFamily: "inherit", color: "var(--text)" }}>
                    <div style={{ fontSize: 13.5, fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.name}</div>
                    <div style={{ fontSize: 11.3, color: "var(--faint)" }}>{d.nextServiceDate ? `Next ${fmtDate(d.nextServiceDate)}` : "No date"}{d.area ? ` · ${d.area}` : ""}</div>
                  </button>
                  {ACTIVE_CAN_EDIT && <button onClick={() => onLogService(d.id)} style={{ background: "var(--accent)", color: "var(--on-accent)", border: "none", borderRadius: 8, padding: "6px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}>Log</button>}
                </div>
              </Fragment>
            );
            return (
              <Fragment key={d.id}>{heading}
              <div style={{ background: "var(--card)", borderRadius: 12, padding: 14, border: "1px solid var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  {selecting && (
                    <button onClick={() => toggleSel(d.id)} title="Select" style={{ background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex", marginTop: 1 }}>
                      {selected.includes(d.id) ? <CheckSquare size={20} color="#2B4562" /> : <Square size={20} color="#A3ABB4" />}
                    </button>
                  )}
                  {d.photo && <img src={d.photo} alt="" onClick={() => onHistory(d.id)} style={{ width: 44, height: 44, borderRadius: 8, objectFit: "cover", flexShrink: 0, border: "1px solid var(--border)", cursor: "pointer" }} />}
                  <button onClick={() => selecting ? toggleSel(d.id) : onEdit(d)} style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontFamily: "inherit", flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{d.name}</div>
                    {(d.area || d.assignee) && <div style={{ fontSize: 11.5, color: "var(--muted)", fontWeight: 600, marginTop: 1, display: "flex", alignItems: "center", gap: 8 }}>
                      {d.area && <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}><MapPin size={11} /> {d.area}</span>}
                      {d.assignee && <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: d.assignee === currentUserName ? "#2B6CB0" : "var(--muted)" }}><UserCheck size={11} /> {d.assignee === currentUserName ? "You" : d.assignee}</span>}
                    </div>}
                    {searchAllLocations && (
                      <div style={{ fontSize: 11, color: "#D97706", fontWeight: 650, marginTop: 2 }}>{locationLabel(d)}</div>
                    )}
                    <div style={{ fontSize: 12.5, color: "var(--faint)", display: "flex", gap: 10, marginTop: 3, flexWrap: "wrap" }}>
                      {d.assetTag && <span style={{ fontFamily: "'IBM Plex Mono', monospace" }}>#{d.assetTag}</span>}
                      {(() => { const lv = (lastVisitByDevice || {})[d.id]; const f = (lv?.checklistResults || []).filter((x) => x.result === "fail").length; return f ? <span style={{ color: "var(--danger)", fontWeight: 700 }}>{f} failed check{f === 1 ? "" : "s"} last visit</span> : null; })()}
                      {(() => { const y = yearByDevice[d.id]; if (ACTIVE_HIDE_MONEY || !y || !(y.planned + y.spent > 0)) return null; const over = y.spent > y.planned + y.spentPlanned && y.planned > 0; return <span title={`This year: ${gbp(y.spent)} spent, ${gbp(y.planned)} still planned`} style={{ fontFamily: "'IBM Plex Mono', monospace", color: over ? "var(--danger)" : "var(--muted)" }}>{gbp(y.spent).replace(/\.00$/, "")} spent · {gbp(y.planned).replace(/\.00$/, "")} to come</span>; })()}
                      {!ACTIVE_HIDE_MONEY && Number(d.upliftPct) > 0 && Number(d.upliftMonth) > 0 && (() => { const t0 = new Date().toISOString().slice(0, 10); let r = `${t0.slice(0, 4)}-${String(d.upliftMonth).padStart(2, "0")}-01`; if (r <= t0) r = `${Number(t0.slice(0, 4)) + 1}-${String(d.upliftMonth).padStart(2, "0")}-01`; const n = daysUntil(r); return n <= 60 ? <span style={{ color: "var(--warn)", fontWeight: 650 }}>+{d.upliftPct}% from {fmtDate(r)}</span> : null; })()}
                      {annualCost(d) > 0 && !ACTIVE_HIDE_MONEY && <span title="Budget per year (budget per visit × visits a year)" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{gbp(annualCost(d)).replace(/\.00$/, "")}/yr</span>}
                      {d.category && <span style={{ display: "flex", alignItems: "center", gap: 3 }}><Tag size={11} />{d.category}</span>}
                      {d.budgetPerVisit && !ACTIVE_HIDE_MONEY ? <span>{gbp(d.budgetPerVisit)}/visit budget</span> : null}
                    </div>
                    {(faultsByDevice[d.id] >= 3 || (d.pausedUntil && d.pausedUntil >= new Date().toISOString().slice(0, 10)) || d.certRequired || d.condition || (d.criticality && d.criticality !== "normal") || d.tags?.length > 0) && (
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6 }}>
                        {d.pausedUntil && d.pausedUntil >= new Date().toISOString().slice(0, 10) && <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--muted)", background: "var(--card-hi)", borderRadius: 5, padding: "2px 6px", display: "inline-flex", alignItems: "center", gap: 3 }}><PauseCircle size={10} /> Paused until {fmtDate(d.pausedUntil)}</span>}
                        {faultsByDevice[d.id] >= 3 && <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--danger)", background: "var(--danger-soft)", borderRadius: 5, padding: "2px 6px" }}>{faultsByDevice[d.id]} faults in 12 mo</span>}
                        {d.criticality && d.criticality !== "normal" && <span style={{ fontSize: 10.5, fontWeight: 700, color: CRITICALITY[d.criticality].color, background: "var(--card)", border: `1px solid ${CRITICALITY[d.criticality].color}`, borderRadius: 5, padding: "1px 6px" }}>{CRITICALITY[d.criticality].label}</span>}
                        {CONDITION_GRADES[d.condition] && <span style={{ fontSize: 10.5, fontWeight: 700, color: CONDITION_GRADES[d.condition].color, background: CONDITION_GRADES[d.condition].bg, borderRadius: 5, padding: "2px 6px" }}>Condition {d.condition}</span>}
                        {(d.tags || []).map((t) => <span key={t} style={{ fontSize: 10.5, fontWeight: 600, color: "var(--muted)", background: "var(--card-hi)", borderRadius: 5, padding: "2px 6px" }}>#{t}</span>)}
                        {d.certRequired && <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--accent)", background: "var(--accent-soft)", borderRadius: 5, padding: "2px 6px" }}>Certificate required</span>}
                      </div>
                    )}
                    {(d.ramsRequired || d.permits?.length > 0 || (replacementYear(d) && replacementYear(d) <= new Date().getFullYear() + 1)) && (
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 6 }}>
                        {d.ramsRequired && <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--warn)", background: "var(--warn-soft)", borderRadius: 5, padding: "2px 6px" }}>RAMS</span>}
                        {(d.permits || []).map((p) => <span key={p} style={{ fontSize: 10.5, fontWeight: 700, color: "var(--danger)", background: "var(--danger-soft)", borderRadius: 5, padding: "2px 6px", display: "inline-flex", alignItems: "center", gap: 3 }}><HardHat size={10} /> {p}</span>)}
                        {replacementYear(d) && replacementYear(d) <= new Date().getFullYear() + 1 && <span style={{ fontSize: 10.5, fontWeight: 700, color: "#5B21B6", background: "#EFE9FB", borderRadius: 5, padding: "2px 6px" }}>Replace {replacementYear(d)}</span>}
                      </div>
                    )}
                  </button>
                  <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                    <button onClick={() => setQrFor(d)} title="QR stickers" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                      <QrCode size={15} color="#8A94A0" />
                    </button>
                    {onTogglePin && <button onClick={() => onTogglePin(d.id)} title={pinned.includes(d.id) ? "Unpin from Home" : "Pin to Home"} style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}><Pin size={14} color={pinned.includes(d.id) ? "#D97706" : "#C0C6CC"} fill={pinned.includes(d.id) ? "#D97706" : "none"} /></button>}
                    {ACTIVE_CAN_EDIT && ACTIVE_CAN_MANAGE_ASSETS && (
                      <button onClick={() => onEdit(d)} aria-label={`Edit ${d.name}`} title="Edit" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                        <Pencil size={15} color="#8A94A0" />
                      </button>
                    )}
                    {ACTIVE_CAN_MANAGE_ASSETS && onDelete && <ConfirmDeleteButton onConfirm={() => onDelete(d.id)} />}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10, flexWrap: "wrap", gap: 6 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {doneThisMonth(d) && !isFinished(d) ? <Badge tone="ok">✓ Done {fmtDate(d.lastServiceDate)}</Badge> : <Badge tone={status.tone}>{status.label}</Badge>}
                    <CategoryBadge category={d.serviceCategory} subCategory={d.subCategory} />
                  </div>
                  <span style={{ fontSize: 12, color: "var(--faint)", display: "flex", alignItems: "center", gap: 8 }}>
                    {lv && <span style={{ color: lvFails ? "var(--danger)" : "var(--ok)", fontWeight: 650 }}>{lvFails ? `✗ ${lvFails} failed` : "✓ checks passed"} {fmtDate(lv.date)}{lv.verifiedBy ? " · verified" : ""}</span>}
                    {d.archived ? <span>Archived {d.archivedAt ? fmtDate(d.archivedAt.slice(0, 10)) : ""}</span> : <>Next: {fmtDate(d.nextServiceDate)}</>}
                    {!d.archived && d.nextServiceDate && onBook && ACTIVE_CAN_EDIT && (() => {
                      const b = currentBooking(d); const n = daysUntil(d.nextServiceDate);
                      if (!b && (n === null || n > 30)) return null;
                      const style = b ? (b.status === "confirmed" ? { bg: "#EAF4EE", fg: "#2F6B4A" } : { bg: "#EAF1F8", fg: "#2B4562" }) : { bg: "#EEF0F2", fg: "#5B6672" };
                      return (
                        <button onClick={() => setBookFor(d)} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: style.bg, color: style.fg, border: "none", borderRadius: 6, padding: "3px 7px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                          <CalendarCheck size={11} /> {b ? `${b.status === "confirmed" ? "Confirmed" : "Booked"}${b.date ? ` ${fmtDate(b.date)}` : ""}${b.time ? ` ${b.time}` : ""}` : "Not booked"}
                        </button>
                      );
                    })()}
                    {daysUntil(d.nextServiceDate) !== null && daysUntil(d.nextServiceDate) < 0 && (
                      <button onClick={() => setChaseFocus(d.id)} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#C53030", color: "var(--on-accent)", border: "none", borderRadius: 6, padding: "3px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                        <Mail size={11} /> Chase
                      </button>
                    )}
                  </span>
                </div>
                {d.chaseLog && d.chaseLog.length > 0 && daysUntil(d.nextServiceDate) !== null && daysUntil(d.nextServiceDate) < 0 && (
                  <div style={{ fontSize: 11, color: "var(--danger)", marginTop: 6 }}>
                    Chased {d.chaseLog.length}× · last {relativeDays(d.chaseLog[d.chaseLog.length - 1].at)} by {d.chaseLog[d.chaseLog.length - 1].by}
                  </div>
                )}
                {d.archived ? (
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  {ACTIVE_CAN_EDIT && ACTIVE_CAN_MANAGE_ASSETS && onRestore && <button onClick={() => onRestore(d.id)} style={{ flex: 1, background: "var(--accent)", color: "var(--on-accent)", border: "none", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}><ArchiveRestore size={13} /> Restore</button>}
                  <button onClick={() => onHistory(d.id)} style={{ flex: 1, background: "var(--card-hi)", color: "var(--accent)", border: "none", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>History</button>
                </div>
                ) : selecting ? null : (
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  {ACTIVE_CAN_EDIT && <button onClick={() => onLogService(d.id)} style={{ flex: 1, background: "var(--accent)", color: "var(--on-accent)", border: "none", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Log visit</button>}
                  <button onClick={() => onHistory(d.id)} style={{ flex: 1, background: "var(--card-hi)", color: "var(--accent)", border: "none", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>History</button>
                  {ACTIVE_CAN_EDIT && <button onClick={() => onAddWork(d.id)} style={{ flex: 1, background: "#F5F1E8", color: "var(--warn)", border: "1px solid #E6D9BC", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Extra work</button>}
                </div>
                )}
              </div>
              </Fragment>
            );
          })}
        </div>
      )}
      {chaseFocus && (
        <ChaseModal devices={chaseFocus === "all" ? overdueList : overdueList.filter((d) => d.id === chaseFocus || (d.supplierId && d.supplierId === (chaseDevices.find((x) => x.id === chaseFocus)?.supplierId)))}
          supplierById={supplierById} locationLabel={locationLabel} currentUserName={currentUserName}
          onChased={onChased} onClose={() => setChaseFocus(null)} />
      )}
      {selecting && (
        <div style={{ position: "fixed", bottom: 86, left: "50%", transform: "translateX(-50%)", width: "min(420px, calc(100vw - 32px))", background: "var(--head)", borderRadius: 14, padding: 10, display: "flex", alignItems: "center", gap: 8, zIndex: 40, boxShadow: "0 8px 24px rgba(0,0,0,0.3)" }}>
          <span style={{ color: "#fff", fontSize: 12.5, fontWeight: 650, flex: 1, paddingLeft: 4 }}>{selected.length} selected</span>
          <button onClick={() => setSelected(selected.length === filteredDevices.length ? [] : filteredDevices.map((d) => d.id))} style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: 8, padding: "8px 10px", fontSize: 12, fontWeight: 650, cursor: "pointer", fontFamily: "inherit" }}>{selected.length === filteredDevices.length ? "None" : "All"}</button>
          {onBulkUpdate && <button disabled={!selected.length} onClick={() => setBulkMore(true)} title="More actions" style={{ background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: 8, padding: "8px 9px", cursor: selected.length ? "pointer" : "default", display: "flex" }}><MoreHorizontal size={16} /></button>}
          <button disabled={!selected.length} onClick={() => setBulkOpen(true)} style={{ background: selected.length ? "#D97706" : "#5B6672", color: "var(--on-accent)", border: "none", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, fontWeight: 700, cursor: selected.length ? "pointer" : "default", fontFamily: "inherit" }}>Log visits</button>
        </div>
      )}
      {bulkOpen && (
        <BulkLogModal devices={[...devices, ...archivedDevices].filter((d) => selected.includes(d.id))} defaultTech={currentUserName || ""} onClose={() => setBulkOpen(false)}
          onSave={(opts) => { onBulkLog(selected, opts); setBulkOpen(false); setSelecting(false); setSelected([]); }} />
      )}
      {ACTIVE_CAN_EDIT && ACTIVE_CAN_MANAGE_ASSETS && onImport && dueFilter !== "archived" && (<>
        {onCopySite && ACTIVE_CAN_EDIT && <button onClick={onCopySite} style={{ background: "none", border: "1px dashed #C7D0DA", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, fontWeight: 650, color: "var(--accent)", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, width: "100%", marginBottom: 6 }}><Copy size={14} /> Copy services from another site</button>}
          <button onClick={onImport} style={{ width: "100%", marginTop: 14, background: "none", border: "1px dashed var(--border-strong)", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, fontWeight: 650, color: "var(--accent)", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <FileSpreadsheet size={14} /> Import services from a spreadsheet
        </button>
      </>)}
      {ACTIVE_CAN_EDIT && ACTIVE_CAN_MANAGE_ASSETS && onLibrary && dueFilter !== "archived" && (
        <button onClick={onLibrary} style={{ width: "100%", marginTop: 8, background: "none", border: "1px dashed var(--border-strong)", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, fontWeight: 650, color: "var(--accent)", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <BookOpen size={14} /> Add several from the service library
        </button>
      )}
      {devices.length > 0 && dueFilter !== "archived" && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 8 }}>
          <button onClick={async () => { const rows = devices.map((d) => [d.name, CATEGORY_META[d.serviceCategory]?.label || "", d.area || "", supplierById[d.supplierId]?.name || "", Number(d.serviceIntervalMonths) || null, d.lastServiceDate ? new Date(d.lastServiceDate + "T00:00:00") : null, d.nextServiceDate ? new Date(d.nextServiceDate + "T00:00:00") : null, Number(d.budgetPerVisit) || null, CRITICALITY[d.criticality || "normal"]?.label || "", d.condition || "", d.assetTag || "", d.manufacturer || "", d.model || "", d.serialNumber || ""]);
            const buf = await buildStyledSheet({ title: "Services register", subtitle: `${locationName} · ${new Date().toLocaleDateString("en-GB")} · ${devices.length} services`, sheetName: "Services", headers: ["Service", "Category", "Area / room", "Supplier", "Interval (months)", "Last visit", "Next due", "Budget per visit", "Criticality", "Condition", "Asset tag", "Make", "Model", "Serial"], rows, widths: [34, 16, 18, 24, 12, 13, 13, 14, 12, 10, 12, 14, 14, 16], numFmts: { 5: "dd/mm/yyyy", 6: "dd/mm/yyyy", 7: "£#,##0.00" },
              cellStyle: (c, v, ri, ci) => { if (ci === 6 && v instanceof Date && v < new Date()) excelColour(c, "FBEAEA", "C53030"); if (ci === 8 && v === "Critical") c.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFC53030" } }; } });
            downloadBlob(xlsxBlob(buf), "services-register.xlsx"); }} style={{ background: "var(--ok-soft)", color: "var(--ok)", border: "none", borderRadius: 8, padding: "7px 11px", fontSize: 12, fontWeight: 650, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 6, marginRight: 6 }}><FileSpreadsheet size={13} /> Excel</button>
          <ExportButton label="Export services register (CSV)" filename="services-register.csv" rows={[["Service", "Category", "Area", "Asset tag", "Make", "Model", "Serial", "Supplier", "Interval (months)", "Last visit", "Next due", "Budget per visit", "Condition", "Criticality", "Tags", "Responsible", "Installed", "Warranty ends", "Replacement year"], ...devices.map((d) => [d.name, CATEGORY_META[d.serviceCategory]?.label || "", d.area || "", d.assetTag || "", d.manufacturer || "", d.model || "", d.serialNumber || "", supplierById[d.supplierId]?.name || "", d.serviceIntervalMonths || "", d.lastServiceDate || "", d.nextServiceDate || "", d.budgetPerVisit || "", d.condition || "", d.criticality || "normal", (d.tags || []).join("; "), d.assignee || "", d.installDate || "", d.warrantyEnd || "", replacementYear(d) || ""])]} />
        </div>
      )}
      {onDataHealth && dueFilter !== "archived" && devices.length > 0 && (
        <button onClick={onDataHealth} style={{ width: "100%", marginTop: 8, background: "none", border: "none", padding: "8px 12px", fontSize: 12, fontWeight: 650, color: "var(--muted)", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <ShieldCheck size={13} /> Check data quality
        </button>
      )}
      {bulkMore && (
        <BulkActionsModal plannedLines={plannedLines.filter((l) => selected.includes(l.deviceId))} locations={allLocations} count={selected.length} suppliers={allSuppliers} areas={[...new Set(devices.map((d) => d.area).filter(Boolean))].sort()} onClose={() => setBulkMore(false)}
          onApply={(action, value) => {
            if (action === "qr") printBulkStickers([...devices, ...archivedDevices].filter((d) => selected.includes(d.id)), locationLabel);
            else if (action === "copy") onCopyTo?.(selected, value);
            else onBulkUpdate(selected, action, value);
            setBulkMore(false); setSelecting(false); setSelected([]);
          }} />
      )}
      {bookFor && <BookingModal supplier={supplierById[bookFor.supplierId]} locationName={locationName} device={bookFor} onClose={() => setBookFor(null)} onSave={(b) => { onBook(bookFor.id, b); setBookFor(null); }} />}
      {qrFor && <ServiceQrModal device={qrFor} locationLabel={locationLabel(qrFor)} onClose={() => setQrFor(null)} />}
    </div>
  );
}

export function ServiceQrModal({ device, locationLabel, onClose }) {
  const base = appBaseUrl();
  const stickers = [
    { key: "request", title: "Report a problem", url: `${base}?request=${device.id}${orgParam()}`, hint: "Scan with your phone camera — no login needed" },
    { key: "service", title: "Staff: service record", url: `${base}?service=${device.id}`, hint: "Opens history & Log visit" },
  ];
  const [printBlocked, setPrintBlocked] = useState(false);
  return (
    <Modal title={`QR stickers — ${device.name}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Print these and stick them on or near the asset. Anyone can scan the first one to report an issue; the second takes staff straight to this service's record.</div>
        <div style={{ display: "flex", gap: 10 }}>
          {stickers.map((s) => (
            <div key={s.key} style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 10, padding: 10, textAlign: "center", background: "var(--card)" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>{s.title}</div>
              <img src={qrImageUrl(s.url, 220)} alt={s.title} style={{ width: "100%", maxWidth: 150, aspectRatio: "1", display: "block", margin: "0 auto" }} />
              <div style={{ fontSize: 10, color: "var(--faint)", marginTop: 6, wordBreak: "break-all" }}>{s.url}</div>
            </div>
          ))}
        </div>
        <PrimaryButton onClick={() => setPrintBlocked(!printStickers(device, locationLabel, stickers))}><Printer size={15} /> Print stickers</PrimaryButton>
        {printBlocked && <div style={{ fontSize: 11.5, color: "var(--danger)" }}>Your browser blocked the print window — allow pop-ups for this site, or long-press / right-click the codes above to save them.</div>}
        <div style={{ fontSize: 10.5, color: "var(--faint)" }}>QR images are generated by api.qrserver.com from the link shown — the link only contains this service's ID. Stickers work on your deployed (Vercel) site; links from inside the Claude preview won't open for other people.</div>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   Bulk log visits
--------------------------------------------------------- */
export function BulkLogModal({ devices, defaultTech, onClose, onSave }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [technician, setTechnician] = useState("");
  const [notes, setNotes] = useState("");
  const [useBudgetCost, setUseBudgetCost] = useState(!ACTIVE_HIDE_MONEY);
  const total = devices.reduce((t, d) => t + (Number(d.budgetPerVisit) || 0), 0);
  return (
    <Modal title={`Log ${devices.length} visit${devices.length === 1 ? "" : "s"}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 12, color: "var(--muted)", background: "var(--card-hi)", borderRadius: 9, padding: "8px 10px", maxHeight: 110, overflowY: "auto" }}>
          {devices.map((d) => d.name).join(" · ")}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Field label="Visit date"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Technician"><TextInput value={technician} onChange={(e) => setTechnician(e.target.value)} placeholder={defaultTech || "Name"} /></Field>
        </div>
        <Field label="Notes (applied to every visit)"><TextArea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Weekly clean completed" /></Field>
        {!ACTIVE_HIDE_MONEY && <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 600, color: "var(--text-2)", cursor: "pointer" }}>
          <input type="checkbox" checked={useBudgetCost} onChange={(e) => setUseBudgetCost(e.target.checked)} style={{ margin: 0 }} />
          Record each service's budget per visit as its cost{total ? ` (${gbp(total)} total)` : ""}
        </label>}
        <div style={{ fontSize: 11, color: "var(--faint)" }}>Each service moves on to its next due date. Checklists, photos and signatures can be added afterwards by editing a visit.</div>
        <PrimaryButton onClick={() => date && onSave({ date, technician: technician.trim(), notes: notes.trim(), useBudgetCost: useBudgetCost && !ACTIVE_HIDE_MONEY })}><CheckCircle2 size={15} /> Log {devices.length} visit{devices.length === 1 ? "" : "s"}</PrimaryButton>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   Booking the next visit with the supplier
--------------------------------------------------------- */
export function BookingModal({ supplier = null, locationName = "", device, onClose, onSave }) {
  const b = currentBooking(device);
  const [status, setStatus] = useState(b?.status || "booked");
  const [date, setDate] = useState(b?.date || device.nextServiceDate || "");
  const [time, setTime] = useState(b?.time || "");
  const [ref, setRef] = useState(b?.ref || "");
  const [mailNote, setMailNote] = useState("");
  return (
    <Modal title={`Book visit — ${device.name}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>Due {fmtDate(device.nextServiceDate)}. The booking resets automatically once this visit is logged.</div>
        <div style={{ display: "flex", gap: 6 }}>
          <ToggleButton active={status === "booked"} onClick={() => setStatus("booked")}>Requested / booked</ToggleButton>
          <ToggleButton active={status === "confirmed"} onClick={() => setStatus("confirmed")}>Confirmed by supplier</ToggleButton>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Field label="Date"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Time (optional)"><TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
        <Field label="Supplier job / booking ref (optional)"><TextInput value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. JOB-55812" /></Field>
        <div style={{ fontSize: 12.5, fontWeight: 650 }}>Booking email to the supplier</div>
        {!date && <div style={{ fontSize: 12, color: "var(--faint)", marginTop: -6 }}>Choose a date first — then you can write the booking email and add it to your calendar.</div>}
        {date && !supplier?.managerEmail && <div style={{ fontSize: 12, color: "var(--warn)", marginTop: -6 }}>{supplier ? `No email address saved for ${supplier.name} — add one in People → Suppliers & contractors. The email will open without a "To" address.` : "No supplier is set for this service — the email will open without a \"To\" address."}</div>}
        {date && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={() => {
              setMailNote("Your email app should now be open with the booking written out. Check it and press Send there — Service Book doesn't send emails itself.");
              const body = `Hi${supplier?.managerName ? ` ${supplier.managerName.split(" ")[0]}` : ""},\n\nPlease can you confirm your visit for ${device.name}${device.assetTag ? ` (#${device.assetTag})` : ""} on ${fmtDate(date)}${time ? ` at ${time}` : ""}${ref ? ` (your ref ${ref})` : ""}.\n\n${[device.accessNotes && `Access: ${device.accessNotes}`, (device.ramsRequired || device.permits?.length) && `Before starting: ${[device.ramsRequired && "send RAMS in advance", ...(device.permits || []).map((p) => `${p} permit needed`)].filter(Boolean).join(", ")}`, siteInfoText()].filter(Boolean).join("\n")}\n\nKind regards`;
              window.location.href = `mailto:${encodeURIComponent(supplier?.managerEmail || "")}?subject=${encodeURIComponent(`Visit booking — ${device.name} — ${fmtDate(date)}${time ? ` ${time}` : ""}`)}&body=${encodeURIComponent(body)}`;
            }} style={{ flex: 1, background: "var(--accent-soft)", border: "none", borderRadius: 9, padding: "9px 10px", fontSize: 12.3, fontWeight: 650, color: "var(--accent)", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Mail size={13} />  Write the booking email</button>
            <button type="button" onClick={() => {
              const dt = (d, t) => d.replace(/-/g, "") + (t ? `T${t.replace(":", "")}00` : "");
              const endT = time ? (() => { const [h, m] = time.split(":").map(Number); return `${String(Math.min(23, h + 2)).padStart(2, "0")}:${String(m).padStart(2, "0")}`; })() : "";
              const nextDay = addDays(date, 1);
              const esc = (t) => String(t || "").replace(/[,;\\]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
              const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PPM Service Book//EN", "BEGIN:VEVENT", `UID:booking-${device.id}-${date}@ppm`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`, time ? `DTSTART:${dt(date, time)}` : `DTSTART;VALUE=DATE:${dt(date)}`, time ? `DTEND:${dt(date, endT)}` : `DTEND;VALUE=DATE:${dt(nextDay)}`, `SUMMARY:${esc(`${device.name} — ${supplier?.name || "supplier"} visit`)}`, `LOCATION:${esc(locationName)}`, `DESCRIPTION:${esc([ref && `Ref ${ref}`, device.accessNotes].filter(Boolean).join(" · "))}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
              downloadBlob(new Blob([ics], { type: "text/calendar" }), `visit-${device.name.replace(/[^a-z0-9]+/gi, "-")}-${date}.ics`);
            }} style={{ flex: 1, background: "var(--card-hi)", border: "none", borderRadius: 9, padding: "9px 10px", fontSize: 12.3, fontWeight: 650, color: "var(--accent)", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}><CalendarPlus size={13} /> Add to my calendar</button>
          </div>
        )}
        {mailNote && <div role="status" style={{ fontSize: 12, background: "var(--ok-soft)", color: "var(--ok)", borderRadius: 8, padding: "7px 10px", fontWeight: 600 }}>{mailNote}</div>}
        <PrimaryButton onClick={() => onSave({ status, date: date || null, time, ref: ref.trim() })}><CalendarCheck size={15} /> Save booking</PrimaryButton>
        {b && <button onClick={() => onSave(null)} style={{ background: "none", border: "none", color: "var(--danger)", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Clear booking</button>}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   Bulk changes for selected services
--------------------------------------------------------- */
export function BulkActionsModal({ plannedLines = [], locations = [], count, suppliers, areas, onClose, onApply }) {
  const [copyTo, setCopyTo] = useState(locations[0]?.id || "");
  const [pauseUntil, setPauseUntil] = useState(addMonths(new Date().toISOString().slice(0, 10), 1));
  const [assignTo, setAssignTo] = useState(ACTIVE_USERS[0]?.name || "");
  const [action, setAction] = useState("reschedule");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [supplierId, setSupplierId] = useState("");
  const [area, setArea] = useState(""); const [upPct, setUpPct] = useState(""); const [upMonth, setUpMonth] = useState("4");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const listId = useMemo(() => `bulkarea-${uid()}`, []);
  return (
    <Modal title={`Change ${count} service${count === 1 ? "" : "s"}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[["reschedule", "Move due date"], ["supplier", "Set supplier"], ["interval", "Set how often"], ["budget", "Set budget per visit"], ["uplift", "Set annual price rise"], ["checklist", "Add checklist items"], ...(ACTIVE_USERS.length ? [["assign", "Assign to"]] : []), ["area", "Set area"], ["pause", "Pause"], ["qr", "Print QR stickers"], ...(locations.length ? [["copy", "Copy to site"]] : []), ["archive", "Archive"]].map(([k, l]) => <ToggleButton key={k} active={action === k} onClick={() => { setAction(k); setConfirmArchive(false); }}>{l}</ToggleButton>)}
        </div>
        {action === "reschedule" && (
          <>
            <Field label="New next-due date"><TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <div style={{ fontSize: 11.5, color: "var(--faint)" }}>Matching planned visits and unspent Budget Plan lines move too. Each move is recorded in the service's reschedule history.</div>
            <PrimaryButton onClick={() => date && onApply("reschedule", date)}><Calendar size={15} /> Move {count} service{count === 1 ? "" : "s"}</PrimaryButton>
          </>
        )}
        {action === "supplier" && (
          <>
            <Field label="Default supplier">
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">— None —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <PrimaryButton onClick={() => onApply("supplier", supplierId)}><UsersIcon size={15} /> Apply to {count}</PrimaryButton>
          </>
        )}
        {action === "uplift" && (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Field label="Price rise % each year (0 to remove)"><TextInput type="number" min="0" step="0.1" value={upPct} onChange={(e) => setUpPct(e.target.value)} placeholder="e.g. 4" /></Field>
              <Field label="From"><Select value={upMonth} onChange={(e) => setUpMonth(e.target.value)}>{MONTH_NAMES.map((mn, i) => <option key={i} value={i + 1}>1 {mn}</option>)}</Select></Field>
            </div>
            <div style={{ fontSize: 11.5, color: "var(--faint)" }}>Planned visits after the rise date are budgeted at the higher price, and on that date each year the budget per visit goes up by this %.</div>
            <PrimaryButton onClick={() => upPct !== "" && onApply("uplift", { pct: Number(upPct) || 0, month: Number(upMonth) || 4 })}><CheckCircle2 size={15} /> Apply to {count}</PrimaryButton>
          </>
        )}
        {action === "interval" && (
          <>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{[[1, "Monthly"], [3, "Quarterly"], [6, "Every 6 months"], [12, "Yearly"]].map(([m, l]) => <ToggleButton key={m} active={String(area) === String(m)} onClick={() => setArea(String(m))}>{l}</ToggleButton>)}</div>
            <Field label="Or every … months"><TextInput type="number" min="1" value={area} onChange={(e) => setArea(e.target.value)} /></Field>
            <div style={{ fontSize: 11.5, color: "var(--faint)" }}>Each service keeps its next due date. Planned visits in the budget are rebuilt for the next 12 months.</div>
            <PrimaryButton onClick={() => Number(area) > 0 && onApply("interval", Number(area))}><CheckCircle2 size={15} /> Apply to {count}</PrimaryButton>
          </>
        )}
        {action === "budget" && (
          <>
            <Field label="Budget per visit (£)"><TextInput type="number" min="0" step="0.01" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. 250" /></Field>
            <div style={{ fontSize: 11.5, color: "var(--faint)" }}>Their planned visits in the budget are rebuilt for the next 12 months at the new amount. Visits already logged aren't changed. Enter 0 to take them out of the budget.</div>
            <PrimaryButton onClick={() => area !== "" && onApply("budget", Number(area) || 0)}><CheckCircle2 size={15} /> Apply to {count}</PrimaryButton>
          </>
        )}
        {action === "checklist" && (
          <>
            <Field label="Checklist items to add (one per line)"><TextArea value={area} onChange={(e) => setArea(e.target.value)} placeholder={"Check isolation labels\nPhoto of rating plate"} style={{ minHeight: 80 }} /></Field>
            <div style={{ fontSize: 11.5, color: "var(--faint)" }}>Added to the end of each service's checklist; items already there aren't duplicated.</div>
            <PrimaryButton onClick={() => area.trim() && onApply("checklist", area.split("\n").map((x) => x.trim()).filter(Boolean))}><CheckCircle2 size={15} /> Add to {count}</PrimaryButton>
          </>
        )}
        {action === "area" && (
          <>
            <Field label="Area / room">
              <TextInput list={listId} value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Roof" />
              <datalist id={listId}>{areas.map((a) => <option key={a} value={a} />)}</datalist>
            </Field>
            <PrimaryButton onClick={() => onApply("area", area.trim())}><MapPin size={15} /> Apply to {count}</PrimaryButton>
          </>
        )}
        {action === "assign" && (
          <>
            <Field label="Responsible person">
              <Select value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
                <option value="">— Nobody —</option>
                {ACTIVE_USERS.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
              </Select>
            </Field>
            <PrimaryButton onClick={() => onApply("assign", assignTo)}><UserCheck size={15} /> Assign {count}</PrimaryButton>
          </>
        )}
        {action === "pause" && (
          <>
            <Field label="Pause until"><TextInput type="date" value={pauseUntil} onChange={(e) => setPauseUntil(e.target.value)} /></Field>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>No overdue alerts until then; planned visits and unspent budget lines inside the pause are removed. Useful when an area is closed or being refurbished.</div>
            <PrimaryButton onClick={() => pauseUntil && onApply("pause", { until: pauseUntil, drop: true })}><PauseCircle size={15} /> Pause {count}</PrimaryButton>
          </>
        )}
        {action === "qr" && (
          <>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Prints a sheet with two small stickers per service: "Report a problem" for anyone, and "Staff: service record" for your team.</div>
            <PrimaryButton onClick={() => onApply("qr")}><QrCode size={15} /> Print {count * 2} stickers</PrimaryButton>
          </>
        )}
        {action === "copy" && (
          <>
            <Field label="Copy to">
              <Select value={copyTo} onChange={(e) => setCopyTo(e.target.value)}>{locations.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</Select>
            </Field>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Creates matching services at that site — same names, categories, checklists, schedules and safety notes, without history, photos, asset tags or serial numbers. Handy when opening a new site.</div>
            <PrimaryButton onClick={() => copyTo && onApply("copy", copyTo)}><MapPinned size={15} /> Copy {count} service{count === 1 ? "" : "s"}</PrimaryButton>
          </>
        )}
        {(action === "archive" || action === "pause") && (() => { const lim = action === "pause" ? pauseUntil : "9999-12-31"; const ls = plannedLines.filter((l) => l.date < lim); const amt = ls.reduce((a, l) => a + (Number(l.amount) || 0), 0); return ls.length ? <div style={{ fontSize: 12.3, background: "var(--card-hi)", borderRadius: 9, padding: "7px 10px" }}>{action === "pause" ? "Pausing" : "Archiving"} removes <b>{ls.length} planned visit{ls.length === 1 ? "" : "s"}</b> worth <b>{gbp(amt)}</b> from the budget{action === "pause" ? " (only those before the restart date)" : ""}.</div> : null; })()}
        {action === "archive" && (
          confirmArchive ? (
            <button onClick={() => onApply("archive")} style={{ background: "#9B2C2C", color: "#fff", border: "none", borderRadius: 9, padding: "10px 12px", fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Yes, archive {count} service{count === 1 ? "" : "s"}</button>
          ) : (
            <>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>Archived services keep their history but leave day-to-day lists; future planned visits and unspent budget lines are removed. You can undo straight after.</div>
              <PrimaryButton onClick={() => setConfirmArchive(true)}><Archive size={15} /> Archive {count}…</PrimaryButton>
            </>
          )
        )}
      </div>
    </Modal>
  );
}

export function ChaseModal({ devices, supplierById, locationLabel, currentUserName, onChased, onClose }) {
  const [copied, setCopied] = useState(null);
  const groups = {};
  devices.forEach((d) => {
    const key = d.supplierId && supplierById[d.supplierId] ? d.supplierId : "__none";
    (groups[key] = groups[key] || []).push(d);
  });
  const keys = Object.keys(groups).sort((a, b) => (a === "__none") - (b === "__none"));
  return (
    <Modal title="Chase outstanding jobs" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {devices.length === 0 && <div style={{ fontSize: 13, color: "var(--faint)" }}>Nothing overdue — all caught up.</div>}
        {keys.map((key) => {
          const jobs = groups[key].sort((a, b) => (a.nextServiceDate || "").localeCompare(b.nextServiceDate || ""));
          if (key === "__none") {
            return (
              <div key={key} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>No supplier assigned</div>
                <div style={{ fontSize: 12, color: "var(--faint)", margin: "2px 0 8px" }}>Edit these services and set a default supplier to chase them.</div>
                {jobs.map((d) => <div key={d.id} style={{ fontSize: 12.5, padding: "3px 0" }}>{d.name} — due {fmtDate(d.nextServiceDate)}</div>)}
              </div>
            );
          }
          const s = supplierById[key];
          const locText = [...new Set(jobs.map((d) => locationLabel(d)).filter(Boolean))].join(", ");
          const { subject, body } = buildChaseEmail(s, jobs, locText, currentUserName);
          const mailto = s.managerEmail ? `mailto:${encodeURIComponent(s.managerEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
          async function copy() {
            try { await navigator.clipboard.writeText(`To: ${s.managerEmail || ""}\nSubject: ${subject}\n\n${body}`); setCopied(key); } catch (e) { setCopied("fail"); }
            onChased?.(jobs.map((d) => d.id), key);
          }
          return (
            <div key={key} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{s.name}</div>
                  <div style={{ fontSize: 12, color: s.managerEmail ? "var(--muted)" : "#C05621", marginTop: 2 }}>
                    {s.managerEmail ? `${s.managerName || "Manager"} · ${s.managerEmail}` : "No manager email — add one in Suppliers"}
                    {s.managerPhone ? ` · ${s.managerPhone}` : ""}
                  </div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--danger)", background: "var(--danger-soft)", padding: "3px 8px", borderRadius: 20, whiteSpace: "nowrap" }}>{jobs.length} overdue</span>
              </div>
              <div style={{ margin: "8px 0", display: "flex", flexDirection: "column", gap: 4 }}>
                {jobs.map((d) => {
                  const late = -daysUntil(d.nextServiceDate);
                  const last = d.chaseLog?.[d.chaseLog.length - 1];
                  return (
                    <div key={d.id} style={{ fontSize: 12.5, background: "var(--card-hi)", borderRadius: 7, padding: "6px 8px" }}>
                      <b>{d.name}</b> — due {fmtDate(d.nextServiceDate)} · <span style={{ color: "var(--danger)", fontWeight: 650 }}>{late}d overdue</span>
                      {last && <div style={{ fontSize: 10.5, color: "var(--faint)" }}>Last chased {relativeDays(last.at)} by {last.by} ({d.chaseLog.length}× total)</div>}
                    </div>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {mailto ? (
                  <a href={mailto} target="_blank" rel="noreferrer" onClick={() => onChased?.(jobs.map((d) => d.id), key)} style={{
                    flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: "var(--accent)", color: "var(--on-accent)",
                    borderRadius: 9, padding: "9px 12px", fontSize: 13, fontWeight: 650, textDecoration: "none",
                  }}><Mail size={14} /> Email {s.managerName ? s.managerName.split(" ")[0] : "manager"}</a>
                ) : null}
                <button onClick={copy} style={{ flex: mailto ? "0 0 auto" : 1, background: "var(--card-hi)", border: "none", borderRadius: 9, padding: "9px 12px", fontSize: 12.5, fontWeight: 650, color: "var(--accent)", cursor: "pointer", fontFamily: "inherit" }}>
                  {copied === key ? "Copied ✓" : "Copy text"}
                </button>
              </div>
              {copied === "fail" && <div style={{ fontSize: 11, color: "var(--danger)", marginTop: 4 }}>Couldn't copy automatically on this device.</div>}
            </div>
          );
        })}
        <div style={{ fontSize: 10.5, color: "var(--faint)" }}>"Email" opens your own mail app with the message ready to send — nothing is sent automatically. Each chase is recorded on the job with the date and your name.</div>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------
   Quick log — phone-first: pick (or scan) a service, photo, cost, checks, sign, save
--------------------------------------------------------- */
// A visit on one page (Phase 2): with `visit` (a visit started at the asset), it's timed from the start, every change is
// kept on this person's device until it's finished, and Finish records the start and finish times with the sign-off.
export function QuickLogModal({ devices, suppliers, initialDeviceId, currentUserName, onScan, onClose, onSave, visit = null, onDraft, onDiscard }) {
  const [deviceId, setDeviceId] = useState(initialDeviceId || visit?.deviceId || null);
  const [q, setQ] = useState("");
  const device = devices.find((d) => d.id === deviceId) || null;
  const [photo, setPhoto] = useState(visit?.certificatePhoto || null);
  const [photos, setPhotos] = useState(visit?.photos || []);   // more evidence photos
  const [busy, setBusy] = useState(false);
  const [cost, setCost] = useState("");
  const [technician, setTechnician] = useState(visit ? (visit.technician ?? currentUserName ?? "") : "");
  const [notes, setNotes] = useState(visit?.notes || "");
  const [checks, setChecks] = useState(visit?.checks || []);
  const [signatures, setSignatures] = useState(visit?.signatures || {});
  const [startedAt, setStartedAt] = useState(visit?.startedAt || null);
  const [arrived, setArrived] = useState(""); const [left, setLeft] = useState("");   // typed, when the visit wasn't timed
  const [, tick] = useState(0);
  useEffect(() => { if (!startedAt) return undefined; const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, [startedAt]);
  // keep the visit in progress on this person's device as it's filled in
  const latest = useRef(null); latest.current = { startedAt, technician, notes, checks, signatures, photos, certificatePhoto: photo };
  useEffect(() => { if (!visit || !onDraft) return undefined; const t = setTimeout(() => onDraft(latest.current), 600); return () => clearTimeout(t); }, [startedAt, technician, notes, checks, signatures, photos, photo]); // eslint-disable-line react-hooks/exhaustive-deps
  const savedRef = useRef(false);
  useEffect(() => () => { if (visit && onDraft && !savedRef.current) onDraft(latest.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps   // closing it keeps the latest
  const [gps, setGps] = useState(null);
  const [custom, setCustom] = useState({});
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!(visit && visit.checks && visit.deviceId === deviceId)) setChecks((device?.checklist || []).map((item) => ({ item, result: "", note: "" })));
    setCost(device?.budgetPerVisit && !ACTIVE_HIDE_MONEY ? String(device.budgetPerVisit) : "");
  }, [deviceId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function addPhotos(e) {
    const files = Array.from(e.target.files || []); if (!files.length) return;
    setBusy(true); try { const more = await Promise.all(files.map((f) => compressImage(f))); setPhotos((p) => [...p, ...more].slice(0, 8)); } catch (x) { /* retry */ } setBusy(false);
  }
  const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const mins = startedAt ? Math.max(0, Math.round((Date.now() - new Date(startedAt)) / 60000)) : 0;
  async function handleFile(e) {
    const f = e.target.files?.[0]; if (!f) return;
    setBusy(true); try { setPhoto(await compressImage(f)); } catch (x) { /* retry */ } setBusy(false);
  }
  function save() {
    if (!device) return;
    if (checks.some((c) => c.result === "fail" && !c.note.trim())) { setErr("Add a short note for each failed check."); return; }
    const miss = missingRequiredFields("visit", device.serviceCategory, custom);
    if (miss.length) { setErr(`Please fill in: ${miss.join(", ")}`); return; }
    const finishedAt = new Date().toISOString();
    const times = startedAt ? { startedAt, finishedAt, arrived: hm(startedAt), left: hm(finishedAt), minutesOnSite: Math.max(0, Math.round((new Date(finishedAt) - new Date(startedAt)) / 60000)) } : { arrived: arrived || undefined, left: left || undefined };
    if (startedAt && !signatures.technician?.image) { setErr("Sign it off: the person who did the work signs below."); return; }
    savedRef.current = true;
    onSave({
      ...times, photos: photos.length ? photos : undefined,
      deviceId: device.id, name: `${(CATEGORY_META[device.serviceCategory] || CATEGORY_META.maintenance).label} visit`,
      date: (startedAt || finishedAt).slice(0, 10), technician: technician.trim(), supplierId: device.supplierId || "",
      notes: notes.trim(), cost: cost && !ACTIVE_HIDE_MONEY ? Number(cost) : 0, costPending: ACTIVE_HIDE_MONEY ? true : undefined, certificatePhoto: photo, poNumber: "",
      checklistResults: checks.length ? checks : undefined,
      signatures: signatures.technician || signatures.site ? signatures : undefined, gps: gps || undefined, source: "quick-log",
      custom: Object.keys(custom).length ? custom : undefined,
    });
  }
  const big = { minHeight: 52, borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 };

  if (!device) {
    const today = new Date().toISOString().slice(0, 10);
    const list = devices.filter((d) => !q.trim() || `${d.name} ${d.assetTag || ""} ${d.category || ""}`.toLowerCase().includes(q.trim().toLowerCase()))
      .sort((a, b) => (a.nextServiceDate || "9999").localeCompare(b.nextServiceDate || "9999"));
    return (
      <Modal title="Quick log — pick a service" onClose={onClose}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <button onClick={onScan} style={{ ...big, background: "var(--head)", color: "var(--on-accent)", border: "none" }}><QrCode size={20} /> Scan QR code or asset tag</button>
          <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="…or search by name / asset tag" style={{ fontSize: 15, padding: "12px 14px" }} />
          {list.map((d) => {
            const n = daysUntil(d.nextServiceDate);
            const tone = n === null ? "#8A94A0" : n < 0 ? "#C53030" : n <= 7 ? "#B7791F" : "#2F855A";
            return (
              <button key={d.id} onClick={() => setDeviceId(d.id)} style={{ ...big, justifyContent: "space-between", background: "var(--card)", border: "1px solid var(--border)", borderLeft: `4px solid ${(CATEGORY_META[d.serviceCategory] || CATEGORY_META.maintenance).color}`, padding: "10px 14px", textAlign: "left" }}>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 15 }}>{d.name}</span>
                  {d.assetTag && <span style={{ display: "block", fontSize: 11.5, color: "var(--faint)", fontWeight: 500 }}>{d.assetTag}</span>}
                </span>
                <span style={{ fontSize: 12, color: tone, fontWeight: 700, whiteSpace: "nowrap" }}>{n === null ? "—" : n < 0 ? `${-n}d overdue` : n === 0 ? "Due today" : `Due in ${n}d`}</span>
              </button>
            );
          })}
          {list.length === 0 && <div style={{ fontSize: 13, color: "var(--faint)", textAlign: "center", padding: 12 }}>No services match.</div>}
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={device.name} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {startedAt && (
          <div data-testid="visit-timer" style={{ background: "var(--accent-soft)", borderRadius: 12, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 14.5, fontWeight: 750, color: "var(--accent)", flex: 1 }}>Visit started {hm(startedAt)} · {mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`} so far</span>
            <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", alignItems: "center", gap: 6 }}>Started at <TextInput type="time" aria-label="Started at" value={hm(startedAt)} onChange={(e) => { const [h, m] = e.target.value.split(":").map(Number); if (isNaN(h)) return; const d = new Date(startedAt); d.setHours(h, m || 0, 0, 0); if (d <= new Date()) setStartedAt(d.toISOString()); }} style={{ width: "auto", padding: "6px 8px" }} /></label>
          </div>
        )}
        {!initialDeviceId && !visit && <button onClick={() => setDeviceId(null)} style={{ alignSelf: "flex-start", background: "none", border: "none", color: "var(--accent)", fontSize: 12.5, fontWeight: 650, cursor: "pointer", fontFamily: "inherit", padding: 0 }}>‹ Change service</button>}
        <label style={{ ...big, minHeight: photo ? 0 : 120, background: photo ? "transparent" : "var(--accent)", color: "var(--on-accent)", flexDirection: "column", border: "none", padding: photo ? 0 : 12 }}>
          {photo ? <img src={photo} alt="" style={{ width: "100%", borderRadius: 12 }} /> : <>{busy ? <Loader2 size={30} style={{ animation: "spin 1s linear infinite" }} /> : <Camera size={32} />}<span>Take photo of work / certificate</span></>}
          <input type="file" accept="image/*" capture="environment" onChange={handleFile} style={{ display: "none" }} />
        </label>
        {photo && <label style={{ ...big, minHeight: 40, fontSize: 13, background: "var(--card-hi)", color: "var(--accent)" }}><Camera size={15} /> Retake<input type="file" accept="image/*" capture="environment" onChange={handleFile} style={{ display: "none" }} /></label>}
        <div style={{ display: "flex", gap: 10 }}>
          {!ACTIVE_HIDE_MONEY && <Field label={`Cost (${ACTIVE_CURRENCY_CODE})`}><TextInput type="number" inputMode="decimal" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" style={{ fontSize: 20, padding: "12px 14px", fontWeight: 700 }} /></Field>}
          <Field label="Technician"><TextInput value={technician} onChange={(e) => setTechnician(e.target.value)} placeholder="Name" style={{ fontSize: 15, padding: "12px 14px" }} /></Field>
        </div>
        {checks.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}>Checklist ({checks.filter((c) => c.result).length}/{checks.length})</div>
            {checks.map((c, i) => (
              <div key={i} style={{ background: c.result === "fail" ? "var(--danger-soft)" : "var(--card-hi)", borderRadius: 10, padding: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 650, marginBottom: 8 }}>{c.item}</div>
                <div style={{ display: "flex", gap: 6 }}>
                  {[["pass", "Pass", "#2F855A"], ["fail", "Fail", "#C53030"], ["na", "N/A", "#8A94A0"]].map(([k, l, col]) => (
                    <button key={k} type="button" onClick={() => setChecks((p) => p.map((x, idx) => idx === i ? { ...x, result: x.result === k ? "" : k } : x))}
                      style={{ flex: 1, minHeight: 44, borderRadius: 9, border: `2px solid ${col}`, background: c.result === k ? col : "var(--card)", color: c.result === k ? "#fff" : col, fontSize: 14, fontWeight: 750, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
                  ))}
                </div>
                {c.result === "fail" && <TextInput value={c.note} onChange={(e) => setChecks((p) => p.map((x, idx) => idx === i ? { ...x, note: e.target.value } : x))} placeholder="What's wrong?" style={{ width: "100%", marginTop: 8, fontSize: 14 }} />}
              </div>
            ))}
            {checks.some((c) => c.result === "fail") && <div style={{ fontSize: 11.5, color: "var(--danger)" }}>Failed checks go to the office, who raise a job for each one that needs it.</div>}
          </div>
        )}
        <CustomFieldInputs appliesTo="visit" category={device.serviceCategory} values={custom} onChange={setCustom} large />
        <Field label="Notes (optional)"><TextArea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to report?" style={{ fontSize: 14 }} /></Field>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)", marginBottom: 6 }}>More photos{photos.length ? ` (${photos.length})` : ""}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {photos.map((p, i) => <div key={i} style={{ position: "relative" }}><img src={p} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 8, border: "1px solid var(--border)" }} /><button type="button" aria-label="Remove photo" onClick={() => setPhotos((x) => x.filter((_, k) => k !== i))} style={{ position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, border: "none", background: "var(--danger)", color: "#fff", fontSize: 13, cursor: "pointer", lineHeight: "22px", padding: 0 }}>×</button></div>)}
            {photos.length < 8 && <label style={{ width: 64, height: 64, borderRadius: 8, border: "1px dashed var(--border)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--accent)" }}><Camera size={20} /><input type="file" accept="image/*" multiple onChange={addPhotos} style={{ display: "none" }} /></label>}
          </div>
        </div>
        {!startedAt && (
          <div style={{ display: "flex", gap: 10 }}>
            <Field label="Arrived (optional)"><TextInput type="time" value={arrived} onChange={(e) => setArrived(e.target.value)} style={{ fontSize: 15, padding: "10px 12px" }} /></Field>
            <Field label="Left (optional)"><TextInput type="time" value={left} onChange={(e) => setLeft(e.target.value)} style={{ fontSize: 15, padding: "10px 12px" }} /></Field>
          </div>
        )}
        <SignOffSection signatures={signatures} onChange={setSignatures} gps={gps} onGps={setGps} defaultTechName={technician} />
        {err && <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{err}</div>}
        <button onClick={save} style={{ ...big, background: "#2F855A", color: "var(--on-accent)", border: "none", position: "sticky", bottom: 0 }}><CheckCircle2 size={20} /> {startedAt ? "Finish visit" : "Save visit"}</button>
        {visit && onDiscard && <button type="button" onClick={() => { if (window.confirm("Discard this visit? Nothing is saved.")) onDiscard(); }} style={{ background: "none", border: "none", color: "var(--danger)", fontSize: 13, fontWeight: 650, cursor: "pointer", fontFamily: "inherit", padding: 6 }}>Discard this visit</button>}
      </div>
    </Modal>
  );
}

export function ScannerModal({ onResult, onClose }) {
  const videoRef = useRef(null);
  const [err, setErr] = useState("");
  const [miss, setMiss] = useState("");
  const [manual, setManual] = useState("");
  const onResultRef = useRef(onResult); onResultRef.current = onResult;
  useEffect(() => {
    let stream = null, timer = null, stopped = false, detector = null, lastMiss = "";
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("no camera"), { name: "NotSupported" });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = videoRef.current; v.srcObject = stream; v.setAttribute("playsinline", "true"); v.muted = true;
        await v.play();
        if ("BarcodeDetector" in window) {
          try { detector = new window.BarcodeDetector({ formats: ["qr_code", "code_128", "code_39", "ean_13", "data_matrix"] }); } catch (e) { detector = new window.BarcodeDetector(); }
        } else {
          await loadJsQR();
        }
        const tick = async () => {
          if (stopped) return;
          let text = null;
          try {
            if (detector) { const codes = await detector.detect(v); text = codes?.[0]?.rawValue || null; }
            else if (window.jsQR && v.videoWidth) {
              canvas.width = v.videoWidth; canvas.height = v.videoHeight;
              const ctx = canvas.getContext("2d", { willReadFrequently: true }); ctx.drawImage(v, 0, 0);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = window.jsQR(img.data, img.width, img.height)?.data || null;
            }
          } catch (e) { /* keep scanning */ }
          if (text) {
            if (onResultRef.current(text)) return;
            if (text !== lastMiss) { lastMiss = text; setMiss(text); }
          }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch (e) {
        setErr(e?.name === "NotAllowedError" ? "Camera permission was blocked — allow camera access for this site in your browser settings, or type the tag below."
          : e?.message === "jsqr" ? "Couldn't load the QR reader — check your connection, or type the tag below."
          : "The camera isn't available here (it needs the deployed https site and a device with a camera). You can type the asset tag below, or scan the sticker with your phone's normal camera app.");
      }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan a QR code or asset tag" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {!err && (
          <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#000", aspectRatio: "3 / 4", maxHeight: "55vh" }}>
            <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            <div style={{ position: "absolute", inset: "18%", border: "3px solid rgba(217,119,6,0.9)", borderRadius: 14, pointerEvents: "none" }} />
          </div>
        )}
        {err && <div style={{ fontSize: 12.5, color: "var(--danger)", background: "var(--danger-soft)", borderRadius: 9, padding: 10 }}>{err}</div>}
        {miss && <div style={{ fontSize: 12, color: "var(--warn)", background: "var(--warn-soft)", borderRadius: 9, padding: 8 }}>Read "{miss.length > 60 ? miss.slice(0, 60) + "…" : miss}" but it doesn't match any service. Set it as a service's asset tag to link them.</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <TextInput value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Type asset tag, e.g. AHU-003" style={{ flex: 1, fontSize: 15 }}
            onKeyDown={(e) => { if (e.key === "Enter" && manual.trim()) { if (!onResult(manual)) setMiss(manual); } }} />
          <button onClick={() => { if (manual.trim() && !onResult(manual)) setMiss(manual); }} style={{ background: "var(--accent)", color: "var(--on-accent)", border: "none", borderRadius: 9, padding: "0 16px", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Go</button>
        </div>
        <div style={{ fontSize: 10.5, color: "var(--faint)" }}>Reads the app's QR stickers and barcodes/QR codes printed with an asset tag. Point the camera at the code and hold steady.</div>
      </div>
    </Modal>
  );
}

export function ChaseAllModal({ mode = "chase", devices, suppliers, locationName, userName, onClose, onSent }) {
  const groups = {};
  const remind = mode === "remind";
  devices.forEach((d) => { const n = daysUntil(d.nextServiceDate); if (n !== null && (remind ? n >= 0 && n <= 14 : n < 0) && d.supplierId) (groups[d.supplierId] = groups[d.supplierId] || []).push(d); });
  const [sent, setSent] = useState([]);
  function send(sid) {
    const sup = suppliers.find((s) => s.id === sid); const list = groups[sid];
    const lines = list.map((d) => `- ${d.name}${d.assetTag ? ` (#${d.assetTag})` : ""} — due ${fmtDate(d.nextServiceDate)}${remind ? (currentBooking(d) ? ` (booked ${currentBooking(d).date ? fmtDate(currentBooking(d).date) : ""} ${currentBooking(d).time || ""})` : " (not yet booked — please propose a date)") : ` (${-daysUntil(d.nextServiceDate)} days overdue)`}${d.ramsRequired || d.permits?.length ? " — RAMS/permit required" : ""}`);
    if (remind) {
      const rb = `Hi${sup?.managerName ? ` ${sup.managerName.split(" ")[0]}` : ""},\n\nA reminder of visits due at ${locationName} in the next two weeks:\n\n${lines.join("\n")}\n\n${siteInfoText()}\n\nPlease confirm attendance and send any RAMS in advance.\n\nKind regards,\n${userName || ""}`;
      window.location.href = `mailto:${encodeURIComponent(sup?.managerEmail || "")}?subject=${encodeURIComponent(`Upcoming visits — ${locationName}`)}&body=${encodeURIComponent(rb)}`;
      setSent((p) => [...p, sid]); return;
    }
    const body = `Hi${sup?.managerName ? ` ${sup.managerName.split(" ")[0]}` : ""},\n\nThe following ${list.length === 1 ? "visit is" : `${list.length} visits are`} overdue at ${locationName}:\n\n${lines.join("\n")}\n\nPlease confirm dates for these as soon as possible.\n\nKind regards,\n${userName || ""}`;
    window.location.href = `mailto:${encodeURIComponent(sup?.managerEmail || "")}?subject=${encodeURIComponent(`Overdue visits — ${locationName}`)}&body=${encodeURIComponent(body)}`;
    onSent(list.map((d) => d.id), sid); setSent((p) => [...p, sid]);
  }
  return (
    <Modal title={remind ? "Remind suppliers" : "Chase overdue visits"} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{remind ? "One email per supplier listing their visits due in the next 14 days, with booking status and site details." : "One email per supplier listing all their overdue visits. Each chase is recorded on the services."}</div>
        {Object.entries(groups).map(([sid, list]) => {
          const sup = suppliers.find((s) => s.id === sid);
          return (
            <div key={sid} style={{ background: "var(--card-hi)", borderRadius: 10, padding: 10, display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{sup?.name || "Supplier"}</div>
                <div style={{ fontSize: 11.3, color: "var(--faint)" }}>{list.length} {remind ? "due" : "overdue"}: {list.map((d) => d.name).join(", ")}{!sup?.managerEmail ? " · no email saved" : ""}</div>
              </div>
              <button onClick={() => send(sid)} style={{ background: sent.includes(sid) ? "var(--ok-soft)" : "var(--accent)", color: sent.includes(sid) ? "var(--ok)" : "var(--on-accent)", border: "none", borderRadius: 8, padding: "7px 11px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{sent.includes(sid) ? "Sent ✓" : "Email"}</button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
