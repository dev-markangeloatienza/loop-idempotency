import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
assert.equal(process.env.GITHUB_REF_NAME, `v${pkg.version}`, 'Tag must match package version');
assert.ok(process.env.GITHUB_REPOSITORY, 'GitHub repository required');
assert.equal(pkg.repository?.url, `git+https://github.com/${process.env.GITHUB_REPOSITORY}.git`, 'Set the real public repository URL before release');
assert.equal(pkg.private, undefined, 'Package must be publishable');
