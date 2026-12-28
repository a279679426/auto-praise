$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$env:ANDROID_AVD_HOME = Join-Path $projectRoot '.tooling/android-avd'
$env:ANDROID_HOME = Join-Path $projectRoot '.tooling/android-sdk'
$emulatorPath = Join-Path $env:ANDROID_HOME 'emulator/emulator.exe'
$launchArgs = @('-avd','Codex_Dianping_API33','-port','5558','-memory','2048','-cores','4','-gpu','software','-feature','-Vulkan','-no-snapshot','-no-boot-anim','-no-audio','-show-kernel')
Start-Process -FilePath $emulatorPath -ArgumentList $launchArgs -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectRoot 'test/reports/android-emulator-20261123/crash-repair/android33-start.log') -RedirectStandardError (Join-Path $projectRoot 'test/reports/android-emulator-20261123/crash-repair/android33-error.log')
