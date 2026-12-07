import { execFileSync, spawnSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

const destination = process.argv[2];
if (!destination || path.basename(destination) !== "SillyTavern-PocketTavern")
  throw new Error("Expected the SillyTavern-PocketTavern build output directory");

const root = path.resolve(import.meta.dirname, "..");
const { pocketTavern } = JSON.parse(await readFile(path.join(root, "runtime.lock.json"), "utf8"));
const cache = path.join(root, ".build", "third-party", "pocket-tavern.git");
await mkdir(cache, { recursive: true });
execFileSync("git", ["init", "--quiet", "--bare", cache]);
const git = ["-C", cache];
if (spawnSync("git", [...git, "cat-file", "-e", pocketTavern.commit + "^{commit}"]).status !== 0) {
  execFileSync("git", [...git, "fetch", "--quiet", "--depth=1", "--no-tags",
    "https://github.com/" + pocketTavern.repository + ".git", pocketTavern.commit + ":refs/tags/v" + pocketTavern.version], { stdio: "inherit" });
}

const manifest = JSON.parse(execFileSync("git", [...git, "show", pocketTavern.commit + ":manifest.json"]));
if (manifest.version !== pocketTavern.version)
  throw new Error("Pocket Tavern manifest version differs from runtime.lock.json");

// git archive reads the pinned tree directly, including its original licenses.
const archive = execFileSync("git", [...git, "archive", "--format=tar", pocketTavern.commit,
  "manifest.json", "index.js", "style.css", "changelog.js", "app.webmanifest",
  "src", "styles", "locales", "assets", "LICENSE", "THIRD_PARTY_NOTICES.md",
], { maxBuffer: 16 * 1024 * 1024 });
await mkdir(path.dirname(destination), { recursive: true });
const staged = await mkdtemp(destination + ".tmp-");
try {
  execFileSync("tar", ["-xf", "-", "-C", staged], { input: archive });
  execFileSync("git", [
    "--git-dir", cache, "--work-tree", staged, "apply",
    path.join(root, "runtime/pocket-tavern/ios-chat-home.patch"),
  ], { cwd: staged, stdio: "inherit" });
  const searchStyle = await readFile(path.join(root, "runtime/pocket-tavern/settings-search.css"), "utf8");
  await appendFile(path.join(staged, "style.css"), "\n" + searchStyle);
  await rm(destination, { force: true, recursive: true });
  await rename(staged, destination);
} finally {
  await rm(staged, { force: true, recursive: true });
}
console.log("Packaged Pocket Tavern " + manifest.version);
