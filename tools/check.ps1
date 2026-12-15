# Smoke test: serves the game, loads it in headless Chrome/Edge, lets it run, and fails on any page error.
# Usage: powershell -ExecutionPolicy Bypass -File tools/check.ps1 [-Query "?auto"] [-Seconds 25] [-Eval "js"]
param([string]$Query = "?auto", [int]$Seconds = 25, [string]$Eval = "", [int]$Port = 8765)
$root = Split-Path -Parent $PSScriptRoot
$job = Start-Job { param($r, $p) & powershell -NoProfile -ExecutionPolicy Bypass -File "$r\tools\serve.ps1" -Port $p } -ArgumentList $root, $Port
Start-Sleep -Seconds 3
Push-Location $root
try {
  New-Item -ItemType Directory -Force shots | Out-Null
  $extra = @(); if ($Eval) { $extra = @("-Eval", $Eval, "-EvalAt", "4") }
  $out = & powershell -NoProfile -ExecutionPolicy Bypass -File tools\drive.ps1 -Url "http://127.0.0.1:$Port/index.html$Query" -Seconds $Seconds -ShotsAt "$($Seconds - 2)" -Prefix shots/check @extra 2>&1
  $out | Where-Object { $_ -notmatch "external_registry" } | ForEach-Object { "$_" }
  $bad = @($out | Where-Object { "$_" -match "EXCEPTION|LOG error|error:" })
  if ($bad.Count) { Write-Host "FAIL: $($bad.Count) page error(s)"; $code = 1 } else { Write-Host "PASS: no page errors"; $code = 0 }
} finally {
  Pop-Location
  Stop-Job $job; Remove-Job $job -Force
}
exit $code
