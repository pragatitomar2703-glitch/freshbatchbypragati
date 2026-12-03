// Packages the complete source code into a ZIP, ready to unpack and push to GitHub.
//
//   npm run package                 → fresh-batch-by-pragati-complete-source.zip
//   npm run package -- --out my.zip
//
// Includes every file tracked by Git plus new files that aren't ignored, inside a
// top-level "fresh-batch-by-pragati/" folder. Never includes node_modules/, dist/,
// .netlify/ (local database, caches), .env files with real values, or the ZIP itself.
// Outside a Git checkout it walks the folder with the same exclusions.
// Plain Node (no dependencies), so it works on Windows, macOS and Linux.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const ZIP_NAME = "fresh-batch-by-pragati-complete-source.zip";
const FOLDER = "fresh-batch-by-pragati";
const outArg = process.argv.indexOf("--out");
const out = resolve(root, outArg > -1 ? process.argv[outArg + 1] : ZIP_NAME);

const excluded = (f) =>
  /(^|\/)(node_modules|dist|\.git)(\/|$)/.test(f) ||
  (f.startsWith(".netlify/") && !f.startsWith(".netlify/features/")) ||
  (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example")) ||
  f.endsWith(".zip") ||
  /(^|\/)(\.DS_Store|Thumbs\.db)$/.test(f) ||
  f.endsWith(".log");

function listFiles() {
  try {
    const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    // --cached can list files deleted from the working tree: keep only ones that exist.
    return listed.split("\0").filter((f) => f && !excluded(f) && isFile(join(root, f)));
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        const rel = relative(root, full).split(sep).join("/");
        if (excluded(rel)) continue;
        if (statSync(full).isDirectory()) walk(full);
        else files.push(rel);
      }
    };
    walk(root);
    return files;
  }
}

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function dosDateTime(date) {
  const d = date.getFullYear() < 1980 ? new Date(1980, 0, 1) : date;
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const files = listFiles().sort();
const locals = [];
const centrals = [];
let offset = 0;

for (const file of files) {
  const full = join(root, file);
  const data = readFileSync(full);
  const stat = statSync(full);
  const name = Buffer.from(`${FOLDER}/${file}`, "utf8");
  const deflated = deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const body = useDeflate ? deflated : data;
  const crc = crc32(data) >>> 0;
  const { time, date } = dosDateTime(stat.mtime);
  const mode = (stat.mode & 0o111 ? 0o100755 : 0o100644) >>> 0;

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8 names
  local.writeUInt16LE(useDeflate ? 8 : 0, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  locals.push(local, name, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(useDeflate ? 8 : 0, 10);
  central.writeUInt16LE(time, 12);
  central.writeUInt16LE(date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE((mode << 16) >>> 0, 38); // external attributes: Unix permissions
  central.writeUInt32LE(offset, 42);
  centrals.push(central, name);

  offset += local.length + name.length + body.length;
}

const centralSize = centrals.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

writeFileSync(out, Buffer.concat([...locals, ...centrals, end]));
const size = statSync(out).size;
console.log(`✔ ${relative(root, out)}: ${files.length} files, ${(size / 1024).toFixed(0)} KB (folder "${FOLDER}/")`);
