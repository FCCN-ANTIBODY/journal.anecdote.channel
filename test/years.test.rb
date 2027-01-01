#!/usr/bin/env ruby
# Year accents: `years:` in _config.yml drives css/history.css and the theme-color, and the current year is
# the latest listed year that has begun at build time. Builds real sites with bin/build.sh (needs the Gemfile's
# gems and rsync). Run: ruby test/years.test.rb  ->  "ALL TESTS PASSED" / rc 0
require "tmpdir"
require "fileutils"
require "json"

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

# Weeks: January days before week 1 are week 0 of the new year, in the date label and in the history's keys.
WEEKS = { "2025-12-28" => "2025-W52", "2025-12-29" => "2026-W01", "2026-01-01" => "2026-W01", "2026-12-31" => "2026-W53",
          "2027-01-01" => "2027-W0", "2027-01-03" => "2027-W0", "2027-01-04" => "2027-W01" }

def build(config)
  dir = Dir.mktmpdir("years")
  File.symlink(ENGINE, File.join(dir, ".journal-engine"))
  FileUtils.mkdir_p(File.join(dir, "_includes/constitution"))
  %w[readme.md license.md].each { |f| File.write(File.join(dir, "_includes/constitution", f), "") }
  File.write(File.join(dir, "_config.yml"), config)
  { "undated" => nil, "y2025" => "2025-06-01", "y2026" => "2026-06-01", "y2027" => "2027-06-01",
    "eve2025" => "2025-12-31", "day2027" => "2027-01-01" }.each do |name, date|
    fm = ["---", "layout: root", ("date: #{date}" if date), "permalink: /#{name}/", "---", "{% include piece.html piece=page %}"].compact
    File.write(File.join(dir, "#{name}.md"), fm.join("\n") + "\n")
  end
  WEEKS.each_key do |day|
    File.write(File.join(dir, "#{day}.md"), "---\ndate: #{day}\npermalink: /week/#{day}/\n---\n{% include week.html date=page.date %}\n")
  end
  FileUtils.mkdir_p(File.join(dir, "_data/git/history"))
  week = { "week" => "2027-W0", "bytes_changes" => 900 }
  File.write(File.join(dir, "_data/git/history/day2027.json"),
             JSON.generate("meta" => { "unique_weeks" => 1, "first_commit" => { "week" => "2027-W0" } }, "histogram" => [week]))
  env = { "JOURNAL_ENGINE" => ".journal-engine", "BUNDLE_GEMFILE" => File.join(ENGINE, "Gemfile") }
  out = IO.popen(env, ["bash", "-c", "cd '#{dir}' && .journal-engine/bin/build.sh 2>&1"], &:read)
  raise "build failed:\n#{out}" unless $?.success?
  read = ->(p) { File.read(File.join(dir, "_site", p)) }
  [read, dir]
end

def years_worn(read, page) = read.("#{page}/index.html").scan(/data-year="([^"]*)"/).flatten.uniq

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
# The calendar year decides, not the ISO week's: January 1, 2027 is in 2026-W53, December 31, 2025 in 2026-W01.
ok("January 1 wears the new year") { theme(read, "day2027") == ORANGE }
ok("its heading and history bar do too") { years_worn(read, "day2027") == ["2027"] }
ok("December 31 keeps the old year") { theme(read, "eve2025") == "#990049" && years_worn(read, "eve2025") == ["2025"] }
WEEKS.each { |day, week| ok("#{day} is in #{week}") { read.("week/#{day}/index.html")[/\d{4}-W\d+/] == week } }
FileUtils.rm_rf(dir)

Dir.mktmpdir("weeks") do |repo|
  git = ->(*a, **env) { system(env.transform_keys(&:to_s), "git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", *a, exception: true) }
  git.("init", "-q")
  FileUtils.mkdir_p(File.join(repo, "journal/a"))
  WEEKS.each_key do |day|
    File.write(File.join(repo, "journal/a/index.md"), "words on #{day}\n", mode: "a")
    git.("add", ".")
    at = "#{day}T12:00:00-07:00"
    git.("commit", "-qm", day, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at)
  end
  history = lambda do
    IO.popen(["bash", "-c", "cd '#{repo}' && echo journal/a/index.md | '#{ENGINE}/bin/stat-history.sh'"], &:read)
    JSON.parse(File.read(File.join(repo, "_data/git/history/journal,a,index.json")))
  end
  keys = -> { history.()["histogram"].map { |s| s["week"] } }
  ok("New Year's week is one key, the new year's") { keys.() == WEEKS.values.uniq - ["2026-W53"] }
  git.("reset", "-q", "--hard", "HEAD~3")
  ok("without a January commit it keeps the old year's") { keys.() == %w[2025-W52 2026-W01 2026-W53] && history.()["meta"]["last_commit"]["week"] == "2026-W53" }
end

puts "#{$pass} passed, #{$fail} failed"
puts "ALL TESTS PASSED" if $fail.zero?
exit($fail.zero? ? 0 : 1)
