import { ahead } from "../../../runtime/onDemand";
import { useLaterView } from "../../ui/laterView";
import type { ThreeFoundryPreviewProps } from "./ThreeFoundryPreview";

export const preloadThreeFoundryPreview = ahead(
  async () => (await import("./ThreeFoundryPreview")).ThreeFoundryPreview,
);

export const DeferredThreeFoundryPreview = (props: ThreeFoundryPreviewProps) => {
  const { View, failed, retry } = useLaterView(preloadThreeFoundryPreview);
  if (View) return <View {...props} />;
  return (
    <div
      className="foundry-preview flex h-[520px] w-full items-center justify-center"
      data-testid="foundry-preview-loading"
      data-preview-load-state={failed ? "failed" : "loading"}
      aria-hidden={failed ? undefined : "true"}
    >
      {failed && (
        <button
          type="button"
          className="btn-secondary"
          data-testid="foundry-preview-retry"
          onClick={retry}
        >
          Retry preview
        </button>
      )}
    </div>
  );
};
