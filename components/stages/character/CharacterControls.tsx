import { useRef } from "react";
import { LayoutGrid, Pencil, Upload } from "lucide-react";

export const CharacterControls = ({
  onOpenGettingStarted,
  onDrawObject,
  onImport,
}: {
  onOpenGettingStarted: () => void;
  onDrawObject: () => void;
  onImport: (file: File) => void;
}) => {
  const projectInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="mt-4 grid gap-2" data-testid="character-controls">
      <button
        className="btn-secondary"
        aria-label="Open Getting Started"
        data-feature-id="character.gettingStarted"
        onClick={onOpenGettingStarted}
      >
        <LayoutGrid size={16} /> Getting Started
      </button>
      <button type="button" className="btn-secondary" data-testid="character-draw-object" data-feature-id="character.drawObject"
        onClick={onDrawObject}><Pencil size={16} /> Draw object</button>
      <button
        type="button"
        className="btn-secondary cursor-pointer"
        onClick={() => projectInputRef.current?.click()}
      >
        <Upload size={16} /> Open Project
      </button>
      <input
        ref={projectInputRef}
        data-testid="onboarding-import-input"
        hidden
        type="file"
        accept="application/json,.motioncraft,.motioncraft.json,.motionsmith,.motionsmith.json,.json"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) onImport(file);
        }}
      />
    </div>
  );
};
