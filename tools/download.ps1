# BodyParts3D verisini indirir ve açar. Yalnızca kullanıcı onayından sonra çalıştırılır.
$ErrorActionPreference = 'Stop'
$base = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST'
$root = Join-Path $PSScriptRoot '..\data\raw'
if (Test-Path $root) {
  if ((Get-ChildItem $root -Force | Measure-Object).Count -gt 0) { throw "data/raw bos degil, durduruldu." }
} else {
  New-Item -ItemType Directory -Force $root | Out-Null
}
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest "$base/partof_parts_list_e.txt" -OutFile (Join-Path $root 'partof_parts_list_e.txt')
Invoke-WebRequest "$base/partof_BP3D_4.0_obj_99.zip" -OutFile (Join-Path $root 'partof_BP3D_4.0_obj_99.zip')
Expand-Archive (Join-Path $root 'partof_BP3D_4.0_obj_99.zip') -DestinationPath (Join-Path $root 'obj')
$n = (Get-ChildItem (Join-Path $root 'obj') -Recurse -Filter *.obj | Measure-Object).Count
"OBJ dosya sayisi: $n"
