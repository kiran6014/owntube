#!/usr/bin/env node
// Helps package the Owntube Activity extension for a force-install with
// Chrome policy (see docs/extension-windows-forceinstall.md).
//
//   node tools/extension-package.mjs prepare <folder>
//       Copies extension/ to <folder>/owntube-activity and adds an
//       "update_url" pointing at <folder>/updates.xml, so Chrome can update
//       the installed extension from there later.
//
//   node tools/extension-package.mjs manifest <folder> [--base <url>]
//       After Chrome's "Pack extension" made owntube-activity.crx and
//       owntube-activity.pem in <folder>: prints the extension ID, writes
//       <folder>/updates.xml (the update manifest) and prints the registry
//       lines to add. --base serves the files from a web address instead of
//       the folder (e.g. https://example.com/ext).
//
// Uses only Node's own modules. Nothing is sent anywhere.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.join(here, '..', 'extension');
const NAME = 'owntube-activity';

/** Chrome's extension ID: SHA-256 of the public key (DER), first 32 hex digits written with a–p. */
export function extensionId(pem) {
  const der = crypto.createPublicKey(crypto.createPrivateKey(pem)).export({ type: 'spki', format: 'der' });
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

/** file:///C:/Folder/name on Windows, file:///home/... elsewhere. */
const fileUrl = (p) => pathToFileURL(path.resolve(p)).href;

export function updateManifest(id, version, codebase) {
  return `<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='${id}'>
    <updatecheck codebase='${codebase}' version='${version}' />
  </app>
</gupdate>
`;
}

async function prepare(folder, base) {
  const out = path.join(folder, NAME);
  await fs.rm(out, { recursive: true, force: true });
  await fs.cp(source, out, { recursive: true });
  const mf = JSON.parse(await fs.readFile(path.join(out, 'manifest.json'), 'utf8'));
  mf.update_url = base ? `${base.replace(/\/+$/, '')}/updates.xml` : fileUrl(path.join(folder, 'updates.xml'));
  await fs.writeFile(path.join(out, 'manifest.json'), `${JSON.stringify(mf, null, 2)}\n`);
  console.log(`Copied the extension (version ${mf.version}) to:\n  ${out}\nUpdate address in its manifest:\n  ${mf.update_url}\n`);
  console.log(`Next: in Chrome open chrome://extensions, turn on Developer mode, press "Pack extension",`);
  console.log(`Extension root directory: ${out}`);
  console.log(`Private key file: leave empty the first time; afterwards always choose ${path.join(folder, `${NAME}.pem`)}`);
  console.log(`Then run: node tools/extension-package.mjs manifest "${folder}"${base ? ` --base ${base}` : ''}`);
}

async function manifest(folder, base) {
  const pemFile = path.join(folder, `${NAME}.pem`);
  const crxFile = path.join(folder, `${NAME}.crx`);
  const pem = await fs.readFile(pemFile, 'utf8').catch(() => null);
  if (!pem) throw new Error(`No ${pemFile}. Pack the extension in Chrome first (see "prepare").`);
  await fs.access(crxFile).catch(() => {
    throw new Error(`No ${crxFile}. Pack the extension in Chrome first.`);
  });
  const mf = JSON.parse(await fs.readFile(path.join(folder, NAME, 'manifest.json'), 'utf8'));
  const id = extensionId(pem);
  const root = base ? base.replace(/\/+$/, '') : null;
  const updates = root ? `${root}/updates.xml` : fileUrl(path.join(folder, 'updates.xml'));
  const codebase = root ? `${root}/${NAME}.crx` : fileUrl(crxFile);
  await fs.writeFile(path.join(folder, 'updates.xml'), updateManifest(id, mf.version, codebase));
  console.log(`Extension ID: ${id}`);
  console.log(`Version:      ${mf.version}`);
  console.log(`Wrote ${path.join(folder, 'updates.xml')} (codebase ${codebase})\n`);
  console.log('Registry lines (Command Prompt as administrator):');
  console.log(`  reg add "HKLM\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallForcelist" /v 1 /t REG_SZ /d "${id};${updates}" /f`);
  console.log(`  reg add "HKLM\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${id}\\policy" /v serverUrl /t REG_SZ /d "https://YOUR-OWNTUBE-ADDRESS" /f`);
  console.log(`  reg add "HKLM\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${id}\\policy" /v token /t REG_SZ /d "otx_YOUR_CHILDS_TOKEN" /f`);
  if (mf.update_url !== updates) console.log(`\nNote: the copied manifest's update_url is ${mf.update_url}, not ${updates}. Run "prepare" again with the same --base, then pack again.`);
}

const [cmd, folder, ...rest] = process.argv.slice(2);
const bi = rest.indexOf('--base');
const base = bi >= 0 ? rest[bi + 1] : null;
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    if (!folder || !['prepare', 'manifest'].includes(cmd)) {
      console.log('Usage:\n  node tools/extension-package.mjs prepare <folder> [--base <url>]\n  node tools/extension-package.mjs manifest <folder> [--base <url>]');
      process.exitCode = 1;
    } else if (base && !/^https?:\/\//.test(base)) {
      throw new Error('--base must start with https:// (or http://).');
    } else if (cmd === 'prepare') await prepare(folder, base);
    else await manifest(folder, base);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
