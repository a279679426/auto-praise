$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Core' -or $PSVersionTable.PSVersion.Major -lt 7) {
  throw 'PowerShell 7 or newer is required.'
}
Add-Type -AssemblyName System.Web
$ProgressPreference = 'SilentlyContinue'
$Root = $PSScriptRoot
$Node = Join-Path $Root 'runtime\node.exe'
$EnvFile = Join-Path $Root '.env'
$Data = Join-Path $Root 'data'
$Logs = Join-Path $Root 'logs'
$Backup = Join-Path $Root 'backup'
$PidFile = Join-Path $Data 'service.pid'
$ServerDir = Join-Path $Root 'apps\server'
$ServerModules = Join-Path $ServerDir 'node_modules'
$BundledNpm = Join-Path $Root 'runtime\npm.cmd'
$Port = 11177
$Action = if ($args.Count -gt 0) { $args[0] } else { '' }

function Read-EnvLines {
  if (!(Test-Path $EnvFile)) { return @() }
  return @([System.IO.File]::ReadAllText($EnvFile) -split "`r?`n")
}

function Read-EnvFile {
  $values = @{}
  if (Test-Path $EnvFile) {
    foreach ($line in (Read-EnvLines)) {
      if ($line.Length -gt 0 -and [int][char]$line[0] -eq 0xFEFF) { $line = $line.Substring(1) }
      if ($line.IndexOf([char]0xFF1D) -ge 0) { $line = $line.Replace([char]0xFF1D, '=') }
      if ($line.IndexOf([char]0x3000) -ge 0) { $line = $line.Replace([char]0x3000, ' ') }
      if ($line.IndexOf([char]0x00A0) -ge 0) { $line = $line.Replace([char]0x00A0, ' ') }
      if ($line -match '^\s*([^#=\s]+)\s*=\s*(.*)\s*$') {
        $key = $Matches[1]
        $value = $Matches[2].Trim()
        if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
          $value = $value.Substring(1, $value.Length - 2)
        }
        $values[$key] = $value
      }
    }
  }
  return $values
}

# Normalize the .env so BOTH this script and the Node service parse it identically:
# strip BOM / non-UTF8 encoding, convert full-width '=' / spaces, and drop later empty
# duplicate keys (e.g. a trailing "JWT_SECRET=" that would otherwise blank a real value).
function Repair-EnvFile {
  if (!(Test-Path $EnvFile)) { return }
  $bytes = [System.IO.File]::ReadAllBytes($EnvFile)
  $needsRewrite = $false
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) { $needsRewrite = $true }
  if ($bytes.Length -ge 2 -and (($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) -or ($bytes[0] -eq 0xFE -and $bytes[1] -eq 0xFF))) { $needsRewrite = $true }
  $raw = [System.IO.File]::ReadAllText($EnvFile)
  if ($raw.Length -gt 0 -and [int][char]$raw[0] -eq 0xFEFF) { $raw = $raw.Substring(1); $needsRewrite = $true }
  if ($raw.IndexOf([char]0xFF1D) -ge 0) { $raw = $raw.Replace([char]0xFF1D, '='); $needsRewrite = $true }
  if ($raw.IndexOf([char]0x3000) -ge 0) { $raw = $raw.Replace([char]0x3000, ' '); $needsRewrite = $true }
  if ($raw.IndexOf([char]0x00A0) -ge 0) { $raw = $raw.Replace([char]0x00A0, ' '); $needsRewrite = $true }
  $lines = $raw -split "`r?`n"
  # Recover an assignment that got merged onto a comment line (e.g. "# note DATABASE_URL=...").
  $knownKeys = 'NODE_ENV|PORT|APP_NAME|APP_BASE_URL|API_PREFIX|CORS_ORIGINS|TRUST_PROXY|PUBLIC_RATE_LIMIT_PER_MINUTE|DATABASE_URL|REDIS_HOST|REDIS_PORT|REDIS_DB|REDIS_PASSWORD|JWT_SECRET|JWT_ACCESS_TTL|JWT_REFRESH_TTL|AUTH_LOGIN_LIMIT|AUTH_IP_LIMIT|BOOTSTRAP_ADMIN_USERNAME|BOOTSTRAP_ADMIN_PASSWORD|AI_PROVIDER|AI_BASE_URL|AI_API_KEY|AI_MODEL|AI_TIMEOUT_MS|AI_WAIT_TIMEOUT_MS|AI_CONCURRENCY|AI_QUEUE_LIMIT|AI_REQUESTS_PER_MINUTE|AI_RATE_LIMIT_PER_MERCHANT_PER_DAY|LOG_LEVEL|PLATFORM_URL_HOSTS'
  for ($i = 0; $i -lt $lines.Count; $i++) {
    $line = $lines[$i]
    if ($line -match '^\s*#' -and ($match = [regex]::Match($line, "(?i)($knownKeys)\s*=\s*(.+)$")).Success) {
      $recovered = ($match.Groups[1].Value + '=' + $match.Groups[2].Value.Trim())
      $lines[$i] = $recovered
      $needsRewrite = $true
    }
    if ($lines[$i] -match '^\s*APP_BASE_URL\s*=\s*(?<quote>["'']?)https://mt\.thinkhub\.icu/?\k<quote>\s*$') {
      $lines[$i] = 'APP_BASE_URL=https://nfccard.hxd.red'
      $needsRewrite = $true
    }
  }
  $valuesByKey = @{}
  foreach ($line in $lines) {
    if ($line -match '^\s*([^#=\s]+)\s*=\s*(.*)$') {
      $key = $Matches[1]
      $val = $Matches[2].Trim()
      if ($val.Length -ge 2 -and (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'")))) { $val = $val.Substring(1, $val.Length - 2) }
      if (!$valuesByKey.ContainsKey($key)) { $valuesByKey[$key] = New-Object 'System.Collections.Generic.List[string]' }
      $valuesByKey[$key].Add($val)
    }
  }
  $out = New-Object 'System.Collections.Generic.List[string]'
  foreach ($line in $lines) {
    if ($line -match '^\s*([^#=\s]+)\s*=\s*(.*)$') {
      $key = $Matches[1]
      $val = $Matches[2].Trim()
      $hasNonEmpty = $false
      foreach ($candidate in $valuesByKey[$key]) { if ($candidate -ne '') { $hasNonEmpty = $true; break } }
      if ($val -eq '' -and $hasNonEmpty) { $needsRewrite = $true; continue }
    }
    $out.Add($line)
  }
  if ($needsRewrite) {
    $text = ($out -join "`r`n")
    if (-not $text.EndsWith("`r`n")) { $text += "`r`n" }
    New-Item -ItemType Directory -Path $Backup -Force | Out-Null
    $envBackup = Join-Path $Backup ("environment-{0}.bak" -f [guid]::NewGuid().ToString('N'))
    [IO.File]::Copy($EnvFile, $envBackup, $false)
    [System.IO.File]::WriteAllText($EnvFile, $text, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "Updated .env. Original saved to $envBackup" -ForegroundColor Yellow
  }
}

function Get-DbConnection {
  $envValues = Read-EnvFile
  $connectionString = $envValues['DATABASE_URL']
  if (!$connectionString) { throw 'DATABASE_URL is missing in .env' }
  try { $uri = [Uri]$connectionString } catch { throw 'DATABASE_URL is invalid' }
  if ($uri.Scheme -notin @('postgres', 'postgresql')) { throw 'DATABASE_URL must use postgresql:// or postgres://' }
  $database = [Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/'))
  if (!$database) { throw 'DATABASE_URL database name is missing' }
  $query = [System.Web.HttpUtility]::ParseQueryString($uri.Query)
  $userInfo = $uri.UserInfo -split ':', 2
  $password = if ($userInfo.Count -gt 1) { [Uri]::UnescapeDataString($userInfo[1]) } else { '' }
  return @{ Host = $uri.Host; Port = $(if ($uri.Port -gt 0) { $uri.Port } else { 5432 }); User = [Uri]::UnescapeDataString($userInfo[0]); Password = $password; Database = $database; Values = $envValues; Url = $connectionString; Schema = $(if ($query['schema']) { $query['schema'] } else { 'public' }) }
}

function Get-ServicePort {
  $values = Read-EnvFile
  $value = $values['PORT']
  if ($value -match '^\d+$' -and [int]$value -ge 1 -and [int]$value -le 65535) { return [int]$value }
  return $Port
}

function Get-Listener {
  $found = Get-NetTCPConnection -State Listen -LocalPort (Get-ServicePort) -ErrorAction SilentlyContinue | Select-Object -First 1
  return $found
}

function Get-RecordedProcess {
  if (!(Test-Path $PidFile)) { return $null }
  $lines = @(Get-Content -LiteralPath $PidFile)
  $id = 0
  if (!$lines.Count -or ![int]::TryParse($lines[0], [ref]$id) -or $id -le 0) { return $null }
  $recorded = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
  if (!$recorded -or $recorded.ExecutablePath -ine $Node -or
      $recorded.CommandLine -notmatch '\s+"?apps[\\/]server[\\/]dist[\\/]main\.js"?\s*$') { return $null }
  $process = Get-Process -Id $id -ErrorAction SilentlyContinue
  if (!$process -or $process.HasExited -or $process.Path -ine $Node) { return $null }
  if ($lines.Count -ge 2 -and [string]$process.StartTime.ToUniversalTime().Ticks -ne $lines[1]) { return $null }
  return $process
}

# Run psql while safely capturing output/exit code so native stderr does not abort the script.
function Invoke-Psql {
  param($Db, [string[]]$Arguments)
  $psql = Join-Path $Root 'tools\psql.exe'
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $env:PGPASSWORD = $Db.Password
  try {
    $lines = & $psql -X -q -h $Db.Host -p $Db.Port -U $Db.User @Arguments 2>&1 | ForEach-Object { "$_" }
    return @{ ExitCode = $LASTEXITCODE; Output = ($lines -join "`n") }
  } finally {
    $ErrorActionPreference = $previous
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  }
}

function Test-Environment { 
  $issues = New-Object 'System.Collections.Generic.List[string]'
  if (!(Test-Path $Node)) { $issues.Add('Missing bundled runtime/node.exe') }
  if (!(Test-Path $BundledNpm) -and !(Get-Command npm -ErrorAction SilentlyContinue)) { $issues.Add('npm is not bundled and not installed on the server; server dependencies cannot be installed.') }
  foreach ($relative in @('apps\server\dist\main.js', 'apps\admin\dist\index.html', 'apps\server\src\generated\prisma\client.ts', 'apps\server\prisma\schema.prisma', 'apps\server\prisma.config.ts', 'apps\server\package-lock.json')) {
    if (!(Test-Path (Join-Path $Root $relative))) { $issues.Add("Missing package file: $relative") }
  }
  if (!(Test-Path $EnvFile)) { $issues.Add("Missing .env at $EnvFile (copy .env.example and configure it)") }
  else {
    $db = $null
    try { $db = Get-DbConnection }
    catch {
      $issues.Add('DATABASE_URL is invalid or incomplete.')
      $rawLines = @(Read-EnvLines)
      $hits = @($rawLines | Where-Object { $_ -match 'DATABASE' })
      if ($hits.Count -eq 0) {
        $issues.Add("No line containing 'DATABASE_URL' was found in $EnvFile. Make sure you edited the .env next to start.bat (not another copy).")
      } else {
        $issues.Add("Tip: the key must be exactly 'DATABASE_URL' followed by a normal ASCII equals sign (not a full-width one), e.g. DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/db?schema=public")
      }
    }
    if ($db) {
      $jwtLength = if ($null -eq $db.Values['JWT_SECRET']) { 0 } else { $db.Values['JWT_SECRET'].Length }
      if ($jwtLength -lt 32) { $issues.Add("JWT_SECRET must contain at least 32 characters (loaded from $EnvFile; current length: $jwtLength)") }
      if (!$db.Values['APP_BASE_URL'] -or $db.Values['APP_BASE_URL'] -notmatch '^https://') { $issues.Add('APP_BASE_URL must be the public HTTPS address') }
      if ($db.Values['NODE_ENV'] -ne 'production') { $issues.Add('NODE_ENV must be production') }
      if (!$db.Values['AI_API_KEY']) { Write-Host 'WARNING: AI_API_KEY empty; scan-to-generate will remain unavailable.' -ForegroundColor Yellow }
      if ($db.Database -ieq 'postgres') { $issues.Add('DATABASE_URL must name the application database, not the postgres maintenance database.') }
      if ($db.Values['DATABASE_URL'] -match '[?&]sslmode=(require|verify-ca|verify-full)') { $issues.Add('SSL-enabled DATABASE_URL requires PostgreSQL SSL support in the bundled CLI; use a trusted supported connection string.') }
      $reachable = $false
      try { $reachable = [bool](Test-NetConnection -ComputerName $db.Host -Port $db.Port -InformationLevel Quiet -WarningAction SilentlyContinue -ErrorAction SilentlyContinue) } catch { $reachable = $false }
      if (!$reachable) {
        $issues.Add("Cannot reach PostgreSQL at $($db.Host):$($db.Port). Confirm the PostgreSQL service is running and the host/port in DATABASE_URL are correct.")
      }
      elseif (!(Test-Path (Join-Path $Root 'tools\psql.exe'))) {
        $issues.Add('Bundled PostgreSQL client tools are missing; cannot verify the database service.')
      }
      else {
        try {
          $serviceProbe = Invoke-Psql -Db $db -Arguments @('-d', 'postgres', '-c', 'SELECT 1;')
          if ($serviceProbe.ExitCode -ne 0) {
            $detail = ($serviceProbe.Output -replace '\s+', ' ').Trim()
            $issues.Add("PostgreSQL is reachable but the credentials/database access failed: $detail")
          }
        } catch { $issues.Add("PostgreSQL connectivity check failed: $($_.Exception.Message)") }
      }
    }
  }
  $listener = Get-Listener
  $known = Get-RecordedProcess
  if ($listener -and (!$known -or $listener.OwningProcess -ne $known.Id)) { $issues.Add("Port $(Get-ServicePort) is occupied by an unrelated process (PID $($listener.OwningProcess))") }
  if ($issues.Count) {
    Write-Host 'ENVIRONMENT CHECK: FAIL' -ForegroundColor Red
    $issues | ForEach-Object { Write-Host " - $_" }
    return $false
  }
  Write-Host 'ENVIRONMENT CHECK: PASS' -ForegroundColor Green
  Write-Host 'Node runtime, package, production configuration and service port are ready.'
  Write-Host 'PostgreSQL service is reachable and the configured user can connect. The business database will be created automatically at startup if it does not exist, then updated with incremental migrations.' -ForegroundColor Green
  return $true
}

function Test-DatabaseExists {
  param($Db)
  $query = "SELECT 1 FROM pg_database WHERE datname = '$($Db.Database.Replace("'", "''"))';"
  $result = Invoke-Psql -Db $Db -Arguments @('-d', 'postgres', '-tAc', $query)
  if ($result.ExitCode -ne 0) { throw 'Cannot query PostgreSQL database catalog using configured credentials.' }
  return ($result.Output.Trim() -eq '1')
}

function New-DatabaseIfMissing {
  $db = Get-DbConnection
  if (Test-DatabaseExists -Db $db) { Write-Host "Database '$($db.Database)' already exists; applying incremental migrations."; return }
  if ($db.Database -ieq 'postgres') { throw 'DATABASE_URL must name an application database, not postgres.' }
  Write-Host "Database '$($db.Database)' not found; creating it now." -ForegroundColor Cyan
  $quotedName = $db.Database.Replace('"', '""')
  $result = Invoke-Psql -Db $db -Arguments @('-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', "CREATE DATABASE `"$quotedName`";")
  if ($result.ExitCode -ne 0) {
    if (Test-DatabaseExists -Db $db) { Write-Host "Database '$($db.Database)' already present; continuing."; return }
    throw "Failed to create database '$($db.Database)'. Confirm the configured PostgreSQL user has CREATEDB permission."
  }
  Write-Host "Database '$($db.Database)' created." -ForegroundColor Green
}

function Resolve-NpmCommand {
  if (Test-Path $BundledNpm) { return $BundledNpm }
  $system = Get-Command npm -ErrorAction SilentlyContinue
  if ($system) { return $system.Source }
  return $null
}

# The update package excludes apps/server/node_modules; install prod deps from package-lock on first start/update.
function Install-Dependencies {
  $lockHash = (Get-FileHash -LiteralPath (Join-Path $ServerDir 'package-lock.json')).Hash
  $installedHash = Join-Path $Data 'runtime-lock.sha256'
  if ((Test-Path -LiteralPath (Join-Path $ServerModules 'prisma\build\index.js')) -and
      (Test-Path -LiteralPath $installedHash) -and (Get-Content -LiteralPath $installedHash -Raw).Trim() -eq $lockHash) { return }
  Write-Host 'Installing server runtime dependencies (first run or after update)...' -ForegroundColor Cyan
  $npm = Resolve-NpmCommand
  if (!$npm) { throw 'npm not found. Bundle npm at packaging time or install Node.js (with npm) on this server.' }
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  Push-Location $ServerDir
  try {
    & $npm ci --omit=dev --ignore-scripts --no-audit --no-fund 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'npm dependency installation failed. Ensure the server can reach the npm registry.' }
    New-Item -ItemType Directory -Path $Data -Force | Out-Null
    Set-Content -LiteralPath $installedHash -Value $lockHash -Encoding ascii
  } finally {
    Pop-Location
    $ErrorActionPreference = $previous
  }
  Write-Host 'Server dependencies installed.' -ForegroundColor Green
}

function Seed-BootstrapAdmin {
  $values = Read-EnvFile
  if (!$values['BOOTSTRAP_ADMIN_USERNAME'] -or !$values['BOOTSTRAP_ADMIN_PASSWORD']) {
    Write-Host 'WARNING: BOOTSTRAP_ADMIN_USERNAME/PASSWORD not set; no initial admin will be created. Add them to .env to bootstrap a platform admin.' -ForegroundColor Yellow
    return
  }
  Write-Host 'Initializing bootstrap administrator (if missing)...' -ForegroundColor Cyan
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  Push-Location $Root
  try {
    & $Node 'seed-admin.mjs'
    if ($LASTEXITCODE -ne 0) { throw 'Admin bootstrap failed. Check BOOTSTRAP_ADMIN_* format (user 3-64 chars, password 12-72 bytes) and database access.' }
  } finally {
    Pop-Location
    $ErrorActionPreference = $previous
  }
}

function Invoke-Migrations {
  $db = Get-DbConnection
  $env:DATABASE_URL = $db.Url
  $env:JWT_SECRET = $db.Values['JWT_SECRET']
  $env:NODE_ENV = $db.Values['NODE_ENV']
  $env:PRISMA_SCHEMA = $db.Schema
  Install-Dependencies
  Push-Location (Join-Path $Root 'apps\server')
  try {
    & $Node 'node_modules\prisma\build\index.js' migrate deploy
    if ($LASTEXITCODE -ne 0) { throw 'Prisma migrate deploy failed; service was not started.' }
  } finally {
    Pop-Location
    Remove-Item Env:\DATABASE_URL, Env:\JWT_SECRET, Env:\NODE_ENV, Env:\PRISMA_SCHEMA -ErrorAction SilentlyContinue
  }
}

function Start-Service {
  Write-Host 'Preflight: verifying the PostgreSQL service is reachable.' -ForegroundColor Cyan
  Write-Host 'Startup creates the DATABASE_URL database if missing, then applies incremental migrations only (never rebuilds or drops data).' -ForegroundColor Cyan
  if (!(Test-Environment)) { exit 1 }
  $existing = Get-RecordedProcess
  New-DatabaseIfMissing
  Invoke-Migrations
  Seed-BootstrapAdmin
  if ($existing) { Show-Status; return }
  New-Item -ItemType Directory -Path $Data, $Logs -Force | Out-Null
  $stdout = Join-Path $Logs 'server.out.log'
  $stderr = Join-Path $Logs 'server.err.log'
  $servicePort = Get-ServicePort
  $db = Get-DbConnection
  $env:PORT = [string]$servicePort
  $env:DATABASE_URL = $db.Url
  $env:APP_BASE_URL = $db.Values['APP_BASE_URL']
  $child = Start-Process -FilePath $Node -ArgumentList 'apps\server\dist\main.js' -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $ready = $false
  try {
    Set-Content -LiteralPath $PidFile -Value @($child.Id, $child.StartTime.ToUniversalTime().Ticks) -Encoding ascii
    $healthUri = "http://127.0.0.1:$servicePort/health/ready"
    for ($i = 0; $i -lt 30 -and !$child.HasExited; $i++) {
      Start-Sleep -Milliseconds 700
      $listener = Get-Listener
      if (!$listener -or $listener.OwningProcess -ne $child.Id) { continue }
      try {
        $response = Invoke-WebRequest -Uri $healthUri -TimeoutSec 2
        $ready = $response.StatusCode -eq 200 -and ($response.Content | ConvertFrom-Json).checks.database -eq 'up'
      } catch {
        Write-Verbose "Readiness probe failed: $($_.Exception.GetType().Name)"
      }
      if ($ready) {
        Write-Host "Service started detached (PID $($child.Id)); ready at $healthUri" -ForegroundColor Green
        return
      }
    }
  } finally {
    if (!$ready) {
      if (!$child.HasExited) { $child.Kill(); [void]$child.WaitForExit(5000) }
      Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
    }
  }
  Write-Host "Service failed to become ready. Review $stderr" -ForegroundColor Red
  if (Test-Path $stderr) {
    $tail = Get-Content $stderr -Tail 15 -ErrorAction SilentlyContinue
    if ($tail) { Write-Host '----- server.err.log (tail) -----' -ForegroundColor Yellow; $tail | ForEach-Object { Write-Host $_ } }
  }
  if (Test-Path $stdout) {
    $tail = Get-Content $stdout -Tail 15 -ErrorAction SilentlyContinue
    if ($tail) { Write-Host '----- server.out.log (tail) -----' -ForegroundColor Yellow; $tail | ForEach-Object { Write-Host $_ } }
  }
  exit 1
}

function Stop-Service {
  $proc = Get-RecordedProcess
  if (!$proc) {
    Write-Host 'No service process owned by this installation was found.'
    return
  }
  if (!$proc.HasExited) { $proc.Kill() }
  if (!$proc.WaitForExit(5000)) { throw "Service did not stop within the timeout (PID $($proc.Id))." }
  Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
  Write-Host "Service stopped (PID $($proc.Id))."
}

function Show-Status {
  $proc = Get-RecordedProcess
  if (!$proc) { Write-Host 'Service process: stopped'; exit 1 }
  try {
    $response = Invoke-WebRequest -Uri ("http://127.0.0.1:{0}/health/ready" -f (Get-ServicePort)) -UseBasicParsing -TimeoutSec 4
    $listener = Get-Listener
    if (!$listener -or $listener.OwningProcess -ne $proc.Id) { throw 'The recorded service does not own the configured port.' }
    Write-Host "Service process: running (PID $($proc.Id))"
    Write-Host "Readiness: $($response.Content)"
  } catch { Write-Host "Service process exists (PID $($proc.Id)); readiness check failed."; exit 1 }
}

function Backup-Database {
  $db = Get-DbConnection
  $dump = Join-Path $Root 'tools\pg_dump.exe'
  if (!(Test-Path $dump)) { throw 'Bundled pg_dump is missing; refusing to update without backup.' }
  New-Item -ItemType Directory -Path $Backup -Force | Out-Null
  $file = Join-Path $Backup ("database-{0}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
  $env:PGPASSWORD = $db.Password
  & $dump --host $db.Host --port $db.Port --username $db.User --dbname $db.Database --format=custom --no-owner --no-privileges --file $file
  $code = $LASTEXITCODE
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  if ($code -ne 0 -or !(Test-Path $file)) { throw 'Database backup failed; update aborted.' }
  Write-Host "Database backup saved: $file"
}

function Update-Service {
  Write-Host 'Preflight: verifying the PostgreSQL service is reachable.' -ForegroundColor Cyan
  if (!(Test-Environment)) { exit 1 }
  New-DatabaseIfMissing
  Stop-Service
  if (Test-DatabaseExists -Db (Get-DbConnection)) { Backup-Database }
  Start-Service
}

function Start-Autostart {
  $taskName = 'AutoPraiseServer'
  $engine = Join-Path $PSHOME 'pwsh.exe'
  $command = "`"$engine`" -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'deploy.ps1')`" start"
  & schtasks.exe /Create /TN $taskName /SC ONSTART /RL LIMITED /TR $command /F | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Failed to create startup task.' }
  Write-Host 'Automatic startup task installed.'
}

function Stop-Autostart {
  & schtasks.exe /Delete /TN 'AutoPraiseServer' /F | Out-Null
  Write-Host 'Automatic startup task removed.'
}

$mutexKey = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($Root.ToUpperInvariant())))
$mutex = [Threading.Mutex]::new($false, "Global\AutoPraise-$mutexKey")
$locked = $false
try {
  try { $locked = $mutex.WaitOne([TimeSpan]::FromSeconds(10)) }
  catch [Threading.AbandonedMutexException] { $locked = $true }
  if (!$locked) { throw 'Another deployment operation is in progress for this installation.' }
  if ($Action -in @('check-env', 'start', 'update')) { Repair-EnvFile }
  switch ($Action) {
  'check-env' { if (!(Test-Environment)) { exit 1 } }
  'start' { Start-Service }
  'stop' { Stop-Service }
  'status' { Show-Status }
  'update' { Update-Service }
  'install-autostart' { Start-Autostart }
  'uninstall-autostart' { Stop-Autostart }
  default { Write-Host 'Usage: deploy.ps1 check-env|start|stop|status|update|install-autostart|uninstall-autostart'; exit 2 }
  }
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
