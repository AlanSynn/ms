import { work } from "../runtime/workerOrHere";

work(async () => (await import("../runtime/blueprint/blueprintPackageJob")).answerBlueprintPackage);
