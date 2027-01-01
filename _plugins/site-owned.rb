# What a mounting site owns, found rather than declared.
Jekyll::Hooks.register :site, :post_read do |site|
  next if site.config.key?("constitution")
  site.config["constitution"] = File.exist?(File.join(site.source, "_includes", "constitution", "readme.md"))
end
