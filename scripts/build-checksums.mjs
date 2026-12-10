import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
const files = [];
async function walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) await walk(path);
    else if (e.isFile() && (/[/\\]release[/\\]bundle[/\\]/.test(path) && /\.(dmg|exe|msi|deb|rpm|AppImage|tar\.gz|sig)$/.test(path) || /[/\\]release[/\\]zwotrainer(?:\.exe)?$/i.test(path))) {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      files.push({ path: path.replaceAll('\\', '/'), sha256: hash.digest('hex') });
    }
  }
}
await walk('src-tauri/target');
if (!files.length) throw new Error('No build outputs found');
files.sort((a,b) => a.path.localeCompare(b.path));
await writeFile('build-checksums.json', JSON.stringify({ commit: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), files },null,2)+'\n');
