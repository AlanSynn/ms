import type { ComponentProps } from "react";

import { ahead } from "../runtime/onDemand";
import { useLaterView } from "./ui/laterView";

type DeferredThreePuppetPreviewProps = ComponentProps<
  (typeof import("./ThreePuppetPreview"))["ThreePuppetPreview"]
>;

const previewFile = ahead(() => import("./ThreePuppetPreview"));
export const preloadThreePuppetPreview = async () => (await previewFile()).ThreePuppetPreview;
/** What the first 3D view waits for once its file is here. */
export const warmThreePreviews = async () => (await previewFile()).warmRenderer();

export const DeferredThreePuppetPreview = ({
  testId = "three-puppet",
  ...props
}: DeferredThreePuppetPreviewProps) => {
  const { View, failed, retry } = useLaterView(preloadThreePuppetPreview);
  if (View) return <View {...props} testId={testId} />;
  return (
    <div
      className="three-puppet-overlay flex items-center justify-center"
      data-testid={`${testId}-loading`}
      data-preview-load-state={failed ? "failed" : "loading"}
      aria-hidden={failed ? undefined : "true"}
    >
      {failed && (
        <button
          type="button"
          className="btn-secondary"
          style={{ pointerEvents: "auto" }} // The view around it lets every press through to the page.
          data-testid={`${testId}-retry`}
          onClick={retry}
        >
          Retry preview
        </button>
      )}
    </div>
  );
};
