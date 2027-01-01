require "uri"

# `piece_url` is meant to be an internal url, `any_url` any public url.

module Jekyll
  module Antibody
    def antibody_data_key(piece_url)
      # The bin/stat-*.sh writers name _data files by comma-encoding the path, e.g.

      site  = @context.registers[:site] if defined?(@context) && @context
      mount = (site && site.config["publish"]).to_s
      base  = (site && site.config["journal"]).to_s
      mount = "publish" if mount.empty?
      base  = "journal" if base.empty?

      key = piece_url.to_s.gsub("'", "").sub(/\.md\z/, "")
      key = key.sub(%r{\A/?#{Regexp.escape(mount)}/}, "#{base}/")
      key.gsub("/", "")
    end

    def antibody_domain(any_url)
      host = URI.parse(any_url.to_s).host rescue nil
      return host if host
      any_url.to_s.sub(/\Ahttps?:\/\//, "").split("/").first
    end

    def antibody_unscheme(any_url, mode = "link")
      # We softly downgrade our own links so that if/when an http downgrade attack is made against a user, they…

      case mode
      when "label"
        any_url.to_s.sub(/\Ahttps?:/, ":")  # label-only, semi-pretty
      else
        any_url.to_s.sub(/\Ahttps?:/, "")  # actual routable // link
      end
    end
  end
end

Liquid::Template.register_filter(Jekyll::Antibody)
