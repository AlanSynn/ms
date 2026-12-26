import { work } from "../runtime/workerOrHere";

work(async () => (await import("../runtime/recommendations/mechanismRecommendationJob")).answerMechanismRecommendation);
