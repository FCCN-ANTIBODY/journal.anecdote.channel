#!/usr/bin/env bash
# Resolve the CALLING workspace's node identity.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
widget="$here/../../../bin/widget"   # bundled CODE, location-independent of the call site
[ -f "$widget" ] || { echo "widget: bundled bin/widget not found at $widget" >&2; exit 1; }

config="${CONFIG:-_config.yml}"
url="${SITE_URL:-}"
mount="${MOUNT:-}"

# Pull a top-level scalar from a flat YAML file.
yval() { # FILE KEY
  awk -v k="$2" '
    index($0, k ":") == 1 {
      v = substr($0, length(k) + 2)
      sub(/[[:space:]]*#.*$/, "", v)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", v)
      gsub(/^["\x27]|["\x27]$/, "", v)
      print v; exit
    }
  ' "$1"
}

if [ -z "$url" ] || [ -z "$mount" ]; then
  [ -f "$config" ] || {
    echo "widget: no $config in the workspace and url not provided — refusing to render the wrong node" >&2
    exit 1
  }
  [ -z "$url" ] && url="$(yval "$config" url)"
  # `journal` is the public URL base.
  [ -z "$mount" ] && mount="$(yval "$config" journal)"
fi
mount="${mount:-journal}"
[ -n "$url" ] || { echo "widget: could not resolve url from $config" >&2; exit 1; }

out="${OUT:-widget/journal.html}"

bash "$widget" --url "$url" --mount "$mount" --out "$out"
echo "widget: rendered ${url%/}/${mount}/ into $out" >&2
