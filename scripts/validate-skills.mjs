import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

const root = join(import.meta.dirname, '../skills');
const catalog = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
assert.ok(Array.isArray(catalog.skills) && catalog.skills.length, 'Expected a nonempty skills array');

const published = catalog.skills.flatMap((skill) => {
  assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.match(skill.version, /^\S+$/, `${skill.name}: missing catalog version`);
  assert.ok(Array.isArray(skill.files) && skill.files.includes('SKILL.md'), `${skill.name}: missing SKILL.md`);
  return skill.files.map((file) => {
    assert.ok(
      file.split('/').every((part) => /^[\w-][\w.-]*$/.test(part)),
      `${skill.name}: invalid path ${file}`,
    );
    return `${skill.name}/${file}`;
  });
});

// A local checkout can hide missing downloads. Every file must ship exactly once.
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
assert.deepEqual(['index.json', ...published].sort(), files.sort(), 'Catalog and skills directory differ');

const documents = new Map();
for (const file of published) {
  if (!file.endsWith('.md')) continue;
  const text = readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  if (file.endsWith('/SKILL.md')) {
    const header = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    assert.ok(header?.split('\n').includes(`name: ${posix.dirname(file)}`), `${file}: name must match directory`);
    assert.match(header, /^description: +\S/m, `${file}: missing description`);
  }
  // Ignore headings and links in example task documents.
  documents.set(file, text.replace(/^```[\s\S]*?^``` *$/gm, ''));
}

for (const [file, text] of documents) {
  for (const [, link] of text.matchAll(/\]\(([^\s)]+)\)/g)) {
    if (URL.canParse(link)) continue;
    const [path, anchor] = link.split('#');
    const target = path ? posix.join(posix.dirname(file), path) : file;
    assert.ok(published.includes(target), `${file}: unpublished link target ${link}`);
    if (!anchor) continue;
    const headings = Array.from(documents.get(target).matchAll(/^#{1,6} +(.+)$/gm), (match) =>
      match[1]
        .trim()
        .toLowerCase()
        .replace(/[^\w -]/g, '')
        .replaceAll(' ', '-'),
    );
    assert.ok(headings.includes(anchor), `${file}: missing heading ${link}`);
  }
}

console.log(`Validated ${catalog.skills.length} skills and ${published.length} published files.`);
