# Windows PowerShell 5.1, WinRT Simplified Chinese. PNG arrives on stdin, memory only.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Foundation,ContentType=WindowsRuntime]
$taskMethod = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1'
} | Select-Object -First 1
function Wait-FathomOperation($Operation,[Type]$Type) {
  $task = $taskMethod.MakeGenericMethod($Type).Invoke($null,@($Operation))
  $task.GetAwaiter().GetResult()
}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('zh-Hans-CN'))
if ($null -eq $engine) { throw 'NO_CHINESE_OCR' }
$stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
$writer = [Windows.Storage.Streams.DataWriter,Windows.Storage.Streams,ContentType=WindowsRuntime]::new($stream)
try {
  $writer.WriteBytes([Convert]::FromBase64String([Console]::In.ReadToEnd()))
  $null = Wait-FathomOperation $writer.StoreAsync() ([UInt32])
  $stream.Seek(0)
  $decoder = Wait-FathomOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Wait-FathomOperation $decoder.GetSoftwareBitmapAsync() ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result = Wait-FathomOperation $engine.RecognizeAsync($bitmap) ([Windows.Media.Ocr.OcrResult])
  foreach ($line in $result.Lines) { [Console]::WriteLine($line.Text) }
} finally {
  if ($bitmap) { $bitmap.Dispose() }
  $writer.Dispose()
  $stream.Dispose()
}
