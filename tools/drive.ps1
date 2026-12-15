# Drives headless Chrome over the DevTools protocol: opens the URL, prints console output
# and errors, and saves screenshots at the given seconds. Optional JS steps run at given seconds.
# Usage: tools/drive.ps1 -Url ... -Seconds 60 -ShotsAt "5,20,40" -Prefix shots/run
param([string]$Url, [int]$Seconds = 30, [string]$ShotsAt = "", [string]$Prefix = "shots/drive", [int]$W = 1280, [int]$H = 720, [string]$Eval = "", [int]$EvalAt = 0)
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1; if (-not $chrome) { throw "Chrome or Edge not found" }
$port = Get-Random -Minimum 20000 -Maximum 40000
$profile = Join-Path $env:TEMP ("bb-prof-" + [guid]::NewGuid())
$p = Start-Process -FilePath $chrome -ArgumentList @("--headless=new", "--mute-audio", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=$port", "--user-data-dir=$profile", "--window-size=$W,$H", "about:blank") -PassThru -WindowStyle Hidden
$tabs = $null
for ($i = 0; $i -lt 50 -and -not $tabs; $i++) { Start-Sleep -Milliseconds 200; try { $tabs = Invoke-RestMethod "http://127.0.0.1:$port/json" } catch {} }
$ws = [System.Net.WebSockets.ClientWebSocket]::new()
$ct = [Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]($tabs | Where-Object type -eq "page" | Select-Object -First 1).webSocketDebuggerUrl, $ct).Wait()
$script:id = 0
function Send($method, $params) {
  $script:id++
  $msg = @{ id = $script:id; method = $method; params = $params } | ConvertTo-Json -Depth 10 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($msg)
  $ws.SendAsync([ArraySegment[byte]]::new($bytes), "Text", $true, $ct).Wait()
  return $script:id
}
$buf = New-Object byte[] 4194304
$pending = $null
function Receive([int]$timeoutMs) {
  if (-not $script:pending) { $seg = [ArraySegment[byte]]::new($buf); $script:ms = New-Object IO.MemoryStream; $script:pending = $ws.ReceiveAsync($seg, $ct) }
  if (-not $script:pending.Wait($timeoutMs)) { return $null }
  $r = $script:pending.Result; $script:ms.Write($buf, 0, $r.Count); $script:pending = $null
  while (-not $r.EndOfMessage) { $r = $ws.ReceiveAsync([ArraySegment[byte]]::new($buf), $ct).Result; $script:ms.Write($buf, 0, $r.Count) }
  return [Text.Encoding]::UTF8.GetString($script:ms.ToArray()) | ConvertFrom-Json
}
$shots = @{}
foreach ($s in ($ShotsAt -split "," | Where-Object { $_ })) { $shots[[int]$s] = $false }
Send "Runtime.enable" @{} | Out-Null
Send "Log.enable" @{} | Out-Null
Send "Emulation.setDeviceMetricsOverride" @{ width = $W; height = $H; deviceScaleFactor = 1; mobile = $false } | Out-Null
Send "Emulation.setFocusEmulationEnabled" @{ enabled = $true } | Out-Null
Send "Page.navigate" @{ url = $Url } | Out-Null
$start = Get-Date
$shotIds = @{}
$evalDone = $false
while (((Get-Date) - $start).TotalSeconds -lt $Seconds) {
  $el = [int]((Get-Date) - $start).TotalSeconds
  foreach ($k in @($shots.Keys)) { if (-not $shots[$k] -and $el -ge $k) { $shots[$k] = $true; $sid = Send "Page.captureScreenshot" @{ format = "png" }; $shotIds[$sid] = "$Prefix-$k.png" } }
  if ($Eval -and -not $evalDone -and $el -ge $EvalAt) { $evalDone = $true; Send "Runtime.evaluate" @{ expression = $Eval } | Out-Null }
  $m = Receive 200
  if (-not $m) { continue }
  if ($m.method -eq "Runtime.consoleAPICalled") { "[{0,5:N1}s] {1}: {2}" -f ((Get-Date) - $start).TotalSeconds, $m.params.type, (($m.params.args | ForEach-Object { if ($_.value -ne $null) { $_.value } else { $_.description } }) -join " ") }
  elseif ($m.method -eq "Runtime.exceptionThrown") { "EXCEPTION: " + $m.params.exceptionDetails.exception.description + " @ " + $m.params.exceptionDetails.url + ":" + $m.params.exceptionDetails.lineNumber }
  elseif ($m.method -eq "Log.entryAdded") { "LOG " + $m.params.entry.level + ": " + $m.params.entry.text + " " + $m.params.entry.url }
  elseif ($m.id -and $shotIds.ContainsKey([int]$m.id)) { $f = Join-Path (Get-Location) $shotIds[[int]$m.id]; [IO.File]::WriteAllBytes($f, [Convert]::FromBase64String($m.result.data)); "shot -> " + $shotIds[[int]$m.id] }
}
try { $ws.Dispose() } catch {}
Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500
Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$profile*" } | Stop-Process -Force -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
