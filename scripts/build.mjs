import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error("package.json version must use the major.minor.patch format");
}
const manifest = JSON.parse(await readFile(join(root, "manifest.template.json"), "utf8"));
manifest.Version = `${version}.0`;
const artifacts = join(root, "artifacts");
const plugin = join(artifacts, `${manifest.UUID}.sdPlugin`);
await mkdir(join(plugin, "bin"), { recursive: true });

const dotnet = spawnSync(process.env.MUSIC_NAS_DOTNET || "dotnet", [
  "publish", join(root, "helper", "MusicNasBackup.Helper.csproj"),
  "--configuration", "Release", "--no-self-contained",
  "--artifacts-path", join(artifacts, "helper-build"),
  "-p:DebugType=None", "-p:DebugSymbols=false",
  "--output", join(plugin, "bin", "helper"), "--nologo",
], { stdio: "inherit" });
if (dotnet.error) throw dotnet.error;
if (dotnet.status !== 0) process.exit(dotnet.status ?? 1);

await build({
  entryPoints: [join(root, "src", "plugin.ts")],
  outfile: join(plugin, manifest.CodePath),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  legalComments: "linked",
});
await writeFile(join(plugin, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await cp(join(root, "icon"), join(plugin, "icon"), { recursive: true });
await cp(join(root, "inspector"), join(plugin, "inspector"), { recursive: true });
const idleIcon = await readFile(join(root, "icon", "idle.svg"));
await Promise.all([["", 256], ["@2x", 512]].map(async ([suffix, size]) => {
  const renderer = new Resvg(idleIcon, { fitTo: { mode: "width", value: size }, font: { loadSystemFonts: false } });
  await writeFile(join(plugin, `${manifest.Icon}${suffix}.png`), renderer.render().asPng());
}));
console.log(plugin);

if (process.argv.includes("--pack")) {
  const output = join(artifacts, `v${version}`);
  await mkdir(output, { recursive: true });
  const pack = spawnSync(process.execPath, [
    process.env.npm_execpath, "exec", "--yes", "--package", "@elgato/cli", "--",
    "streamdeck", "pack", plugin, "--output", output,
  ], { cwd: root, stdio: "inherit" });
  if (pack.error) throw pack.error;
  if (pack.status !== 0) process.exit(pack.status ?? 1);
}
