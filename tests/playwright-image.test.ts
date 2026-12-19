import { readFileSync } from 'node:fs';

// Dependabot bumps @playwright/test but not the Docker image the browser and
// screenshot jobs run in, and a mismatched image has no browser for the new
// package (#19, #20). Every image tag must match the locked version.
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const locked: string = lock.packages['node_modules/@playwright/test'].version;

const files = ['.github/workflows/ci.yml', 'package.json'];
const tags = files.flatMap(file =>
  [...readFileSync(file, 'utf8').matchAll(/mcr\.microsoft\.com\/playwright:v([0-9.]+)-/g)]
    .map(match => ({ file, version: match[1] })));

test('the Playwright image is used where the browser jobs run', () => {
  expect(tags.map(tag => tag.file)).toEqual(expect.arrayContaining(files));
});

test.each(tags)('$file runs the image of the locked @playwright/test', ({ version }) => {
  expect(version).toBe(locked);
});
