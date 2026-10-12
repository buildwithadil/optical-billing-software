import { useMemo, useState, type FormEvent } from "react";
import { copyRightEyeToLeft, validatePrescription, type PrescriptionErrors, type PrescriptionInput } from "../../../shared/rx";

interface RxFormProps {
  initialValue?: PrescriptionInput;
  onSubmit: (value: PrescriptionInput) => Promise<void>;
  submitLabel?: string;
  busy?: boolean;
  serverError?: string | null;
  onChange?: (value: PrescriptionInput) => void;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function emptyPrescription(): PrescriptionInput {
  return {
    rx_date: today(),
    r_sph: 0,
    r_cyl: 0,
    r_axis: null,
    r_add: 0,
    l_sph: 0,
    l_cyl: 0,
    l_axis: null,
    l_add: 0,
    pd_total: null,
    r_pd: null,
    l_pd: null,
    r_prism: null,
    r_base: null,
    l_prism: null,
    l_base: null,
    r_va: null,
    l_va: null,
    purpose: null,
    doctor_name: null,
    notes: null
  };
}

function fieldError(errors: PrescriptionErrors, key: keyof PrescriptionInput): string | null {
  return errors[key] ?? null;
}

function NumberStepper({ label, value, step, min, max, inputMode, error, onChange }: { label: string; value: number | null | undefined; step: number; min?: number; max?: number; inputMode: "decimal" | "numeric"; error?: string | null; onChange: (value: number | null) => void }) {
  function changeBy(amount: number) {
    const next = (value ?? 0) + amount;
    onChange(Number(next.toFixed(2)));
  }

  return (
    <label className="block text-sm font-medium">
      {label}
      <div className="mt-2 flex items-center rounded-token border border-border bg-bg">
        <button className="h-11 w-10 text-lg text-muted hover:text-text" type="button" aria-label={`Decrease ${label}`} onClick={() => changeBy(-step)}>−</button>
        <input className="h-11 min-w-0 flex-1 bg-transparent text-center text-sm outline-none" type="number" inputMode={inputMode} step={step} min={min} max={max} value={value ?? ""} onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))} />
        <button className="h-11 w-10 text-lg text-muted hover:text-text" type="button" aria-label={`Increase ${label}`} onClick={() => changeBy(step)}>+</button>
      </div>
      {error ? <span className="mt-1 block text-xs font-normal text-danger">{error}</span> : null}
    </label>
  );
}

function TextField({ label, value, onChange, placeholder }: { label: string; value: string | null | undefined; onChange: (value: string | null) => void; placeholder?: string }) {
  return <label className="block text-sm font-medium">{label}<input className="mt-2 h-11 w-full rounded-token border border-border bg-bg px-3 text-sm" placeholder={placeholder} value={value ?? ""} onChange={(event) => onChange(event.target.value || null)} /></label>;
}

export function RxForm({ initialValue, onSubmit, submitLabel = "Save prescription", busy = false, serverError = null, onChange }: RxFormProps) {
  const [value, setValue] = useState<PrescriptionInput>(() => initialValue ?? emptyPrescription());
  const [more, setMore] = useState(false);
  const errors = useMemo(() => validatePrescription(value), [value]);

  function update<K extends keyof PrescriptionInput>(key: K, next: PrescriptionInput[K]) {
    setValue((current) => {
      const updated = { ...current, [key]: next };
      onChange?.(updated);
      return updated;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (Object.keys(errors).length > 0) return;
    await onSubmit({ ...value, r_axis: value.r_cyl === 0 ? null : value.r_axis ?? null, l_axis: value.l_cyl === 0 ? null : value.l_axis ?? null });
  }

  return (
    <form className="space-y-6" onSubmit={(event) => void submit(event)}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label className="block text-sm font-medium">Prescription date<input className="mt-2 h-11 rounded-token border border-border bg-bg px-3 text-sm" type="date" value={value.rx_date} onChange={(event) => update("rx_date", event.target.value)} />{fieldError(errors, "rx_date") ? <span className="mt-1 block text-xs font-normal text-danger">{fieldError(errors, "rx_date")}</span> : null}</label>
        <button className="min-h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => setValue((current) => { const updated = copyRightEyeToLeft(current); onChange?.(updated); return updated; })}>Copy right eye to left</button>
      </div>

      <div className="overflow-x-auto rounded-token border border-border">
        <div className="min-w-[620px]">
          <div className="grid grid-cols-3 border-b border-border bg-bg/60 px-4 py-3 text-sm font-medium"><span>Field</span><span>Right (R)</span><span>Left (L)</span></div>
          <div className="grid grid-cols-3 items-start gap-4 border-b border-border px-4 py-4"><span className="pt-3 text-sm font-medium">SPH</span><NumberStepper label="R SPH" value={value.r_sph} step={0.25} min={-20} max={20} inputMode="decimal" error={fieldError(errors, "r_sph")} onChange={(next) => update("r_sph", next ?? 0)} /><NumberStepper label="L SPH" value={value.l_sph} step={0.25} min={-20} max={20} inputMode="decimal" error={fieldError(errors, "l_sph")} onChange={(next) => update("l_sph", next ?? 0)} /></div>
          <div className="grid grid-cols-3 items-start gap-4 border-b border-border px-4 py-4"><span className="pt-3 text-sm font-medium">CYL</span><NumberStepper label="R CYL" value={value.r_cyl} step={0.25} min={-10} max={10} inputMode="decimal" error={fieldError(errors, "r_cyl")} onChange={(next) => update("r_cyl", next ?? 0)} /><NumberStepper label="L CYL" value={value.l_cyl} step={0.25} min={-10} max={10} inputMode="decimal" error={fieldError(errors, "l_cyl")} onChange={(next) => update("l_cyl", next ?? 0)} /></div>
          <div className="grid grid-cols-3 items-start gap-4 border-b border-border px-4 py-4"><span className="pt-3 text-sm font-medium">AXIS</span><NumberStepper label="R AXIS" value={value.r_axis} step={1} min={0} max={180} inputMode="numeric" error={fieldError(errors, "r_axis")} onChange={(next) => update("r_axis", next)} /><NumberStepper label="L AXIS" value={value.l_axis} step={1} min={0} max={180} inputMode="numeric" error={fieldError(errors, "l_axis")} onChange={(next) => update("l_axis", next)} /></div>
          <div className="grid grid-cols-3 items-start gap-4 px-4 py-4"><span className="pt-3 text-sm font-medium">ADD</span><NumberStepper label="R ADD" value={value.r_add} step={0.25} min={0} max={4} inputMode="decimal" error={fieldError(errors, "r_add")} onChange={(next) => update("r_add", next ?? 0)} /><NumberStepper label="L ADD" value={value.l_add} step={0.25} min={0} max={4} inputMode="decimal" error={fieldError(errors, "l_add")} onChange={(next) => update("l_add", next ?? 0)} /></div>
        </div>
      </div>

      <button className="flex min-h-11 w-full items-center justify-between rounded-token border border-border px-4 text-left text-sm font-medium hover:bg-bg" type="button" aria-expanded={more} onClick={() => setMore((current) => !current)}><span>More prescription details</span><span aria-hidden="true">{more ? "−" : "+"}</span></button>
      {more ? <div className="space-y-5 rounded-token border border-border bg-bg/40 p-5"><div className="grid gap-4 sm:grid-cols-3"><NumberStepper label="PD total (mm)" value={value.pd_total} step={0.5} min={20} max={80} inputMode="decimal" error={fieldError(errors, "pd_total")} onChange={(next) => update("pd_total", next)} /><NumberStepper label="PD right (mm)" value={value.r_pd} step={0.5} min={20} max={80} inputMode="decimal" error={fieldError(errors, "r_pd")} onChange={(next) => update("r_pd", next)} /><NumberStepper label="PD left (mm)" value={value.l_pd} step={0.5} min={20} max={80} inputMode="decimal" error={fieldError(errors, "l_pd")} onChange={(next) => update("l_pd", next)} /></div><div className="grid gap-4 sm:grid-cols-2"><TextField label="R prism" value={value.r_prism} onChange={(next) => update("r_prism", next)} /><TextField label="R base" value={value.r_base} onChange={(next) => update("r_base", next)} /><TextField label="L prism" value={value.l_prism} onChange={(next) => update("l_prism", next)} /><TextField label="L base" value={value.l_base} onChange={(next) => update("l_base", next)} /><TextField label="R distance / near vision" value={value.r_va} onChange={(next) => update("r_va", next)} /><TextField label="L distance / near vision" value={value.l_va} onChange={(next) => update("l_va", next)} /><TextField label="Purpose" value={value.purpose} placeholder="Distance, reading, progressive…" onChange={(next) => update("purpose", next)} /><TextField label="Doctor name" value={value.doctor_name} onChange={(next) => update("doctor_name", next)} /></div><label className="block text-sm font-medium">Notes<textarea className="mt-2 min-h-24 w-full rounded-token border border-border bg-bg px-3 py-3 text-sm" value={value.notes ?? ""} onChange={(event) => update("notes", event.target.value || null)} /></label></div> : null}

      {serverError ? <p className="rounded-token border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">{serverError}</p> : null}
      <button className="min-h-12 w-full rounded-token bg-accent px-4 font-medium text-accent-contrast disabled:cursor-not-allowed disabled:opacity-60" type="submit" disabled={busy || Object.keys(errors).length > 0}>{busy ? "Saving…" : submitLabel}</button>
    </form>
  );
}
