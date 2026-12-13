$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$inputNotice = $env:DSH_NOTIFY_PAYLOAD | ConvertFrom-Json
$result = @{ nativeSubmitted = $false; soundSubmitted = $false; appId = ''; error = '' }

# The generated WAV is independent of the Windows "No Sounds" sound theme.
# It still respects device volume/mute; it does not alter any system settings.
if ($inputNotice.sound -and $inputNotice.action -ne 'clear') {
    try {
        $bytes = [Convert]::FromBase64String($env:DSH_NOTIFY_WAV)
        $stream = [System.IO.MemoryStream]::new($bytes)
        $player = [System.Media.SoundPlayer]::new($stream)
        try { $player.PlaySync(); $result.soundSubmitted = $true }
        finally { $player.Dispose(); $stream.Dispose() }
    } catch { $result.error = 'sound:' + $_.Exception.GetType().Name }
}

if ($inputNotice.systemToast -or $inputNotice.action -eq 'clear') {
    try {
        [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]
        [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime]
        $app = Get-StartApps | Where-Object Name -eq 'DeepSeek Harness' | Select-Object -First 1
        if ($null -eq $app) { throw 'DSH has no registered Windows application identity' }
        $result.appId = $app.AppID
        if ($inputNotice.action -eq 'clear') {
            [Windows.UI.Notifications.ToastNotificationManager]::History.Remove($inputNotice.tag, 'dsh-notify-on-done', $app.AppID)
        } else {
            $zh = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq 'zh'
            $status = switch ($inputNotice.kind) {
                'test' { if ($zh) { '通知与声音测试（非任务完成）' } else { 'Notification and sound test (not task completion)' } }
                'approval' { if ($zh) { '等待你授权' } else { 'Waiting for your authorization' } }
                'question' { if ($zh) { '等待你回答' } else { 'Waiting for your answer' } }
                'plan-review' { if ($zh) { '等待你确认计划' } else { 'Waiting for your plan confirmation' } }
                default { if ($zh) { '回答已完成' } else { 'Response complete' } }
            }
            $title = [System.Security.SecurityElement]::Escape('DeepSeek Harness · ' + $status)
            $body = [System.Security.SecurityElement]::Escape([string]$inputNotice.sessionTitle)
            $icon = [System.Security.SecurityElement]::Escape([string]$inputNotice.icon)
            $image = if ([string]::IsNullOrEmpty($icon)) { '' } else { '<image placement="appLogoOverride" hint-crop="none" src="' + $icon + '"/>' }
            $xml = [Windows.Data.Xml.Dom.XmlDocument]::new()
            $xml.LoadXml('<toast duration="short"><visual><binding template="ToastGeneric"><text>' + $title + '</text><text>' + $body + '</text>' + $image + '</binding></visual><audio silent="true"/></toast>')
            $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
            $toast.Tag = $inputNotice.tag
            $toast.Group = 'dsh-notify-on-done'
            [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app.AppID).Show($toast)
            $result.nativeSubmitted = $true
        }
    } catch { $result.error += ';toast:' + $_.Exception.GetType().Name }
}
$result | ConvertTo-Json -Compress
