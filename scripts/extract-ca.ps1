# 从当前网络访问的目标站点提取证书链根，写成 PEM，供 scout 的 caFile 使用。
# 用法: powershell -File extract-ca.ps1 -HostName letdshgreatagain.github.io -OutFile $env:USERPROFILE\.dsh\scout\ca.pem
param(
    [string]$HostName = 'letdshgreatagain.github.io',
    [string]$OutFile = "$env:USERPROFILE\.dsh\scout\ca.pem"
)

$ErrorActionPreference = 'Stop'
$callback = [System.Net.Security.RemoteCertificateValidationCallback] {
    param($sender, $certificate, $chain, $errors)
    return $true
}

$tcp = [System.Net.Sockets.TcpClient]::new($HostName, 443)
try {
    $stream = [System.Net.Security.SslStream]::new($tcp.GetStream(), $false, $callback)
    $stream.AuthenticateAsClient($HostName)
    $leaf = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($stream.RemoteCertificate)
    $chain = [System.Security.Cryptography.X509Certificates.X509Chain]::new()
    $chain.ChainPolicy.RevocationMode = [System.Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck
    $valid = $chain.Build($leaf)
    Write-Output "chainValid=$valid"
    foreach ($element in $chain.ChainElements) {
        Write-Output "chain: $($element.Certificate.Subject)"
    }
    $root = $chain.ChainElements[$chain.ChainElements.Count - 1].Certificate
    $base64 = [Convert]::ToBase64String($root.RawData, [System.Base64FormattingOptions]::InsertLineBreaks)
    $pem = "-----BEGIN CERTIFICATE-----`n$base64`n-----END CERTIFICATE-----`n"
    $dir = Split-Path -Parent $OutFile
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Set-Content -Path $OutFile -Value $pem -Encoding ascii
    Write-Output "saved=$OutFile subject=$($root.Subject)"
}
finally {
    if ($stream) { $stream.Dispose() }
    $tcp.Close()
}
