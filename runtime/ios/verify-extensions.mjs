import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";

const project = path.resolve(process.argv[2]);
const root = await mkdtemp(path.join(tmpdir(), "tavtale-bundled-extensions-"));
const data = path.join(root, "data");
const installed = path.join(data, "default-user/extensions");
const pocket = "SillyTavern-PocketTavern";
const prefix = "/scripts/extensions/third-party/";
const marker = "fixture content";
let server;
let stopped;

try {
  for (const name of [pocket, "LocalFixture"]) {
    const dir = path.join(installed, name);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "manifest.json"), JSON.stringify({ display_name: name, version: "fixture" }));
    await writeFile(path.join(dir, "index.js"), marker);
    await writeFile(path.join(dir, "local-only.txt"), marker);
  }

  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));

  server = spawn(process.execPath, [
    "server.js", "--port", String(port), "--listen=false", "--enableIPv6=false",
    "--browserLaunchEnabled=false", "--dataRoot", data, "--configPath", path.join(root, "config.yaml"),
  ], { cwd: project, stdio: "ignore" });
  stopped = once(server, "close");
  const origin = `http://127.0.0.1:${port}`;
  let csrf;
  for (let attempt = 0; attempt < 240; attempt++) {
    if (server.exitCode !== null) throw new Error("SillyTavern stopped before becoming ready");
    csrf = await fetch(origin + "/csrf-token").catch(() => null);
    if (csrf?.ok) break;
    await setTimeout(250);
  }
  assert.ok(csrf?.ok, "SillyTavern did not become ready");
  const cookie = csrf.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  const { token } = await csrf.json();
  const headers = { Cookie: cookie, "X-CSRF-Token": token, "Content-Type": "application/json" };
  const get = url => fetch(origin + url, { headers });

  const listing = await get("/api/extensions/discover");
  assert.equal(listing.status, 200);
  const names = await listing.json();
  assert.ok(names.every(entry => entry.type === "system"));
  assert.ok(names.some(entry => entry.name === "assets"));
  assert.deepEqual(names.filter(entry => entry.name.startsWith("third-party/")), [
    { type: "system", name: "third-party/" + pocket },
  ]);
  const packaged = path.join(project, "public", prefix, pocket);
  for (const file of ["manifest.json", "index.js"]) {
    const resource = await get(prefix + pocket + "/" + file);
    assert.equal(resource.status, 200);
    assert.equal(await resource.text(), await readFile(path.join(packaged, file), "utf8"));
  }
  assert.equal((await get(prefix + pocket + "/local-only.txt")).status, 404);
  assert.equal((await get(prefix + "LocalFixture/index.js")).status, 404);
  for (const action of ["install", "update", "switch", "delete", "move", "branches", "version"]) {
    const response = await fetch(origin + "/api/extensions/" + action, { method: "POST", headers, body: "{}" });
    assert.equal(response.status, 404, action);
  }
  assert.equal(await readFile(path.join(installed, pocket, "index.js"), "utf8"), marker);
  assert.equal(await readFile(path.join(installed, "LocalFixture/index.js"), "utf8"), marker);
  console.log("Verified bundled discovery, same-name isolation, immutable endpoints, and retained local files.");
} finally {
  if (server && server.exitCode === null) server.kill();
  if (stopped) await stopped;
  await rm(root, { recursive: true, force: true });
}
