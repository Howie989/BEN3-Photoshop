# Windows x64 Visual C++ v14 prerequisite. Download only from Microsoft.
$script:Ben3VCRuntimeUrl = 'https://aka.ms/vc14/vc_redist.x64.exe'
$script:Ben3VCMinimum = [version]'14.43.0.0'

function Test-Ben3VCRuntime {
    if (![Environment]::Is64BitProcess) { return $false }
    if (!('Ben3VCRuntimeNative' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Ben3VCRuntimeNative {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool FreeLibrary(IntPtr module);
}
'@
    }
    foreach ($name in @('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll')) {
        $path = Join-Path ([Environment]::SystemDirectory) $name
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
        $v = (Get-Item -LiteralPath $path).VersionInfo
        $version = [version]("{0}.{1}.{2}.{3}" -f $v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart,$v.FilePrivatePart)
        if ($version -lt $script:Ben3VCMinimum) { return $false }
        $handle = [Ben3VCRuntimeNative]::LoadLibraryEx($path,[IntPtr]::Zero,0x800)
        if ($handle -eq [IntPtr]::Zero) { return $false }
        $null = [Ben3VCRuntimeNative]::FreeLibrary($handle)
    }
    return $true
}

function Assert-Ben3VCInstaller {
    param([string]$Path)
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "缺少微软运行库安装程序：$Path" }
    if ((Get-Item -LiteralPath $Path).Length -lt 5MB) { throw 'VC++ 安装程序不完整，可能是缺少离线载荷的缓存启动器。请使用微软官网下载的完整安装程序。' }
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate -or $signature.SignerCertificate.Subject -notmatch '(^|,\s*)CN=Microsoft Corporation(,|$)') {
        throw 'VC++ 安装程序的微软数字签名验证失败，已停止安装。请检查文件完整性、系统时间和证书信任。'
    }
    $v = (Get-Item -LiteralPath $Path).VersionInfo
    $version = [version]("{0}.{1}.{2}.{3}" -f $v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart,$v.FilePrivatePart)
    if ($version -lt $script:Ben3VCMinimum) { throw "VC++ 安装程序版本过旧：$version；请使用微软官方最新版 x64 安装程序。" }
}

function Get-Ben3VCInstaller {
    param([string]$Root, [switch]$AllowDownload)
    $directory = Join-Path $Root 'prerequisites'
    $installer = Join-Path $directory 'vc_redist.x64.exe'
    if (Test-Path -LiteralPath $installer) {
        try { Assert-Ben3VCInstaller -Path $installer; return $installer }
        catch {
            if (!$AllowDownload) { throw }
            Write-Host '已有安装程序无效或版本过旧，保留备份并重新下载微软官方安装程序。'
            $backup = $installer + '.invalid-' + [Guid]::NewGuid().ToString('N')
            Move-Item -LiteralPath $installer -Destination $backup
        }
    }
    if (!$AllowDownload) { throw "离线包未带齐 prerequisites/vc_redist.x64.exe。请在联网电脑执行 offline/Prepare-OfflinePrerequisites.ps1 后重新打包，或在本机手动安装微软 VC++ x64 运行库：$script:Ben3VCRuntimeUrl" }
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
    $temporary = Join-Path $directory 'vc_redist.x64.exe.partial'
    Write-Host '正在下载微软官方 VC++ x64 完整安装程序…'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $script:Ben3VCRuntimeUrl -OutFile $temporary -UseBasicParsing -TimeoutSec 180
    Assert-Ben3VCInstaller -Path $temporary
    Move-Item -LiteralPath $temporary -Destination $installer -Force
    return $installer
}

function Ensure-Ben3VCRuntime {
    param([string]$Root, [switch]$AllowDownload)
    if (![Environment]::Is64BitOperatingSystem -or ![Environment]::Is64BitProcess) { throw '请在 64 位 Windows 的 64 位 PowerShell 中运行安装脚本。' }
    if (Test-Ben3VCRuntime) { Write-Host '微软 VC++ x64 运行库已可用，跳过安装。'; return }
    $installer = Get-Ben3VCInstaller -Root $Root -AllowDownload:$AllowDownload
    Write-Host '需要安装/更新微软 VC++ x64 运行库。若出现 Windows 管理员确认，请允许；其他 Python 环境不会被修改。'
    try {
        $process = Start-Process -FilePath $installer -ArgumentList @('/install','/passive','/norestart') -Verb RunAs -Wait -PassThru -WindowStyle Hidden
    } catch { throw ('未能启动 VC++ 安装（可能取消了管理员确认）：' + $_.Exception.Message) }
    $code = $process.ExitCode
    if ($code -eq 1641) { throw 'VC++ 安装要求重启。请重启 Windows 后重新运行安装脚本。' }
    if ($code -notin @(0,3010,1638)) { throw "VC++ 安装失败或已取消，退出码：$code。插件安装未继续。" }
    if (!(Test-Ben3VCRuntime)) { throw "VC++ 安装后仍未通过 DLL 检查（退出码 $code）。请重启 Windows 后重试；仍失败请运行 prerequisites/vc_redist.x64.exe 检查安装日志。" }
    if ($code -eq 3010) { Write-Host 'VC++ 已安装并通过检测；Windows 建议稍后重启。' } else { Write-Host 'VC++ x64 运行库安装及检测通过。' }
}
