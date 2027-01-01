# unifai-mcp

Unofficial MCP server for the UniFi controller, written in [Blood](https://github.com/anomalyco/blood). It gives an AI assistant a read-only view of
the UniFi Network application of a console on the local network.

[![Two questions to an assistant: unifai-mcp finds the device which is offline, and hides the WiFi password](docs/video/unifai-mcp-demo.gif)](docs/video/unifai-mcp-demo.mp4)

*An illustration with example data. [The video in full quality and with sound](docs/video/unifai-mcp-demo.mp4), 26 seconds.*

This project is not affiliated with Ubiquiti.

> Blood is an early pre-alpha, and so is this. It was tested against a simulated console, not yet against a real one.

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
3. **Complete:** every GET operation of the API is exactly one tool. They are generated from the OpenAPI document.
4. **Local:** it talks directly to the console, at `https://<console>/proxy/network/integration`, with the API key in the header `X-API-KEY`.
5. **Secure connection:** the certificate of the console is always checked, and there is no setting to turn that off. `http://` is refused and
   redirects are not followed, because every request has the API key in it.
6. **Secrets stay hidden:** WiFi passwords and voucher codes in results are replaced, unless `UNIFI_INCLUDE_SECRETS` is `true`. The API key never appears
   in a result or an error message. An error of the console is passed on, and can repeat the filter which the caller sent.
7. **Transport:** MCP over stdin and stdout. Logs and errors at the start go to stderr.
8. **Arguments are checked** before a request is sent: IDs have to be UUIDs, pages have to be within the limits of the API, and unknown arguments are
   refused.
9. **Errors are results:** if the console refuses a call or cannot be reached, the tool returns an error with the reason, and the server keeps running.

### Tools

| Area | Tools |
| --- | --- |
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

They are environment variables. An empty one counts as missing.

| Variable | Meaning |
| --- | --- |
| `UNIFI_URL` | Required. The console, for example `https://192.168.1.1`. An address with a path is taken as the complete address of the API. |
| `UNIFI_API_KEY` | Required. The key from the console. |
| `UNIFI_SITE_ID` | The site of calls without `siteId`. Saves a request per call. |
| `UNIFI_CA_FILE` | A PEM file with the certificates to trust instead of those of the system. |
| `UNIFI_TLS_SERVER_NAME` | The name in the certificate, if it is not the host of `UNIFI_URL`. |
| `UNIFI_INCLUDE_SECRETS` | `true` to get WiFi passwords and voucher codes. `false` by default. |

## Set up

### 1. API key

Sign in to the console itself, not to the Site Manager in the cloud, open the section *Integrations* of the Network application and create a key. It is
shown only once. Use an account which can only view, if possible: the server does not write, but whoever gets the key could.

### 2. Certificate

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

### 3. Settings

```sh
cp .env.example .env
```

Git ignores `.env` files, so that the key cannot be committed by accident.

### 4. MCP client

For a client which reads JSON, on Linux:

```json
{
  "mcpServers": {
    "unifi": {
      "command": "sh",
      "args": ["-c", "set -a; . /path/to/unifai-mcp/.env; exec /path/to/unifai-mcp/dist/unifai-mcp"]
    }
  }
}
```

On Windows the server runs in WSL. Use `"command": "wsl"` and `"args": ["-e", "sh", "-c", "set -a; …"]` with the same last argument and the paths of WSL,
for example `/mnt/c/…`. `UNIFI_CA_FILE` is such a path, too. The client can also set the variables itself instead of `.env`.

## Build

Needs Blood 0.0.30 and Clang 16 or later with the headers of the C library, on Linux or in WSL.

```sh
blood check && blood lint && blood test
blood build -o dist/unifai-mcp
```

The tests need neither a console nor a network. The first build downloads Blood's packages and AWS-LC, the TLS library.

For a new version of the API, change `API_VERSION` in `tools/endpoints.mjs` and run it with Node.js 22 or later. It stops if an operation was added or
removed.

```sh
node tools/endpoints.mjs
```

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
| `src/main.blood` | The program and the MCP session |
| `src/config.blood` | The settings |
| `src/tools.blood` | Tools, and the way from their arguments to a request |
| `src/console.blood` | Requests to the console, certificates, hiding of secrets |
| `src/endpoints.blood` | The endpoints of the API, generated by `tools/endpoints.mjs` |
| `src/unifai_tests.blood` | The tests |
| `docs/video` | The video of this README and its source |

[AGENTS.md](AGENTS.md) has the rules for AI agents which work on this project.

## License

[MIT](LICENSE)
