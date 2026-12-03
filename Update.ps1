$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new()
try {
    $destination = Join-Path $env:APPDATA 'Adobe\CEP\extensions\cn.xiaofeng.ben3.panel'
    if (!(Test-Path -LiteralPath (Join-Path $destination 'config.json'))) { throw '尚未安装插件，请先运行安装.cmd。' }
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
