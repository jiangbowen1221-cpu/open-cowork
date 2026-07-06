[CmdletBinding()]
param(
  [switch]$RemoveAppData,
  [switch]$Silent,
  [switch]$Preview
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Write-Step {
  param([string]$Message)
  Write-Host "[Yuma Cleanup] $Message"
}

function Add-UniquePath {
  param(
    [System.Collections.Generic.List[string]]$List,
    [string]$PathValue
  )

  if ([string]::IsNullOrWhiteSpace($PathValue)) {
    return
  }

  $expanded = [Environment]::ExpandEnvironmentVariables($PathValue.Trim().Trim('"'))
  if ([string]::IsNullOrWhiteSpace($expanded)) {
    return
  }

  if (-not $List.Contains($expanded)) {
    [void]$List.Add($expanded)
  }
}

function Get-ObjectPropertyString {
  param(
    [object]$ObjectValue,
    [string]$PropertyName
  )

  if ($null -eq $ObjectValue) {
    return ""
  }

  $property = $ObjectValue.PSObject.Properties[$PropertyName]
  if ($null -eq $property -or $null -eq $property.Value) {
    return ""
  }

  return [string]$property.Value
}

function Get-ExecutablePathFromCommand {
  param([string]$CommandValue)

  if ([string]::IsNullOrWhiteSpace($CommandValue)) {
    return $null
  }

  $trimmed = $CommandValue.Trim()
  if ($trimmed -match '^"([^"]+)"') {
    return $Matches[1]
  }

  if ($trimmed -match '^([^ ]+?\.exe)') {
    return $Matches[1]
  }

  return $null
}

function Test-LegacyYumaPath {
  param([string]$Value)

  if ([string]::IsNullOrWhiteSpace($Value)) {
    return $false
  }

  return (
    $Value -match '(?i)\\yuma-agent(\\|$)' -or
    $Value -match '(?i)\\Open Cowork(\\|$)' -or
    $Value -match '(?i)Open Cowork\.exe$'
  )
}

function Get-YumaAgentRegistryEntries {
  $registryGlobs = @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
  )

  $entries = @()
  foreach ($glob in $registryGlobs) {
    if (-not (Test-Path $glob)) {
      continue
    }

    $items = Get-ItemProperty -Path $glob -ErrorAction SilentlyContinue | Where-Object {
      $displayName = Get-ObjectPropertyString -ObjectValue $_ -PropertyName "DisplayName"
      $installLocation = Get-ObjectPropertyString -ObjectValue $_ -PropertyName "InstallLocation"
      $displayIcon = Get-ObjectPropertyString -ObjectValue $_ -PropertyName "DisplayIcon"
      $uninstallString = Get-ObjectPropertyString -ObjectValue $_ -PropertyName "UninstallString"
      $publisher = Get-ObjectPropertyString -ObjectValue $_ -PropertyName "Publisher"

      (Test-LegacyYumaPath $installLocation) -or
      (Test-LegacyYumaPath $displayIcon) -or
      (Test-LegacyYumaPath $uninstallString) -or
      $displayName -match '(?i)Open Cowork' -or
      $publisher -match '(?i)Open Cowork|Yuma'
    }

    if ($items) {
      $entries += $items
    }
  }

  return $entries
}

function Test-YumaAgentExecutablePath {
  param([string]$ExecutablePath)

  if ([string]::IsNullOrWhiteSpace($ExecutablePath)) {
    return $false
  }

  if (Test-LegacyYumaPath $ExecutablePath) {
    return $true
  }

  $parent = Split-Path -Path $ExecutablePath -Parent
  $parentName = if ($parent) { Split-Path -Path $parent -Leaf } else { "" }
  return ($parentName -ieq "yuma-agent" -and (Test-Path -LiteralPath (Join-Path $parent "resources")))
}

function Get-YumaAgentDesktopShortcuts {
  $desktopDirs = @(
    [Environment]::GetFolderPath("Desktop"),
    [Environment]::GetFolderPath("CommonDesktopDirectory")
  ) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) -and (Test-Path -LiteralPath $_) } | Select-Object -Unique

  $shell = New-Object -ComObject WScript.Shell
  $shortcuts = @()

  foreach ($desktopDir in $desktopDirs) {
    foreach ($shortcutFile in Get-ChildItem -LiteralPath $desktopDir -Filter "*.lnk" -ErrorAction SilentlyContinue) {
      try {
        $shortcut = $shell.CreateShortcut($shortcutFile.FullName)
        $targetPath = [Environment]::ExpandEnvironmentVariables([string]$shortcut.TargetPath)
        if (Test-YumaAgentExecutablePath -ExecutablePath $targetPath) {
          $shortcuts += [pscustomobject]@{
            FullName = $shortcutFile.FullName
            TargetPath = $targetPath
            TargetDirectory = Split-Path -Path $targetPath -Parent
          }
        }
      } catch {
        Write-Warning "Failed to inspect desktop shortcut $($shortcutFile.FullName): $($_.Exception.Message)"
      }
    }
  }

  return $shortcuts
}

function Stop-YumaAgentProcesses {
  $processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    Test-LegacyYumaPath (Get-ObjectPropertyString -ObjectValue $_ -PropertyName "ExecutablePath")
  })

  if ($processes.Count -eq 0) {
    Write-Step "No running legacy processes found."
    return
  }

  foreach ($process in $processes) {
    try {
      Write-Step "Stopping process $($process.ProcessId) ($($process.Name))"
      Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
    } catch {
      Write-Warning "Failed to stop process $($process.ProcessId): $($_.Exception.Message)"
    }
  }
}

$registryEntries = @(Get-YumaAgentRegistryEntries)
$desktopShortcuts = @(Get-YumaAgentDesktopShortcuts)
$installPaths = [System.Collections.Generic.List[string]]::new()

foreach ($entry in $registryEntries) {
  $installLocation = Get-ObjectPropertyString -ObjectValue $entry -PropertyName "InstallLocation"
  if (Test-LegacyYumaPath $installLocation) {
    Add-UniquePath -List $installPaths -PathValue $installLocation
  }

  $displayIconPath = Get-ExecutablePathFromCommand -CommandValue (Get-ObjectPropertyString -ObjectValue $entry -PropertyName "DisplayIcon")
  if ($displayIconPath -and (Test-LegacyYumaPath $displayIconPath)) {
    Add-UniquePath -List $installPaths -PathValue (Split-Path -Path $displayIconPath -Parent)
  }

  $uninstallPath = Get-ExecutablePathFromCommand -CommandValue (Get-ObjectPropertyString -ObjectValue $entry -PropertyName "UninstallString")
  if ($uninstallPath -and (Test-LegacyYumaPath $uninstallPath)) {
    Add-UniquePath -List $installPaths -PathValue (Split-Path -Path $uninstallPath -Parent)
  }
}

foreach ($shortcut in $desktopShortcuts) {
  Add-UniquePath -List $installPaths -PathValue $shortcut.TargetDirectory
}

$appDataPaths = [System.Collections.Generic.List[string]]::new()
Add-UniquePath -List $appDataPaths -PathValue (Join-Path $env:APPDATA "yuma-agent")
Add-UniquePath -List $appDataPaths -PathValue (Join-Path $env:APPDATA "Open Cowork")
Add-UniquePath -List $appDataPaths -PathValue (Join-Path $env:LOCALAPPDATA "yuma-agent")
Add-UniquePath -List $appDataPaths -PathValue (Join-Path $env:LOCALAPPDATA "Open Cowork")

Write-Host ""
Write-Step "This tool removes broken legacy Windows install leftovers."
Write-Step "Install directories and uninstall registry entries will be removed."
if ($RemoveAppData) {
  Write-Step "AppData cleanup is enabled. Local settings and cached data will also be removed."
} else {
  Write-Step "AppData cleanup is disabled. Local settings will be kept."
}
Write-Host ""

if ($Preview) {
  Write-Step "Preview mode. No files, shortcuts, or registry entries will be removed."

  if ($installPaths.Count -eq 0) {
    Write-Step "Install paths: none"
  } else {
    foreach ($pathValue in $installPaths) {
      Write-Step "Would remove install path: $pathValue"
    }
  }

  if ($registryEntries.Count -eq 0) {
    Write-Step "Registry entries: none"
  } else {
    foreach ($entry in $registryEntries) {
      $entryPath = Get-ObjectPropertyString -ObjectValue $entry -PropertyName "PSPath"
      Write-Step "Would remove uninstall registry entry: $entryPath"
    }
  }

  if ($desktopShortcuts.Count -eq 0) {
    Write-Step "Desktop shortcuts: none"
  } else {
    foreach ($shortcut in $desktopShortcuts) {
      Write-Step "Would remove desktop shortcut: $($shortcut.FullName) -> $($shortcut.TargetPath)"
    }
  }

  if ($RemoveAppData) {
    foreach ($pathValue in $appDataPaths) {
      Write-Step "Would remove AppData path: $pathValue"
    }
  }

  exit 0
}

if (-not $Silent) {
  $answer = Read-Host "Continue? [y/N]"
  if ($answer -notmatch '^(?i)y(es)?$') {
    Write-Step "Cancelled."
    exit 1
  }
}

$failures = @()

Stop-YumaAgentProcesses

foreach ($pathValue in $installPaths) {
  if (-not (Test-Path -LiteralPath $pathValue)) {
    continue
  }

  try {
    Write-Step "Removing install path: $pathValue"
    Remove-Item -LiteralPath $pathValue -Recurse -Force -ErrorAction Stop
  } catch {
    $failures += "install path: $pathValue"
    Write-Warning "Failed to remove install path ${pathValue}: $($_.Exception.Message)"
  }
}

foreach ($entry in $registryEntries) {
  $entryPath = Get-ObjectPropertyString -ObjectValue $entry -PropertyName "PSPath"
  if ([string]::IsNullOrWhiteSpace($entryPath)) {
    continue
  }

  try {
    Write-Step "Removing uninstall registry entry: $entryPath"
    Remove-Item -LiteralPath $entryPath -Recurse -Force -ErrorAction Stop
  } catch {
    $failures += "registry entry: $entryPath"
    Write-Warning "Failed to remove uninstall registry entry $($entryPath): $($_.Exception.Message)"
  }
}

foreach ($shortcut in $desktopShortcuts) {
  if (-not (Test-Path -LiteralPath $shortcut.FullName)) {
    continue
  }

  try {
    Write-Step "Removing desktop shortcut: $($shortcut.FullName) -> $($shortcut.TargetPath)"
    Remove-Item -LiteralPath $shortcut.FullName -Force -ErrorAction Stop
  } catch {
    $failures += "desktop shortcut: $($shortcut.FullName)"
    Write-Warning "Failed to remove desktop shortcut $($shortcut.FullName): $($_.Exception.Message)"
  }
}

if ($RemoveAppData) {
  foreach ($pathValue in $appDataPaths) {
    if (-not (Test-Path -LiteralPath $pathValue)) {
      continue
    }

    try {
      Write-Step "Removing AppData path: $pathValue"
      Remove-Item -LiteralPath $pathValue -Recurse -Force -ErrorAction Stop
    } catch {
      $failures += "AppData path: $pathValue"
      Write-Warning "Failed to remove AppData path ${pathValue}: $($_.Exception.Message)"
    }
  }
}

Write-Host ""
if ($failures.Count -eq 0) {
  Write-Step "Cleanup finished. You can rerun the installer now."
  if (-not $RemoveAppData) {
    Write-Step "If you also want to reset local settings, rerun this tool with -RemoveAppData."
  }
  exit 0
}

Write-Warning "Cleanup finished with errors. Manual review may still be required."
$failures | ForEach-Object { Write-Warning "Remaining item: $_" }
exit 2
