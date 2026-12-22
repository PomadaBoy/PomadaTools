# Builds the Alignment Lines button's DLLs and copies them to the pyRevit button
# (PBTools.tab\WIP.panel\AlignmentLines.pushbutton\bin\<framework>).
#
#   .\build.ps1          build and copy
#   .\build.ps1 -Test    also run the unit tests (the geometry)
#
# Needs the .NET SDK (8 or newer). The DLLs are not locked by Revit (the button loads
# them from bytes), so this can run while Revit is open.
param([switch]$Test)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$button = Join-Path $root '..\PBTools.tab\WIP.panel\AlignmentLines.pushbutton\bin'
$project = Join-Path $root 'src\PomadaAlignments\PomadaAlignments.csproj'

Write-Host '== PomadaAlignments DLLs' -ForegroundColor Cyan
# dotnet writes notices to stderr; judge it by its exit code only
$ErrorActionPreference = 'Continue'
dotnet build $project -c Release -nologo -v minimal
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { throw "build failed (exit code $code)" }

foreach ($tfm in 'net48', 'net8.0-windows') {
    $from = Join-Path $root "src\PomadaAlignments\bin\Release\$tfm\PomadaAlignments.dll"
    $to = Join-Path $button $tfm
    New-Item -ItemType Directory -Force $to | Out-Null
    Copy-Item $from $to -Force
    Write-Host ("   {0,-15} {1:N0} KB" -f $tfm, ((Get-Item $from).Length / 1KB))
}
if ($Test) {
    Write-Host '== unit tests' -ForegroundColor Cyan
    $ErrorActionPreference = 'Continue'
    dotnet test (Join-Path $root 'tests\PomadaAlignments.Tests') -nologo -v minimal
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { throw "tests failed (exit code $code)" }
}
Write-Host 'Done.' -ForegroundColor Green
