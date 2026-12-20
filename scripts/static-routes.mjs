// Keep direct visits working even on static hosts without an SPA rewrite.
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const app = await readFile('src/App.tsx', 'utf8');
const html = await readFile('dist/index.html', 'utf8');
assert.match(html, /src="\/assets\//);
const routes = new Set();
for (const [, route] of app.matchAll(/<Route\s+path="(\/?[a-z-]+)"/g)) {
  routes.add(route.startsWith('/') ? route : '/app/' + route);
}
for (const required of ['/login','/app','/app/donor','/app/shelter','/app/volunteer']) {
  assert(routes.has(required), 'Missing static entry for ' + required);
}
for (const route of routes) {
  const dir = 'dist' + route;
  await mkdir(dir, {recursive:true});
  await copyFile('dist/index.html', dir + '/index.html');
  assert.equal(await readFile(dir + '/index.html', 'utf8'), html);
}
console.log('Verified static route entries:', routes.size);
