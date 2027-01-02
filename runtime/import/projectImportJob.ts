import type { ProjectState } from "../../types";
import { validateProjectImportFile } from "./projectImportPolicy";
import { readPortableProjectBundle } from '../versions/versionPortable';
import type { VersionArchive } from '../versions/versionTypes';
import type { Job } from "../workerOrHere";

export type ProjectImportWorkerRequest = {
  type: "import";
  generationId: number;
  file: File;
};

export type ProjectImportWorkerResponse =
  | {
      type: "result";
      generationId: number;
      project: ProjectState;
      sourceName: string;
      history?: VersionArchive;
    }
  | { type: "error"; generationId: number; message: string };

export const runProjectImportJob = async (file: File) => {
  validateProjectImportFile(file, { allowHistory: true });
  const text = await file.text();
  let document;
  // The parser's own words help nobody in a classroom.
  try { document = JSON.parse(text); } catch { throw new Error('This file is not a MotionCraft project, or it is damaged. Choose another file.'); }
  if (!document?.history && file.size > 12 * 1024 * 1024) throw new Error('Project file is larger than the 12 MB current-state limit.');
  const { project, history } = await readPortableProjectBundle(document);
  return { project, history, sourceName: file.name };
};

/** Answers one request, in the worker or in the app itself (`runtime/workerOrHere.ts`). */
export const answerProjectImport: Job<ProjectImportWorkerRequest, ProjectImportWorkerResponse> = async (data, post) => {
  try {
    const result = await runProjectImportJob(data.file);
    post({
      type: "result",
      generationId: data.generationId,
      ...result,
    });
  } catch (error) {
    post({
      type: "error",
      generationId: data.generationId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
