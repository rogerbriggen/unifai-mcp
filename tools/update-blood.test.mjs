// Tests which version update-blood.sh takes, with a "curl" which knows only a list of releases. So no update is ever completed here.
//
//   node --test tools/update-blood.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const skip = process.platform !== 'linux' && 'update-blood.sh needs Linux';

const release = (version, days, other) => ({
    tag_name: `v${version}`, draft: false, prerelease: false,
    published_at: new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z'), ...other,
});
const releases = [
    release('0.0.13', 0, { draft: true, published_at: null }),
    release('0.0.12', 1),
    release('0.0.11', 4, { prerelease: true }),
    release('0.0.10', 3.1),
    release('0.0.9', 5),
    release('nightly', 6),
];

function update(current, list, ...args) {
    const folder = mkdtempSync(join(tmpdir(), 'unifai-mcp-'));
    try {
        const script = join(folder, 'tools', 'update-blood.sh');
        mkdirSync(join(folder, 'tools'));
        copyFileSync(join(import.meta.dirname, 'update-blood.sh'), script);
        writeFileSync(join(folder, 'package.blood'), `Package {\n    toolchain: "${current}"\n}\n`);
        writeFileSync(join(folder, 'releases.json'), JSON.stringify(list));
        writeFileSync(join(folder, 'curl'), `#!/bin/sh\ncase "$*" in\n*api.github.com*) cat "${folder}/releases.json" ;;\n*) exit 22 ;;\nesac\n`,
            { mode: 0o755 });
        return spawnSync('bash', [script, ...args],
            { encoding: 'utf8', env: { ...process.env, PATH: `${folder}:${process.env.PATH}` } });
    } finally {
        rmSync(folder, { recursive: true });
    }
}

test('an update of Blood takes the newest release which is at least 3 days old', { skip }, () => {
    assert.match(update('0.0.9', releases).stdout, /^Updating Blood 0\.0\.9 to 0\.0\.10$/m);
    assert.match(update('0.0.9', releases, '0').stdout, /^Updating Blood 0\.0\.9 to 0\.0\.12$/m);
});

test('Blood stays if no newer release is old enough, and never goes back', { skip }, () => {
    for (const [current, list] of [['0.0.10', releases], ['0.0.12', releases], ['0.0.9', []]]) {
        const { status, stdout } = update(current, list);
        assert.equal(status, 0);
        assert.match(stdout, new RegExp(`^Blood stays at ${current.replaceAll('.', '\\.')}:`));
    }
});

test('an update of Blood fails if the releases cannot be read', { skip }, () => {
    const { status, stdout } = update('0.0.9', { message: 'API rate limit exceeded' });
    assert.notEqual(status, 0);
    assert.equal(stdout, '');
});
