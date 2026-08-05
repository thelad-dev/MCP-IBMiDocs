$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

# Tests the same npm artifact an end user will install. Assets are
# served over local HTTP to validate the download flow without external network.
$root = Split-Path -Parent $PSScriptRoot
$stamp = Get-Date -Format 'yyyyMMddHHmmss'
$testRoot = Join-Path $root ".tmp\packed-install-$stamp"
$packDirectory = Join-Path $testRoot 'npm-pack'
$prefix = Join-Path $testRoot 'prefix'
$testHome = Join-Path $testRoot 'home'
$assetDirectory = Join-Path $root '.tmp\release-assets'
New-Item -ItemType Directory -Force -Path $packDirectory, $prefix, $testHome | Out-Null

if (-not (Test-Path -LiteralPath $assetDirectory)) {
  throw "Run npm run release:assets first. Missing: $assetDirectory"
}

$tarballName = (npm pack --pack-destination $packDirectory --silent).Trim()
$tarball = Join-Path $packDirectory $tarballName

# Acquires a free port and starts an ephemeral server without a visible window.
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
$listener.Stop()
$server = Start-Process -FilePath (Get-Command python).Source `
  -ArgumentList @('-m', 'http.server', "$port", '--bind', '127.0.0.1', '--directory', $assetDirectory) `
  -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput (Join-Path $testRoot 'http.out.log') `
  -RedirectStandardError (Join-Path $testRoot 'http.err.log')

try {
  $ready = $false
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
      $client = [System.Net.Sockets.TcpClient]::new()
      $client.Connect('127.0.0.1', $port)
      $client.Dispose()
      $ready = $true
      break
    } catch {
      Start-Sleep -Milliseconds 300
    }
  }
  if (-not $ready) { throw 'Local asset server did not start.' }

  $env:USERPROFILE = $testHome
  $env:HOME = $testHome
  $env:IBMI_DOCS_RUNTIME_ASSET_BASE_URL = "http://127.0.0.1:$port/"
  npm install -g $tarball --prefix $prefix

  Push-Location $testRoot
  try {
    & (Join-Path $prefix 'ibmi-docs.cmd') --version
    & (Join-Path $prefix 'ibmi-docs.cmd') doctor
    & (Join-Path $prefix 'ibmi-docs.cmd') validate-pack
    # ASCII query avoids Windows PowerShell 5 turning the UTF-8 file
    # into mojibake. Content is validated, not just exit code.
    $answer = & (Join-Path $prefix 'ibmi-docs.cmd') assist `
      'Which IBM i command compiles ILE RPG source into a module object (*MODULE)? State the parameter that selects the source file.' `
      --language RPGLE --ibmi-version 7.6
    $answer | Write-Host
    $answerText = $answer -join "`n"
    if ($answerText.TrimStart() -notmatch '^(CRTRPGMOD Command|Create RPG Module \(CRTRPGMOD\))' `
      -or $answerText -notmatch 'SRCFILE') {
      throw 'Installation works, but ibmi-docs assist did not prioritize CRTRPGMOD with SRCFILE.'
    }
  } finally {
    Pop-Location
  }

  $required = @(
    (Join-Path $testHome '.ibmi-docs\pack\manifest.json'),
    (Join-Path $testHome '.ibmi-docs\pack\ibmi-docs.sqlite'),
    (Join-Path $testHome '.ibmi-docs-mcp\models\ibmi-docs-embedding-model.json'),
    (Join-Path $testHome '.ibmi-docs-mcp\models\ibmi-docs-reranker-model.json'),
    (Join-Path $testHome '.ibmi-docs-mcp\models\ibmi-docs-query-head.json')
  )
  foreach ($file in $required) {
    if (-not (Test-Path -LiteralPath $file)) { throw "Missing installed artifact: $file" }
  }
  Write-Host "[ibmi-docs] Packed installation validated: $testRoot"
} finally {
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
}
