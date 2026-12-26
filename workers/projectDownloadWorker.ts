import { work } from "../runtime/workerOrHere";

work(async () => (await import("../runtime/persistence/projectDownloadJob")).answerProjectDownload);
