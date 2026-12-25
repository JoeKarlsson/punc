import { readFileSync } from 'node:fs';

// Dependabot bumps @playwright/test but not the Docker image the browser and
// screenshot jobs run in, and a mismatched image has no browser for the new
// package (#19, #20). Every image tag must be read from the installed version.
const files = ['.github/workflows/ci.yml', 'package.json'];

test.each(files)(
  '%s reads the Playwright image version, never a hand-written one',
  file => {
    const tags = [
      ...readFileSync(file, 'utf8').matchAll(
        /mcr\.microsoft\.com\/playwright(\S{0,3})/g
      ),
    ].map(match => match[1]);
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toBe(':v$');
  }
);
