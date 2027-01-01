#!/usr/bin/env bash
# Updates Blood and its packages to the latest release which is at least 3 days old: package.blood, package.lock and blood.sha256, and
# the code as far as Blood can migrate it by itself. Changes nothing if there is no such release which is newer than the one in use.
#
#   tools/update-blood.sh [days]    another age, 0 for the latest release
#
# Needs Linux (x86-64) or WSL, curl, git and Python 3. Afterwards install this version and run the checks of the README.
# GitHub allows only few requests without a token; GH_TOKEN is used if it is set.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

releases=https://github.com/anomalyco/blood/releases
days="${1:-3}"
if [[ ! "$days" =~ ^[0-9]{1,3}$ ]]; then
    echo "Not a number of days: '$days'" >&2
    exit 1
fi
current="$(sed -n 's/^ *toolchain: "\(.*\)"$/\1/p' package.blood)"
if [[ ! "$current" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Not a version of Blood: '$current'" >&2
    exit 1
fi

# The newest version which is old enough, or nothing if that is not newer than the current one.
latest="$(curl -fsSL --retry 3 ${GH_TOKEN:+-H "Authorization: Bearer $GH_TOKEN"} \
    "https://api.github.com/repos/anomalyco/blood/releases?per_page=100" | python3 -c '
import json, re, sys
from datetime import datetime, timedelta, timezone

def number(version):
    return [int(part) for part in version.split(".")]

current, days = sys.argv[1], int(sys.argv[2])
limit = datetime.now(timezone.utc) - timedelta(days=days)
versions = [
    release["tag_name"][1:]
    for release in json.load(sys.stdin)
    if not release["draft"] and not release["prerelease"]
    and re.fullmatch("v[0-9]+[.][0-9]+[.][0-9]+", release["tag_name"])
    and datetime.fromisoformat(release["published_at"].replace("Z", "+00:00")) <= limit
]
print(max((v for v in versions if number(v) > number(current)), key=number, default=""))
' "$current" "$days")"
# Blood does not need it.
unset GH_TOKEN

if [[ -z "$latest" ]]; then
    echo "Blood stays at $current: there is no newer release which is at least $days days old."
    exit 0
fi
echo "Updating Blood $current to $latest"

temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
archive="blood-$latest-linux-x86_64.tar.gz"
curl -fsSL --retry 3 -o "$temp/$archive" "$releases/download/v$latest/$archive"
curl -fsSL --retry 3 -o "$temp/SHA256SUMS.txt" "$releases/download/v$latest/SHA256SUMS.txt"
# The CI needs the hashes of both archives. The names have to match completely.
for name in "$archive" "blood-$latest-windows-x86_64.zip"; do
    if ! awk -v name="$name" '$2 == name { print; found = 1 } END { exit !found }' "$temp/SHA256SUMS.txt" >> "$temp/blood.sha256"; then
        echo "SHA256SUMS.txt of Blood $latest does not have $name" >&2
        exit 1
    fi
done
# Only the archive for Linux is here, and sha256sum fails if it checked none.
(cd "$temp" && sha256sum -c --ignore-missing blood.sha256 && mkdir blood && tar -xzf "$archive" -C blood)

# "local" keeps the new version from handing over to the one which package.blood still asks for.
export BLOOD_TOOLCHAIN=local
"$temp/blood/blood" pkg update
generated="$(sha256sum src/endpoints.blood)"
"$temp/blood/blood" rewrite --to "$latest" --from "$current" --apply --allow-dirty
cp "$temp/blood.sha256" blood.sha256

if ! grep -qF "toolchain: \"$latest\"" package.blood; then
    echo "Blood did not migrate to $latest completely, see $releases/tag/v$latest" >&2
    exit 1
fi
if [[ "$(sha256sum src/endpoints.blood)" != "$generated" ]]; then
    echo "Blood migrated src/endpoints.blood, which is generated: change tools/endpoints.mjs in the same way and run it" >&2
fi
echo "Updated Blood $current to $latest"
