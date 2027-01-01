// Writes src/endpoints.blood from the OpenAPI document of the UniFi Network API.
//
//   node tools/endpoints.mjs                  downloads the document of API_VERSION
//   node tools/endpoints.mjs openapi.json     reads a local copy
//
// Only GET operations are taken over, which is what keeps the server read-only. An operation that TOOLS does not
// know stops the script, so that a new API version cannot add or drop a tool unnoticed.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const API_VERSION = '11.1.69';

const TOOLS = {
    getInfo: 'get_info',
    getSiteOverviewPage: 'list_sites',
    getPendingDevicePage: 'list_pending_devices',
    getAdoptedDeviceOverviewPage: 'list_devices',
    getAdoptedDeviceDetails: 'get_device',
    getAdoptedDeviceLatestStatistics: 'get_device_statistics',
    getConnectedClientOverviewPage: 'list_clients',
    getConnectedClientDetails: 'get_client',
    getNetworksOverviewPage: 'list_networks',
    getNetworkDetails: 'get_network',
    getNetworkReferences: 'get_network_references',
    getWifiBroadcastPage: 'list_wifi_broadcasts',
    getWifiBroadcastDetails: 'get_wifi_broadcast',
    getGuests: 'list_hotspot_guests',
    getGuest: 'get_hotspot_guest',
    getVouchers: 'list_hotspot_vouchers',
    getVoucher: 'get_hotspot_voucher',
    getFirewallZones: 'list_firewall_zones',
    getFirewallZone: 'get_firewall_zone',
    getFirewallPolicies: 'list_firewall_policies',
    getFirewallPolicy: 'get_firewall_policy',
    getFirewallPolicyOrdering: 'get_firewall_policy_ordering',
    getAclRulePage: 'list_acl_rules',
    getAclRule: 'get_acl_rule',
    getAclRuleOrdering: 'get_acl_rule_ordering',
    getSwitchStackPage: 'list_switch_stacks',
    getSwitchStack: 'get_switch_stack',
    getMcLagDomainPage: 'list_mc_lag_domains',
    getMcLagDomain: 'get_mc_lag_domain',
    getLagPage: 'list_lags',
    getLag: 'get_lag',
    getDnsPolicyPage: 'list_dns_policies',
    getDnsPolicy: 'get_dns_policy',
    getTrafficMatchingLists: 'list_traffic_matching_lists',
    getTrafficMatchingList: 'get_traffic_matching_list',
    getWansOverviewPage: 'list_wans',
    getSiteToSiteVpnTunnelPage: 'list_site_to_site_vpn_tunnels',
    getVpnServerPage: 'list_vpn_servers',
    getRadiusProfileOverviewPage: 'list_radius_profiles',
    getDeviceTagPage: 'list_device_tags',
    getDpiApplicationCategories: 'list_dpi_categories',
    getDpiApplications: 'list_dpi_applications',
    getCountries: 'list_countries',
};

// Descriptions of the API which are not true for this server, because it hides secrets.
const CORRECTIONS = {
    getGuests: [
        'The personal WiFi password is included for admin API keys, unless the guest chose it.',
        'The personal WiFi password is hidden, unless UNIFI_INCLUDE_SECRETS is true. Even then it is only there for admin API keys and if the guest did not choose it.',
    ],
};

const fail = message => { throw new Error(message); };

const file = process.argv[2];
const spec = file
    ? JSON.parse(readFileSync(file, 'utf8'))
    : await (await fetch(`https://developer.ui.com/network/v${API_VERSION}/openapi.json`)).json();
if (spec.info.version !== API_VERSION) fail(`expected version ${API_VERSION}, found ${spec.info.version}`);

// A Blood string. `$` starts an interpolation.
const text = value => `"${value.replace(/[\\"]/g, c => `\\${c}`).replaceAll('$', '$$$$')}"`;

const operations = Object.entries(spec.paths)
    .filter(([, methods]) => methods.get)
    .map(([path, methods]) => ({ path, ...methods.get }));

const unknown = operations.filter(o => !TOOLS[o.operationId]).map(o => o.operationId);
if (unknown.length) fail(`operations without a tool name: ${unknown.join(', ')}`);

const entries = Object.entries(TOOLS).map(([id, name]) => {
    const operation = operations.find(o => o.operationId === id) ?? fail(`the API has no operation ${id}`);
    const [intro, table = ''] = (operation.description ?? '').split('<details>');
    const filters = [...table.matchAll(/^\|`([^`]+)`\|`([^`]+)`\|(.*)\|\s*$/gm)]
        .map(([, property, type, functions]) => `${property} ${type} (${functions.replaceAll('`', '').trim()})`)
        .join('; ');

    const query = (operation.parameters ?? []).filter(p => p.in === 'query');
    const ids = query.filter(p => !['offset', 'limit', 'filter'].includes(p.name));
    for (const p of ids) {
        if (!p.required || p.schema.format !== 'uuid') fail(`${id} has a query parameter of an unknown kind: ${p.name}`);
    }
    for (const p of (operation.parameters ?? []).filter(p => p.in === 'path')) {
        if (p.schema.format !== 'uuid') fail(`${id} has a path parameter of an unknown kind: ${p.name}`);
    }
    if (Boolean(filters) !== query.some(p => p.name === 'filter')) fail(`${id}: the filter and its description do not match`);

    let summary = `${operation.summary}. ${intro.trim().replace(/\s+/g, ' ')}`.trim();
    if (CORRECTIONS[id]) {
        const [wrong, right] = CORRECTIONS[id];
        if (!summary.includes(wrong)) fail(`${id}: the description to correct has changed`);
        summary = summary.replace(wrong, right);
    }
    return `        Endpoint {
            tool: ${text(name)}
            path: ${text(operation.path)}
            summary: ${text(summary)}
            query_ids: [${ids.map(p => text(p.name)).join(', ')}]
            max_limit: ${query.find(p => p.name === 'limit')?.schema.maximum ?? 0}
            filters: ${text(filters)}
        },`;
});

writeFileSync(join(import.meta.dirname, '../src/endpoints.blood'), `/// Generated by tools/endpoints.mjs. Do not edit.
namespace unifai_mcp

/// The version of the UniFi Network API which the endpoints are from.
pub const API_VERSION: str = ${text(API_VERSION)}

/// Every GET operation of the API.
pub fn endpoints() -> Vec<Endpoint> {
    [
${entries.join('\n')}
    ]
}
`);
console.log(`src/endpoints.blood: ${entries.length} endpoints`);
