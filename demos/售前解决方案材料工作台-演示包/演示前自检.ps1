$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runtime = Join-Path $root 'live-workspace'
if (-not (Test-Path -LiteralPath $runtime -PathType Container)) { throw 'Missing live-workspace. Run reset first.' }
$cases = @(Get-ChildItem -LiteralPath $runtime -Directory | Where-Object { $_.Name -match '^\d\d-' })
if ($cases.Count -ne 4) { throw 'Expected 4 demo cases.' }
foreach ($case in $cases) {
  $input = Join-Path $case.FullName 'input'
  $output = Join-Path $case.FullName 'output'
  if (-not (Test-Path -LiteralPath $input -PathType Container)) { throw "Missing input: $input" }
  if (-not (Test-Path -LiteralPath $output -PathType Container)) { throw "Missing output: $output" }
  $inputCount = @(Get-ChildItem -LiteralPath $input -File -Recurse).Count
  $outputCount = @(Get-ChildItem -LiteralPath $output -Force).Count
  if ($inputCount -lt 1) { throw "Empty input: $($case.Name)" }
  if ($outputCount -ne 0) { throw "Output is not empty: $($case.Name)" }
  Write-Host "PASS: $($case.Name), inputs=$inputCount, output=empty" -ForegroundColor Green
}
Write-Host 'Preflight passed. Ready for live demo.' -ForegroundColor Green
