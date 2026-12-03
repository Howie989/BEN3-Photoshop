param([Parameter(Mandatory=$true)][string]$BundleRoot)
$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path $PSScriptRoot -Parent
$bundle = [IO.Path]::GetFullPath($BundleRoot)
if (!(Test-Path -LiteralPath (Join-Path $bundle 'runtime\python.exe'))) { throw 'BundleRoot 必须指向已备齐独立 runtime 的离线包根目录。' }
. (Join-Path $sourceRoot 'backend\Ensure-VCRuntime.ps1')
# Downloads and validates only. Does not install anything on the packaging computer.
$installer = Get-Ben3VCInstaller -Root $bundle -AllowDownload
New-Item -ItemType Directory -Path (Join-Path $bundle 'backend') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $sourceRoot 'backend\Ensure-VCRuntime.ps1') -Destination (Join-Path $bundle 'backend\Ensure-VCRuntime.ps1') -Force
Copy-Item -LiteralPath (Join-Path $sourceRoot 'offline\Install.ps1') -Destination (Join-Path $bundle 'Install.ps1') -Force
Write-Host 'VC++ 官方完整安装程序、检测模块和离线安装入口已准备好。请重新压缩整个离线文件夹。'
Write-Host '该命令未修改任何旧 ZIP 文件。旧压缩包不会自动更新。'
