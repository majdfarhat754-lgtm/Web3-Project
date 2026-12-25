param([int]$PreviousServer = 0, [switch]$NotificationsOnly)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$Host.UI.RawUI.WindowTitle = 'AutoDrive - Gmail setup'
$env:SMTP_HOST = 'smtp.gmail.com'
$env:SMTP_PORT = '587'
Write-Host 'AutoDrive | Gmail setup' -ForegroundColor Cyan
Write-Host 'Use a Google app password, never your normal Google password.'
try {
    do {
        $env:SMTP_USER = (Read-Host 'Sender Gmail address').Trim()
        $env:SMTP_FROM = $env:SMTP_USER
        $secret = Read-Host '16-character Google app password' -AsSecureString
        $env:SMTP_PASSWORD = ([System.Net.NetworkCredential]::new('', $secret).Password -replace '\s','')
        $secret.Dispose()
        if ($env:SMTP_PASSWORD.Length -ne 16 -or $env:SMTP_USER -notmatch '^\S+@\S+\.\S+$') {
            Write-Host 'Check the address and 16-character app password.' -ForegroundColor Yellow
            continue
        }
        python -B backend/manage.py shell -c "from django.core.mail import mailers; mailers['default'].open()" 2>$null
        if ($LASTEXITCODE -eq 0) { break }
        Write-Host 'Cannot connect or sign in to Gmail. Check your connection and app password.' -ForegroundColor Yellow
    } while ($true)
    Write-Host 'Gmail connected.' -ForegroundColor Green
    if ($NotificationsOnly) {
        Write-Host 'Keep this window open for rental and test drive notification retries.'
        python -B backend/manage.py send_test_drive_emails --watch
        return
    }
    if ($PreviousServer) {
        $server = Get-CimInstance Win32_Process -Filter "ProcessId=$PreviousServer"
        if ($server -and $server.Name -eq 'python.exe' -and
            $server.CommandLine -match 'backend/manage\.py runserver 127\.0\.0\.1:8000 --noreload' -and
            (Get-NetTCPConnection -LocalPort 8000 -State Listen -OwningProcess $PreviousServer -ErrorAction SilentlyContinue)) {
            Stop-Process -Id $PreviousServer
            Wait-Process -Id $PreviousServer -ErrorAction SilentlyContinue
        }
    }
    Write-Host 'Keep this window open while using AutoDrive.'
    python -B backend/manage.py runserver 127.0.0.1:8000
} finally {
    $env:SMTP_PASSWORD = $null
}
