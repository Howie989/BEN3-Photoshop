$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new()
$env:PYTHONUTF8 = '1'
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
$taskRoot = $PSScriptRoot
$python = Join-Path $taskRoot 'runtime\python.exe'
$log = Join-Path $taskRoot 'install.log'
Start-Transcript -LiteralPath $log -Force | Out-Null
try {
    Write-Host 'BEN3 Photoshop · 完整离线安装包' -ForegroundColor Cyan
    Write-Host '使用随包附带的 Python 和模型，无需联网，无需 ComfyUI；仅缺少 VC++ 系统运行库时需要管理员确认。'
    if (!(Test-Path -LiteralPath $python)) { throw '没有找到随包 Python。请先完整解压压缩包，不要在压缩包内部直接运行安装。' }
    . (Join-Path $taskRoot 'backend\Ensure-VCRuntime.ps1')
    Ensure-Ben3VCRuntime -Root $taskRoot
    Write-Host '正在验证独立环境并执行一次真实抠图，首次加载可能需要数分钟…'
    $ErrorActionPreference = 'Continue'
    & $python -W ignore (Join-Path $taskRoot 'backend\verify_offline.py')
    $verifyExit = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($verifyExit -ne 0) { throw '离线推理自检失败，未继续安装面板。请查看 install.log 和 verification.json。' }
    $config = @{
        python=$python
        worker=(Join-Path $taskRoot 'backend\worker.py')
        source=(Join-Path $taskRoot 'vendor\BEN3-main\src')
        model=(Join-Path $taskRoot 'models\ben3.pth')
    }
    $config | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskRoot 'extension\config.json') -Encoding UTF8
    $destination = Join-Path $env:APPDATA 'Adobe\CEP\extensions\cn.xiaofeng.ben3.panel'
    if (Test-Path -LiteralPath $destination) {
        $backup = Join-Path $taskRoot ('backup\panel-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        New-Item -ItemType Directory -Path $backup -Force | Out-Null
        Copy-Item -LiteralPath $destination -Destination $backup -Recurse
    }
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $taskRoot 'extension') | Copy-Item -Destination $destination -Recurse -Force
    $key = 'HKCU:\Software\Adobe\CSXS.12'
    $state = Join-Path $taskRoot 'install-state.json'
    if (!(Test-Path -LiteralPath $state)) {
        $oldValue = Get-ItemPropertyValue -LiteralPath $key -Name PlayerDebugMode -ErrorAction SilentlyContinue
        @{ previousDebugMode=$oldValue; extensionPath=$destination } | ConvertTo-Json | Set-Content -LiteralPath $state -Encoding UTF8
    }
    New-Item -Path $key -Force | Out-Null
    New-ItemProperty -LiteralPath $key -Name PlayerDebugMode -PropertyType String -Value '1' -Force | Out-Null
    Write-Host '离线安装完成，真实推理自检通过。' -ForegroundColor Green
    Write-Host '保存图片并重启 Photoshop，打开「窗口 → 扩展功能（旧版）→ BEN3 本地抠图」。'
    Write-Host '完成抠图后：结果图层及蒙版 → 灰色填充层 → 隐藏原图；自动选中蒙版、重置颜色、切换画笔。'
    Write-Host '必须保留整个解压文件夹；移动位置后重新运行安装.cmd。'
} catch {
    Write-Host ('安装未完成：' + $_.Exception.Message) -ForegroundColor Red
    Write-Host "日志：$log"
    exit 1
} finally { Stop-Transcript | Out-Null }
