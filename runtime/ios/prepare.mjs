import { execFileSync, spawnSync } from "node:child_process";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { prepareModelConsent } from "../ios-model-consent/prepare.mjs";

if (!process.argv[2]) throw new Error("Expected a prepared SillyTavern bundle directory");
const destination = path.resolve(process.argv[2]);
const adapter = import.meta.dirname;
const gitDir = path.resolve(adapter, "../../.build/third-party/pocket-tavern.git");
const gitArgs = ["--git-dir", gitDir, "--work-tree", destination, "apply"];

for (const file of ["sillytavern-bundled.patch", "pocket-bundled.patch"]) {
  const patch = path.join(adapter, file);
  // The manual development helper also accepts an already prepared runtime.
  if (spawnSync("git", [...gitArgs, "--reverse", "--check", patch], { cwd: destination }).status === 0) continue;
  execFileSync("git", [...gitArgs, patch], { cwd: destination, stdio: "inherit" });
}
await copyFile(path.join(adapter, "bundled-extensions.js"), path.join(destination, "src/endpoints/extensions.js"));
await prepareModelConsent(destination);
