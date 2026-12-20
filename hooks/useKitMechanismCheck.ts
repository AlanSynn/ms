import { useEffect, useState } from "react";
import type { KitMechanismCheck } from "../utils/fabricationValidationRules";

/**
 * A kit project's mechanism check (utils/kitDesignCheck.ts), loaded when the project first has a
 * kit so that the startup bundle holds no kit code. Until it arrives, fabrication validation reports
 * the kit as being checked instead of skipping it. A build with kits off never loads it.
 */
export const useKitMechanismCheck = (projectHasKit: boolean): KitMechanismCheck | undefined => {
  const [check, setCheck] = useState<KitMechanismCheck>();
  useEffect(() => {
    if (!__MOTIONCRAFT_KIT_PILOT__ || !projectHasKit || check) return;
    let live = true;
    import("../utils/kitDesignCheck").then(
      (module) => {
        if (live) setCheck(() => module.kitCheckForProjectMechanism);
      },
      // A failed load leaves the kit pending; the stage that needs the check fails to load too.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [projectHasKit, check]);
  return check;
};
