import { spawnSync } from "node:child_process";
import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
const plugin = join(root, "artifacts", `${manifest.UUID}.sdPlugin`);
await mkdir(join(plugin, "bin"), { recursive: true });

const dotnet = spawnSync(process.env.MUSIC_NAS_DOTNET || "dotnet", [
  "publish", join(root, "helper", "MusicNasBackup.Helper.csproj"),
  "--configuration", "Release", "--no-self-contained",
  "--artifacts-path", join(root, "artifacts", "helper-build"),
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
await copyFile(join(root, "manifest.json"), join(plugin, "manifest.json"));
await cp(join(root, "icon"), join(plugin, "icon"), { recursive: true });
await cp(join(root, "inspector"), join(plugin, "inspector"), { recursive: true });
const idleIcon = await readFile(join(root, "icon", "idle.svg"));
await Promise.all([["", 256], ["@2x", 512]].map(async ([suffix, size]) => {
  const renderer = new Resvg(idleIcon, { fitTo: { mode: "width", value: size }, font: { loadSystemFonts: false } });
  await writeFile(join(plugin, `${manifest.Icon}${suffix}.png`), renderer.render().asPng());
}));
console.log(plugin);
