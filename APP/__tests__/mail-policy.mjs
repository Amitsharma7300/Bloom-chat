import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
async function load(file) {
  let source = await readFile(new URL(file, import.meta.url), 'utf8');
  source = source.replace("import { db } from './database.js';", '');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
const client = await load('../src/lib/mailPolicy.ts');
const server = await load('../../BACKEND/src/mailPolicy.ts');
for (const policy of [client, server]) {
  assert.equal(policy.MAIL_WORD_LIMIT, 200);
  assert.equal(policy.mailWords('', ''), 0);
  assert.equal(policy.mailWords('Subject', ' hello\n\tworld '), 3);
  assert.equal(policy.mailWords('नमस्ते', 'आप कैसे हैं'), 4);
  assert.equal(policy.mailWords('', 'hello\u00a0world'), 2);
  assert.equal(policy.mailWords('', 'word '.repeat(200)), 200);
  assert.equal(policy.mailWords('subject', 'word '.repeat(200)), 201);
}
console.log('Mail word counting passed: subject, body, Unicode whitespace, Hindi, exact 200 and over-limit parity.');
