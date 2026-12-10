import { loadFunction } from './helpers/app-source.js';

// Kept for backwards compatibility with older helpers; new tests should
// import from ./helpers/app-source.js directly.
export { extractFunction } from './helpers/app-source.js';

const normCode = loadFunction('normalizeDe');
const evalCode = loadFunction('evaluateWrittenAnswer');

export const normalizeDe = new Function(`${normCode}\nreturn normalizeDe;`)();
export const evaluateWrittenAnswer = new Function(`${normCode}\n${evalCode}\nreturn evaluateWrittenAnswer;`)();
