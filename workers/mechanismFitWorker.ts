import { work } from '../runtime/workerOrHere';

work(async () => (await import('../runtime/fitting/mechanismFitJob')).answerMechanismFit);
