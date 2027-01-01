# unifai-mcp

Unofficial MCP server for the UniFi controller, written in [Blood](https://github.com/anomalyco/blood). It gives an AI assistant a read-only view of
the UniFi Network application of a console on the local network.

[![Two questions to an assistant: unifai-mcp finds the device which is offline, and hides the WiFi password](docs/video/unifai-mcp-demo.gif)](docs/video/unifai-mcp-demo.mp4)

*An illustration with example data. [The video in full quality and with sound](docs/video/unifai-mcp-demo.mp4), 26 seconds.*

This project is not affiliated with Ubiquiti.

> Blood is an early pre-alpha, so expect rough edges. The server is tested against a simulated console, and was only tried briefly with a real one.

## Specification

### Goal

An MCP server which gives access to a UniFi controller. It grows in steps, and this is the first one:

| Step | Content | State |
| --- | --- | --- |
| 1 | The Network API, read-only, with local access | Implemented |

Writing, the cloud connector (`api.ui.com`) and other UniFi applications such as Protect are not part of this step.

### Sources

The version of the API is **11.1.69**:

- Documentation: https://developer.ui.com/network/v11.1.69/unifi-devices
- OpenAPI: https://developer.ui.com/network/v11.1.69/openapi.json
- Overview for AI assistants: https://developer.ui.com/network/v11.1.69/llms.txt, found through
  https://developer.ui.com/network/v11.1.69/ai-gettingstarted.md

### Requirements

1. **Language:** the server is written in Blood.
2. **Read-only:** it sends only GET requests. The code has no way to send another one, and every tool is marked with `readOnlyHint`.
3. **Complete:** every GET operation of the API is exactly one tool. They are generated from the OpenAPI document. The only other tool is the one of
   requirement 10.
4. **Local:** it talks directly to the console, at `https://<console>/proxy/network/integration`, with the API key in the header `X-API-KEY`.
5. **Secure connection:** the certificate of the console is always checked, and there is no setting to turn that off. `http://` is refused and
   redirects are not followed, because every request has the API key in it.
6. **Secrets stay hidden:** WiFi passwords and voucher codes in results are replaced, unless `UNIFI_INCLUDE_SECRETS` is `true`. The API key never appears
   in a result or an error message. An error of the console is passed on, and can repeat the filter which the caller sent.
7. **Transport:** MCP over stdin and stdout, or over TCP if `MCP_LISTEN` is set, but not both at once. Over TCP it is *Streamable HTTP*, the transport of
   the MCP specification for this, at the path `/mcp`. Logs and errors at the start go to stderr.
8. **Arguments are checked** before a request is sent: IDs have to be UUIDs, pages have to be within the limits of the API, and unknown arguments are
   refused.
9. **Errors are results:** if the console refuses a call or cannot be reached, the tool returns an error with the reason, and the server keeps running.
10. **Versions:** the server has a version number of its own. It shows it at the start on stderr, together with the version of the API which it
    implements, and the tool `get_server_version` returns both, even if the console cannot be reached.
11. **TCP is protected:** every request over TCP needs the token of `MCP_TOKEN`, also on the same computer. Requests of web pages are refused. The token
    never appears in a log or an answer. Several clients can use the server at once. At most 12 calls wait for the console at
    the same time, and further ones are refused, so that a slow console does not stop everything else.
12. **Builds:** GitHub builds and tests every pull request and `main` for Linux and Windows on x86-64, and offers both programs for download,
    each together with this README, the license and `.env.example`. A release has the programs which GitHub built from its commit on `main`.
13. **Updates of Blood:** GitHub looks every day for a new release of Blood which is at least 3 days old, and opens a pull request with it. Nothing is
    merged by itself, and Blood never goes back to an older version.

### Tools

| Area | Tools |
| --- | --- |
| This server | `get_server_version` |
| Console and sites | `get_info`, `list_sites`, `list_countries` |
| Devices | `list_pending_devices`, `list_devices`, `get_device`, `get_device_statistics`, `list_device_tags` |
| Clients | `list_clients`, `get_client` |
| Networks and WiFi | `list_networks`, `get_network`, `get_network_references`, `list_wifi_broadcasts`, `get_wifi_broadcast`, `list_wans` |
| VPN and RADIUS | `list_site_to_site_vpn_tunnels`, `list_vpn_servers`, `list_radius_profiles` |
| Hotspot | `list_hotspot_guests`, `get_hotspot_guest`, `list_hotspot_vouchers`, `get_hotspot_voucher` |
| Firewall and rules | `list_firewall_zones`, `get_firewall_zone`, `list_firewall_policies`, `get_firewall_policy`, `get_firewall_policy_ordering`, `list_acl_rules`, `get_acl_rule`, `get_acl_rule_ordering`, `list_dns_policies`, `get_dns_policy`, `list_traffic_matching_lists`, `get_traffic_matching_list`, `list_dpi_categories`, `list_dpi_applications` |
| Switching | `list_switch_stacks`, `get_switch_stack`, `list_mc_lag_domains`, `get_mc_lag_domain`, `list_lags`, `get_lag` |

The results are the JSON of the API.

- **Site:** `siteId` can be left out. Then it is `UNIFI_SITE_ID`, or the only site of the console. With several sites, the error names them.
- **Pages:** lists take `offset` and `limit`. The API returns 25 entries by default, or 100 vouchers, and 200 at most, or 1000 vouchers.
- **Filter:** most lists take a `filter` such as `name.like('guest*')` or `and(state.eq('ONLINE'), model.eq('U7 Pro'))`. The description of each tool has
  its properties. The [syntax](https://developer.ui.com/network/v11.1.69/filtering) is that of the API.

### Settings

They are environment variables, or lines such as `UNIFI_URL=https://192.168.1.1` in a file `.env` in the folder of the program. An environment variable comes
before the file, and an empty one counts as missing. The file is read on every system when the server starts. A `.env` in the working directory is not read,
because the client chooses that folder, and the file decides where the API key is sent.

| Variable | Meaning |
| --- | --- |
| `UNIFI_URL` | Required. The console, for example `https://192.168.1.1`. An address with a path is taken as the complete address of the API. |
| `UNIFI_API_KEY` | Required. The key from the console. |
| `UNIFI_SITE_ID` | The site of calls without `siteId`. Saves a request per call. |
| `UNIFI_CA_FILE` | A PEM file with the certificates to trust instead of those of the system. In `.env`, a relative path starts at the folder of that file. |
| `UNIFI_TLS_SERVER_NAME` | The name in the certificate, if it is not the host of `UNIFI_URL`. |
| `UNIFI_INCLUDE_SECRETS` | `true` to get WiFi passwords and voucher codes. `false` by default. |
| `MCP_LISTEN` | An IPv4 address and a port such as `127.0.0.1:8765`, to serve clients over TCP instead of stdin and stdout. Port 0 takes a free one. |
| `MCP_TOKEN` | Required with `MCP_LISTEN`. What the clients have to send, at least 32 visible ASCII characters. |

## Set up

### 1. Program

Download `unifai-mcp-linux-x86_64.tar.gz` or `unifai-mcp-windows-x86_64.zip` from the
[newest release](https://github.com/rogerbriggen/unifai-mcp/releases/latest) and unpack it. Or [build it](#build) yourself.

For changes which are not in a release yet, open the newest successful run in
[this list](https://github.com/rogerbriggen/unifai-mcp/actions/workflows/ci.yml?query=branch%3Amain+event%3Apush) and download the program under
*Artifacts*. That needs a GitHub account, and GitHub keeps them for 90 days. Do not take the program of a pull request for this, because it can contain code
which nobody has looked at yet, and it would get your API key.

Both need a processor with AVX2. The one for Linux was built on Ubuntu 24.04 and needs glibc 2.34 or later. The one for Windows needs Windows 10 or later,
where Blood is still experimental, and it is not signed, so Windows can warn about it.

It shows its versions at the start:

```
unifai-mcp 1.0.0 for the UniFi Network API 11.1.69
```

### 2. API key

Sign in to the console itself, not to the Site Manager in the cloud, open the section *Integrations* of the Network application and create a key. It is
shown only once. Use an account which can only view, if possible: the server does not write, but whoever gets the key could.

### 3. Certificate

A console has a certificate which it made for itself, so it has to be trusted explicitly. Save it while you are on your own network:

```sh
openssl s_client -connect 192.168.1.1:443 </dev/null | openssl x509 -out unifi.pem
openssl x509 -in unifi.pem -noout -fingerprint -sha256 -ext subjectAltName,basicConstraints
```

Compare the fingerprint with the one which a browser shows for the console. Then set `UNIFI_CA_FILE` to this file, and `UNIFI_TLS_SERVER_NAME` to one of the
names under *Subject Alternative Name*, often `unifi.local`. Neither is needed if the console has a certificate of a public authority for its name.

| Error | Reason |
| --- | --- |
| `UnknownIssuer` | The certificate is not in `UNIFI_CA_FILE`, for example because the console has a new one. |
| `NameMismatch` | `UNIFI_TLS_SERVER_NAME` is missing or not in the certificate. |
| `CaAsLeaf` | The certificate says `CA:TRUE`, which the TLS library refuses for a server. The console needs another certificate. |
| `Alert { code: 70 ..` | The console does not support TLS 1.3, which is the only version of the TLS library. |

### 4. Settings

Copy `.env.example`, which is in the download, too, to `.env` in the folder of the program, and fill in the copy:

```sh
cp .env.example .env
```

The server reads this file when it starts. If `unifi.pem` is in the same folder, `UNIFI_CA_FILE=unifi.pem` is enough. A value needs no quotes. In double
quotes, a backslash starts an escape sequence, so do not use them for a Windows path.

The API key is in this file: whoever can read the folder has it, and in `C:\Program Files` that is every user of the computer. Git ignores `.env` files, so
that the key cannot be committed by accident.

### 5. MCP client

For a client which reads JSON, with the settings in `.env`:

```json
{
  "mcpServers": {
    "unifi": {
      "command": "C:\\path\\to\\unifai-mcp.exe"
    }
  }
}
```

On Linux, the command is a path such as `/path/to/unifai-mcp`. Without the file, the client sets the variables itself:

```json
{
  "mcpServers": {
    "unifi": {
      "command": "C:\\path\\to\\unifai-mcp.exe",
      "env": {
        "UNIFI_URL": "https://192.168.1.1",
        "UNIFI_API_KEY": "…",
        "UNIFI_CA_FILE": "C:\\path\\to\\unifi.pem",
        "UNIFI_TLS_SERVER_NAME": "unifi.local"
      }
    }
  }
}
```

The API key is then in the configuration of the client, so do not share or commit that file.

### 6. Or over TCP

The server can also run on its own, for example on a computer which is always on, and serve several clients. Make a token, and set it together with the
address in `.env`, in addition to the settings above:

```sh
openssl rand -hex 32
```

```sh
MCP_LISTEN=127.0.0.1:8765
MCP_TOKEN=…
```

It then shows `unifai-mcp: listening on http://127.0.0.1:8765/mcp` and runs until it is stopped. A client needs this URL and the header
`Authorization: Bearer <token>`. For Claude Code:

```sh
claude mcp add --transport http unifi http://127.0.0.1:8765/mcp --header "Authorization: Bearer <token>"
```

`127.0.0.1` can be reached from the same computer only. For other computers, use the address of this one in your network, or `0.0.0.0` for all of its
addresses. **The connection is then not encrypted:** whoever can listen in your network sees the token and the results. Do this only in a network which you
trust, or leave it at `127.0.0.1` and put a reverse proxy with HTTPS or an SSH tunnel in front of it. Never make the port reachable from the internet.

## Build

Needs Blood in the version of `package.blood` (`toolchain`) and Clang 16 or later. On Linux or in WSL, Clang needs the headers of the C library. On Windows,
it needs the Visual Studio Build Tools with the C++ workload and the Windows SDK, and the program is `dist/unifai-mcp.exe`.

```sh
blood check && blood lint && blood test
blood build -o dist/unifai-mcp
```

The tests need neither a console nor a network. The first build downloads Blood's packages and AWS-LC, the TLS library.

The finished program can be tried against a simulated console, with Node.js 22 or later and `openssl`:

```sh
node tools/smoke.mjs dist/unifai-mcp
```

[.github/workflows/ci.yml](.github/workflows/ci.yml) does all of this on GitHub for Linux and Windows.

A new version of the server needs its number in `package.blood`, in `src/version.blood` and in the example under [Program](#1-program). The command above
fails if the first two differ. For a release, merge that to `main` first and wait for its build. The release then gets the tag `v<version>` on the merged
commit, and both programs from the artifacts of that build: the archive for Linux as it is, and the files for Windows as `unifai-mcp-windows-x86_64.zip`.

For a new version of the API, change `API_VERSION` in `tools/endpoints.mjs` and run it with Node.js 22 or later. It stops if an operation was added or
removed.

```sh
node tools/endpoints.mjs
```

### Updates of Blood

[.github/workflows/update-blood.yml](.github/workflows/update-blood.yml) opens the pull request of requirement 13. It changes the version in
`package.blood`, the packages in `package.lock`, the hashes in `blood.sha256`, with which the CI checks its download of Blood, and the code as far as Blood
can migrate it by itself. An update which changes any other file is refused. The 3 days are there because a release which is broken or withdrawn should not
get here.

`src/endpoints.blood` is generated. If Blood migrated it, the pull request says so, and `tools/endpoints.mjs` has to change in the same way before the merge.

Blood changes its language before 1.0, so the CI can fail and the code can need changes. The description of the pull request shows the first result of the
CI, which GitHub does not list among its checks. Later commits have checks as usual. A newer update closes the pull request of an older one, and a version
whose pull request was closed does not come back.

The workflow needs *Settings > Actions > General > Allow GitHub Actions to create and approve pull requests* once. To update on your own computer instead, in
Linux or WSL:

```sh
tools/update-blood.sh      # the latest release which is at least 3 days old
tools/update-blood.sh 0    # the latest release
```

`node --test tools/update-blood.test.mjs` tests on Linux which version it takes.

## Video

The video at the top is a program, too: [docs/video/unifai_mcp_demo.blood](docs/video/unifai_mcp_demo.blood), a film for
[Bloodshot](https://github.com/anomalyco/bloodshot). It shows names of tools and fields, so it has to change with them. To render it again, set up a
checkout of Bloodshot (made with commit `a4ad832`), copy the film to its folder `src/examples/flagship` and run there:

```sh
./scripts/bloodshot verify unifai_mcp_demo
./target/unifai_mcp_demo --render target/unifai-mcp-demo.mp4
ffmpeg -i target/unifai-mcp-demo.mp4 -vf "fps=20,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" target/unifai-mcp-demo.gif
```

Then copy both files to `docs/video`. GitHub does not play an MP4 in a README, which is why there is a GIF. Only the MP4 has sound, which the film makes itself.

## Structure

| Path | Content |
| --- | --- |
| `src/main.blood` | The program and the MCP session over stdin and stdout |
| `src/tcp.blood` | MCP over TCP |
| `src/version.blood` | The versions, and the tool for them |
| `src/config.blood` | The settings, from the environment and from `.env` |
| `src/tools.blood` | Tools, and the way from their arguments to a request |
| `src/console.blood` | Requests to the console, certificates, hiding of secrets |
| `src/endpoints.blood` | The endpoints of the API, generated by `tools/endpoints.mjs` |
| `src/unifai_tests.blood` | The tests |
| `docs/video` | The video of this README and its source |
| `tools/smoke.mjs` | Runs the finished program against a simulated console |
| `tools/update-blood.sh` | Updates Blood and its packages, with a test in `tools/update-blood.test.mjs` |
| `blood.sha256` | The hashes of the archives of Blood which the CI downloads |
| `.github/workflows/ci.yml` | The builds on GitHub |
| `.github/workflows/update-blood.yml` | The daily look for a new version of Blood |

[AGENTS.md](AGENTS.md) has the rules for AI agents which work on this project.

## License

[MIT](LICENSE)
