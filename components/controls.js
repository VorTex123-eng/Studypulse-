'use client';
// Shared input controls used by Diagnostic and Today.
export const SCALE_LABELS = {
  confidence: ['Very low', 'Low', 'Okay', 'Good', 'Strong'],
  energy: ['Drained', 'Low', 'Okay', 'Good', 'Full'],
  stress: ['Calm', 'Light', 'Okay', 'High', 'Heavy'],
};
export function SegmentedControl({ label, value, labels, onChange }) {
  return (
    <div className="control-block">
      <div className="control-head"><span>{label}</span><b>{labels[value - 1]}</b></div>
      <div className="segmented" role="group" aria-label={label}>
        {labels.map((text, i) => {
          const n = i + 1;
          return (
            <button key={text} type="button" className={`${n <= value ? 'filled' : ''} ${n === value ? 'selected' : ''}`}
              aria-pressed={n === value} aria-label={`${label}: ${text}`} onClick={() => onChange(n)}>
              <span>{n}</span><small>{text}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
export function PillStepper({ label, value, unit, min, max, step, presets, onChange }) {
  const clean = n => Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
  const shown = Number.isInteger(value) ? value : value.toFixed(1);
  return (
    <div className="control-block">
      <div className="control-head"><span>{label}</span><b>{shown}{unit}</b></div>
      <div className="pill-stepper" role="group" aria-label={label}>
        <button type="button" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(clean(value - step))}>−</button>
        <div className="stepper-presets">
          {presets.map(n => (
            <button key={n} type="button" className={value === n ? 'selected' : ''} aria-pressed={value === n}
              aria-label={`${label}: ${n}${unit}`} onClick={() => onChange(n)}>{n}{unit}</button>
          ))}
        </div>
        <button type="button" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(clean(value + step))}>+</button>
      </div>
    </div>
  );
}
export function ConstraintControls({ s, up, includeConfidence = false, topic = '' }) {
  return <>
    {includeConfidence && <SegmentedControl label={`Confidence${topic ? ` on ${topic}` : ''}`} value={s.confidence} labels={SCALE_LABELS.confidence} onChange={v => up({ confidence: v })} />}
    <SegmentedControl label="Energy" value={s.energy} labels={SCALE_LABELS.energy} onChange={v => up({ energy: v })} />
    <PillStepper label="Sleep last night" value={s.sleep} unit="h" min={0} max={12} step={0.5} presets={[4, 6, 7, 8, 10]} onChange={v => up({ sleep: v })} />
    <SegmentedControl label="Stress" value={s.stress} labels={SCALE_LABELS.stress} onChange={v => up({ stress: v })} />
    <PillStepper label="Time available" value={s.timeAvailable} unit=" min" min={10} max={90} step={5} presets={[15, 25, 40, 60, 90]} onChange={v => up({ timeAvailable: v })} />
  </>;
}
