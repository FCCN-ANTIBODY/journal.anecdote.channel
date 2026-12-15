#!/usr/bin/env ruby
# Year accents: `years:` in _config.yml drives css/history.css and the theme-color, and the current year is
# the latest listed year that has begun at build time. Builds real sites with bin/build.sh (needs the Gemfile's
# gems and rsync). Run: ruby test/years.test.rb  ->  "ALL TESTS PASSED" / rc 0
require "tmpdir"
require "fileutils"

ENGINE = File.expand_path("..", __dir__)
$pass = 0
$fail = 0

def ok(name)
  if yield
    $pass += 1
  else
    $fail += 1
    puts "  FAIL: #{name}"
  end
end

def build(config)
  dir = Dir.mktmpdir("years")
  File.symlink(ENGINE, File.join(dir, ".journal-engine"))
  FileUtils.mkdir_p(File.join(dir, "_includes/constitution"))
  %w[readme.md license.md].each { |f| File.write(File.join(dir, "_includes/constitution", f), "") }
  File.write(File.join(dir, "_config.yml"), config)
  { "undated" => nil, "y2025" => "2025-06-01", "y2026" => "2026-06-01", "y2027" => "2027-06-01" }.each do |name, date|
    fm = ["---", "layout: root", ("date: #{date}" if date), "permalink: /#{name}/", "---", "x"].compact
    File.write(File.join(dir, "#{name}.md"), fm.join("\n") + "\n")
  end
  env = { "JOURNAL_ENGINE" => ".journal-engine", "BUNDLE_GEMFILE" => File.join(ENGINE, "Gemfile") }
  out = IO.popen(env, ["bash", "-c", "cd '#{dir}' && .journal-engine/bin/build.sh 2>&1"], &:read)
  raise "build failed:\n#{out}" unless $?.success?
  read = ->(p) { File.read(File.join(dir, "_site", p)) }
  [read, dir]
end

def theme(read, page) = read.("#{page}/index.html")[/name="theme-color" content="([^"]*)"/, 1]

ORANGE = "#ff8c1a"
WITH_2027 = <<~YML
  years:
    - year: 2025
      accent: "#990049"
      bright: "var(--io)"
    - year: 2026
      accent: "#007d99"
      bright: "#007d99"
      bright_dark: "#cdf7ff"
    - year: 2027
      accent: "#{ORANGE}"
YML

# The engine's own list, built in 2026: today's colors.
read, dir = build("time: 2026-12-15\n")
css = read.("css/history.css")
ok("2025 accent") { css.include?("--accent-age-2025: #990049;") && css.include?("--accent-age-2025-bright: var(--io);") }
ok("2026 accent and dark bright") { css.include?("--accent-age-2026: #007d99;") && css.include?("--accent-age-2026-bright: #cdf7ff;") }
ok("year selectors") { css.include?('[data-year="2026"] { --accent-age: var(--accent-age-2026);') }
ok("no Liquid left") { !css.include?("{%") && !css.include?("---") }
ok("2025 piece is pink") { theme(read, "y2025") == "#990049" }
ok("2026 piece is teal") { theme(read, "y2026") == "#007d99" }
ok("undated page wears 2026") { theme(read, "undated") == "#007d99" }
FileUtils.rm_rf(dir)

# 2027 listed ahead of time: nothing undated moves before the year starts where the site is.
read, dir = build("years_tz_offset: \"-07:00\"\ntime: 2026-12-31T23:00:00-07:00\n" + WITH_2027)
ok("2027 declared in css") { read.("css/history.css").include?("--accent-age-2027: #{ORANGE};") }
ok("undated still 2026 on Dec 31") { theme(read, "undated") == "#007d99" }
ok("a 2027 piece wears 2027 early") { theme(read, "y2027") == ORANGE }
FileUtils.rm_rf(dir)

# Without an offset the year turns at midnight UTC.
read, dir = build("time: 2027-01-01T06:00:00Z\n" + WITH_2027)
ok("UTC by default") { theme(read, "undated") == ORANGE }
FileUtils.rm_rf(dir)

# The first build of 2027 where the site is.
read, dir = build("years_tz_offset: \"-07:00\"\ntime: 2027-01-01T08:17:00Z\n" + WITH_2027)
ok("undated flips to 2027") { theme(read, "undated") == ORANGE }
ok("2025 piece keeps its color") { theme(read, "y2025") == "#990049" }
ok("2026 piece keeps its color") { theme(read, "y2026") == "#007d99" }
FileUtils.rm_rf(dir)

puts "#{$pass} passed, #{$fail} failed"
puts "ALL TESTS PASSED" if $fail.zero?
exit($fail.zero? ? 0 : 1)
