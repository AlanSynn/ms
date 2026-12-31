import { useEffect, useState } from "react";
import { ahead, type CodeFile } from "../runtime/onDemand";
import type { CollisionCheck, KitMechanismCheck } from "../utils/fabricationValidationRules";

// Without a use it must go: a build with kits off holds no kit code.
const kitDesignCheck = /* @__PURE__ */ ahead(() => import("../utils/kitDesignCheck"));
const collidingParts = ahead(() => import("../utils/collidingParts"));

/** What a code file holds, once it is needed for the first time and has arrived. */
const useWhenNeeded = <Module, Check>(isNeeded: boolean, file: CodeFile<Module>, checkOf: (module: Module) => Check): Check | undefined => {
  const [check, setCheck] = useState<Check>();
  useEffect(() => {
    if (!isNeeded || check) return;
    let live = true;
    file().then(
      (module) => {
        if (live) setCheck(() => checkOf(module));
      },
      // A failed load leaves the check pending; the stage that needs it fails to load too.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [isNeeded, check]);
  return check;
};

/**
 * The checks of the status dock that the startup bundle does not hold. A kit project's mechanism check (utils/kitDesignCheck.ts)
 * loads when the project first has a kit. Until it arrives, fabrication validation reports the kit as being checked instead of
 * skipping it. A build with kits off never loads it. What runs into each other (utils/collidingParts.ts) loads with the first
 * step that says what blocks the build, which brings the same file.
 */
export const useFabricationChecks = (projectHasKit: boolean, saysWhatBlocks: boolean): { kitCheck?: KitMechanismCheck; collisionCheck?: CollisionCheck } => ({
  kitCheck: useWhenNeeded(__MOTIONCRAFT_KIT_PILOT__ && projectHasKit, kitDesignCheck, (module) => module.kitCheckForMechanism),
  collisionCheck: useWhenNeeded(saysWhatBlocks, collidingParts, (module) => module.collisionIssues),
});
