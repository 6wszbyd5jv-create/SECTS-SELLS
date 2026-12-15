# Runs every smoke test and prints one line each. Exit code 1 if any fail.
# Usage: powershell -ExecutionPolicy Bypass -File tools/test-all.ps1
$check = Join-Path $PSScriptRoot "check.ps1"
$tests = @(
  @{ name = "autoplay 45s"; query = "?auto"; seconds = 45; expect = $null },
  @{ name = "replay exactly"; query = "?replaytest=8"; seconds = 20; expect = "8/8 fights replayed exactly" },
  @{ name = "species brawl"; query = "?speciessim=6"; seconds = 20; expect = "speciessim" },
  @{ name = "sumo"; query = "?speciessim=6&sumo"; seconds = 20; expect = "speciessim" },
  @{ name = "race"; query = "?speciessim=6&race=lanes"; seconds = 20; expect = "speciessim" },
  @{ name = "weight pull"; query = "?speciessim=4&race=pull"; seconds = 30; expect = "speciessim" },
  @{ name = "tweezers pick-up"; query = "?debug"; seconds = 15; expect = "DRAGTEST after drop"; eval = "import('/tools/dragtest.js')" },
  @{ name = "trait check"; query = "?traitsim=6"; seconds = 20; expect = "traitsim] done" },
  @{ name = "stomp"; query = "?stompsim=2"; seconds = 20; expect = "stompsim" },
  @{ name = "roster"; query = "?roster"; seconds = 15; expect = $null }
)
$failed = 0
foreach ($t in $tests) {
  $extra = @(); if ($t.eval) { $extra = @("-Eval", $t.eval) }
  $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $check -Query $t.query -Seconds $t.seconds @extra 2>&1 | ForEach-Object { "$_" }
  $ok = ($out -match "^PASS") -and (-not $t.expect -or ($out -match [regex]::Escape($t.expect)))
  if (-not $ok) { $failed++ }
  "{0,-5} {1}" -f $(if ($ok) { "PASS" } else { "FAIL" }), $t.name
}
if ($failed) { "$failed test(s) failed"; exit 1 } else { "All tests passed"; exit 0 }
