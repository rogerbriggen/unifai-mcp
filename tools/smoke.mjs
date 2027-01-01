// Runs the built program against a simulated console. Needs openssl, which makes a certificate for it.
//
//   node tools/smoke.mjs dist/unifai-mcp

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const program = resolve(process.argv[2]);
const read = name => readFileSync(join(import.meta.dirname, '..', name), 'utf8');
const version = read('package.blood').match(/^ {4}version: "(.+)"$/m)[1];
const api = read('tools/endpoints.mjs').match(/^const API_VERSION = '(.+)';$/m)[1];
const KEY = 'smoke-test-key';

const folder = mkdtempSync(join(tmpdir(), 'unifai-mcp-'));
const pem = join(folder, 'console.pem');
const key = join(folder, 'console.key');
const requests = [];
let server;

/// Starts the program, sends the messages and waits until it ends.
function run(settings, messages) {
    // Windows does not care about the case of a name.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('UNIFI_')));
    const child = spawn(program, { env: { ...env, ...settings }, timeout: 60_000 });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', text => { out += text; });
    child.stderr.setEncoding('utf8').on('data', text => { err += text; });
    // A program which stops early does not read its input.
    child.stdin.on('error', () => {});
    child.stdin.end(messages.map(message => `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`).join(''));
    return new Promise((done, failed) => {
        child.on('error', failed);
        child.on('close', code => done({ code, err, answers: out.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) }));
    });
}

const call = (id, name, args = {}) => ({ id, method: 'tools/call', params: { name, arguments: args } });

try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=unifi.local',
        '-addext', 'subjectAltName=DNS:unifi.local', '-addext', 'basicConstraints=critical,CA:FALSE',
        '-keyout', key, '-out', pem], { stdio: 'pipe' });
    server = createServer({ key: readFileSync(key), cert: readFileSync(pem) }, (request, response) => {
        requests.push(`${request.method} ${request.url}`);
        const isKnown = request.headers['x-api-key'] === KEY;
        response.writeHead(isKnown ? 200 : 401, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(isKnown ? { applicationVersion: 'simulated' } : { message: 'Missing credentials' }));
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));

    const banner = `unifai-mcp ${version} for the UniFi Network API ${api}`;
    const unset = await run({}, []);
    assert.equal(unset.code, 1);
    assert.ok(unset.err.includes(banner), `no version at the start: ${unset.err}`);
    assert.match(unset.err, /UNIFI_URL is missing/);

    const settings = {
        UNIFI_URL: `https://127.0.0.1:${server.address().port}`,
        UNIFI_API_KEY: KEY,
        UNIFI_CA_FILE: pem,
        UNIFI_TLS_SERVER_NAME: 'unifi.local',
    };
    const messages = [
        { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } },
        { method: 'notifications/initialized' },
        { id: 2, method: 'tools/list' },
        call(3, 'get_server_version'),
        call(4, 'get_info'),
    ];
    const good = await run(settings, messages);
    assert.equal(good.code, 0, good.err);
    assert.ok(good.err.includes(banner));
    const answer = id => good.answers.find(a => a.id === id)?.result;
    assert.deepEqual(answer(1).serverInfo, { name: 'unifai-mcp', version });
    assert.ok(answer(2).tools.length > 1);
    assert.deepEqual(JSON.parse(answer(3).content[0].text), { name: 'unifai-mcp', version, unifiNetworkApiVersion: api });
    assert.deepEqual(JSON.parse(answer(4).content[0].text), { applicationVersion: 'simulated' });
    assert.deepEqual(requests, ['GET /proxy/network/integration/v1/info']);

    // Without its own file, the program uses the certificates of the system, which do not know the simulated console.
    const { UNIFI_CA_FILE, ...withoutFile } = settings;
    const untrusted = (await run(withoutFile, messages)).answers.find(a => a.id === 4).result;
    assert.equal(untrusted.isError, true);
    assert.match(untrusted.content[0].text, /UnknownIssuer/);
    assert.equal(requests.length, 1);

    console.log(`ok: ${banner}`);
} finally {
    server?.close();
    rmSync(folder, { recursive: true, force: true });
}
