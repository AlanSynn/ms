import type { RefObject } from "react";
import { FileJson, LayoutGrid, PackagePlus, Pencil, Upload } from "lucide-react";

import { ContextHelp } from "../../ui/ContextHelp";

export const CharacterImportControls = ({
  packageInputRef,
  objectInputRef,
  importInputRef,
  onOpenGettingStarted,
  onAddSceneObject,
  onDrawObject,
  sceneObjectDisabled,
  onPackage,
  onImport,
}: {
  packageInputRef: RefObject<HTMLInputElement | null>;
  objectInputRef: RefObject<HTMLInputElement | null>;
  importInputRef: RefObject<HTMLInputElement | null>;
  onOpenGettingStarted: () => void;
  onAddSceneObject: (file: File) => void;
  onDrawObject: () => void;
  sceneObjectDisabled?: boolean;
  onPackage: (files: File[]) => void;
  onImport: (file: File) => void;
}) => (
  <div className="mt-4 grid gap-2" data-testid="character-import-controls">
    <button
      className="btn-secondary"
      aria-label="Open Getting Started"
      data-feature-id="character.gettingStarted"
      onClick={onOpenGettingStarted}
    >
      <LayoutGrid size={16} /> Getting Started
    </button>
    <div className="grid gap-2" role="group" aria-label="Character files">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary flex-1 cursor-pointer"
          aria-label="Load character file"
          data-feature-id="character.loadCharacterFile"
          onClick={() => packageInputRef.current?.click()}
        >
          <FileJson size={16} /> Load character file
        </button>
        <ContextHelp helpId="character.loadCharacterFile" />
      </div>
      <button type="button" className="btn-secondary" data-testid="character-draw-object" data-feature-id="character.drawObject"
        disabled={sceneObjectDisabled} onClick={onDrawObject}><Pencil size={16} />Draw object</button>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary flex-1 cursor-pointer"
          data-testid="character-add-scene-object"
          data-feature-id="character.loadObjectFile"
          data-feature-blocker={sceneObjectDisabled ? "Finish loading the character first." : undefined}
          disabled={sceneObjectDisabled}
          onClick={() => objectInputRef.current?.click()}
        >
          <PackagePlus size={16} /> Import object
        </button>
        <ContextHelp helpId="character.loadObjectFile" />
      </div>
    </div>
    <input
      ref={objectInputRef}
      data-testid="scene-object-image-input"
      data-object-image-worker="on-demand"
      hidden
      type="file"
      disabled={sceneObjectDisabled}
      accept="image/png,image/jpeg,image/webp,image/svg+xml"
      onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file) onAddSceneObject(file);
      }}
    />
    <input
      ref={packageInputRef}
      data-testid="blank-package-input"
      hidden
      type="file"
      multiple
      accept=".json,.yaml,.yml,image/png,image/jpeg,image/webp,image/svg+xml"
      onChange={(e) => {
        const files = e.currentTarget.files
          ? (Array.from(e.currentTarget.files) as File[])
          : [];
        e.currentTarget.value = "";
        if (files.length) onPackage(files);
      }}
    />
    <button
      type="button"
      className="btn-secondary cursor-pointer"
      onClick={() => importInputRef.current?.click()}
    >
      <Upload size={16} /> Open Project
    </button>
    <input
      ref={importInputRef}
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
