param(
	[string]$Exe,
	[string]$Prefix = '',
	[string]$Resources = ''
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$script:resources = $Resources
$script:busy = $false

function Test-Installed {
	$script:resources -and (Test-Path -LiteralPath (Join-Path $script:resources '_app.asar')) -and -not (Test-Path -LiteralPath (Join-Path $script:resources 'app.asar'))
}

$font = New-Object System.Drawing.Font('Segoe UI', 9)
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Venxer'
$form.ClientSize = New-Object System.Drawing.Size(480, 360)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = $font

$title = New-Object System.Windows.Forms.Label
$title.Text = 'Venxer'
$title.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 18)
$title.Location = New-Object System.Drawing.Point(16, 12)
$title.AutoSize = $true
$form.Controls.Add($title)

$sub = New-Object System.Windows.Forms.Label
$sub.Text = 'Plugins for the Fluxer desktop app'
$sub.ForeColor = [System.Drawing.Color]::DimGray
$sub.Location = New-Object System.Drawing.Point(18, 48)
$sub.AutoSize = $true
$form.Controls.Add($sub)

$status = New-Object System.Windows.Forms.Label
$status.Location = New-Object System.Drawing.Point(18, 80)
$status.Size = New-Object System.Drawing.Size(444, 20)
$form.Controls.Add($status)

$path = New-Object System.Windows.Forms.Label
$path.Location = New-Object System.Drawing.Point(18, 100)
$path.Size = New-Object System.Drawing.Size(364, 20)
$path.AutoEllipsis = $true
$path.ForeColor = [System.Drawing.Color]::DimGray
$form.Controls.Add($path)

$browse = New-Object System.Windows.Forms.Button
$browse.Text = 'Browse...'
$browse.Location = New-Object System.Drawing.Point(388, 96)
$browse.Size = New-Object System.Drawing.Size(74, 26)
$form.Controls.Add($browse)

function New-ActionButton($text, $x) {
	$b = New-Object System.Windows.Forms.Button
	$b.Text = $text
	$b.Location = New-Object System.Drawing.Point($x, 132)
	$b.Size = New-Object System.Drawing.Size(140, 34)
	$form.Controls.Add($b)
	$b
}
$install = New-ActionButton 'Install' 18
$repair = New-ActionButton 'Repair' 170
$uninstall = New-ActionButton 'Uninstall' 322

$log = New-Object System.Windows.Forms.TextBox
$log.Multiline = $true
$log.ReadOnly = $true
$log.ScrollBars = 'Vertical'
$log.Font = New-Object System.Drawing.Font('Consolas', 9)
$log.Location = New-Object System.Drawing.Point(18, 178)
$log.Size = New-Object System.Drawing.Size(444, 130)
$form.Controls.Add($log)

$hint = New-Object System.Windows.Forms.Label
$hint.Text = 'Fluxer is closed automatically. Repair after a Fluxer update.'
$hint.ForeColor = [System.Drawing.Color]::DimGray
$hint.Location = New-Object System.Drawing.Point(18, 322)
$hint.Size = New-Object System.Drawing.Size(360, 20)
$form.Controls.Add($hint)

$close = New-Object System.Windows.Forms.Button
$close.Text = 'Close'
$close.Location = New-Object System.Drawing.Point(388, 318)
$close.Size = New-Object System.Drawing.Size(74, 28)
$form.Controls.Add($close)

function Write-Log($text) {
	if ($log.TextLength -gt 0) { $log.AppendText("`r`n") }
	$log.AppendText($text)
}

function Update-State {
	$found = $script:resources -and (Test-Path -LiteralPath $script:resources)
	$path.Text = if ($script:resources) { $script:resources } else { 'Fluxer was not found. Click Browse and pick its "resources" folder.' }
	if (-not $found) {
		$status.Text = 'Status: Fluxer not found'
	} elseif (Test-Installed) {
		$status.Text = 'Status: Venxer is installed'
	} else {
		$status.Text = 'Status: Venxer is not installed'
	}
	$ready = $found -and -not $script:busy
	$install.Enabled = $ready
	$repair.Enabled = $ready
	$uninstall.Enabled = $ready -and (Test-Installed)
	$browse.Enabled = -not $script:busy
	$close.Enabled = -not $script:busy
}

function Invoke-Action($command) {
	$script:busy = $true
	Update-State
	$status.Text = 'Working... Fluxer is being closed.'
	$log.Clear()
	try {
		$psi = New-Object System.Diagnostics.ProcessStartInfo
		$psi.FileName = $Exe
		$target = $script:resources.TrimEnd('\')
		$psi.Arguments = ($Prefix + ' --cli ' + $command + ' "' + $target + '"').Trim()
		$psi.UseShellExecute = $false
		$psi.CreateNoWindow = $true
		$psi.RedirectStandardOutput = $true
		$psi.RedirectStandardError = $true
		$proc = [System.Diagnostics.Process]::Start($psi)
		$outTask = $proc.StandardOutput.ReadToEndAsync()
		$errTask = $proc.StandardError.ReadToEndAsync()
		while (-not $proc.HasExited) {
			[System.Windows.Forms.Application]::DoEvents()
			Start-Sleep -Milliseconds 40
		}
		$proc.WaitForExit()
		$out = $outTask.Result.Trim()
		$err = $errTask.Result.Trim()
		if ($out) { Write-Log $out }
		if ($err) { Write-Log $err }
		$ok = $proc.ExitCode -eq 0
	} catch {
		Write-Log ('Failed: ' + $_.Exception.Message)
		$ok = $false
	}
	$script:busy = $false
	Update-State
	if ($ok) {
		$status.Text = if ($command -eq 'uninstall') { 'Done. Fluxer is back to normal.' } else { 'Done. Start Fluxer, Venxer is in Settings.' }
	} else {
		$status.Text = 'Something went wrong. See the log below.'
	}
}

$install.Add_Click({ Invoke-Action 'install' })
$repair.Add_Click({ Invoke-Action 'repair' })
$uninstall.Add_Click({ Invoke-Action 'uninstall' })
$close.Add_Click({ $form.Close() })
$browse.Add_Click({
	$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
	$dialog.Description = 'Select the Fluxer "resources" folder (it contains app.asar)'
	if ($dialog.ShowDialog() -eq 'OK') {
		$script:resources = $dialog.SelectedPath
		Update-State
	}
})
$form.Add_FormClosing({
	if ($script:busy) { $_.Cancel = $true }
})

Update-State
[void]$form.ShowDialog()
