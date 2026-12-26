$ErrorActionPreference = 'Stop'
$destination = Join-Path (Get-Location) 'frontend/public/food'
New-Item -ItemType Directory -Force $destination | Out-Null
Add-Type -AssemblyName System.Drawing
$photos = @{
  'chicken-curry' = 'Chicken_curry_Trivandrum.jpg'
  'masala-dosa' = 'MasalaDosa.jpg'
  'paneer-tikka' = 'Paneer-Tikka.jpg'
  'poha' = 'Poha_Light_Snack.JPG'
  'vegetable-biryani' = 'Vegetablebiryani.jpg'
}
if (!(Test-Path (Join-Path $destination 'dal-tadka-plated.jpg'))) {
  & curl.exe -fsSL --max-time 45 -o (Join-Path $destination 'dal-tadka-plated.jpg') 'https://images.unsplash.com/photo-1626500154744-e4b394ffea16?auto=format&fit=crop&w=1200&q=85'
  if ($LASTEXITCODE -ne 0) { throw 'Download failed for dal tadka' }
}
foreach ($name in $photos.Keys) {
  $file = $photos[$name]
  $md5 = [Security.Cryptography.MD5]::Create()
  $hash = [Convert]::ToHexString($md5.ComputeHash([Text.Encoding]::UTF8.GetBytes($file))).ToLowerInvariant()
  $md5.Dispose()
  $encoded = [Uri]::EscapeDataString($file)
  $url = "https://upload.wikimedia.org/wikipedia/commons/thumb/$($hash.Substring(0,1))/$($hash.Substring(0,2))/$encoded/960px-$encoded"
  $path = Join-Path $destination "$name.jpg"
  if (Test-Path $path) { continue }
  & curl.exe -fsSL --max-time 45 --user-agent 'TomatoLive/1.0 (local food demo)' -o $path $url
  if ($LASTEXITCODE -ne 0) { throw "Download failed for $file" }
  $bytes = [IO.File]::ReadAllBytes($path)
  $stream = [IO.MemoryStream]::new($bytes)
  $image = [Drawing.Image]::FromStream($stream)
  $scale = [Math]::Min(1.0, 1000.0 / [Math]::Max($image.Width, $image.Height))
  $bitmap = [Drawing.Bitmap]::new($image, [int]($image.Width * $scale), [int]($image.Height * $scale))
  $bitmap.Save($path, [Drawing.Imaging.ImageFormat]::Jpeg)
  $bitmap.Dispose()
  $image.Dispose()
  $stream.Dispose()
}
