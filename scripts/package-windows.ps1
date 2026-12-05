param(
    [string]$NodeExe = (Get-Command node.exe -ErrorAction Stop).Source,
    [string]$NodeLicense,
    [ValidatePattern('^graphX-[a-zA-Z0-9-]+\.exe$')]
    [string]$ReleaseName = 'graphX-Windows-x64.exe'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$NodeExe = (Resolve-Path -LiteralPath $NodeExe).Path
if (!$NodeLicense) { $NodeLicense = Join-Path (Split-Path $NodeExe) 'LICENSE' }
if (!(Test-Path -LiteralPath $NodeLicense -PathType Leaf)) {
    throw 'Provide -NodeLicense with the LICENSE file from the matching Node.js Windows distribution.'
}
$runtime = & $NodeExe -p "JSON.stringify({platform:process.platform,arch:process.arch,version:process.versions.node})" | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $runtime.platform -ne 'win32' -or $runtime.arch -ne 'x64' -or ([version]$runtime.version).Major -lt 22) {
    throw 'The build requires a Node.js Windows x64 distribution, version 22 or later.'
}
$moduleDir = Join-Path $root 'companion/companion-module-graphx-studio'
$moduleVersion = (Get-Content -LiteralPath (Join-Path $moduleDir 'package.json') -Raw | ConvertFrom-Json).version
$moduleName = "graphx-studio-$moduleVersion.tgz"
if (!(Test-Path -LiteralPath (Join-Path $moduleDir $moduleName) -PathType Leaf)) {
    throw "Build $moduleName first with npm ci and npm run package in $moduleDir."
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.Drawing
$buildDir = [IO.Directory]::CreateDirectory((Join-Path $root 'build/windows')).FullName
$releaseDir = [IO.Directory]::CreateDirectory((Join-Path $root 'release')).FullName
$payload = Join-Path $buildDir 'runtime.zip'
$file = [IO.File]::Open($payload, 'Create', 'Write', 'None')
try {
    $zip = [IO.Compression.ZipArchive]::new($file, 'Create', $true)
    try {
        function Add-File([string]$source, [string]$entry) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $source, $entry)
        }
        Add-File $NodeExe 'node.exe'
        Add-File $NodeLicense 'LICENSE-Node.txt'
        Add-File (Join-Path $root 'package.json') 'package.json'
        Add-File (Join-Path $root 'scripts/show-archive.cjs') 'scripts/show-archive.cjs'
        foreach ($name in 'windows-host','server','model','media','clock','storage','archive','journal','armed-preview','live-inputs','playout','playout-standby','playout-library','playout-archive','production','rundown','stinger-cache','stinger-audio','media-inspection','playout-proxy','graphic-templates','stinger-rules','qualified-atem','atem-cut') {
            Add-File (Join-Path $root "app/$name.cjs") "app/$name.cjs"
        }
        foreach ($asset in Get-ChildItem -File -LiteralPath (Join-Path $root 'web')) {
            Add-File $asset.FullName ('web/' + $asset.Name)
        }
        Add-File (Join-Path $root 'examples/Tournoi-baby-foot.graphx') 'Tournoi/Tournoi-baby-foot.graphx'
        Add-File (Join-Path $root 'companion/profiles/graphX-BABY-FOOT-XL.companionconfig') 'Tournoi/graphX-BABY-FOOT-XL.companionconfig'
        Add-File (Join-Path $moduleDir $moduleName) "Tournoi/$moduleName"
    } finally { $zip.Dispose() }
} finally { $file.Dispose() }

# Wrap the existing app artwork in a PNG-compressed Windows icon.
$original = [Drawing.Image]::FromFile((Join-Path $root 'web/app-icon.png'))
try { $bitmap = [Drawing.Bitmap]::new($original, 256, 256) } finally { $original.Dispose() }
$png = [IO.MemoryStream]::new()
try {
    $bitmap.Save($png, [Drawing.Imaging.ImageFormat]::Png)
    $iconPath = Join-Path $buildDir 'graphX.ico'
    $writer = [IO.BinaryWriter]::new([IO.File]::Open($iconPath, 'Create'))
    try {
        $writer.Write([byte[]](0,0,1,0,1,0,0,0,0,0,1,0,32,0))
        $writer.Write([int]$png.Length)
        $writer.Write([int]22)
        $writer.Write($png.ToArray())
    } finally { $writer.Dispose() }
} finally { $bitmap.Dispose(); $png.Dispose() }

$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$payloadId = (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash.ToLowerInvariant()
$candidate = Join-Path $buildDir 'graphX-Windows-x64.exe'
$productVersion = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$assemblyVersion = [version](($productVersion -split '[-+]', 2)[0])
$versionSource = Join-Path $buildDir 'AssemblyVersion.cs'
('[assembly: System.Reflection.AssemblyVersion("{0}.{1}.{2}.0")]' -f $assemblyVersion.Major, $assemblyVersion.Minor, $assemblyVersion.Build) | Set-Content -LiteralPath $versionSource -Encoding Ascii
& $compiler /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ "/win32icon:$iconPath" "/out:$candidate" "/resource:$payload,$payloadId.zip" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll (Join-Path $PSScriptRoot 'windows/Launcher.cs') $versionSource
if ($LASTEXITCODE -ne 0) { throw 'Windows launcher compilation failed.' }
$dest = Join-Path $releaseDir $ReleaseName
[IO.File]::Copy($candidate, $dest, $true)
Write-Output "$dest (Node.js $($runtime.version) x64)"
