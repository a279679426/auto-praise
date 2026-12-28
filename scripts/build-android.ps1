param([string[]]$Tasks = @(':core:test', ':app:assembleDebug', ':app:lintDebug'))
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$env:JAVA_HOME = 'D:\Java\JDK17'
$env:ANDROID_HOME = Join-Path $projectRoot '.tooling\android-sdk'
$env:ANDROID_USER_HOME = Join-Path $projectRoot '.tooling\android-user'
$env:GRADLE_USER_HOME = Join-Path $projectRoot '.tooling\gradle-home'
New-Item -ItemType Directory -Force -Path $env:ANDROID_USER_HOME, $env:GRADLE_USER_HOME | Out-Null
$gradleCommand = Join-Path $projectRoot '.tooling\gradle\gradle-8.11.1\bin\gradle.bat'
if (-not (Test-Path -LiteralPath $gradleCommand)) { throw 'Run scripts/prepare-android.ps1 -InstallSdk first' }
$androidProject = Join-Path $projectRoot 'apps\nfc-writer-android'
Set-Content -LiteralPath (Join-Path $androidProject 'local.properties') -Value ('sdk.dir=' + $env:ANDROID_HOME.Replace('\','/')) -Encoding utf8
$gradleSettings = @('org.gradle.daemon=false','kotlin.compiler.execution.strategy=in-process','org.gradle.java.installations.paths=D:/Java/JDK17,D:/Java/JDK21')
if ($env:HTTPS_PROXY) {
    $buildProxy = [uri]$env:HTTPS_PROXY
    $gradleSettings += @("systemProp.http.proxyHost=$($buildProxy.Host)","systemProp.http.proxyPort=$($buildProxy.Port)","systemProp.https.proxyHost=$($buildProxy.Host)","systemProp.https.proxyPort=$($buildProxy.Port)",'systemProp.http.nonProxyHosts=localhost|127.*')
}
Set-Content -LiteralPath (Join-Path $env:GRADLE_USER_HOME 'gradle.properties') -Value $gradleSettings -Encoding utf8
& $gradleCommand -p $androidProject --console=plain @Tasks
if ($LASTEXITCODE -ne 0) { throw "Android build failed (exit $LASTEXITCODE)" }
