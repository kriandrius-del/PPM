// Which jobs engineers may start before the office accepts them (the owner's decision, 2 Dec 2026): job types the
// office ticks, or a job the engineer marks as small — under the small-job limit set here. Owners, admins and FM
// managers change it (the database checks: ppm_settings_field_roles); everyone else just sees it.
import { useState } from "react";
import { TextInput } from "../../components/ui.jsx";
import { WORK_CATEGORIES } from "../../lib/constants.js";

// The limit is shown to engineers too (they tick "under £X"), so it's written out here rather than through gbp(),
// which blanks amounts for them.
export const limitText = (n) => `£${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function startRuleSummary(rule) {
  const bits = [];
  if (rule?.types?.length) bits.push(rule.types.join(", "));
  if (Number(rule?.smallLimit) > 0) bits.push(`small jobs under ${limitText(rule.smallLimit)}`);
  return bits.length ? bits.join(" · ") : "none — every job they report waits for the office";
}

export function StartRulePanel({ rule, canChange = false, onSave }) {
  const [open, setOpen] = useState(false);
  const [types, setTypes] = useState(rule?.types || []);
  const [limit, setLimit] = useState(rule?.smallLimit ? String(rule.smallLimit) : "");
  const [err, setErr] = useState("");
  const begin = () => { setTypes(rule?.types || []); setLimit(rule?.smallLimit ? String(rule.smallLimit) : ""); setErr(""); setOpen(true); };
  const save = () => {
    const n = limit.trim() === "" ? 0 : Number(limit);
    if (!Number.isFinite(n) || n < 0 || Math.round(n * 100) / 100 !== n) { setErr("Enter the limit in pounds and pence, e.g. 150 or 150.50 — or leave it empty for no small jobs."); return; }
    onSave?.({ engineerStartTypes: types, smallJobLimit: n }); setOpen(false);
  };
  if (!open) {
    return (
      <div data-testid="start-rule" style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 8 }}>
        Engineers may start before the office accepts: <b style={{ color: "var(--text)" }}>{startRuleSummary(rule)}</b>
        {canChange && onSave && <> · <button type="button" onClick={begin} style={{ background: "none", border: "none", padding: 0, color: "var(--accent)", fontSize: 11.5, fontWeight: 650, cursor: "pointer", fontFamily: "inherit" }}>change</button></>}
      </div>
    );
  }
  return (
    <div data-testid="start-rule-edit" style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px", marginBottom: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>Jobs engineers may start before the office accepts them</div>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>Anything else an engineer reports waits for the office to accept it. The office still checks every job when it's finished.</div>
      <div style={{ fontSize: 12, fontWeight: 650 }}>These types of job</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
        {WORK_CATEGORIES.map((c) => (
          <label key={c} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12.5, cursor: "pointer" }}>
            <input type="checkbox" checked={types.includes(c)} onChange={(e) => setTypes((t) => (e.target.checked ? [...t, c] : t.filter((x) => x !== c)))} style={{ margin: 0 }} /> {c}
          </label>
        ))}
      </div>
      <label style={{ fontSize: 12, fontWeight: 650, display: "flex", flexDirection: "column", gap: 4 }}>
        Or any job the engineer marks as small, under (£)
        <TextInput type="number" min="0" step="0.01" value={limit} onChange={(e) => { setLimit(e.target.value); setErr(""); }} placeholder="e.g. 150 — empty for none" style={{ maxWidth: 200 }} aria-label="Small-job limit" />
        <span style={{ fontWeight: 400, color: "var(--faint)" }}>Engineers see this amount, so they can tell whether a job is under it.</span>
      </label>
      {err && <div style={{ fontSize: 12, color: "var(--danger)" }}>{err}</div>}
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" className="fm-btn fm-btn-primary fm-btn-sm" onClick={save}>Save</button>
        <button type="button" className="fm-btn fm-btn-secondary fm-btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
