$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$package = Get-Content 'package.json' -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $package.version
$outDir = Join-Path $root 'release\URDF-Inspector-WebView2'
$zipPath = Join-Path $root "release\URDF-Inspector-WebView2-$version.zip"
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path $csc)) {
    throw "找不到 .NET Framework 编译器：$csc"
}

Write-Host '[1/4] 构建前端'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'npm run build 失败' }

Write-Host '[2/4] 收集运行时文件'
if (Test-Path $outDir) { Remove-Item $outDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $outDir 'dist') | Out-Null
Copy-Item 'dist\index.html', 'dist\URDF_Inspector.html' (Join-Path $outDir 'dist')
Copy-Item 'desktop\lib\Microsoft.Web.WebView2.Core.dll' $outDir
Copy-Item 'desktop\lib\Microsoft.Web.WebView2.WinForms.dll' $outDir
Copy-Item 'desktop\lib\WebView2Loader.dll' $outDir
Copy-Item 'desktop\lib\WEBVIEW2_LICENSE.txt' $outDir
Copy-Item 'build\icon.ico' $outDir 
Copy-Item 'LICENSE' $outDir
# Ship the same dependency notices that are embedded in the offline page.
Copy-Item 'dist\THIRD-PARTY-NOTICES.md' $outDir
Copy-Item 'node_modules\occt-import-js\dist\license.occt-import-js.txt' $outDir
Copy-Item 'node_modules\occt-import-js\dist\license.occt.txt' $outDir

$readme = @"
URDF Inspector $version（WebView2 桌面版）

运行：双击 "URDF Inspector.exe"

系统要求：
- Windows 10 / 11 x64
- .NET Framework 4.8
- WebView2 Runtime（Windows 11 和较新的 Windows 10 自带；缺失时安装 Microsoft Edge WebView2 Runtime）

数据目录：%LOCALAPPDATA%\URDFInspector（不可写时回退到 exe 同目录 user-data）
许可证：应用使用 MIT（见 LICENSE）。内置依赖的许可证见 THIRD-PARTY-NOTICES.md。
"@
Set-Content -Path (Join-Path $outDir 'README.txt') -Value $readme -Encoding UTF8

Write-Host '[3/4] 编译 WebView2 宿主'
& $csc -nologo -target:winexe -platform:x64 -optimize+ `
    -win32icon:"$outDir\icon.ico" `
    -win32manifest:"$root\desktop\app.manifest" `
    -out:"$outDir\URDF Inspector.exe" `
    -r:System.dll -r:System.Windows.Forms.dll -r:System.Drawing.dll -r:System.Core.dll `
    -r:"$root\desktop\lib\Microsoft.Web.WebView2.Core.dll" `
    -r:"$root\desktop\lib\Microsoft.Web.WebView2.WinForms.dll" `
    "$root\desktop\Program.cs"
if ($LASTEXITCODE -ne 0) { throw 'csc 编译失败' }

Write-Host '[4/4] 打包 zip'
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path (Join-Path $outDir '*') -DestinationPath $zipPath -Force
$sha = [System.Security.Cryptography.SHA256]::Create()
$stream = [System.IO.File]::OpenRead($zipPath)
$hashBytes = $sha.ComputeHash($stream)
$stream.Close()
$sha.Dispose()
$hash = ([System.BitConverter]::ToString($hashBytes) -replace '-', '').ToLower()
Set-Content -Path "$zipPath.sha256" -Value "$hash *$(Split-Path $zipPath -Leaf)" -Encoding ASCII

Write-Host "完成：$outDir"
Write-Host "压缩包：$zipPath"