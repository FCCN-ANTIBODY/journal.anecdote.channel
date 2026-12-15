# What a mounting site owns, found rather than declared.
#
# `_includes/constitution/` is site-owned: bin/sync.sh never writes it. A civic node carries a constitution and
# skel/index.md shows its README and license sections; a bare journal host carries none, and must still build.
# Jekyll cannot test for an include from Liquid, so this sets `site.constitution` once the site is read: true when
# the site has the README partial, unless the site's _config.yml already said. The maker's site.json carries the
# value, so the in-browser preview (which runs no plugins) makes the same choice.
Jekyll::Hooks.register :site, :post_read do |site|
  next if site.config.key?("constitution")
  site.config["constitution"] = File.exist?(File.join(site.source, "_includes", "constitution", "readme.md"))
end
