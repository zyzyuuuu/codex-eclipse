[CmdletBinding()]
param(
    [string]$OutFile = (Join-Path $PSScriptRoot 'CodexEclipse.exe')
)

$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw '需要 64 位 Windows 和 .NET Framework 4.8。'
}

$libraries = @(
    'WPF\WindowsBase.dll'
    'WPF\PresentationCore.dll'
    'WPF\PresentationFramework.dll'
    'System.Xaml.dll'
    'System.Drawing.dll'
    'System.Windows.Forms.dll'
)
$references = $libraries | ForEach-Object { '/reference:' + (Join-Path $framework $_) }
$source = Join-Path $PSScriptRoot 'source\EclipseLauncher.cs'
$manifest = Join-Path $PSScriptRoot 'source\app.manifest'
$icon = Join-Path $PSScriptRoot 'eclipse.ico'
$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutFile)
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /warn:4 "/out:$target" "/win32icon:$icon" "/win32manifest:$manifest" $references $source
if ($LASTEXITCODE -ne 0) { throw '启动器编译失败。' }
Get-Item -LiteralPath $target
