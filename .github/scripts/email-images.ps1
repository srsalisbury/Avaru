# Draws the images the news emails use, into assets/brand/email/. Run from the repo root after adding or
# recolouring a category:  powershell -File .github/scripts/email-images.ps1
# Gmail's dark mode lightens dark text but not bright backgrounds, so navy text on a category colour turns
# unreadable; and the Gmail app ignores CSS gradients. Pictures are left alone, so the badge, the button and
# the gradient bar are drawn here. Keep the list in step with CATEGORY_COLORS in news-notify.mjs.
Add-Type -AssemblyName System.Drawing
$categories = [ordered]@{
  'Ship Reveal' = '#51FFC9'; 'Teaser' = '#BC77FF'; 'Race Results' = '#F2B544'; 'Race Preview' = '#A8E25A'
  'Video' = '#FF5C7A'; 'Announcement' = '#5AA9FF'; 'Community' = '#FF7AD9'
}
$out = Join-Path (Get-Location) 'assets/brand/email'
New-Item -ItemType Directory -Force $out | Out-Null
$S = 2                                   # drawn at twice the size shown, for sharp phone screens
$navy = [Drawing.ColorTranslator]::FromHtml('#14152A')

function Get-Edge([Drawing.Color]$c) {  # the colour mixed 35% toward navy, as in news-notify.mjs
  [Drawing.Color]::FromArgb([int][Math]::Round($c.R * 0.65 + $navy.R * 0.35), [int][Math]::Round($c.G * 0.65 + $navy.G * 0.35), [int][Math]::Round($c.B * 0.65 + $navy.B * 0.35))
}
function Get-Slug([string]$s) { ($s.ToLower() -replace '[^a-z0-9]+', '-').Trim('-') }

# A rounded label: solid colour, 1px darker edge, navy capitals with 2px letter spacing. Sizes are CSS px.
function New-Label([string]$text, [string]$hex, [float]$size, [int]$padX, [int]$height, [int]$radius, [string]$file) {
  $fill = [Drawing.ColorTranslator]::FromHtml($hex); $edge = Get-Edge $fill
  $fmt = [Drawing.StringFormat]::GenericTypographic
  $fmt.FormatFlags = $fmt.FormatFlags -bor [Drawing.StringFormatFlags]::MeasureTrailingSpaces
  $black = New-Object Drawing.Font('Arial Black', ($size * $S), [Drawing.GraphicsUnit]::Pixel)
  $arrow = New-Object Drawing.Font('Arial', ($size * $S), [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
  $probe = [Drawing.Graphics]::FromImage((New-Object Drawing.Bitmap 1, 1))
  $chars = $text.ToUpper().ToCharArray() | ForEach-Object {
    $f = if ($_ -eq [char]0x2192) { $arrow } else { $black }
    [pscustomobject]@{ c = [string]$_; f = $f; w = $probe.MeasureString([string]$_, $f, 1000, $fmt).Width }
  }
  $gap = 2 * $S
  $textW = ($chars | Measure-Object -Property w -Sum).Sum + $gap * ($chars.Count - 1)
  $w = [int][Math]::Ceiling($textW / $S) + 2 * $padX + 2
  $bmp = New-Object Drawing.Bitmap ($w * $S), ($height * $S)
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAlias'; $g.Clear([Drawing.Color]::Transparent)
  $r = $radius * $S * 2
  $path = New-Object Drawing.Drawing2D.GraphicsPath
  $right = $w * $S - 1; $bottom = $height * $S - 1
  $path.AddArc(0, 0, $r, $r, 180, 90); $path.AddArc($right - $r, 0, $r, $r, 270, 90)
  $path.AddArc($right - $r, $bottom - $r, $r, $r, 0, 90); $path.AddArc(0, $bottom - $r, $r, $r, 90, 90); $path.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush $edge), $path)
  $inner = New-Object Drawing.Drawing2D.GraphicsPath
  $b = $S; $ri = $r - 2 * $b
  $inner.AddArc($b, $b, $ri, $ri, 180, 90); $inner.AddArc($right - $b - $ri, $b, $ri, $ri, 270, 90)
  $inner.AddArc($right - $b - $ri, $bottom - $b - $ri, $ri, $ri, 0, 90); $inner.AddArc($b, $bottom - $b - $ri, $ri, $ri, 90, 90); $inner.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush $fill), $inner)
  $brush = New-Object Drawing.SolidBrush $navy
  $x = ($w * $S - $textW) / 2
  foreach ($ch in $chars) {
    $fam = $ch.f.FontFamily
    $ascent = $ch.f.Size * $fam.GetCellAscent('Regular') / $fam.GetEmHeight('Regular')
    $capH = $ch.f.Size * 0.716           # Arial's capital height, to centre the capitals themselves
    $y = ($height * $S - $capH) / 2 - ($ascent - $capH)
    $g.DrawString($ch.c, $ch.f, $brush, [float]$x, [float]$y, $fmt)
    $x += $ch.w + $gap
  }
  $bmp.Save((Join-Path $out $file), [Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $probe.Dispose()
}

foreach ($name in $categories.Keys) {
  $slug = Get-Slug $name
  New-Label $name $categories[$name] 12 10 28 3 "badge-$slug.png"
  New-Label ("Read more " + [char]0x2192) $categories[$name] 14 24 48 4 "button-$slug.png"
}
New-Label 'Confirm subscription' '#51FFC9' 14 24 48 4 'button-confirm.png'

# The brand gradient bar under the header.
$bmp = New-Object Drawing.Bitmap 1200, 8
$g = [Drawing.Graphics]::FromImage($bmp)
$rect = New-Object Drawing.Rectangle 0, 0, 1200, 8
$g.FillRectangle((New-Object Drawing.Drawing2D.LinearGradientBrush $rect, ([Drawing.ColorTranslator]::FromHtml('#51FFC9')), ([Drawing.ColorTranslator]::FromHtml('#BC77FF')), 0.0), $rect)
$bmp.Save((Join-Path $out 'gradient-bar.png'), [Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Get-ChildItem $out | ForEach-Object { $_.Name }
