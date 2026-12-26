import { answerVersionJob } from '../runtime/versions/versionJobs';
import { work } from '../runtime/workerOrHere';

work(async () => answerVersionJob);
