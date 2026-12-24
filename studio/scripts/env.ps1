# Rea Studio local toolchain environment (current PowerShell session).
# Usage:  . .\scripts\env.ps1     (from studio/)
# Persistent user PATH/RUSTUP_HOME/CARGO_HOME/ELAN_HOME are also configured,
# but this helper makes the current session work immediately.

$tools = "D:\rea-tools"
$env:ELAN_HOME = "$tools\elan"
$env:RUSTUP_HOME = "$tools\rustup"
$env:CARGO_HOME = "$tools\cargo"
$env:CARGO_TARGET_DIR = "D:\rea-target"
$env:Path = "$tools\rc-bin;$tools\w64devkit\bin;$tools\llvm-mingw\bin;$tools\cargo\bin;$tools\node;$tools\elan\bin;" + $env:Path

Write-Host "Rea Studio toolchain ready:"
Write-Host ("  rustc: " + (& "$tools\cargo\bin\rustc.exe" --version))
Write-Host ("  node:  " + (& "$tools\node\node.exe" --version))
Write-Host ("  pnpm:  " + (& "$tools\node\pnpm.cmd" --version))
Write-Host ("  lake:  " + (& "$tools\elan\bin\lake.exe" --version))
