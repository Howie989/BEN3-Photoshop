$ErrorActionPreference = 'Stop'
$target = [IO.Path]::GetFullPath((Join-Path $env:APPDATA 'Adobe\CEP\extensions\cn.xiaofeng.ben3.panel'))
$allowed = [IO.Path]::GetFullPath((Join-Path $env:APPDATA 'Adobe\CEP\extensions'))
if ((Split-Path $target -Parent) -ne $allowed -or (Split-Path $target -Leaf) -ne 'cn.xiaofeng.ben3.panel') { throw '卸载路径校验失败。' }
if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
Write-Host 'BEN3 面板已移除，重启 Photoshop 生效。模型文件和现有 Python 环境保留。'
Write-Host '没有修改共享的 CEP 调试开关，避免影响其他自用插件。'
