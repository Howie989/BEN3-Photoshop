$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new()
try {
    $destination = Join-Path $env:APPDATA 'Adobe\CEP\extensions\cn.xiaofeng.ben3.panel'
    $configPath = Join-Path $destination 'config.json'
    if (!(Test-Path -LiteralPath $configPath)) { throw '尚未安装插件，请先运行安装.cmd。' }
    $config = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $worker = Join-Path $PSScriptRoot 'backend\worker.py'
    if ([IO.Path]::GetFullPath($config.worker) -ne [IO.Path]::GetFullPath($worker)) {
        throw ('请先将更新包覆盖到当前安装目录，再运行更新插件.cmd：' + (Split-Path (Split-Path $config.worker -Parent) -Parent))
    }
    if (!(Test-Path -LiteralPath $worker -PathType Leaf)) { throw '缺少 backend\worker.py，请完整覆盖更新包。' }
    $source = Join-Path $PSScriptRoot 'extension'
    $backup = Join-Path $PSScriptRoot ('backup\hotfix-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    New-Item -ItemType Directory -Path $backup -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $destination 'jsx\host.jsx') -Destination $backup
    foreach ($item in Get-ChildItem -LiteralPath $source) {
        if ($item.Name -ne 'config.json') { Copy-Item -LiteralPath $item.FullName -Destination $destination -Recurse -Force }
    }
    Write-Host '插件代码已更新，不需要重新下载模型。' -ForegroundColor Green
    Write-Host '请保存当前图片并重启 Photoshop，重新打开 BEN3 本地抠图面板。'
} catch {
    Write-Host ('更新失败：' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
