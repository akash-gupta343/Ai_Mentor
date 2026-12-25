const isConfigFile = (files) => files.filter((file) => !file.endsWith("lint-staged.config.js"));

module.exports = {
  "*.{js,jsx}": (files) => (isConfigFile(files).length ? "npm run lint" : []),
  "*.{js,jsx,ts,tsx}": (files) => (isConfigFile(files).length ? "npm run test" : []),
  "*.py": () => "node ai_service/run-tests.cjs",
};
