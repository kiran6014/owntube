import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { extensionId, updateManifest } from '../tools/extension-package.mjs';

test('extension ID from the private key: 32 letters a–p, same key same ID', () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const id = extensionId(pem);
  assert.match(id, /^[a-p]{32}$/);
  assert.equal(extensionId(pem), id);
  // Chrome's rule: SHA-256 of the public key (DER), first 16 bytes, each hex digit 0–f written as a–p.
  const der = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  assert.equal(id, hex.replace(/./g, (c) => 'abcdefghijklmnop'[parseInt(c, 16)]));
});

test('update manifest names the ID, version and package', () => {
  const xml = updateManifest('a'.repeat(32), '1.3.1', 'file:///C:/OwntubeExtension/owntube-activity.crx');
  assert.match(xml, /<app appid='a{32}'>/);
  assert.match(xml, /codebase='file:\/\/\/C:\/OwntubeExtension\/owntube-activity.crx' version='1.3.1'/);
});
