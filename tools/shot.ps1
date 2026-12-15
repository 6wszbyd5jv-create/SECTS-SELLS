# Headless screenshot + console log of the locally served game.
# Usage: tools/shot.ps1 -Url "http://127.0.0.1:PORT/index.html?auto" -Out shots/x.png -Ms 20000
param([string]$Url, [string]$Out, [int]$Ms = 8000, [int]$W = 1280, [int]$H = 720)
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1; if (-not $chrome) { throw "Chrome or Edge not found" }
$profile = Join-Path $env:TEMP ("bb-prof-" + [guid]::NewGuid())
$outPath = Join-Path (Get-Location) $Out
$log = Join-Path $env:TEMP ("bb-log-" + [guid]::NewGuid() + ".txt")
$args = @("--headless=new", "--disable-gpu-sandbox", "--mute-audio", "--user-data-dir=$profile", "--window-size=$W,$H",
  "--virtual-time-budget=$Ms", "--enable-logging=stderr", "--v=0", "--screenshot=$outPath", $Url)
$p = Start-Process -FilePath $chrome -ArgumentList $args -RedirectStandardError $log -PassThru -WindowStyle Hidden
$p.WaitForExit(180000) | Out-Null
Get-Content $log | Select-String -Pattern "CONSOLE|Uncaught|Error" | ForEach-Object { $_.Line -replace '^.*?CONSOLE', 'CONSOLE' } | Select-Object -Last 60
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
Remove-Item $log -ErrorAction SilentlyContinue
