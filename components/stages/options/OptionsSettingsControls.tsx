import type { ReactNode } from "react";

import { ContextHelp } from "../../ui/ContextHelp";
import type { ContextHelpId } from "../../../utils/contextHelp";

// Three short groups a student can read at a glance; teacher and diagnostic
// settings wait in the collapsed Advanced section.
export const OPTIONS_SECTION_MANIFEST = [
  { id: "workspace", label: "Workspace" },
  { id: "saving", label: "Saving" },
  { id: "fabrication", label: "Build" },
  { id: "advanced", label: "Advanced" },
] as const;

export type OptionsSectionMeta = (typeof OPTIONS_SECTION_MANIFEST)[number];

export const optionSection = (id: OptionsSectionMeta["id"]) =>
  OPTIONS_SECTION_MANIFEST.find((section) => section.id === id)!;

// DOM ids carry a prefix: a bare "workspace" would collide with the stage
// container that "Skip to workspace" targets.
export const optionSectionAnchor = (id: OptionsSectionMeta["id"]) => `options-section-${id}`;

export const SettingsSection = ({
  section,
  children,
}: {
  section: OptionsSectionMeta;
  children: ReactNode;
}) => (
  <section
    id={optionSectionAnchor(section.id)}
    className="settings-section"
    data-testid={`options-${section.id}`}
    aria-labelledby={`${optionSectionAnchor(section.id)}-title`}
  >
    <h3 id={`${optionSectionAnchor(section.id)}-title`} className="settings-section-title">
      {section.label}
    </h3>
    <div className="settings-section-body">{children}</div>
  </section>
);

/** The Advanced section starts closed; its groups keep teacher and diagnostic settings out of the way. */
export const AdvancedSettingsSection = ({
  section,
  open,
  onOpenChange,
  children,
}: {
  section: OptionsSectionMeta;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) => (
  <details
    id={optionSectionAnchor(section.id)}
    className="settings-section settings-advanced"
    data-testid={`options-${section.id}`}
    open={open}
    onToggle={(event) => onOpenChange(event.currentTarget.open)}
  >
    <summary className="settings-advanced-summary">
      <h3 className="settings-section-title">{section.label}</h3>
    </summary>
    <div className="settings-advanced-groups">{children}</div>
  </details>
);

export const SettingsGroup = ({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) => (
  <div className="settings-group" data-testid={testId}>
    <h4 className="settings-group-title">{title}</h4>
    <div className="settings-section-body">{children}</div>
  </div>
);

export const SelectField = ({
  label,
  helpId,
  value,
  onChange,
  children,
}: {
  label: string;
  helpId?: ContextHelpId;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) => {
  const select = (
    <select
      aria-label={label}
      className="field mt-1"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </select>
  );
  // The help button sits beside the label, never inside it, so the label stays with its select.
  if (helpId) return (
    <div className="field-label select-field has-help">
      <label className="has-help-label">
        <span>{label}</span>
        {select}
      </label>
      <ContextHelp helpId={helpId} className="has-help-button" />
    </div>
  );
  return (
    <label className="field-label">
      <span className="inline-flex items-center gap-1">{label}</span>
      {select}
    </label>
  );
};
