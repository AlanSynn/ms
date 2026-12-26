import { work } from "../runtime/workerOrHere";

work(async () => (await import("../runtime/import/projectImportJob")).answerProjectImport);
