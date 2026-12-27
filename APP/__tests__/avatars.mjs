import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/avatars.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const avatars = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const componentSource = await readFile(new URL('../src/components/PersonAvatar.tsx', import.meta.url), 'utf8');
const componentCode = ts.transpileModule(componentSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
const componentDirectory = fileURLToPath(new URL('../src/components/', import.meta.url));
const componentModule = { exports: {} };
vm.runInNewContext(componentCode, { module: componentModule, exports: componentModule.exports, require(name) {
  if (name === 'react') return React;
  if (name === 'react-native') return { Image: 'Image' };
  if (name === '../lib/avatars') return avatars;
  if (name.startsWith('../../assets/images/')) return path.resolve(componentDirectory, name);
  throw new Error(`Unexpected import: ${name}`);
} });
const PersonAvatar = componentModule.exports.default;
for (const [gender, count] of [['Man', 14], ['Woman', 10], ['Other', 1]]) {
  const options = avatars.avatarsForGender(gender);
  assert.equal(options.length, count);
  assert.equal(new Set(options).size, count);
  const rendered = [];
  for (const [index, avatar] of options.entries()) {
    assert.equal(avatars.avatarFor(gender, avatar), avatar);
    const image = PersonAvatar({ avatar, gender, blurRadius: 3 });
    const suffix = index === 0 ? '' : `-${index + 1}`;
    assert.equal(path.basename(image.props.source), `avatar-${gender.toLowerCase()}${suffix}.png`, 'Every selection must render its own portrait');
    assert.equal(image.props.blurRadius, 3);
    await access(image.props.source);
    const png = await readFile(image.props.source);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), 'Avatar must be square');
    rendered.push(image.props.source);
  }
  assert.equal(new Set(rendered).size, count, 'Selections must not collapse to the same image');
  assert.equal(avatars.avatarFor(gender, null), avatars.GENDER_AVATARS[gender]);
  assert.equal(avatars.avatarFor(gender, `bloom-avatar://${gender.toLowerCase()}/${count}`), avatars.GENDER_AVATARS[gender]);
  const legacy = avatars.avatarFor(gender, 'https://old.example.com/stable-user');
  assert.ok(options.includes(legacy));
  assert.equal(avatars.avatarFor(gender, 'https://old.example.com/stable-user'), legacy);
}
assert.equal(avatars.avatarFor('Man', 'bloom-avatar://woman/9'), avatars.GENDER_AVATARS.Man);
assert.equal(avatars.avatarFor('Other', 'bloom-avatar://other/1'), avatars.GENDER_AVATARS.Other);
const uploaded = 'data:image/png;base64,photo';
assert.equal(PersonAvatar({ avatar: uploaded, gender: 'Woman' }).props.source.uri, uploaded);
console.log('Avatars: 14 male, 10 female, all rendered variants and assets, legacy defaults, invalid selections, uploads and blur passed.');
