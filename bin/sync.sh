#!/usr/bin/env bash
# NOTICE: Sync engine defaults into the site root before a Jekyll build.

set -euo pipefail

eng="${JOURNAL_ENGINE:-journal}"   # path to the mounted engine, from the site root

# Engine include partials, minus the site-owned subtrees we never overwrite.
rsync -a --delete --exclude='contact/' --exclude='constitution/' "$eng/_includes/" _includes/
rsync -a --delete "$eng/_layouts/" _layouts/
rsync -a --delete "$eng/_plugins/" _plugins/
rsync -a --delete "$eng/css/"      css/
rsync -a --delete "$eng/js/"       js/
rsync -a --delete "$eng/fonts/"    fonts/
rsync -a --delete "$eng/img/"      img/
# The maker: write and preview this site's journals on a phone, offline (docs/maker.md).
rsync -a --delete "$eng/maker/"    maker/

# Site-root boilerplate pages (no --delete: only writes the skel files).
rsync -a "$eng/skel/" ./
