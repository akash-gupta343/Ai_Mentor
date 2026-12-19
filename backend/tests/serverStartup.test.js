import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.resolve(backendDirectory, "..");

// Provide the child with a virtual backend .env. Reading a developer's file
// would make the test dependent on local settings and the launch directory.
const preload = `
  import fs from "node:fs";
  import path from "node:path";
  import assert from "node:assert/strict";
  const read = fs.readFileSync;
  const expected = ${JSON.stringify(path.join(backendDirectory, ".env"))};
  delete process.env.STARTUP_ENV_PROBE;
  fs.readFileSync = function (file, ...args) {
    if (typeof file === "string" && path.basename(file) === ".env") {
      return path.resolve(file) === expected ? "STARTUP_ENV_PROBE=backend" : "";
    }
    return read.call(this, file, ...args);
  };
  process.once("exit", () => {
    assert.equal(process.env.STARTUP_ENV_PROBE, "backend");
  });
`;
const checkEnvironment = "data:text/javascript," + encodeURIComponent(preload);

for (const [launchDirectory, cwd, entrypoint] of [
  ["backend directory", backendDirectory, "server.js"],
  ["repository root", repositoryRoot, "backend/server.js"],
]) {
  test(`server startup module loads from the ${launchDirectory}`, () => {
    const result = spawnSync(process.execPath, ["--import", checkEnvironment, entrypoint], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "test",
      },
      timeout: 15_000,
    });

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(result.error, undefined, result.error?.message);
  });
}
