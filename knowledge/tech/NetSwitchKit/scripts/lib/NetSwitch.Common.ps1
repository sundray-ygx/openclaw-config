# NetSwitch kit - shared helpers.
# Dot-source this file; do not run it directly.
#
# Everything user-facing in the .ps1 sources is ASCII on purpose: PowerShell 5.1
# decodes BOM-less script files with the ANSI code page (GBK here), so Chinese
# literals inside scripts are a mojibake hazard. Chinese text lives in
# config\netswitch.json and docs\*.md, both read/written as UTF-8 explicitly.
#
# Layout convention: <kit root>\config, <kit root>\scripts, <kit root>\logs,
# <kit root>\state. Kit root = parent of the directory holding NetSwitch.ps1.

function Initialize-Kit {
    param(
        [Parameter(Mandatory = $true)][string]$ScriptRoot,
        [string]$Scope = 'main'
    )

    $script:KitRoot = Split-Path -Parent $ScriptRoot
    $script:ConfigPath = $env:NETSWITCH_CONFIG
    if (-not $script:ConfigPath) {
        $script:ConfigPath = Join-Path $script:KitRoot 'config\netswitch.json'
    }
    $script:ScopeTag = $Scope

    if (-not (Test-Path -LiteralPath $script:ConfigPath)) {
        throw "Config not found: $script:ConfigPath"
    }

    $script:Cfg = Read-KitConfig
    $script:Kit = $script:Cfg.kit

    $logDir = Join-Path $script:KitRoot $script:Kit.logDir
    $stateDir = Join-Path $script:KitRoot $script:Kit.stateDir
    foreach ($d in @($logDir, $stateDir)) {
        if (-not (Test-Path -LiteralPath $d)) {
            New-Item -ItemType Directory -Path $d -Force | Out-Null
        }
    }
    $script:LogPath = Join-Path $logDir 'netswitch.log'
    $script:StateDir = $stateDir
}

function Read-KitConfig {
    $raw = Get-Content -LiteralPath $script:ConfigPath -Raw -Encoding UTF8
    return ($raw | ConvertFrom-Json)
}

# Case-insensitive lookup: computer names are not case sensitive in Windows and
# people type them both ways in JSON.
function Select-MachineConfig {
    param(
        [Parameter(Mandatory = $true)]$Config,
        [Parameter(Mandatory = $true)][string]$Name
    )
    $names = @()
    if ($Config.machines) {
        $names = @($Config.machines | Get-Member -MemberType NoteProperty | ForEach-Object { $_.Name })
    }
    $hit = $names | Where-Object { $_ -ieq $Name } | Select-Object -First 1
    if (-not $hit) {
        return [pscustomobject]@{
            Found   = $false
            Name    = $Name
            Section = $null
            Names   = $names
        }
    }
    return [pscustomobject]@{
        Found   = $true
        Name    = $hit
        Section = $Config.machines.$hit
        Names   = $names
    }
}

function Get-KitMachine {
    param([string]$Name)
    # An explicitly bound empty string would defeat a default value, and callers
    # pass $Machine which is empty unless -Machine was given.
    if (-not $Name) { $Name = $env:COMPUTERNAME }
    $sel = Select-MachineConfig -Config $script:Cfg -Name $Name
    if (-not $sel.Found) {
        throw ("No machine section for '{0}' in {1}. Available: {2}. Run 'NetSwitch.ps1 probe' to get a ready-to-paste section." -f `
                $Name, $script:ConfigPath, (($sel.Names -join ', ') -replace '^$', '(none)'))
    }
    $script:Mach = $sel.Section
    $script:MachName = $sel.Name
    return $sel.Section
}

function Write-KitLog {
    param(
        [Parameter(Mandatory = $true)][string]$Message,
        [switch]$Echo
    )
    $line = '{0}  [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $script:ScopeTag, $Message
    if ($Echo) { Write-Host $line }
    try {
        $max = 1MB
        if ($script:Kit -and $script:Kit.logMaxBytes) { $max = [int64]$script:Kit.logMaxBytes }
        if ((Test-Path -LiteralPath $script:LogPath) -and ((Get-Item -LiteralPath $script:LogPath).Length -gt $max)) {
            Move-Item -LiteralPath $script:LogPath -Destination "$($script:LogPath).old" -Force
        }
        Add-Content -LiteralPath $script:LogPath -Value $line -Encoding UTF8
    } catch { }
}

# Log only when the observed signature changed, so a per-minute guard stays quiet.
function Write-KitState {
    param([Parameter(Mandatory = $true)][string]$Signature)
    $file = Join-Path $script:StateDir ("{0}.state" -f $script:ScopeTag)
    $prev = ''
    if (Test-Path -LiteralPath $file) {
        try { $prev = (Get-Content -LiteralPath $file -Raw -Encoding UTF8).Trim() } catch { }
    }
    if ($prev -ne $Signature) {
        Write-KitLog -Message ("state: {0}" -f $Signature)
        try { Set-Content -LiteralPath $file -Value $Signature -Encoding UTF8 } catch { }
    }
}

function Get-KitStamp {
    param([Parameter(Mandatory = $true)][string]$Name)
    $file = Join-Path $script:StateDir $Name
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    try { return [datetime]::Parse((Get-Content -LiteralPath $file -Raw -Encoding UTF8).Trim()) } catch { return $null }
}

function Set-KitStamp {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [datetime]$At = (Get-Date)
    )
    $file = Join-Path $script:StateDir $Name
    try { Set-Content -LiteralPath $file -Value $At.ToString('o') -Encoding UTF8 } catch { }
}

function Remove-KitStamp {
    param([Parameter(Mandatory = $true)][string]$Name)
    $file = Join-Path $script:StateDir $Name
    if (Test-Path -LiteralPath $file) {
        Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
        return $true
    }
    return $false
}

# Runs a native command and returns exit code + output. Needed because with
# $ErrorActionPreference = 'Stop' any stderr from a native command (even a
# harmless one) becomes a terminating NativeCommandError.
function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$Exe,
        [string[]]$Arguments = @()
    )
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = & $Exe @Arguments 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    return [pscustomobject]@{
        Code   = $code
        Output = (($out | Out-String).Trim() -replace '\s+', ' ')
    }
}

function Test-IsElevated {
    try {
        $id = [Security.Principal.WindowsIdentity]::GetCurrent()
        $pr = New-Object Security.Principal.WindowsPrincipal($id)
        return $pr.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch { return $false }
}

# Finds the adapter described by a config "match" block. Never matches on the
# display alias: aliases get renamed (Ethernet / Ethernet 4 / WLAN 2 ...).
function Resolve-NicBinding {
    param([Parameter(Mandatory = $true)]$Match)
    $all = @(Get-NetAdapter -ErrorAction SilentlyContinue)
    if ($all.Count -eq 0) { return $null }
    $hit = @($all | Where-Object {
            $ok = $true
            if ($Match.mediaType) { $ok = $ok -and ($_.PhysicalMediaType -match $Match.mediaType) }
            if ($Match.interfaceDescription) { $ok = $ok -and ($_.InterfaceDescription -match $Match.interfaceDescription) }
            $ok
        })
    if ($hit.Count -eq 0) { return $null }
    $up = @($hit | Where-Object { $_.Status -eq 'Up' })
    if ($up.Count -gt 0) { return $up[0] }
    return $hit[0]
}

function ConvertTo-RouteMask {
    param([Parameter(Mandatory = $true)][int]$Bits)
    $maskInt = if ($Bits -eq 0) { [uint32]0 } else { ([uint32]4294967295 -shl (32 - $Bits)) -band [uint32]4294967295 }
    return ('{0}.{1}.{2}.{3}' -f (($maskInt -shr 24) -band 255), (($maskInt -shr 16) -band 255), (($maskInt -shr 8) -band 255), ($maskInt -band 255))
}

# 192.168.68.0/16 and 192.168.0.0/16 are the same prefix; the routing table
# stores both shapes, so normalize before comparing or de-duplicating.
function ConvertTo-NormalizedCidr {
    param([Parameter(Mandatory = $true)][string]$Prefix)
    $parts = $Prefix -split '/'
    if ($parts.Count -ne 2) { return $Prefix }
    $bits = [int]$parts[1]
    $b = [System.Net.IPAddress]::Parse($parts[0]).GetAddressBytes()
    $ipInt = ([uint32]$b[0] -shl 24) -bor ([uint32]$b[1] -shl 16) -bor ([uint32]$b[2] -shl 8) -bor [uint32]$b[3]
    $maskInt = if ($bits -eq 0) { [uint32]0 } else { ([uint32]4294967295 -shl (32 - $bits)) -band [uint32]4294967295 }
    $net = $ipInt -band $maskInt
    return ('{0}.{1}.{2}.{3}/{4}' -f (($net -shr 24) -band 255), (($net -shr 16) -band 255), (($net -shr 8) -band 255), ($net -band 255), $bits)
}

# Is the uplink adapter a usable internet exit right now?
# Usable = link up + a real (non link-local) IPv4 address + a default route of
# its own. An adapter that is up but has not finished 802.1X / DHCP does not
# count, otherwise the corporate NIC would be blocked while the uplink is
# actually unable to carry traffic.
function Test-UplinkState {
    param([Parameter(Mandatory = $true)]$UplinkCfg)
    $result = [pscustomobject]@{
        Ok      = $false
        Nic     = $null
        Ip      = $null
        Gateway = $null
        Reason  = 'absent'
    }
    $nic = Resolve-NicBinding -Match $UplinkCfg.match
    if (-not $nic) { return $result }
    $result.Nic = $nic
    if ($nic.Status -ne 'Up') {
        $result.Reason = "status=$($nic.Status)"
        return $result
    }

    $u = $UplinkCfg.usability
    $exclude = @('169.254.')
    if ($u -and $u.excludeIpPrefixes) { $exclude = @($u.excludeIpPrefixes) }
    $needAddr = $true
    if ($u -and ($null -ne $u.needAddress)) { $needAddr = [bool]$u.needAddress }
    $addrs = @(Get-NetIPAddress -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $ip = $_.IPAddress
            $bad = $false
            foreach ($p in $exclude) { if ($ip.StartsWith($p)) { $bad = $true } }
            -not $bad
        })
    $addr = $addrs | Select-Object -First 1
    if ($needAddr -and -not $addr) {
        $result.Reason = 'no-usable-address'
        return $result
    }
    if ($addr) { $result.Ip = $addr.IPAddress }

    $needDef = $true
    if ($u -and ($null -ne $u.needDefaultRoute)) { $needDef = [bool]$u.needDefaultRoute }
    $gw = Get-NetRoute -InterfaceIndex $nic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($needDef -and -not $gw) {
        $result.Reason = 'no-default-route'
        return $result
    }
    if ($gw) { $result.Gateway = $gw.NextHop }

    $result.Ok = $true
    $result.Reason = 'usable'
    return $result
}

# Bring the uplink (Wi-Fi) back when it is down. This folds the old
# NetWatchdog\WiFiAutoConnect behaviour into the per-minute guard: instead of a
# separate 5-minute task running net-copy.bat, the network guard itself tries to
# reconnect the uplink whenever Test-UplinkState says it is not usable.
#
# Returns the state freshly re-tested after a repair attempt (or the input state
# unchanged when no reconnect config is present / nothing was done). It only
# writes a log line when it actually acts, so a healthy per-minute run stays quiet.
function Invoke-UplinkReconnect {
    param(
        [Parameter(Mandatory = $true)]$UplinkCfg,
        [Parameter(Mandatory = $true)]$State
    )
    $rc = $UplinkCfg.reconnect
    if (-not $rc -or ($rc.enabled -eq $false)) { return $State }
    if ($State.Ok) { return $State }
    if (-not $State.Nic) { return $State }

    $cooldown = 2
    if ($null -ne $rc.cooldownMinutes) { $cooldown = [int]$rc.cooldownMinutes }
    $last = Get-KitStamp -Name 'wifi.reconnect'
    $due = (-not $last) -or (((Get-Date) - $last).TotalMinutes -ge $cooldown)

    $nic = $State.Nic
    $ifaceName = $nic.Name
    if ($rc.interfaceName) { $ifaceName = [string]$rc.interfaceName }

    # Adapter disabled at the OS level: re-enable it, then let the next cycle connect.
    if ($nic.Status -eq 'Disabled' -or $nic.Status -eq 'Not Present') {
        if ($rc.enableIfDisabled -ne $false -and $due) {
            try {
                Enable-NetAdapter -Name $nic.Name -Confirm:$false -ErrorAction Stop
                Write-KitLog -Message ("wifi reconnect: enabled adapter '{0}' (was {1})" -f $nic.Name, $nic.Status)
            } catch {
                Write-KitLog -Message ("wifi reconnect: enable '{0}' FAILED: {1}" -f $nic.Name, $_.Exception.Message)
            }
            Set-KitStamp -Name 'wifi.reconnect'
        }
        return (Test-UplinkState -UplinkCfg $UplinkCfg)
    }

    # Adapter up but no usable address/default route: issue an explicit SSID join.
    if ($due -and $rc.ssid) {
        $na = @('wlan', 'connect', ('name=' + [string]$rc.ssid))
        $na += ('interface=' + $ifaceName)
        $r = Invoke-Native 'netsh.exe' $na
        if ($r.Code -eq 0) {
            # Short settle so a fast association is captured on this same cycle,
            # but never block the guard for long.
            Start-Sleep -Seconds 3
            $after = Test-UplinkState -UplinkCfg $UplinkCfg
            if ($after.Ok) {
                Write-KitLog -Message ("wifi reconnect: joined '{0}' on '{1}' ({2})" -f $rc.ssid, $ifaceName, $after.Ip)
            } else {
                Write-KitLog -Message ("wifi reconnect: issued join '{0}' on '{1}' (still {2})" -f $rc.ssid, $ifaceName, $after.Reason)
            }
            Set-KitStamp -Name 'wifi.reconnect'
            return $after
        } else {
            Write-KitLog -Message ("wifi reconnect: join '{0}' on '{1}' FAILED (netsh exit {2}) {3}" -f $rc.ssid, $ifaceName, $r.Code, $r.Output)
            Set-KitStamp -Name 'wifi.reconnect'
        }
        return (Test-UplinkState -UplinkCfg $UplinkCfg)
    }

    return $State
}

function Test-TcpPort {
    param(
        [Parameter(Mandatory = $true)][string]$ComputerName,
        [Parameter(Mandatory = $true)][int]$Port,
        [int]$TimeoutMs = 1200
    )
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($ComputerName, $Port, $null, $null)
        $done = $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)
        if ($done -and $client.Connected) {
            $client.EndConnect($iar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        try { $client.Close() } catch { }
    }
}

function Get-PortConnections {
    param([Parameter(Mandatory = $true)][int]$Port)
    return @(Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalPort -eq $Port -or $_.RemotePort -eq $Port })
}

# Task Scheduler via schtasks.exe for anything that must never block:
# Unregister-ScheduledTask has been observed to hang for minutes when the task
# it removes is running (it waits for the running instance), while
# schtasks /delete kills the instance and returns immediately.
function Test-KitTaskExists {
    param([Parameter(Mandatory = $true)][string]$TaskName)
    $r = Invoke-Native 'schtasks.exe' @('/query', '/tn', $TaskName)
    return ($r.Code -eq 0)
}

function Remove-KitTask {
    param([Parameter(Mandatory = $true)][string]$TaskName)
    $r = Invoke-Native 'schtasks.exe' @('/delete', '/tn', $TaskName, '/f')
    return [pscustomobject]@{
        Code    = $r.Code
        Output  = $r.Output
        Removed = -not (Test-KitTaskExists -TaskName $TaskName)
    }
}

function Start-KitTask {
    param([Parameter(Mandatory = $true)][string]$TaskName)
    return (Invoke-Native 'schtasks.exe' @('/run', '/tn', $TaskName))
}

# Read-only task inspection with a hard timeout. The CIM cmdlets behind
# Get-ScheduledTask can block indefinitely on a task that is running, which
# would freeze a health check; a job plus Wait-Job cannot.
function Get-KitTaskInfoSafe {
    param(
        [Parameter(Mandatory = $true)][string]$TaskName,
        [int]$TimeoutSec = 8
    )
    $job = $null
    try {
        $job = Start-Job -ScriptBlock {
            param($n)
            $t = Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue
            $i = $null
            if ($t) { $i = Get-ScheduledTaskInfo -TaskName $n -ErrorAction SilentlyContinue }
            [pscustomobject]@{ Task = $t; Info = $i }
        } -ArgumentList $TaskName
        if (-not (Wait-Job -Job $job -Timeout $TimeoutSec)) {
            return [pscustomobject]@{ Ok = $false; TimedOut = $true; Task = $null; Info = $null }
        }
        $r = Receive-Job -Job $job
        return [pscustomobject]@{ Ok = $true; TimedOut = $false; Task = $r.Task; Info = $r.Info }
    } catch {
        return [pscustomobject]@{ Ok = $false; TimedOut = $false; Task = $null; Info = $null }
    } finally {
        if ($job) { Remove-Job -Job $job -Force -ErrorAction SilentlyContinue }
    }
}

function Get-KitTaskName {
    param([Parameter(Mandatory = $true)][ValidateSet('network', 'session')][string]$Kind)
    $prefix = 'NetSwitch'
    if ($script:Kit -and $script:Kit.taskPrefix) { $prefix = $script:Kit.taskPrefix }
    if ($Kind -eq 'network') { return "$prefix-Network" }
    return "$prefix-Session"
}

function Get-WifiOrUplinkLabel {
    param($State)
    if (-not $State.Nic) { return 'absent' }
    if ($State.Ip) { return ('{0}/{1}' -f $State.Nic.Name, $State.Ip) }
    return ('{0}/{1}' -f $State.Nic.Name, $State.Reason)
}
