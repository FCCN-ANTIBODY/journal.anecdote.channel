#!/usr/bin/env bash
# NOTICE: Build the site. Run from the SITE root (engine mounted at journal/).
# Engine config is merged first so the site's _config.yml shadows it.

set -euo pipefail

eng="${JOURNAL_ENGINE:-journal}"
export BUNDLE_GEMFILE="${BUNDLE_GEMFILE:-$eng/Gemfile}"

"$eng/bin/sync.sh"
bundle exec jekyll build --config "$eng/_config.yml,_config.yml" --destination _site --trace "$@"

# The maker's copy of this engine's layouts, from the engine this build used (the committed one can lag).
node "$eng/bin/maker-engine.mjs" --out _site/maker/engine.json || echo "maker-engine: skipped" >&2
# The maker's starting point: each mounted journal's text and where its repository is (docs/maker.md).
# Never fails the build: a site without it still builds, and the maker says it has nothing to start from.
node "$eng/bin/maker-sources.mjs" --site . --out _site/maker/sources.json || echo "maker-sources: skipped" >&2
