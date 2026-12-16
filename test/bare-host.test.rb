#!/usr/bin/env ruby
# A journal host with nothing of a civic node's builds with real Jekyll, and a site that wears a face and carries
# a constitution still gets both. Runs bin/build.sh on two throwaway sites, the way a mounting site does.
# Needs what a build needs (bundler with this engine's Gemfile, rsync, git, node): if one is missing this FAILS,
# because a check that cannot run has not passed.
# Run: ruby test/bare-host.test.rb  ->  "ALL TESTS PASSED" / rc 0
require "tmpdir"
require "fileutils"
require "open3"
Encoding.default_external = Encoding::UTF_8

$pass = 0; $fail = 0
def ok(name)
  yield ? $pass += 1 : ($fail += 1; puts "  FAIL: #{name}")
rescue StandardError => e
  $fail += 1; puts "  ERROR: #{name}: #{e.class}: #{e.message}"
end

ENGINE = File.expand_path("..", __dir__)

def site(dir, config, files = {})
  FileUtils.mkdir_p(File.join(dir, "journal"))
  File.write(File.join(dir, "_config.yml"), config)
  File.write(File.join(dir, "NAME"), "journal.example\n")
  files.each { |path, text| FileUtils.mkdir_p(File.dirname(File.join(dir, path))); File.write(File.join(dir, path), text) }
  system("git", "init", "-q", "-b", "main", chdir: dir, exception: true)
  system("git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", "-A", chdir: dir, exception: true)
  system("git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "site", "--allow-empty", chdir: dir, exception: true)
end

def build(dir)
  env = { "JOURNAL_ENGINE" => ENGINE, "BUNDLE_GEMFILE" => File.join(ENGINE, "Gemfile") }
  out, status = Open3.capture2e(env, File.join(ENGINE, "bin/build.sh"), chdir: dir)
  puts out.lines.last(15).join unless status.success?
  status.success?
end

Dir.mktmpdir do |tmp|
  bare = File.join(tmp, "bare")
  site(bare, "title: A Journal\n")
  ok("a bare host builds: no constitution, no civic node, no journals") { build(bare) }
  index = File.read(File.join(bare, "_site/index.html")) rescue ""
  ok("its root page says nothing is written yet and points at the maker") { index.include?('id="empty"') && index.include?('href="/maker/"') }
  ok("it shows no constitution sections") { !index.include?('id="readme"') && !index.include?('id="license"') }
  ok("it prints no civic node banner and no empty badge") { !index.include?("Civic Node") && !index.include?('src=""') }
  ok("its labels are its title alone") { index.include?('content="A Journal"') && index.include?('<div id="tag">A Journal</div>') }
  ok("it links no repository it does not have") { !index.include?("/issues") && !index.include?("github.com/search") }
  ok("it wears the engine's neutral face") { index.include?('href="/css/face.css"') && File.exist?(File.join(bare, "_site/css/face.css")) }
  decl = File.read(File.join(bare, "_site/.well-known/journal.yml")) rescue ""
  ok("the declaration is mirrored at /.well-known/") { decl == (File.read(File.join(bare, "_site/journal.yml")) rescue nil) && decl.include?("role: journal") }
  ok("it declares a posture, the frame and the face it wears") { decl.include?('posture: "face"') && decl.include?('frame: "/"') && decl.include?('wears: "/css/face.css"') && decl.include?("accepts: port") }
  meta = index[/http-equiv="Content-Security-Policy" content="([^"]*)"/, 1]
  ok("it declares the very policy its pages enforce") { meta && !meta.empty? && decl.include?(%(csp: "#{meta.gsub("&#39;", "'")}")) }
  ok("it names the engine commit that built it") { decl =~ /^engine_commit: "[0-9a-f]{40}"$/ }
  ok("no front matter is served") { !decl.start_with?("---") && !decl.include?("layout: null") }
  ok("every page answers a ring: frame.js, and its face is the one a ring replaces") { index.include?('src="/js/frame.js"') && index.include?('id="face"') }
  ok("the maker has nothing to clone and says so") { (File.read(File.join(bare, "_site/maker/sources.json")) rescue "").include?('"journals":[]') }

  civic = File.join(tmp, "civic")
  site(civic, <<~YML, {
    title: NODE
    face: /face/face.css
    posture: sheaf
    civic_node: Somewhere
    civic_abbr: SN
    civic_tag: For replication
    license_badge: /badge.svg
    license_url: https://example.org/license
    repo_url: https://example.org/node
    repo_name: example/node
  YML
    "face/face.css" => ":root { --accent: #123456; }\n",
    "_includes/constitution/readme.md" => "The readme of the constitution.\n",
    "_includes/constitution/license.md" => "The license of the constitution.\n",
    "journal/writer/One/index.md" => "---\ntitle: One\nauthor: Writer\npublic: true\npublished: true\n---\n\nHello.\n",
    "_includes/contact/writer.md" => "Write to the writer.\n",
  })
  ok("a civic node with a face and a constitution builds") { build(civic) }
  index = File.read(File.join(civic, "_site/index.html")) rescue ""
  ok("its constitution's sections render") { index.include?('id="readme"') && index.include?("The readme of the constitution.") && index.include?("The license of the constitution.") }
  ok("its banner and badge render") { index.include?("Somewhere Civic Node") && index.include?('src="/badge.svg"') }
  ok("its labels carry its abbreviation") { index.include?('content="SN-NODE"') && index.include?('<div id="tag">SN-NODE</div>') }
  ok("it wears its own face instead of the neutral one") { index.include?('href="/face/face.css"') && !index.include?('href="/css/face.css"') }
  ok("its face is served") { File.exist?(File.join(civic, "_site/face/face.css")) }
  ok("it has no empty-journal notice") { !index.include?('id="empty"') }
  cdecl = File.read(File.join(civic, "_site/.well-known/journal.yml")) rescue ""
  ok("its declaration names its own face and its posture") { cdecl.include?('wears: "/face/face.css"') && cdecl.include?('posture: "sheaf"') }
  ok("the maker learns the face and the constitution") { (s = File.read(File.join(civic, "_site/maker/site.json")) rescue "") && s.include?('"face": "/face/face.css"') && s.include?('"constitution": true') }
end

puts($fail.zero? ? "ALL TESTS PASSED (#{$pass})" : "#{$fail} FAILED, #{$pass} passed")
exit($fail.zero? ? 0 : 1)
