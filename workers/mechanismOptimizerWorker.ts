import { work } from '../runtime/workerOrHere';

work(async () => (await import('../runtime/optimizer/mechanismOptimizerJob')).answerMechanismOptimizer);
