#!/usr/bin/env bash
# End-to-end smoke test of a running OTA server.
#
#   scripts/smoke.sh <host> <upload-key> <zip> <runtimeVersion>
#
# <zip> is a release zip with ios and android bundles and expoconfig.json.
#
# WARNING: every run ADDS TWO RELEASES for <runtimeVersion> and deletes nothing.
# The second one becomes the latest, so real devices on that runtime will receive it.
# Run it only with a bundle those devices may safely get.
set -euo pipefail

if [ $# -ne 4 ]; then
  echo "usage: $0 <host> <upload-key> <zip> <runtimeVersion>" >&2
  exit 2
fi
host=${1%/}
zip=$3
runtime=$4

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
umask 077
printf '%s' "$2" >"$tmp/key"

check=0
fail() {
  echo "FAIL $check $*"
  exit 1
}
pass() { echo "ok $check $*"; }

# Sets $status; the response goes to $tmp/headers and $tmp/body.
request() {
  : >"$tmp/body"
  status=$(curl -q -sS --max-time 300 -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' "$@") ||
    fail "request failed (curl exit $?)"
}
body() { head -c 300 "$tmp/body"; }

upload() {
  request -F "uploadKey=<$tmp/key" -F "file=@\"$1\";filename=release.zip" \
    --form-string "runtimeVersion=$runtime" --form-string 'commitHash=smoke' \
    --form-string 'commitMessage=smoke test' "$host/api/upload"
}

# Prints the stamp of an accepted upload.
stamp_of_body() {
  python3 -I -c '
import json, re, sys
data = json.load(open(sys.argv[1]))
assert data.get("success") is True
print(re.search(r"/(\d{14})\.zip$", data["path"]).group(1))
' "$tmp/body" 2>/dev/null
}

manifest_request() {
  request -H 'expo-protocol-version: 1' -H 'expo-platform: ios' \
    -H "expo-runtime-version: $runtime" "$@" "$host/api/manifest"
}

# Prints one field of the manifest in the last multipart response.
manifest_field() {
  python3 -I -c '
import email, json, re, sys
headers = open(sys.argv[1], "rb").read()
content_type = re.findall(rb"(?im)^content-type:[ \t]*([^\r\n]+)", headers)[-1]
raw = b"Content-Type: " + content_type + b"\r\n\r\n" + open(sys.argv[2], "rb").read()
for part in email.message_from_bytes(raw).get_payload():
    if part.get_param("name", header="content-disposition") == "manifest":
        value = json.loads(part.get_payload(decode=True))
        for key in sys.argv[3].split("."):
            value = value[key]
        print(value)
        break
else:
    sys.exit("no manifest part")
' "$tmp/headers" "$tmp/body" "$1" 2>/dev/null
}

check=1
upload "$zip"
[ "$status" = 200 ] || fail "first upload: HTTP $status $(body)"
first=$(stamp_of_body) || fail "first upload: $(body)"
sleep 1.1 # the stamp has one-second resolution; the same second answers 409
upload "$zip"
[ "$status" = 200 ] || fail "second upload: HTTP $status $(body)"
second=$(stamp_of_body) || fail "second upload: $(body)"
[ "$first" != "$second" ] || fail "both uploads have stamp $first"
pass "two uploads: $first, $second"

check=2
expected="${second:0:4}-${second:4:2}-${second:6:2}T${second:8:2}:${second:10:2}:${second:12:2}.000Z"
# Another instance of the server may serve the previous release for up to 10 seconds.
for attempt in 1 2 3 4 5 6; do
  manifest_request
  [ "$status" = 200 ] || fail "manifest: HTTP $status $(body)"
  created=$(manifest_field createdAt) || fail "no manifest in response: $(body)"
  [ "$created" != "$expected" ] || break
  [ "$attempt" = 6 ] || sleep 2
done
[ "$created" = "$expected" ] || fail "createdAt $created, expected $expected"
id=$(manifest_field id) || fail "manifest has no id"
sleep 2
manifest_request
[ "$status" = 200 ] || fail "second manifest: HTTP $status $(body)"
id_again=$(manifest_field id) || fail "no manifest in second response: $(body)"
created_again=$(manifest_field createdAt) || fail "second manifest has no createdAt"
[ "$id_again $created_again" = "$id $created" ] ||
  fail "manifest changed: $id $created then $id_again $created_again"
pass "same manifest twice: id $id, createdAt $created"

check=3
url=$(manifest_field launchAsset.url) || fail "manifest has no launchAsset.url"
case $url in
  *"release=$second"*) pass "launch asset is pinned: $url" ;;
  *) fail "launch asset url without release=$second: $url" ;;
esac

check=4
pinned=${url/release=$second/release=$first}
request -H 'Accept-Encoding: gzip' "$pinned"
[ "$status" = 200 ] || fail "bundle of $first: HTTP $status $(body)"
grep -qi '^cache-control:.*immutable' "$tmp/headers" || fail "cache-control is not immutable"
grep -qi '^content-encoding:[[:space:]]*gzip' "$tmp/headers" || fail "content-encoding is not gzip"
gzip -t <"$tmp/body" || fail "body is not valid gzip"
pass "bundle of $first: 200, immutable, gzip"

check=5
manifest_request -H "expo-current-update-id: $id"
[ "$status" = 200 ] || fail "HTTP $status $(body)"
grep -q 'noUpdateAvailable' "$tmp/body" || fail "no noUpdateAvailable: $(body)"
pass "current update id: noUpdateAvailable"

check=6
python3 -I - "$zip" "$tmp/ios-only.zip" <<'PY' || fail "could not build the ios-only zip"
import json, sys, zipfile

with zipfile.ZipFile(sys.argv[1]) as source, zipfile.ZipFile(sys.argv[2], "w") as target:
    metadata = json.loads(source.read("metadata.json"))
    android = metadata["fileMetadata"].pop("android")
    ios = metadata["fileMetadata"]["ios"]
    files = lambda platform: {platform["bundle"]} | {a["path"] for a in platform["assets"]}
    dropped = files(android) - files(ios)
    for name in source.namelist():
        if name == "metadata.json":
            target.writestr(name, json.dumps(metadata))
        elif name not in dropped:
            target.writestr(name, source.read(name))
PY
upload "$tmp/ios-only.zip"
[ "$status" = 400 ] || fail "ios-only upload: HTTP $status $(body)"
# A wrong key is a 400 too, so check the reason.
grep -q 'both ios and android' "$tmp/body" || fail "rejected for another reason: $(body)"
pass "ios-only upload: 400 $(body)"
