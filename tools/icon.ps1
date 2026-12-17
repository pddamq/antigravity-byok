Add-Type -AssemblyName System.Drawing
$image = [Drawing.Bitmap]::new(256,256)
$g = [Drawing.Graphics]::FromImage($image)
$g.SmoothingMode = 'AntiAlias'
$rect = [Drawing.Rectangle]::new(0,0,256,256)
$sky = [Drawing.Drawing2D.LinearGradientBrush]::new($rect, [Drawing.Color]::FromArgb(34,33,80), [Drawing.Color]::FromArgb(129,96,226), 55.0)
$shape = [Drawing.Drawing2D.GraphicsPath]::new()
foreach ($a in 0,90,180,270) {
  $shape.AddArc($(if ($a -in 90,180) {0} else {144}), $(if ($a -in 180,270) {0} else {144}),112,112,$a,90)
}
$shape.CloseFigure()
$g.FillPath($sky, $shape)
$moon = [Drawing.Drawing2D.GraphicsPath]::new()
$moon.AddBezier(115,43,12,59,16,209,125,213)
$moon.AddBezier(125,213,166,215,202,186,211,150)
$moon.AddBezier(211,150,137,178,73,101,115,43)
$g.FillPath([Drawing.Brushes]::FloralWhite, $moon)
function Spark([int]$x,[int]$y,[int]$size) {
  $star = [Drawing.Drawing2D.GraphicsPath]::new()
  $star.AddBezier(0,-100,10,-18,15,-12,90,0)
  $star.AddBezier(90,0,15,12,10,18,0,100)
  $star.AddBezier(0,100,-10,18,-15,12,-90,0)
  $star.AddBezier(-90,0,-15,-12,-10,-18,0,-100)
  $g.TranslateTransform($x,$y)
  $g.ScaleTransform($size/100,$size/100)
  $g.FillPath([Drawing.Brushes]::FloralWhite, $star)
  $g.ResetTransform()
  $star.Dispose()
}
Spark 171 86 49
Spark 211 50 14
Spark 56 48 10
$image.Save((Join-Path $PSScriptRoot '../media/icon.png'), [Drawing.Imaging.ImageFormat]::Png)
foreach ($item in $moon,$shape,$sky,$g,$image) { $item.Dispose() }
