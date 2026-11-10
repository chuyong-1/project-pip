// Saves tasks and Pip's state as JSON files in the "data" folder (on this PC only). Split by area in src/store/;
// everything is re-exported here, so the rest of Pip keeps using `import * as store from "./store.js"`.
export * from "./store/json.js";
export * from "./store/tasks.js";
export * from "./store/state.js";
export * from "./store/sessions.js";
export * from "./store/questions.js";
export * from "./store/records.js";
export * from "./store/drafts.js";
