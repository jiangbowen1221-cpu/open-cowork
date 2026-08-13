$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$reference = Get-ChildItem -LiteralPath $root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName '.reference-root') } | Select-Object -First 1
if ($null -eq $reference) { throw 'Missing reference root marker.' }
$runtime = Join-Path $root 'live-workspace'

if (Test-Path -LiteralPath $runtime) { Remove-Item -LiteralPath $runtime -Recurse -Force }
New-Item -ItemType Directory -Path $runtime | Out-Null
Get-ChildItem -LiteralPath $reference.FullName -Directory | Where-Object { $_.Name -match '^\d\d-' } | ForEach-Object {
  $source = Join-Path $_.FullName 'input'
  $target = Join-Path $runtime $_.Name
  if (-not (Test-Path -LiteralPath $source -PathType Container)) { throw "Missing input: $source" }
  New-Item -ItemType Directory -Path (Join-Path $target 'output') -Force | Out-Null
  Copy-Item -LiteralPath $source -Destination (Join-Path $target 'input') -Recurse -Force
  Set-Content -LiteralPath (Join-Path $target '00-task-note.md') -Value 'Read input only. Write output only. Do not use any other directory.' -Encoding ascii
}
Write-Host 'Reset completed. Each output folder is empty.' -ForegroundColor Green
