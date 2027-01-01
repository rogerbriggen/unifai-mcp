// Runs the built program against a simulated console, over stdin and over TCP. Needs openssl, which makes a certificate for it.
//
//   node tools/smoke.mjs dist/unifai-mcp

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const read = name => readFileSync(join(import.meta.dirname, '..', name), 'utf8');
const version = read('package.blood').match(/^ {4}version: "(.+)"$/m)[1];
// MAX_CONSOLE_CALLS of src/tcp.blood.
const CONSOLE_CALLS = Number(read('src/tcp.blood').match(/^pub const MAX_CONSOLE_CALLS: u64 = (\d+)$/m)[1]);
const api = read('tools/endpoints.mjs').match(/^const API_VERSION = '(.+)';$/m)[1];
const KEY = 'smoke-test-key';
const TOKEN = '0123456789abcdef0123456789abcdef';

const folder = mkdtempSync(join(tmpdir(), 'unifai-mcp-'));
// A copy, so that a .env next to the original has no influence.
const program = join(folder, basename(process.argv[2]));
const pem = join(folder, 'console.pem');
const key = join(folder, 'console.key');
const requests = [];
// Requests which the simulated console does not answer yet.
const slow = [];
let server;

/// Starts the program with these settings only.
function start(settings) {
    // Windows does not care about the case of a name.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(UNIFI|MCP)_/i.test(name)));
    return spawn(program, { env: { ...env, ...settings }, timeout: 60_000 });
}

/// Runs the TCP endpoint and returns what a client sees there.
async function checkTcp(settings) {
    const child = start({ ...settings, MCP_LISTEN: '127.0.0.1:0', MCP_TOKEN: TOKEN });
    try {
        let err = '';
        const url = await new Promise((done, failed) => {
            child.on('error', failed);
            child.on('close', code => failed(new Error(`the TCP endpoint stopped with ${code}: ${err}`)));
            child.stderr.setEncoding('utf8').on('data', text => {
                err += text;
                const found = err.match(/listening on (http:\S+)\s/);
                if (found) done(found[1]);
            });
        });
        assert.ok(!err.includes(TOKEN) && !err.includes(KEY));

        const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
        const send = (message, more = { Authorization: `Bearer ${TOKEN}` }) => fetch(url, {
            method: 'POST', headers: { ...headers, ...more }, body: JSON.stringify({ jsonrpc: '2.0', ...message }), signal: AbortSignal.timeout(20_000),
        });
        for (const wrong of [{}, { Authorization: 'Bearer wrong' }]) assert.equal((await send(initialize, wrong)).status, 401);

        const connect = async () => {
            const first = await send(initialize);
            assert.equal(first.status, 200);
            assert.deepEqual((await first.json()).result.serverInfo, { name: 'unifai-mcp', version });
            const session = { Authorization: `Bearer ${TOKEN}`, 'Mcp-Session-Id': first.headers.get('mcp-session-id'), 'MCP-Protocol-Version': '2025-06-18' };
            assert.equal((await send(initialized, session)).status, 202);
            return async message => (await (await send(message, session)).json()).result;
        };
        const [one, two] = [await connect(), await connect()];
        assert.ok((await one({ id: 2, method: 'tools/list' })).tools.length > 1);
        assert.deepEqual(JSON.parse((await one(call(3, 'get_info'))).content[0].text), { applicationVersion: 'simulated' });

        // While the console leaves as many calls waiting as are possible, another client still gets its answers.
        const waiting = Array.from({ length: CONSOLE_CALLS }, (_, i) => one(call(10 + i, 'list_countries')));
        const end = Date.now() + 10_000;
        while (slow.length < CONSOLE_CALLS) {
            assert.ok(Date.now() < end, `only ${slow.length} calls reached the console`);
            await new Promise(done => setTimeout(done, 20));
        }
        assert.equal(JSON.parse((await two(call(4, 'get_server_version'))).content[0].text).version, version);
        const refused = await two(call(5, 'get_info'));
        assert.equal(refused.isError, true);
        assert.match(refused.content[0].text, /waiting for the console/);
        for (const response of slow) response.end('{"data":[]}');
        for (const result of await Promise.all(waiting)) assert.deepEqual(JSON.parse(result.content[0].text), { data: [] });
        assert.deepEqual(JSON.parse((await two(call(6, 'get_info'))).content[0].text), { applicationVersion: 'simulated' });
    } finally {
        // Windows does not delete the files of a program which still runs.
        const closed = new Promise(done => child.on('close', done));
        if (child.exitCode === null && child.kill()) await closed;
    }
}

/// Starts the program, sends the messages over stdin and waits until it ends.
function run(settings, messages) {
    const child = start(settings);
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

const initialize = { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } };
const initialized = { method: 'notifications/initialized' };
const call = (id, name, args = {}) => ({ id, method: 'tools/call', params: { name, arguments: args } });

try {
    copyFileSync(process.argv[2], program);
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=unifi.local',
        '-addext', 'subjectAltName=DNS:unifi.local', '-addext', 'basicConstraints=critical,CA:FALSE',
        '-keyout', key, '-out', pem], { stdio: 'pipe' });
    server = createServer({ key: readFileSync(key), cert: readFileSync(pem) }, (request, response) => {
        requests.push(`${request.method} ${request.url}`);
        const isKnown = request.headers['x-api-key'] === KEY;
        if (request.url.endsWith('/countries')) { slow.push(response); return; }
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
        initialize,
        initialized,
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

    // The same settings from a file next to the program, which is not the working directory. A variable comes before the file.
    const file = join(folder, '.env');
    const lines = Object.entries({ ...settings, UNIFI_CA_FILE: 'console.pem' }).map(([name, value]) => `${name}=${value}\r\n`);
    writeFileSync(file, lines.join(''));
    const info = async variables => (await run(variables, messages)).answers.find(a => a.id === 4)?.result;
    assert.deepEqual(JSON.parse((await info({}))?.content[0].text), { applicationVersion: 'simulated' });
    assert.match((await info({ UNIFI_API_KEY: 'another-key' }))?.content[0].text, /401/);
    writeFileSync(file, `UNIFI_API_KEY="${KEY}`);
    const broken = await run({}, messages);
    assert.equal(broken.code, 1);
    assert.match(broken.err, /\.env:1/);
    assert.ok(!broken.err.includes(KEY));
    rmSync(file);

    await checkTcp(settings);

    console.log(`ok: ${banner}`);
} finally {
    server?.close();
    rmSync(folder, { recursive: true, force: true });
}
