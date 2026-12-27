# Exercise local Windows installer payloads without launching Setup, changing
# registry entries, creating shortcuts or writing to the user's installation.
param([string]$StableInstaller, [string]$BetaInstaller)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$metadata = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = $metadata.version
$base = Join-Path $root "release/Half-Harness-$version"
$checkStable = !$StableInstaller
$checkBeta = !$BetaInstaller
if (!$StableInstaller) { $StableInstaller = "$base-Setup.exe" }
if (!$BetaInstaller) { $BetaInstaller = Join-Path $root "release/Half-Harness-$($metadata.remoteBetaVersion)-unified-beta-Setup.exe" }

function Expand-HarnessPayload([string]$File, [string]$Target, [bool]$Beta) {
    $path = (Resolve-Path -LiteralPath $File).Path
    $stream = [System.IO.File]::OpenRead($path)
    try {
        $null = $stream.Seek(-24, [System.IO.SeekOrigin]::End)
        $reader = [System.IO.BinaryReader]::new($stream)
        $length = $reader.ReadInt64()
        if ([Text.Encoding]::ASCII.GetString($reader.ReadBytes(16)) -ne 'HHSETUP_ZIP_V1!!' -or
            $length -le 0 -or $length -ge $stream.Length - 24) { throw 'Invalid payload trailer' }
        $stream.Position = 0
        # Use the actual installer substream and asset cleanup, without running its UI or entry point.
        $stub = [Reflection.Assembly]::Load($reader.ReadBytes([int]($stream.Length - $length - 24)))
        $label = $stub.GetType('HalfHarnessSetup.AppMeta',$true).GetProperty('VersionLabel')
        # The previous stable installer may predate the channel badge.
        if (($Beta -and !$label) -or ($label -and (($label.GetValue($null) -match ' · Beta$') -ne $Beta))) {
            throw 'Installer badge and package channel disagree'
        }
        $cleanup = $stub.GetType('HalfHarnessSetup.AssetCleanup',$true)
        $previous = $cleanup.GetMethod('Capture').Invoke($null, @($Target))
        $sub = [Activator]::CreateInstance($stub.GetType('HalfHarnessSetup.SubStream',$true),
            [object[]]@($stream, [long]($stream.Length - $length - 24), $length))
        $zip = [System.IO.Compression.ZipArchive]::new($sub, [System.IO.Compression.ZipArchiveMode]::Read)
        $hasClient = $false
        $hasComputer = $false
        try {
            foreach ($entry in $zip.Entries) {
                $name = $entry.FullName.Replace('\','/')
                if ($name -eq 'resources/app/dist-electron/hh-computer.exe') { $hasComputer = $true }
                if ($name -eq 'resources/app/scripts/remote-beta/relay/client.mjs') { $hasClient = $true }
                if ($name -match '(^|/)(hh-tunwg.exe|relay-host.bin|registered.txt|devices.sqlite|registration.json|issue-invite.cmd)$') {
                    throw 'Unexpected private state, operator tool or legacy binary'
                }
                $dest = [IO.Path]::GetFullPath([IO.Path]::Combine($Target,$entry.FullName))
                if (!$dest.StartsWith($Target + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid entry' }
                if (!$entry.Name) { continue }
                $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
                $src = $entry.Open()
                try {
                    $dst = [IO.File]::Create($dest)
                    try { $src.CopyTo($dst) } finally { $dst.Dispose() }
                } finally { $src.Dispose() }
                if ((Get-Item -LiteralPath $dest).Length -ne $entry.Length) { throw 'File length mismatch' }
            }
        } finally { $zip.Dispose() }
        $cleanup.GetMethod('Retire').Invoke($null, @($Target, $previous))
    } finally { $stream.Dispose() }
    $pkg = Get-Content (Join-Path $Target 'resources/app/package.json') -Raw | ConvertFrom-Json
    if (($Beta -and $checkBeta -and $pkg.version -ne $metadata.remoteBetaVersion) -or
        (!$Beta -and $checkStable -and $pkg.version -ne $version)) { throw 'Unexpected package version' }
    if (($checkBeta -and $Beta -and !$hasComputer) -or (!$Beta -and $hasComputer)) {
        throw 'Unexpected Computer Use helper in installer payload'
    }
    if ($hasClient -ne $Beta -or [bool]$pkg.hhRemoteBeta -ne $Beta -or [bool]$pkg.hhUnifiedRelay -ne $Beta) {
        throw 'Unexpected channel in overlaid app'
    }
    foreach ($file in @('Half Harness.exe','resources/app/dist/index.html','resources/app/dist-electron/main.cjs')) {
        if (!(Test-Path -LiteralPath (Join-Path $Target $file) -PathType Leaf)) { throw "Missing $file" }
    }
    if ((Get-Content (Join-Path $Target 'keep.txt') -Raw) -ne 'keep') { throw 'Unexpected removal' }
    Write-Output "Overlay OK - $([IO.Path]::GetFileName($path))"
}

$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$target = [IO.Path]::Combine($temp, 'hh-overlay-' + [guid]::NewGuid().ToString('N'))
$null = [IO.Directory]::CreateDirectory($target)
try {
    [IO.File]::WriteAllText((Join-Path $target 'keep.txt'),'keep')
    Expand-HarnessPayload $StableInstaller $target $false
    $main = Join-Path $target 'resources/app/dist-electron/main.cjs'
    $original = (Get-FileHash $main).Hash
    Expand-HarnessPayload $BetaInstaller $target $true
    Expand-HarnessPayload $StableInstaller $target $false
    if ((Get-FileHash $main).Hash -ne $original) { throw 'Stable main was not restored' }
} finally {
    $actual = (Resolve-Path -LiteralPath $target).Path
    if ($actual -eq $target -and [IO.Path]::GetFileName($actual) -match '^hh-overlay-[a-f0-9]{32}$' -and
        [IO.Path]::GetDirectoryName($actual) -eq $temp.TrimEnd('\')) {
        Remove-Item -LiteralPath $actual -Recurse -Force
    }
}
