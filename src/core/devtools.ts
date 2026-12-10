// Dev tools switch. true in the dev server and in QA builds (`npm run build:qa`); false in the release build
// (`npm run build`), where URL parameters, test scenes, the autopilot and window.__dev are all unavailable.
// Code that must be REMOVED from the release bundle has to test the literal `__DEV_TOOLS__` directly (see vite.config.ts).
export const DEV_TOOLS: boolean = __DEV_TOOLS__;
