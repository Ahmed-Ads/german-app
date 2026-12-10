/**
 * CommonJS facade for tests/helpers/app-source.js.
 *
 * The canonical helper is ESM (the Vitest suite is ESM). Node 20.19+ can load
 * ESM from CommonJS, so `require('./app-source.cjs')` exposes the same API.
 */
module.exports = require('./app-source.js');
