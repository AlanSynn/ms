import { useEffect, useRef, useState } from "react";
import { ContextHelp } from "./ContextHelp";
import type { ContextHelpId } from "../../utils/contextHelp";
import type { FeatureId } from "../../utils/featureDestinations";

export const MiniNumber = ({
  label,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  unit = "",
  helpId,
  featureId,
  featureBlocker,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  unit?: string;
  helpId?: ContextHelpId;
  featureId?: FeatureId;
  featureBlocker?: string;
  onChange: (v: number) => void;
}) => {
  const pointerActiveRef = useRef(false);
  const draftRef = useRef(value);
  const [draft, setDraft] = useState(value);
  // What somebody is typing. 25 starts with 2, which a field from 10 to 30 would turn into 10, so such a number waits for the rest.
  const [typed, setTyped] = useState<string>();

  useEffect(() => {
    setTyped((text) => (text !== undefined && Number(text) === value ? text : undefined));
    if (pointerActiveRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value]);

  const updateDraft = (next: number) => {
    draftRef.current = next;
    setDraft(next);
    if (!pointerActiveRef.current) onChange(next);
  };
  const commitPointerDraft = () => {
    if (!pointerActiveRef.current) return;
    pointerActiveRef.current = false;
    onChange(draftRef.current);
  };

  const inRange = (next: number) => next >= min && next <= max;
  const finishTyping = () => {
    if (typed && !inRange(Number(typed))) onChange(Number(typed));
    setTyped(undefined);
  };

  const readout = `${Number(draft).toFixed(step < 1 ? 2 : 0)}${unit}`;
  const inputs = (
    <>
      <input
        aria-label={`${label} slider`}
        className="w-full"
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={Number.isFinite(draft) ? draft : 0}
        data-gesture-commit="pointerup"
        onPointerDown={() => {
          pointerActiveRef.current = true;
          draftRef.current = draft;
        }}
        onPointerUp={commitPointerDraft}
        onPointerCancel={commitPointerDraft}
        onBlur={commitPointerDraft}
        onChange={(e) => updateDraft(Number(e.target.value))}
      />
      <input
        aria-label={`${label} number`}
        data-feature-id={featureId}
        data-feature-blocker={featureBlocker}
        className="field mt-1"
        type="number"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={typed ?? (Number.isFinite(value) ? value : 0)}
        onChange={({ target: { value: text } }) => {
          setTyped(text);
          if (text && inRange(Number(text))) onChange(Number(text));
        }}
        onBlur={finishTyping}
        onKeyDown={({ key }) => {
          if (key === "Enter") finishTyping();
        }}
      />
    </>
  );

  // A help button may not sit inside a <label> (it would take the label from the control), so with
  // help the label lays out "contents" and the button joins the same grid beside the label text.
  if (helpId) return (
    <div className={`mini-number has-help ${disabled ? "opacity-50" : ""}`}>
      <label className="has-help-label">
        <span className="field-label mini-number-text">{label}</span>
        <span className="field-label mini-number-value">{readout}</span>
        {inputs}
      </label>
      <ContextHelp helpId={helpId} className="has-help-button" />
    </div>
  );
  return (
    <label className={`block ${disabled ? "opacity-50" : ""}`}>
      <div className="field-label mb-1 flex justify-between">
        <span className="inline-flex items-center gap-1">{label}</span>
        <span>{readout}</span>
      </div>
      {inputs}
    </label>
  );
};

export const Toggle = ({
  label,
  checked,
  disabled = false,
  helpId,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  helpId?: ContextHelpId;
  onChange: (v: boolean) => void;
}) => {
  const checkbox = (
    <input
      type="checkbox"
      disabled={disabled}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
  // Same rule as MiniNumber: the help button sits beside the label, never inside it.
  if (helpId) return (
    <div className={`toggle-row has-help ${disabled ? "opacity-50" : ""}`}>
      <label className="has-help-label">
        <span className="toggle-row-text">{label}</span>
        {checkbox}
      </label>
      <ContextHelp helpId={helpId} className="has-help-button" />
    </div>
  );
  return (
    <label
      className={`toggle-row ${disabled ? "opacity-50" : ""}`}
    >
      <span className="inline-flex items-center gap-1">{label}</span>
      {checkbox}
    </label>
  );
};
