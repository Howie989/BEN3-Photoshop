# No Pester required. Tests only control flow using local mock functions.
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path $PSScriptRoot -Parent) 'backend\Ensure-VCRuntime.ps1')
$script:installed = $true
$script:started = $false
$script:exit = 0
$script:cancel = $false
$script:repairWorks = $true
function Test-Ben3VCRuntime { return $script:installed }
function Get-Ben3VCInstaller { param($Root,[switch]$AllowDownload) return 'C:\test-only\vc_redist.x64.exe' }
function Start-Process {
    param($FilePath,$ArgumentList,$Verb,[switch]$Wait,[switch]$PassThru,$WindowStyle)
    $script:started = $true
    if ($script:cancel) { throw 'UAC cancelled (mock)' }
    if ($Verb -ne 'RunAs' -or $ArgumentList -notcontains '/norestart') { throw 'Invalid invocation' }
    if ($script:repairWorks) { $script:installed = $true }
    return [pscustomobject]@{ExitCode=$script:exit}
}
Ensure-Ben3VCRuntime -Root 'C:\test-only'
if ($script:started) { throw 'Already-installed runtime must skip installation' }
$script:installed=$false
Ensure-Ben3VCRuntime -Root 'C:\test-only' -AllowDownload
if (!$script:started -or !$script:installed) { throw 'Repair flow failed' }
$script:installed=$false; $script:cancel=$true
try { Ensure-Ben3VCRuntime -Root 'C:\test-only'; throw 'EXPECTED_FAILURE_NOT_RAISED' }
catch { if ($_.Exception.Message -eq 'EXPECTED_FAILURE_NOT_RAISED') { throw } }
$script:cancel=$false;$script:installed=$false;$script:repairWorks=$false;$script:exit=1603
try { Ensure-Ben3VCRuntime -Root 'C:\test-only'; throw 'EXPECTED_FAILURE_NOT_RAISED' }
catch { if ($_.Exception.Message -eq 'EXPECTED_FAILURE_NOT_RAISED') { throw } }
$script:exit=3010
try { Ensure-Ben3VCRuntime -Root 'C:\test-only'; throw 'EXPECTED_FAILURE_NOT_RAISED' }
catch { if ($_.Exception.Message -notmatch '重启') { throw } }
Write-Host 'PASS: skip / repair / cancellation / failed exit / restart handling (mocked; no installer executed).'
