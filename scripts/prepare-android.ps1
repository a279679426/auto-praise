param([switch]$InstallSdk)
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Core' -or $PSVersionTable.PSVersion.Major -lt 7) { throw 'PowerShell 7+ required' }
$projectRoot = Split-Path $PSScriptRoot -Parent
$toolRoot = Join-Path $projectRoot '.tooling'
$downloadRoot = Join-Path $toolRoot 'downloads'
$sdkRoot = Join-Path $toolRoot 'android-sdk'
New-Item -ItemType Directory -Force -Path $downloadRoot, $sdkRoot | Out-Null
function ResponseText($response) {
    if ($response.Content -is [byte[]]) { return [Text.Encoding]::UTF8.GetString($response.Content) }
    return [string]$response.Content
}
function DownloadVerified($url, $destination, $algorithm, $expected) {
    if (-not (Test-Path -LiteralPath $destination)) { Invoke-WebRequest -Uri $url -OutFile $destination -TimeoutSec 600 }
    if ((Get-FileHash -LiteralPath $destination -Algorithm $algorithm).Hash -ne $expected.Trim()) { throw "Checksum failed: $destination. Remove only that archive and retry." }
}
$gradleRoot = Join-Path $toolRoot 'gradle'
$gradleCommand = Join-Path $gradleRoot 'gradle-8.11.1\bin\gradle.bat'
if (-not (Test-Path -LiteralPath $gradleCommand)) {
    $expectedGradle = ResponseText (Invoke-WebRequest 'https://services.gradle.org/distributions/gradle-8.11.1-bin.zip.sha256' -TimeoutSec 30)
    $gradleArchive = Join-Path $downloadRoot 'gradle-8.11.1-bin.zip'
    DownloadVerified 'https://services.gradle.org/distributions/gradle-8.11.1-bin.zip' $gradleArchive 'SHA256' $expectedGradle
    Expand-Archive -LiteralPath $gradleArchive -DestinationPath $gradleRoot -Force
}
if ($InstallSdk) {
    # Install verified official archives directly. New Android CLI versions no
    # longer accept the legacy sdkmanager semicolon package syntax reliably.
    [xml]$repository = ResponseText (Invoke-WebRequest 'https://dl.google.com/android/repository/repository2-1.xml' -TimeoutSec 30)
    foreach ($packageName in @('platform-tools','platforms;android-35','build-tools;35.0.0')) {
        $destination = Join-Path $sdkRoot ($packageName.Replace(';', '\'))
        if (Test-Path -LiteralPath (Join-Path $destination 'source.properties')) { continue }
        $package = @($repository.'sdk-repository'.remotePackage | Where-Object { $_.path -eq $packageName -and $_.channelRef.ref -eq 'channel-0' } | Sort-Object { [int]$_.revision.major } -Descending)[0]
        $archive = @($package.archives.archive | Where-Object { -not $_.'host-os' -or $_.'host-os' -eq 'windows' })[0]
        $packageArchive = Join-Path $downloadRoot ([string]$archive.complete.url)
        DownloadVerified ('https://dl.google.com/android/repository/' + $archive.complete.url) $packageArchive 'SHA1' ([string]$archive.complete.checksum)
        $unpack = Join-Path $toolRoot ('unpack-' + $packageName.Replace(';','-'))
        Expand-Archive -LiteralPath $packageArchive -DestinationPath $unpack -Force
        $packageFolder = @(Get-ChildItem -LiteralPath $unpack -Directory)
        if ($packageFolder.Count -ne 1) { throw 'Unexpected Android SDK archive structure' }
        New-Item -ItemType Directory -Force -Path $destination | Out-Null
        Get-ChildItem -LiteralPath $packageFolder[0].FullName -Force | Copy-Item -Destination $destination -Recurse -Force
    }
}
Write-Output "Gradle: $gradleCommand"
Write-Output "SDK: $sdkRoot"
