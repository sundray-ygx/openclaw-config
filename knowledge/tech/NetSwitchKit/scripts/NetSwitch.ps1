# NetSwitch - one PC, two uplinks, zero manual switching.
#
#   One keyboard/mouse shared across two PCs (Mouse without Borders) and one
#   master PC whose two NICs must split the world: internet through the uplink
#   adapter, the corporate network through the corporate adapter - and survive
#   the uplink dropping out, the corporate USB NIC flapping, and modern standby.
#
# Every machine-specific fact lives in config\netswitch.json. This file is the
# portable logic: probe / status / apply / install / uninstall / test.
#
#   NetSwitch.ps1 probe                     what this machine looks like + config stub
#   NetSwitch.ps1 status                    health table, exit 0=OK 1=WARN 2=BROKEN
#   NetSwitch.ps1 apply -Scope network      enforce routes/metrics (task: 1/min, SYSTEM)
#   NetSwitch.ps1 apply -Scope session      keep MWB user process alive (task: 1/min, user)
#   NetSwitch.ps1 install                   elevated: hardening + tasks + legacy migration
#   NetSwitch.ps1 uninstall                 elevated: remove tasks, restore system defaults
#   NetSwitch.ps1 test -Scenario uplink-down  elevated drill of the takeover branch
#
# ASCII-only on purpose: PowerShell 5.1 decodes BOM-less script files with the
# ANSI code page, so non-ASCII literals here would be a mojibake hazard.
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('probe', 'status', 'apply', 'install', 'uninstall', 'test', 'help')]
    [string]$Verb = 'help',

    [ValidateSet('network', 'session', 'all')]
    [string]$Scope = 'all',

    [ValidateSet('uplink-down')]
    [string]$Scenario,

    [switch]$Yes,

    [string]$OutFile,

    [string]$Machine,

    [int]$GraceOverrideMinutes = -1
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\NetSwitch.Common.ps1')

# ------------------------------- console output -------------------------------
$script:Broken = 0
$script:Warn = 0

function Write-Check {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][ValidateSet('OK', 'WARN', 'FAIL', 'INFO', 'SKIP')][string]$State,
        [string]$Detail = ''
    )
    switch ($State) {
        'WARN' { $script:Warn++ }
        'FAIL' { $script:Broken++ }
    }
    Write-Host ('  {0,-16} {1,-5} {2}' -f $Name, $State, $Detail)
}

function Write-Head {
    param([string]$Text)
    Write-Host ''
    Write-Host ("== $Text ==")
}

# -------------------------------- probe ---------------------------------------
function Invoke-Probe {
    $c = $script:Cfg
    $name = $env:COMPUTERNAME
    if ($Machine) { $name = $Machine }
    $notes = @()

    Write-Host ("NetSwitch probe  |  machine {0}  |  {1}" -f $name, (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
    Write-Host ("os {0}  ps {1}  elevated {2}" -f (Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption,
        $PSVersionTable.PSVersion, (Test-IsElevated))

    $adapters = @(Get-NetAdapter -ErrorAction SilentlyContinue | Sort-Object ifIndex)

    Write-Head 'adapters'
    Write-Host ('  {0,-7} {1,-8} {2,-16} {3,-24} {4}' -f 'ifIndex', 'status', 'mediaType', 'ipv4', 'interfaceDescription')
    foreach ($a in $adapters) {
        $addr = @(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)
        $ip = ($addr | ForEach-Object { '{0}/{1}' -f $_.IPAddress, $_.PrefixLength }) -join ','
        Write-Host ('  {0,-7} {1,-8} {2,-16} {3,-24} {4}' -f $a.ifIndex, $a.Status, $a.PhysicalMediaType, $ip, $a.InterfaceDescription)
    }

    Write-Head 'IPv4 properties'
    foreach ($i in Get-NetIPInterface -AddressFamily IPv4 -ErrorAction SilentlyContinue | Sort-Object ifIndex) {
        if ($i.ifIndex -lt 4) { continue }
        $gw = @(Get-NetRoute -InterfaceIndex $i.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
            ForEach-Object { '{0}/{1}' -f $_.NextHop, $_.RouteMetric })
        Write-Host ('  ifIndex {0,-4} {1,-26} metric={2,-4} automatic={3,-8} ignoreDefaultRoutes={4,-8} default={5}' -f `
                $i.ifIndex, $i.InterfaceAlias, $i.InterfaceMetric, ($i.AutomaticMetric -replace ' ', ''),
            ($i.IgnoreDefaultRoutes -replace ' ', ''), ($gw -join ','))
    }

    Write-Head 'persistent routes'
    $persist = @(Get-NetRoute -AddressFamily IPv4 -PolicyStore PersistentStore -ErrorAction SilentlyContinue |
        Sort-Object DestinationPrefix)
    if ($persist.Count -eq 0) { Write-Host '  (none)' }
    $norm = @{}
    foreach ($r in $persist) {
        $n = ConvertTo-NormalizedCidr -Prefix $r.DestinationPrefix
        $dup = ''
        if ($norm.ContainsKey($n)) {
            $dup = '  (same prefix as ' + $norm[$n] + ')'
            $notes += ("persistent route '$($r.DestinationPrefix) -> $($r.NextHop)' and '$($norm[$n])' are the same prefix - one of them can be deleted")
        } else {
            $norm[$n] = '{0} -> {1}' -f $r.DestinationPrefix, $r.NextHop
        }
        Write-Host ('  {0,-20} -> {1,-16} metric {2}  ifIndex {3}{4}' -f $r.DestinationPrefix, $r.NextHop, $r.RouteMetric, $r.InterfaceIndex, $dup)
    }

    Write-Head 'USB power-off capable hubs (power management candidates)'
    $hubs = @(Get-PnpDevice -ErrorAction SilentlyContinue |
        Where-Object { $_.InstanceId -match '^USB\\' -and $_.InstanceId -match 'HUB|VID_05E3' -and $_.Status -eq 'OK' })
    foreach ($h in $hubs) {
        $p = @(Get-CimInstance -Namespace root\wmi -ClassName MSPower_DeviceEnable -ErrorAction SilentlyContinue |
            Where-Object { $_.InstanceName -like "$($h.InstanceId)*" } | Select-Object -First 1)
        $en = if ($p.Count -gt 0) { $p[0].Enable } else { 'n/a' }
        Write-Host ('  allowPowerOff={0,-6} {1}' -f $en, $h.InstanceId)
    }

    Write-Head 'input sharing'
    $is = $null
    $sel = Select-MachineConfig -Config $c -Name $name
    if ($sel.Found) { $is = $sel.Section.inputSharing }
    if ($is -and $is.tool -ne 'none') {
        $svc = Get-Service -Name $is.service -ErrorAction SilentlyContinue
        $procs = @(Get-Process -Name $is.process -ErrorAction SilentlyContinue)
        $conns = @(Get-PortConnections -Port ([int]$is.port))
        Write-Host ('  service {0} = {1} (startType {2})' -f $is.service, $(if ($svc) { $svc.Status } else { 'absent' }), $(if ($svc) { $svc.StartType } else { '' }))
        Write-Host ('  process {0} = {1} instance(s)' -f $is.process, $procs.Count)
        Write-Host ('  port {0} established = {1}' -f $is.port, $conns.Count)
        foreach ($cn in $conns) {
            Write-Host ('    {0}:{1} -> {2}:{3}' -f $cn.LocalAddress, $cn.LocalPort, $cn.RemoteAddress, $cn.RemotePort)
        }
        Write-Host ('  exe exists = {0}  {1}' -f (Test-Path -LiteralPath $is.exePath), $is.exePath)
    } else {
        Write-Host '  (not configured for this machine)'
    }

    # ---------------------------- config stub ----------------------------
    $defs = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue)
    $best = $null
    $bestScore = [int]::MaxValue
    foreach ($d in $defs) {
        $ifc = Get-NetIPInterface -InterfaceIndex $d.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
        if (-not $ifc) { continue }
        $score = [int]$ifc.InterfaceMetric + [int]$d.RouteMetric
        if ($score -lt $bestScore) { $bestScore = $score; $best = $d }
    }

    $up = @($adapters | Where-Object { $_.Status -eq 'Up' } | ForEach-Object {
            $a = $_
            $addr = @(Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                Where-Object { $_.IPAddress -notlike '169.254.*' })
            if ($addr.Count -gt 0) {
                [pscustomobject]@{ Nic = $a; Ip = $addr[0] }
            }
        })

    $uplinkRow = $null
    if ($best) { $uplinkRow = $up | Where-Object { $_.Nic.ifIndex -eq $best.InterfaceIndex } | Select-Object -First 1 }
    if (-not $uplinkRow) { $uplinkRow = $up | Where-Object { $_.Nic.PhysicalMediaType -match '802\.11' } | Select-Object -First 1 }
    if (-not $uplinkRow -and $up.Count -gt 0) { $uplinkRow = $up[0] }

    $corpRow = $up | Where-Object { -not $uplinkRow -or $_.Nic.ifIndex -ne $uplinkRow.Nic.ifIndex } | ForEach-Object {
        $score = 0
        if ($_.Nic.InterfaceDescription -match 'ASIX|AX88772|AX88179|USB') { $score += 10 }
        if ($_.Nic.PhysicalMediaType -notmatch '802\.11') { $score += 5 }
        [pscustomobject]@{ Row = $_; Score = $score }
    } | Sort-Object Score -Descending | Select-Object -First 1
    if ($corpRow) { $corpRow = $corpRow.Row }

    # Readable, paste-safe regex: escape metacharacters, keep spaces/# literal and
    # drop the trailing " #2" so a re-enumerated adapter still matches.
    $toPattern = {
        param([string]$Desc)
        $d = $Desc -replace '\s+#\d+$', ''
        return ([regex]::Escape($d) -replace '\\ ', ' ' -replace '\\#', '#')
    }

    $uplinkMatch = [ordered]@{}
    if ($uplinkRow) {
        if ($uplinkRow.Nic.PhysicalMediaType -match '802\.11') { $uplinkMatch['mediaType'] = '802\.11' }
        $uplinkMatch['interfaceDescription'] = & $toPattern $uplinkRow.Nic.InterfaceDescription
    } else {
        $uplinkMatch['interfaceDescription'] = 'Wi-Fi|Wireless'
        $notes += 'uplink adapter not detected - edit the match block'
    }

    $corpMatch = [ordered]@{}
    $corpGateway = ''
    $corpPrefix = ''
    $corpRoutes = @()
    if ($corpRow) {
        $corpMatch['interfaceDescription'] = & $toPattern $corpRow.Nic.InterfaceDescription
        $octets = $corpRow.Ip.IPAddress -split '\.'
        $corpPrefix = '{0}.{1}.{2}.' -f $octets[0], $octets[1], $octets[2]
        $gwRoute = Get-NetRoute -InterfaceIndex $corpRow.Nic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($gwRoute) {
            $corpGateway = $gwRoute.NextHop
        } else {
            $corpGateway = '{0}.{1}.{2}.1' -f $octets[0], $octets[1], $octets[2]
            $notes += "corporate gateway guessed as $corpGateway (no default route on that NIC) - verify"
        }
        $corpRoutes = @($persist | Where-Object { $_.NextHop -eq $corpGateway } |
            ForEach-Object { ConvertTo-NormalizedCidr -Prefix $_.DestinationPrefix } |
            Sort-Object -Unique)
        if ($corpRoutes.Count -eq 0) { $notes += 'no persistent corporate routes found for that gateway - fill "routes" by hand' }
    } else {
        $corpMatch['interfaceDescription'] = 'ASIX|AX88772|AX88179'
        $notes += 'corporate adapter not detected - edit the match block'
    }

    $stub = [ordered]@{
        displayName = $name
        role        = 'master'
        uplink      = [ordered]@{
            description = 'internet exit'
            match       = $uplinkMatch
            usability   = [ordered]@{ needAddress = $true; needDefaultRoute = $true; excludeIpPrefixes = @('169.254.') }
        }
        corporate   = [ordered]@{
            description     = 'corporate exit'
            match           = $corpMatch
            addressPrefix   = $corpPrefix
            gateway         = $corpGateway
            interfaceMetric = 10
            forbidDefaultRoute = $true
            takeover        = [ordered]@{ enabled = $true; graceMinutes = 3 }
            routes          = @($corpRoutes)
        }
        inputSharing = [ordered]@{
            tool        = 'MouseWithoutBorders'
            peerAddress = '192.168.168.3'
            port        = 15101
            service     = 'MouseWithoutBordersSvc'
            process     = 'MouseWithoutBorders'
            exePath     = 'C:\Program Files (x86)\Microsoft Garage\Mouse without Borders\MouseWithoutBorders.exe'
            watchService = $true
            serviceCooldownMinutes = 10
            watchProcess = $true
            restartDeadSession = $true
            processCooldownMinutes = 15
        }
        powerHardening = [ordered]@{ enabled = $true }
    }
    $json = $stub | ConvertTo-Json -Depth 8

    Write-Head ("suggested config section for machines.{0}" -f $name)
    Write-Host $json
    if ($notes.Count -gt 0) {
        Write-Host ''
        Write-Host 'notes:'
        foreach ($n in $notes) { Write-Host "  - $n" }
    }
    if ($OutFile) {
        $dir = Split-Path -Parent $OutFile
        if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        Set-Content -LiteralPath $OutFile -Value $json -Encoding UTF8
        Write-Host ("written: {0}" -f $OutFile)
    }
    Write-Host ''
    Write-Host 'paste it under "machines" in config\netswitch.json, edit the match blocks if needed, then run: NetSwitch.ps1 install'
}

# -------------------------------- status --------------------------------------
function Invoke-Status {
    Write-Host ("NetSwitch status  |  {0}  |  {1}" -f $env:COMPUTERNAME, (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
    Write-Host ("config {0}" -f $script:ConfigPath)

    $sel = Select-MachineConfig -Config $script:Cfg -Name $env:COMPUTERNAME
    if (-not $sel.Found) {
        Write-Head 'config'
        Write-Check 'machine section' 'FAIL' ("'{0}' not found. Available: {1}. Run: NetSwitch.ps1 probe" -f `
                $env:COMPUTERNAME, (($sel.Names -join ', ') -replace '^$', '(none)'))
        return 2
    }
    $m = $sel.Section
    Write-Head ("machine {0}  role {1}" -f $sel.Name, $m.role)

    $isElevated = Test-IsElevated

    # ---- corporate NIC ----
    $corp = $null
    if ($m.corporate) { $corp = Resolve-NicBinding -Match $m.corporate.match }
    if (-not $m.corporate) {
        Write-Check 'corporate' 'SKIP' 'not configured (peer or uplink-only machine)'
    } elseif (-not $corp) {
        Write-Check 'corporate NIC' 'FAIL' ('not found by match: {0}' -f ($m.corporate.match | ConvertTo-Json -Compress))
    } else {
        $caddr = Get-NetIPAddress -InterfaceIndex $corp.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress.StartsWith($m.corporate.addressPrefix) } | Select-Object -First 1
        if ($corp.Status -ne 'Up') {
            Write-Check 'corporate NIC' 'WARN' ("{0} status={1}" -f $corp.InterfaceDescription, $corp.Status)
        } elseif (-not $caddr) {
            Write-Check 'corporate NIC' 'WARN' ("{0} up but no address on {1}" -f $corp.InterfaceDescription, $m.corporate.addressPrefix)
        } else {
            Write-Check 'corporate NIC' 'OK' ("{0}  {1}  ifIndex {2}" -f $corp.InterfaceDescription, $caddr.IPAddress, $corp.ifIndex)
        }

        # ---- uplink ----
        $up = $null
        if ($m.uplink) { $up = Test-UplinkState -UplinkCfg $m.uplink }
        if (-not $up -or -not $up.Nic) {
            Write-Check 'uplink' 'FAIL' 'not found by match'
        } elseif ($up.Ok) {
            Write-Check 'uplink' 'OK' ("{0}  {1}  default -> {2}" -f $up.Nic.Name, $up.Ip, $up.Gateway)
        } else {
            Write-Check 'uplink' 'WARN' ("{0} not usable: {1}" -f $up.Nic.Name, $up.Reason)
        }

        # ---- wifi auto-connect (folded-in old WiFiAutoConnect task) ----
        $rc = if ($m.uplink) { $m.uplink.reconnect } else { $null }
        if ($rc -and ($rc.enabled -ne $false)) {
            $lastRc = Get-KitStamp -Name 'wifi.reconnect'
            $lastText = if ($lastRc) { "{0} min ago" -f [int]((Get-Date) - $lastRc).TotalMinutes } else { 'never' }
            if ($up -and $up.Ok) {
                Write-Check 'wifi auto-connect' 'OK' ("enabled (ssid {0}), last attempt {1}" -f $rc.ssid, $lastText)
            } else {
                Write-Check 'wifi auto-connect' 'WARN' ("enabled (ssid {0}), uplink unusable - guard will reconnect on next cycle, last attempt {1}" -f $rc.ssid, $lastText)
            }
        } else {
            Write-Check 'wifi auto-connect' 'SKIP' 'not configured'
        }

        # ---- interface policy ----
        $ifc = Get-NetIPInterface -InterfaceIndex $corp.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
        if ($ifc) {
            $wantMetric = [int]$m.corporate.interfaceMetric
            if ($m.corporate.interfaceMetric -and ($ifc.AutomaticMetric -ne 'Disabled' -or [int]$ifc.InterfaceMetric -ne $wantMetric)) {
                Write-Check 'metric' 'WARN' ("{0}/{1}, want {2}/Disabled" -f $ifc.InterfaceMetric, $ifc.AutomaticMetric, $wantMetric)
            } else {
                Write-Check 'metric' 'OK' ("{0}/{1}" -f $ifc.InterfaceMetric, $ifc.AutomaticMetric)
            }
        }

        # ---- default route ownership ----
        $takeoverStamp = Get-KitStamp -Name 'uplink.down'
        $graceMinutes = 3
        if ($m.corporate.takeover -and $m.corporate.takeover.graceMinutes) { $graceMinutes = [int]$m.corporate.takeover.graceMinutes }
        $takeoverOn = $true
        if ($m.corporate.takeover -and ($null -ne $m.corporate.takeover.enabled)) { $takeoverOn = [bool]$m.corporate.takeover.enabled }

        if ($m.corporate.forbidDefaultRoute -ne $false -and $ifc) {
            $corpDefaults = @(Get-NetRoute -InterfaceIndex $corp.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
            if ($up -and $up.Ok) {
                if ($ifc.IgnoreDefaultRoutes -ne 'Enabled' -or $corpDefaults.Count -gt 0) {
                    Write-Check 'default isolate' 'FAIL' ("IgnoreDefaultRoutes={0}, corporate default routes={1}" -f $ifc.IgnoreDefaultRoutes, $corpDefaults.Count)
                } else {
                    Write-Check 'default isolate' 'OK' 'IgnoreDefaultRoutes=Enabled, corporate has no default route'
                }
            } else {
                $age = if ($takeoverStamp) { [math]::Round(((Get-Date) - $takeoverStamp).TotalMinutes, 1) } else { 0 }
                if ($takeoverOn -and $age -ge $graceMinutes) {
                    if ($ifc.IgnoreDefaultRoutes -eq 'Disabled' -and $corpDefaults.Count -gt 0) {
                        Write-Check 'takeover' 'OK' ("uplink down {0} min -> corporate carries the default route ({1})" -f $age, $corpDefaults[0].NextHop)
                    } else {
                        Write-Check 'takeover' 'WARN' ("uplink down {0} min but takeover not in place (ignoreDefaultRoutes={1}, routes={2})" -f $age, $ifc.IgnoreDefaultRoutes, $corpDefaults.Count)
                    }
                } else {
                    Write-Check 'takeover' 'OK' ("uplink down {0} min, inside grace {1} min" -f $age, $graceMinutes)
                }
            }
        }

        # ---- corporate routes ----
        if ($m.corporate.routes) {
            $want = @($m.corporate.routes)
            $gw = $m.corporate.gateway
            $have = @($want | Where-Object {
                    $probe = $_
                    @(Get-NetRoute -DestinationPrefix $probe -ErrorAction SilentlyContinue |
                        Where-Object { $_.InterfaceIndex -eq $corp.ifIndex -and $_.NextHop -eq $gw }).Count -gt 0
                })
            if ($have.Count -eq $want.Count) {
                Write-Check 'corporate routes' 'OK' ("{0}/{1} via {2}" -f $have.Count, $want.Count, $gw)
            } else {
                $miss = @($want | Where-Object { $have -notcontains $_ })
                Write-Check 'corporate routes' 'FAIL' ("{0}/{1} via {2}; missing {3}" -f $have.Count, $want.Count, $gw, ($miss -join ','))
            }
        }
    }

    # ---- heartbeat ----
    foreach ($kind in 'network', 'session') {
        $hb = Get-KitStamp -Name "$kind.heartbeat"
        if (-not $hb) {
            if ($isElevated) { Write-Check "$kind guard" 'FAIL' 'no heartbeat - task never ran (install?)' }
            else { Write-Check "$kind guard" 'INFO' 'no heartbeat yet' }
            continue
        }
        $ageMin = [math]::Round(((Get-Date) - $hb).TotalMinutes, 1)
        if ($ageMin -le 3) {
            Write-Check "$kind guard" 'OK' ("heartbeat {0} min ago" -f $ageMin)
        } else {
            Write-Check "$kind guard" 'FAIL' ("heartbeat {0} min ago - guard not running" -f $ageMin)
        }
    }

    # ---- scheduled tasks ----
    # The heartbeat above is the real liveness signal; this block only adds the
    # task's own state. It runs inside a timeout because the CIM cmdlets can block
    # on a task that is running, and a health check must never hang.
    foreach ($kind in 'network', 'session') {
        $taskName = Get-KitTaskName -Kind $kind
        $ti = Get-KitTaskInfoSafe -TaskName $taskName -TimeoutSec 8
        if ($ti.TimedOut) {
            Write-Check "task $kind" 'INFO' "$taskName query timed out (task is running) - heartbeat is the source of truth"
            continue
        }
        if (-not $ti.Task) {
            if ($isElevated) {
                Write-Check "task $kind" 'FAIL' "$taskName not registered"
            } else {
                Write-Check "task $kind" 'SKIP' "$taskName not visible without elevation"
            }
            continue
        }
        $detail = "$taskName state=$($ti.Task.State)"
        if ($ti.Info) { $detail += " lastRun=$($ti.Info.LastRunTime) lastResult=$($ti.Info.LastTaskResult)" }
        if ($ti.Task.State -eq 'Disabled') { Write-Check "task $kind" 'FAIL' $detail }
        elseif ($ti.Info -and $ti.Info.LastTaskResult -ne 0 -and $ti.Info.LastTaskResult -ne 267009) {
            Write-Check "task $kind" 'WARN' $detail
        } else { Write-Check "task $kind" 'OK' $detail }
    }

    # ---- power hardening ----
    $ph = $m.powerHardening
    if ($ph -and $ph.enabled) {
        if ($ph.usbNoPowerOff) {
            $bad = @()
            foreach ($t in @($ph.usbNoPowerOff)) {
                $inst = Get-CimInstance -Namespace root\wmi -ClassName MSPower_DeviceEnable -ErrorAction SilentlyContinue |
                    Where-Object { $_.InstanceName -like "$t*" } | Select-Object -First 1
                if (-not $inst) { continue }
                if ($inst.Enable) { $bad += $t }
            }
            if ($bad.Count -eq 0) { Write-Check 'usb power-off' 'OK' 'no listed hub allows power-off' }
            else { Write-Check 'usb power-off' 'WARN' ("{0} hub(s) still allow power-off - run install to re-apply" -f $bad.Count) }
        }
        if ($ph.serviceRecovery -and $ph.serviceRecovery.service) {
            $svc = Get-Service -Name $ph.serviceRecovery.service -ErrorAction SilentlyContinue
            if (-not $svc) { Write-Check 'svc recovery' 'SKIP' "$($ph.serviceRecovery.service) not installed" }
            elseif ($svc.StartType -ne 'Automatic') { Write-Check 'svc recovery' 'WARN' ("startType={0}, want Automatic" -f $svc.StartType) }
            else { Write-Check 'svc recovery' 'OK' ("{0} startType=Automatic status={1}" -f $svc.Name, $svc.Status) }
        }
    }

    # ---- input sharing ----
    if ($m.inputSharing -and $m.inputSharing.tool -ne 'none') {
        $is = $m.inputSharing
        $svc = Get-Service -Name $is.service -ErrorAction SilentlyContinue
        $procs = @(Get-Process -Name $is.process -ErrorAction SilentlyContinue)
        $conns = @(Get-PortConnections -Port ([int]$is.port))
        $peerUp = $false
        if ($is.peerAddress) { $peerUp = Test-TcpPort -ComputerName $is.peerAddress -Port ([int]$is.port) }

        if ($procs.Count -eq 0) { Write-Check 'input process' 'FAIL' ("{0} not running" -f $is.process) }
        else { Write-Check 'input process' 'OK' ("{0} instance(s)" -f $procs.Count) }

        $peer = $conns | Where-Object { $_.RemotePort -eq [int]$is.port } | Select-Object -First 1
        if ($peer) {
            Write-Check 'input session' 'OK' ("{0} -> {1}:{2}" -f $peer.LocalAddress, $peer.RemoteAddress, $peer.RemotePort)
        } else {
            Write-Check 'input session' 'WARN' 'no established session (guard revives it within 15 min)'
        }

        if ($is.peerAddress) {
            if ($peerUp) { Write-Check 'peer reachable' 'OK' ("{0}:{1} tcp open" -f $is.peerAddress, $is.port) }
            else { Write-Check 'peer reachable' 'FAIL' ("{0}:{1} not reachable (is the peer PC up / on the corporate LAN?)" -f $is.peerAddress, $is.port) }
        }
        if ($svc) { Write-Check 'input service' 'OK' ("{0} {1}/{2}" -f $svc.Name, $svc.Status, $svc.StartType) }
    }

    # ---- peers from config ----
    foreach ($p in @($script:Cfg.peers)) {
        if (-not $p) { continue }
        $ok = Test-TcpPort -ComputerName $p.address -Port ([int]$p.port)
        if ($ok) { Write-Check 'peer' 'OK' ("{0} {1}:{2}" -f $p.name, $p.address, $p.port) }
        else { Write-Check 'peer' 'WARN' ("{0} {1}:{2} unreachable" -f $p.name, $p.address, $p.port) }
    }

    # ---- verdict ----
    $verdict = 'OK'
    $code = 0
    if ($script:Broken -gt 0) { $verdict = 'BROKEN'; $code = 2 }
    elseif ($script:Warn -gt 0) { $verdict = 'ATTENTION'; $code = 1 }
    Write-Host ''
    Write-Host ("verdict: {0}   (broken {1}, warn {2})" -f $verdict, $script:Broken, $script:Warn)
    Write-KitLog -Message ("status: {0} (broken {1}, warn {2})" -f $verdict, $script:Broken, $script:Warn)
    return $code
}

# ------------------------------ apply: network --------------------------------
function Invoke-ApplyNetwork {
    $m = Get-KitMachine -Name $Machine
    if ($m.role -eq 'peer') {
        Write-KitLog -Message 'role=peer: nothing to enforce on this machine'
        Set-KitStamp -Name 'network.heartbeat'
        return 0
    }
    if (-not $m.corporate) {
        Write-KitLog -Message 'no corporate section: nothing to enforce'
        Set-KitStamp -Name 'network.heartbeat'
        return 0
    }

    $cfg = $m.corporate
    $nic = Resolve-NicBinding -Match $cfg.match
    if (-not $nic) {
        Write-KitState -Signature 'corporate=absent'
        Set-KitStamp -Name 'network.heartbeat'
        return 0
    }
    if ($nic.Status -ne 'Up') {
        Write-KitState -Signature ('corporate={0};status={1}' -f $nic.InterfaceDescription, $nic.Status)
        Set-KitStamp -Name 'network.heartbeat'
        return 0
    }
    $addr = Get-NetIPAddress -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress.StartsWith($cfg.addressPrefix) } | Select-Object -First 1
    if (-not $addr) {
        Write-KitState -Signature ('corporate={0};status=Up;address=out-of-subnet' -f $nic.InterfaceDescription)
        Set-KitStamp -Name 'network.heartbeat'
        return 0
    }

    # ---- uplink usability + grace machine ----
    $up = $null
    if ($m.uplink) { $up = Test-UplinkState -UplinkCfg $m.uplink }
    # Fold the old WiFiAutoConnect task in: when the uplink is not usable, try to
    # bring it back (enable adapter / join SSID) before deciding to take over.
    if ($m.uplink -and -not ($up -and $up.Ok)) {
        $up = Invoke-UplinkReconnect -UplinkCfg $m.uplink -State $up
    }
    $upOk = [bool]($up -and $up.Ok)
    $upText = if ($up -and $up.Nic) { Get-WifiOrUplinkLabel -State $up } else { 'absent' }

    $takeoverOn = $true
    $graceMinutes = 3
    if ($cfg.takeover) {
        if ($null -ne $cfg.takeover.enabled) { $takeoverOn = [bool]$cfg.takeover.enabled }
        if ($cfg.takeover.graceMinutes) { $graceMinutes = [int]$cfg.takeover.graceMinutes }
    }
    if ($GraceOverrideMinutes -ge 0) { $graceMinutes = $GraceOverrideMinutes }

    $allowTakeover = $false
    if ($upOk) {
        if (Remove-KitStamp -Name 'uplink.down') {
            Write-KitLog -Message ('uplink usable again ({0}) -> corporate NIC is no longer an internet exit' -f $upText)
        }
    } else {
        $since = Get-KitStamp -Name 'uplink.down'
        if (-not $since) {
            $since = Get-Date
            Set-KitStamp -Name 'uplink.down' -At $since
            Write-KitLog -Message ('uplink unusable ({0}) -> grace period started' -f $upText)
        }
        $age = ((Get-Date) - $since).TotalMinutes
        $allowTakeover = $takeoverOn -and ($age -ge $graceMinutes)
        if ($allowTakeover) { $upText = '{0}/grace-expired' -f $upText }
    }

    # ---- internet-exit policy on the corporate NIC ----
    $ifcPolicy = Get-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
    $corpDefaults = @(Get-NetRoute -InterfaceIndex $nic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
    if ($cfg.forbidDefaultRoute -ne $false -and $ifcPolicy) {
        $wantIgnore = if ($allowTakeover) { 'Disabled' } else { 'Enabled' }
        if ("$($ifcPolicy.IgnoreDefaultRoutes)" -ne $wantIgnore) {
            try {
                Set-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -IgnoreDefaultRoutes $wantIgnore -ErrorAction Stop
                Write-KitLog -Message ('IgnoreDefaultRoutes -> {0} (uplink {1})' -f $wantIgnore, $upText)
            } catch {
                Write-KitLog -Message "IgnoreDefaultRoutes set FAILED: $($_.Exception.Message)"
            }
        }
        if ($wantIgnore -eq 'Enabled') {
            foreach ($r in $corpDefaults) {
                $d = Invoke-Native 'route.exe' @('delete', '0.0.0.0', 'mask', '0.0.0.0', $r.NextHop)
                $left = @(Get-NetRoute -InterfaceIndex $nic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
                if ($left.Count -eq 0) {
                    Write-KitLog -Message ('corporate default route cleared: 0.0.0.0/0 -> {0} (uplink {1})' -f $r.NextHop, $upText)
                } else {
                    Write-KitLog -Message ('corporate default route still present: 0.0.0.0/0 -> {0} (route.exe exit {1}) {2}' -f $r.NextHop, $d.Code, $d.Output)
                }
            }
        } elseif ($corpDefaults.Count -eq 0) {
            # Not persisted on purpose - the guard owns this route.
            $metric = if ($cfg.interfaceMetric) { [int]$cfg.interfaceMetric } else { 10 }
            $a = Invoke-Native 'route.exe' @('add', '0.0.0.0', 'mask', '0.0.0.0', $cfg.gateway, 'metric', "$metric")
            if ($a.Code -eq 0) {
                Write-KitLog -Message ('corporate NIC took over the default route: 0.0.0.0/0 -> {0} (uplink {1})' -f $cfg.gateway, $upText)
            } else {
                $now = @(Get-NetRoute -InterfaceIndex $nic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
                if ($now.Count -gt 0) {
                    Write-KitLog -Message ('corporate NIC took over the default route (restored by DHCP): 0.0.0.0/0 -> {0}' -f $now[0].NextHop)
                } else {
                    Write-KitLog -Message ('corporate default takeover FAILED: route.exe exit {0} {1}' -f $a.Code, $a.Output)
                }
            }
        }
    }

    # ---- interface priority ----
    if ($cfg.interfaceMetric) {
        $want = [int]$cfg.interfaceMetric
        $ifc = Get-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
        if ($ifc -and ($ifc.AutomaticMetric -ne 'Disabled' -or [int]$ifc.InterfaceMetric -ne $want)) {
            try {
                Set-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -AutomaticMetric Disabled -InterfaceMetric $want -ErrorAction Stop
                Write-KitLog -Message ('metric set to {0} (was {1}/{2})' -f $want, $ifc.InterfaceMetric, $ifc.AutomaticMetric)
            } catch {
                Write-KitLog -Message "metric set FAILED: $($_.Exception.Message)"
            }
        }
    }

    # ---- corporate routes ----
    # route.exe instead of New-NetRoute: New-NetRoute refuses prefixes that
    # overlap the adapter's own on-link subnet (a /16 around a /24 NIC).
    $routes = @()
    if ($cfg.routes) { $routes = @($cfg.routes) }
    $metricForRoute = if ($cfg.interfaceMetric) { [int]$cfg.interfaceMetric } else { 10 }
    foreach ($cidr in $routes) {
        $parts = $cidr -split '/'
        $dest = $parts[0]
        $mask = ConvertTo-RouteMask -Bits ([int]$parts[1])

        $active = @(Get-NetRoute -DestinationPrefix $cidr -ErrorAction SilentlyContinue |
            Where-Object { $_.InterfaceIndex -eq $nic.ifIndex })
        $persist = @(Get-NetRoute -DestinationPrefix $cidr -PolicyStore PersistentStore -ErrorAction SilentlyContinue)
        $activeOk = ($active.Count -eq 1) -and ($active[0].NextHop -eq $cfg.gateway) -and ([int]$active[0].RouteMetric -eq $metricForRoute)
        if ($activeOk -and $persist.Count -ge 1) { continue }

        $null = Invoke-Native 'route.exe' @('delete', $dest, 'mask', $mask)
        $r = Invoke-Native 'route.exe' @('-p', 'add', $dest, 'mask', $mask, $cfg.gateway, 'metric', "$metricForRoute")
        if ($r.Code -ne 0) {
            Write-KitLog -Message ('route FAILED: {0} (route.exe exit {1}) {2}' -f $cidr, $r.Code, $r.Output)
        } else {
            $now = @(Get-NetRoute -DestinationPrefix $cidr -ErrorAction SilentlyContinue |
                Where-Object { $_.InterfaceIndex -eq $nic.ifIndex })
            if ($now.Count -ge 1 -and $now[0].NextHop -eq $cfg.gateway) {
                Write-KitLog -Message ('route ensured: {0} -> {1} (metric {2})' -f $cidr, $cfg.gateway, $metricForRoute)
            } else {
                Write-KitLog -Message ('route VERIFY FAILED: {0} not active after add' -f $cidr)
            }
        }
    }
    if ($routes.Count -gt 0) {
        $missing = @($routes | Where-Object {
                $probe = $_
                -not (Get-NetRoute -DestinationPrefix $probe -ErrorAction SilentlyContinue |
                    Where-Object { $_.InterfaceIndex -eq $nic.ifIndex -and $_.NextHop -eq $cfg.gateway })
            })
        if ($missing.Count -gt 0) { Write-KitLog -Message ('route set incomplete: missing ' + ($missing -join ',')) }
    }

    # ---- input sharing service (SYSTEM side) ----
    if ($m.inputSharing -and $m.inputSharing.tool -ne 'none' -and $m.inputSharing.watchService) {
        $is = $m.inputSharing
        $svc = Get-Service -Name $is.service -ErrorAction SilentlyContinue
        if ($svc -and $svc.Status -ne 'Running') {
            $conns = @(Get-PortConnections -Port ([int]$is.port))
            $cooldown = 10
            if ($is.serviceCooldownMinutes) { $cooldown = [int]$is.serviceCooldownMinutes }
            $last = Get-KitStamp -Name 'service.retry'
            $due = (-not $last) -or (((Get-Date) - $last).TotalMinutes -ge $cooldown)
            if ($conns.Count -eq 0 -and $due) {
                try {
                    Start-Service -Name $is.service -ErrorAction Stop
                    Write-KitLog -Message "$($is.service) started (no live peer session)"
                } catch {
                    Write-KitLog -Message "$($is.service) start failed: $($_.Exception.Message)"
                }
                Set-KitStamp -Name 'service.retry'
            }
        }
    }

    # ---- signature ----
    $ifc = Get-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
    $metricText = if ($ifc) { $ifc.InterfaceMetric } else { '' }
    $autoText = if ($ifc) { "$($ifc.AutomaticMetric)" -replace ' ', '' } else { '' }
    $ignoreText = if ($ifc) { "$($ifc.IgnoreDefaultRoutes)" -replace ' ', '' } else { '' }
    $routeSig = (@(Get-NetRoute -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.Protocol -eq 'NetMgmt' } |
        Sort-Object DestinationPrefix |
        ForEach-Object { '{0}>{1}/{2}' -f $_.DestinationPrefix, $_.NextHop, $_.RouteMetric }) -join ',')
    $upState = if ($upOk) { 'up' } elseif ($allowTakeover) { 'down-takeover' } else { 'down-grace' }
    Write-KitState -Signature ('corporate={0};ip={1};metric={2}/{3};ignore={4};uplink={5};routes={6}' -f `
            $nic.InterfaceDescription, $addr.IPAddress, $metricText, $autoText, $ignoreText, $upState, $routeSig)

    Set-KitStamp -Name 'network.heartbeat'
    return 0
}

# ------------------------------ apply: session --------------------------------
function Invoke-ApplySession {
    $m = Get-KitMachine -Name $Machine
    if (-not $m.inputSharing -or $m.inputSharing.tool -eq 'none') {
        Write-KitLog -Message 'inputSharing not configured: nothing to do'
        Set-KitStamp -Name 'session.heartbeat'
        return 0
    }
    $is = $m.inputSharing
    if (-not $is.watchProcess) {
        Set-KitStamp -Name 'session.heartbeat'
        return 0
    }

    $exe = $is.exePath
    if (-not (Test-Path -LiteralPath $exe)) {
        $dir = Split-Path -Parent $exe
        $found = Get-ChildItem -LiteralPath $dir -Filter '*.exe' -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -ieq (Split-Path -Leaf $exe) } | Select-Object -First 1
        if ($found) { $exe = $found.FullName }
    }

    $procs = @(Get-Process -Name $is.process -ErrorAction SilentlyContinue)
    $conns = @(Get-PortConnections -Port ([int]$is.port))
    $peer = $conns | Where-Object { $_.RemotePort -eq [int]$is.port } | Select-Object -First 1

    if ($procs.Count -eq 0) {
        if (Test-Path -LiteralPath $exe) {
            Start-Process -FilePath $exe
            Write-KitLog -Message ("{0} not running -> started" -f $is.process)
        } else {
            Write-KitLog -Message ("{0} not found at {1}" -f (Split-Path -Leaf $exe), (Split-Path -Parent $exe))
        }
        Set-KitStamp -Name 'session.heartbeat'
        return 0
    }

    if ($peer -or -not $is.restartDeadSession) {
        Write-KitState -Signature ('process={0};conns={1};peer={2}' -f $procs.Count, $conns.Count, $(if ($peer) { $peer.RemoteAddress } else { 'none' }))
        Set-KitStamp -Name 'session.heartbeat'
        return 0
    }

    $cooldown = 15
    if ($is.processCooldownMinutes) { $cooldown = [int]$is.processCooldownMinutes }
    $last = Get-KitStamp -Name 'session.restart'
    if ($last -and ((Get-Date) - $last).TotalMinutes -lt $cooldown) {
        Set-KitStamp -Name 'session.heartbeat'
        return 0
    }
    try {
        $procs | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
        Start-Process -FilePath $exe
        Set-KitStamp -Name 'session.restart'
        Write-KitLog -Message ('no established peer on {0} -> {1} restarted' -f $is.port, $is.process)
    } catch {
        Write-KitLog -Message "restart failed: $($_.Exception.Message)"
    }
    Set-KitStamp -Name 'session.heartbeat'
    return 0
}

# ------------------------------ power hardening -------------------------------
function Invoke-PowerHardening {
    param([Parameter(Mandatory = $true)]$MachineCfg)

    $ph = $MachineCfg.powerHardening
    if (-not $ph -or -not $ph.enabled) {
        Write-KitLog -Message 'powerHardening disabled or not configured - skipped' -Echo
        return
    }

    foreach ($target in @($ph.usbNoPowerOff)) {
        if (-not $target) { continue }
        $inst = Get-CimInstance -Namespace root\wmi -ClassName MSPower_DeviceEnable -ErrorAction SilentlyContinue |
            Where-Object { $_.InstanceName -like "$target*" } | Select-Object -First 1
        if (-not $inst) { Write-KitLog -Message "usb power: not found $target" -Echo; continue }
        if (-not $inst.Enable) { Write-KitLog -Message "usb power: already disabled $target" -Echo; continue }
        try {
            $inst | Set-CimInstance -Property @{ Enable = $false } -ErrorAction Stop
            Write-KitLog -Message "usb power: disabled $target" -Echo
        } catch {
            Write-KitLog -Message "usb power: FAILED $target : $($_.Exception.Message)" -Echo
        }
    }

    $subUsb = '2a737441-1930-4402-8d77-b2bebba308a3'
    $setUsbSus = '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'
    $subSleep = '238c9fa8-0aad-41ed-83f4-97be242c8f20'
    $setStandby = '29f6c1db-86da-48c5-9fdb-f2b67b1f44da'
    if ($ph.disableUsbSelectiveSuspendOnAc) {
        $r = Invoke-Native 'powercfg.exe' @('/setacvalueindex', 'SCHEME_CURRENT', $subUsb, $setUsbSus, '1')
        Write-KitLog -Message "powercfg: USB selective suspend on AC -> disabled (exit $($r.Code))" -Echo
    }
    if ($ph.disableStandbyOnAc) {
        $r = Invoke-Native 'powercfg.exe' @('/setacvalueindex', 'SCHEME_CURRENT', $subSleep, $setStandby, '0')
        Write-KitLog -Message "powercfg: standby idle on AC -> never (exit $($r.Code))" -Echo
    }
    $null = Invoke-Native 'powercfg.exe' @('/setactive', 'SCHEME_CURRENT')

    if ($ph.serviceRecovery -and $ph.serviceRecovery.service) {
        $sr = $ph.serviceRecovery
        $start = if ($sr.start) { $sr.start } else { 'auto' }
        $r = Invoke-Native 'sc.exe' @('config', $sr.service, 'start=', $start)
        Write-KitLog -Message "sc config $($sr.service) start= $start (exit $($r.Code))" -Echo
        if ($sr.actions) {
            $reset = if ($sr.resetSeconds) { "$($sr.resetSeconds)" } else { '86400' }
            $r = Invoke-Native 'sc.exe' @('failure', $sr.service, 'reset=', $reset, 'actions=', $sr.actions)
            Write-KitLog -Message "sc failure $($sr.service) $($sr.actions) (exit $($r.Code))" -Echo
        }
    }
}

# --------------------------------- install ------------------------------------
function New-KitHiddenAction {
    # Task Scheduler -> wscript.exe (GUI subsystem, no console) -> Shell.Run(..., 0)
    # -> powershell.exe. Launching powershell.exe directly from the task makes a
    # console window flash on every run: -WindowStyle Hidden only hides it after
    # conhost has already created and shown it, which a per-minute task turns into
    # a constant pop-up.
    param([string]$ScriptPath, [string]$Scope)
    $hidden = Join-Path $PSScriptRoot 'RunHidden.vbs'
    if (-not (Test-Path -LiteralPath $hidden)) {
        throw "missing $hidden - copy the whole scripts folder, not just NetSwitch.ps1"
    }
    $parts = @(
        '//B', '//Nologo',
        ('"' + $hidden + '"'),
        '"powershell.exe"',
        '"-NoProfile"', '"-NonInteractive"', '"-WindowStyle"', '"Hidden"',
        '"-ExecutionPolicy"', '"Bypass"',
        '"-File"', ('"' + $ScriptPath + '"'),
        '"apply"', '"-Scope"', ('"' + $Scope + '"')
    )
    New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\wscript.exe') -Argument ($parts -join ' ')
}

function Invoke-Install {
    if (-not (Test-IsElevated)) {
        throw 'install needs an elevated PowerShell. Use install.cmd, or: Start-Process powershell -Verb RunAs'
    }
    $m = Get-KitMachine -Name $Machine
    Write-KitLog -Message ('==== install ====  machine {0}  kit {1}' -f $script:MachName, $script:KitRoot) -Echo

    # ---- config sanity ----
    $problems = @()
    if ($m.role -ne 'master') { $problems += 'role must be "master" for install' }
    if (-not $m.corporate) { $problems += 'no "corporate" section' }
    else {
        if (-not $m.corporate.match) { $problems += 'corporate.match missing' }
        if (-not $m.corporate.gateway) { $problems += 'corporate.gateway missing' }
        if (-not $m.corporate.routes) { $problems += 'corporate.routes missing' }
        foreach ($r in @($m.corporate.routes)) {
            if ($r -notmatch '^\d{1,3}(\.\d{1,3}){3}/\d{1,2}$') { $problems += "bad route '$r' (expect a.b.c.d/bits)" }
        }
    }
    if (-not $m.uplink) { $problems += 'no "uplink" section' }
    elseif (-not $m.uplink.match) { $problems += 'uplink.match missing' }
    if ($m.uplink -and $m.uplink.reconnect -and ($m.uplink.reconnect.enabled -ne $false)) {
        if (-not $m.uplink.reconnect.ssid) { $problems += 'uplink.reconnect.enabled is true but uplink.reconnect.ssid is missing' }
    }
    foreach ($p in $problems) { Write-KitLog -Message "config: $p" -Echo }
    if ($problems.Count -gt 0) { throw 'config validation failed - fix config\netswitch.json first (NetSwitch.ps1 probe helps)' }

    $corpNic = Resolve-NicBinding -Match $m.corporate.match
    if (-not $corpNic) {
        Write-KitLog -Message 'config: corporate NIC not present right now (install continues; the guard no-ops while it is absent)' -Echo
    }

    # ---- 1. power hardening ----
    Invoke-PowerHardening -MachineCfg $m

    # ---- 2. tasks ----
    $netScript = Join-Path $PSScriptRoot 'NetSwitch.ps1'
    $repeat = New-TimeSpan -Minutes 1
    $window = New-TimeSpan -Days 3650
    $taskUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $netTask = Get-KitTaskName -Kind network
    $sesTask = Get-KitTaskName -Kind session

    # schtasks /delete instead of Unregister-ScheduledTask: the cmdlet waits for
    # a running instance and has been seen to hang for minutes on a per-minute task.
    $null = Remove-KitTask -TaskName $netTask
    $actionNet = New-KitHiddenAction -ScriptPath $netScript -Scope network
    $trigNet = @(
        (New-ScheduledTaskTrigger -AtStartup),
        (New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval $repeat -RepetitionDuration $window)
    )
    $setNet = New-ScheduledTaskSettingsSet -Hidden -MultipleInstances IgnoreNew -StartWhenAvailable `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
    $prinNet = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $netTask -Action $actionNet -Trigger $trigNet -Settings $setNet -Principal $prinNet `
        -Description 'NetSwitch: keep uplink/corporate default-route policy, metrics and corporate routes' | Out-Null
    Write-KitLog -Message "task registered: $netTask (SYSTEM, every 1 min, hidden via wscript)" -Echo

    $null = Remove-KitTask -TaskName $sesTask
    $actionSes = New-KitHiddenAction -ScriptPath $netScript -Scope session
    $trigSes = @(
        (New-ScheduledTaskTrigger -AtLogOn -User $taskUser),
        (New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(2)) -RepetitionInterval $repeat -RepetitionDuration $window)
    )
    $setSes = New-ScheduledTaskSettingsSet -Hidden -MultipleInstances IgnoreNew -StartWhenAvailable `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
    $prinSes = New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $sesTask -Action $actionSes -Trigger $trigSes -Settings $setSes -Principal $prinSes `
        -Description 'NetSwitch: keep the input-sharing user process alive and revive a dead peer session' | Out-Null
    Write-KitLog -Message "task registered: $sesTask ($taskUser, every 1 min, hidden via wscript)" -Echo

    foreach ($name in $netTask, $sesTask) {
        if (-not (Test-KitTaskExists -TaskName $name)) {
            throw "task $name did not register - aborting before legacy migration"
        }
    }

    # ---- 3. legacy migration (only after the new tasks are verified) ----
    foreach ($old in @($script:Kit.legacyTasks)) {
        if (-not $old) { continue }
        if (-not (Test-KitTaskExists -TaskName $old)) {
            Write-KitLog -Message "legacy task already absent: $old" -Echo
            continue
        }
        $rm = Remove-KitTask -TaskName $old
        if (Test-KitTaskExists -TaskName $old) {
            Write-KitLog -Message "legacy task STILL present: $old (schtasks exit $($rm.Code)) $($rm.Output)" -Echo
        } else {
            Write-KitLog -Message "legacy task removed: $old" -Echo
        }
    }

    # ---- 4. start both tasks and prove they ran, by their own heartbeat ----
    $null = Start-KitTask -TaskName $netTask
    $null = Start-KitTask -TaskName $sesTask
    Start-Sleep -Seconds 10
    foreach ($kind in 'network', 'session') {
        $hb = Get-KitStamp -Name "$kind.heartbeat"
        $age = if ($hb) { [int]((Get-Date) - $hb).TotalSeconds } else { -1 }
        if ($age -ge 0 -and $age -le 90) {
            Write-KitLog -Message ("task {0} ran: heartbeat {1}s old" -f $kind, $age) -Echo
        } elseif ($age -lt 0) {
            Write-KitLog -Message ("task {0}: no heartbeat - the task did not run (see Task Scheduler)" -f $kind) -Echo
        } else {
            Write-KitLog -Message ("task {0}: heartbeat {1}s old - the task did not run just now" -f $kind, $age) -Echo
        }
    }

    Write-KitLog -Message '==== install done ====' -Echo
    Write-Host ''
    Write-Host 'next: run  status.cmd  and check that verdict is OK'
    return 0
}

# -------------------------------- uninstall -----------------------------------
function Invoke-Uninstall {
    if (-not (Test-IsElevated)) {
        throw 'uninstall needs an elevated PowerShell. Use uninstall.cmd, or: Start-Process powershell -Verb RunAs'
    }
    Write-KitLog -Message '==== uninstall ====' -Echo

    foreach ($kind in 'network', 'session') {
        $name = Get-KitTaskName -Kind $kind
        if (Test-KitTaskExists -TaskName $name) {
            $rm = Remove-KitTask -TaskName $name
            if ($rm.Removed) { Write-KitLog -Message "task removed: $name" -Echo }
            else { Write-KitLog -Message "task removal FAILED: $name (schtasks exit $($rm.Code)) $($rm.Output)" -Echo }
        }
    }

    # let Windows install DHCP default routes on the corporate NIC again
    $sel = Select-MachineConfig -Config $script:Cfg -Name $env:COMPUTERNAME
    if ($sel.Found -and $sel.Section.corporate) {
        $nic = Resolve-NicBinding -Match $sel.Section.corporate.match
        if ($nic) {
            try {
                Set-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -IgnoreDefaultRoutes Disabled -ErrorAction Stop
                Write-KitLog -Message "corporate NIC: IgnoreDefaultRoutes -> Disabled (ifIndex $($nic.ifIndex))" -Echo
            } catch {
                Write-KitLog -Message "corporate NIC: IgnoreDefaultRoutes reset FAILED: $($_.Exception.Message)" -Echo
            }
            try {
                Set-NetIPInterface -InterfaceIndex $nic.ifIndex -AddressFamily IPv4 -AutomaticMetric Enabled -ErrorAction Stop
                Write-KitLog -Message "corporate NIC: AutomaticMetric -> Enabled" -Echo
            } catch {
                Write-KitLog -Message "corporate NIC: AutomaticMetric reset FAILED: $($_.Exception.Message)" -Echo
            }
        }
        $ph = $sel.Section.powerHardening
        if ($ph -and $ph.enabled) {
            foreach ($target in @($ph.usbNoPowerOff)) {
                if (-not $target) { continue }
                $inst = Get-CimInstance -Namespace root\wmi -ClassName MSPower_DeviceEnable -ErrorAction SilentlyContinue |
                    Where-Object { $_.InstanceName -like "$target*" } | Select-Object -First 1
                if (-not $inst) { continue }
                try {
                    $inst | Set-CimInstance -Property @{ Enable = $true } -ErrorAction Stop
                    Write-KitLog -Message "usb power: re-enabled $target" -Echo
                } catch {
                    Write-KitLog -Message "usb power: FAILED $target : $($_.Exception.Message)" -Echo
                }
            }
            $scheme = ([regex]'[0-9a-fA-F-]{36}').Match((Invoke-Native 'powercfg.exe' @('/getactivescheme')).Output).Value
            $base = "HKLM:\SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes\$scheme"
            foreach ($path in @(
                    "$base\2a737441-1930-4402-8d77-b2bebba308a3\48e6b7a6-50f5-4782-a5d4-53bb8f07e226",
                    "$base\238c9fa8-0aad-41ed-83f4-97be242c8f20\29f6c1db-86da-48c5-9fdb-f2b67b1f44da"
                )) {
                if (Test-Path $path) {
                    Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue
                    Write-KitLog -Message "powercfg: override removed $path" -Echo
                }
            }
            $null = Invoke-Native 'powercfg.exe' @('/setactive', 'SCHEME_CURRENT')
            if ($ph.serviceRecovery -and $ph.serviceRecovery.service) {
                $r = Invoke-Native 'sc.exe' @('failure', $ph.serviceRecovery.service, 'reset=', '0', 'actions=')
                Write-KitLog -Message "sc failure: recovery actions cleared (exit $($r.Code))" -Echo
            }
        }
    }

    foreach ($stamp in 'uplink.down', 'network.heartbeat', 'session.heartbeat', 'session.restart', 'service.retry', 'wifi.reconnect') {
        if (Remove-KitStamp -Name $stamp) { Write-KitLog -Message "stamp removed: $stamp" -Echo }
    }

    Write-KitLog -Message '==== uninstall done ====' -Echo
    Write-Host ''
    Write-Host 'note: the persistent corporate routes were left in place on purpose.'
    Write-Host '      remove them with:  route delete <dest> mask <mask>   (see docs\03)'
    return 0
}

# ----------------------------------- test -------------------------------------
function Invoke-Test {
    if (-not $Scenario) { throw 'test needs -Scenario. Available: uplink-down' }
    if (-not (Test-IsElevated)) { throw 'test needs an elevated PowerShell (it disables an adapter)' }
    if (-not $Yes) {
        Write-Host 'This drill temporarily disables the uplink adapter and lets the corporate NIC carry the default route.'
        Write-Host 'Nothing is uninstalled; the adapter is re-enabled in a finally block.'
        Write-Host 'Re-run with -Yes to proceed.'
        return 1
    }

    $m = Get-KitMachine -Name $Machine
    if (-not $m.uplink -or -not $m.corporate) { throw 'test needs both uplink and corporate sections' }

    # The guard's own WiFi keepalive re-enables a disabled adapter
    # (reconnect.enableIfDisabled) and rejoins the SSID, which would invalidate the
    # drill: the adapter we just disabled comes back before phase 1 asserts. Suppress
    # it in memory only (the config file is never touched) and switch it back on in
    # the finally block, where it actually helps the restore.
    $rcCfg = $null
    $rcWasOn = $false
    if ($m.uplink.reconnect) {
        $rcCfg = $m.uplink.reconnect
        $rcWasOn = ($rcCfg.enabled -ne $false)
        if ($rcWasOn) {
            $rcCfg.enabled = $false
            Write-Host '  note: uplink.reconnect is enabled - suppressed for the drill, restored afterwards'
        }
    }

    $upNic = Resolve-NicBinding -Match $m.uplink.match
    $corpNic = Resolve-NicBinding -Match $m.corporate.match
    if (-not $upNic) { throw 'uplink adapter not found' }
    if (-not $corpNic) { throw 'corporate adapter not found' }

    $grace = 3
    if ($m.corporate.takeover -and $m.corporate.takeover.graceMinutes) { $grace = [int]$m.corporate.takeover.graceMinutes }

    $fails = 0
    $check = {
        param([string]$Name, [bool]$Ok, [string]$Detail)
        if ($Ok) { Write-Host ('  {0,-24} PASS  {1}' -f $Name, $Detail) }
        else { Write-Host ('  {0,-24} FAIL  {1}' -f $Name, $Detail); $script:testFails++ }
    }
    $script:testFails = 0

    Write-KitLog -Message ("==== drill uplink-down ====  uplink {0} corporate {1} grace {2} min" -f $upNic.Name, $corpNic.Name, $grace) -Echo

    try {
        # phase 0: baseline
        $null = Invoke-ApplyNetwork
        $ifc = Get-NetIPInterface -InterfaceIndex $corpNic.ifIndex -AddressFamily IPv4
        & $check 'baseline isolate' ($ifc.IgnoreDefaultRoutes -eq 'Enabled') ("IgnoreDefaultRoutes=$($ifc.IgnoreDefaultRoutes)")

        # phase 1: uplink down, inside the grace window
        Write-Host ("  disabling uplink {0} ..." -f $upNic.Name)
        Disable-NetAdapter -Name $upNic.Name -Confirm:$false -ErrorAction Stop
        Start-Sleep -Seconds 3
        $null = Invoke-ApplyNetwork
        $ifc = Get-NetIPInterface -InterfaceIndex $corpNic.ifIndex -AddressFamily IPv4
        $corpDef = @(Get-NetRoute -InterfaceIndex $corpNic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
        & $check 'grace holds' (($ifc.IgnoreDefaultRoutes -eq 'Enabled') -and ($corpDef.Count -eq 0)) `
        ("IgnoreDefaultRoutes=$($ifc.IgnoreDefaultRoutes), corporate defaults=$($corpDef.Count)")

        # phase 2: pretend the grace expired, then let the guard take over
        Set-KitStamp -Name 'uplink.down' -At (Get-Date).AddMinutes(-($grace + 1))
        $null = Invoke-ApplyNetwork
        $ifc = Get-NetIPInterface -InterfaceIndex $corpNic.ifIndex -AddressFamily IPv4
        $corpDef = @(Get-NetRoute -InterfaceIndex $corpNic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
        & $check 'takeover' (($ifc.IgnoreDefaultRoutes -eq 'Disabled') -and ($corpDef.Count -ge 1)) `
        ("IgnoreDefaultRoutes=$($ifc.IgnoreDefaultRoutes), corporate default=$(if ($corpDef.Count) { $corpDef[0].NextHop } else { 'none' })")
    } finally {
        Write-Host ("  re-enabling uplink {0} ..." -f $upNic.Name)
        if ($rcCfg -and $rcWasOn) { $rcCfg.enabled = $true }
        Enable-NetAdapter -Name $upNic.Name -Confirm:$false -ErrorAction SilentlyContinue
        # Reassociation after Enable-NetAdapter is not instant (measured ~20 s on this
        # machine; a fixed 6 s sleep plus a single assert produced a false FAIL).
        # Poll instead: re-run the guard every 5 s until the uplink is usable again and
        # the corporate NIC is isolated, or 120 s pass.
        $deadline = (Get-Date).AddSeconds(120)
        $back = $false
        $waited = 0
        while ($true) {
            Start-Sleep -Seconds 5
            $waited += 5
            try { $null = Invoke-ApplyNetwork } catch { Write-Host "  restore apply failed: $($_.Exception.Message)" }
            $ifc = Get-NetIPInterface -InterfaceIndex $corpNic.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
            $corpDef = @(Get-NetRoute -InterfaceIndex $corpNic.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue)
            $upNow = Test-UplinkState -UplinkCfg $m.uplink
            $back = ($ifc.IgnoreDefaultRoutes -eq 'Enabled') -and ($corpDef.Count -eq 0) -and [bool]($upNow -and $upNow.Ok)
            if ($back -or ((Get-Date) -ge $deadline)) { break }
        }
        if ($back) { Write-Host ('  {0,-24} PASS  uplink restored, corporate no longer an internet exit ({1}s)' -f 'restore', $waited) }
        else { Write-Host ('  {0,-24} FAIL  restore incomplete after {1}s - run: NetSwitch.ps1 apply' -f 'restore', $waited); $script:testFails++ }
        Write-KitLog -Message ("==== drill done ====  failures {0}" -f $script:testFails) -Echo
    }

    if ($script:testFails -gt 0) { Write-Host ''; Write-Host ("drill FAILED ({0} check(s))" -f $script:testFails); return 2 }
    Write-Host ''
    Write-Host 'drill PASSED'
    return 0
}

# -------------------------------- dispatch ------------------------------------
Initialize-Kit -ScriptRoot $PSScriptRoot -Scope 'cli'

try {
    switch ($Verb) {
        'probe' { Invoke-Probe; exit 0 }
        'status' { $code = Invoke-Status; exit $code }
        'apply' {
            # the scope tag drives log + state file names, so re-init per scope
            $rc = 0
            if ($Scope -eq 'network' -or $Scope -eq 'all') {
                Initialize-Kit -ScriptRoot $PSScriptRoot -Scope 'network'
                $rc = Invoke-ApplyNetwork
            }
            if ($Scope -eq 'session' -or $Scope -eq 'all') {
                Initialize-Kit -ScriptRoot $PSScriptRoot -Scope 'session'
                $rc = Invoke-ApplySession
            }
            exit $rc
        }
        'install' { Initialize-Kit -ScriptRoot $PSScriptRoot -Scope 'install'; $rc = Invoke-Install; exit $rc }
        'uninstall' { Initialize-Kit -ScriptRoot $PSScriptRoot -Scope 'install'; $rc = Invoke-Uninstall; exit $rc }
        'test' { Initialize-Kit -ScriptRoot $PSScriptRoot -Scope 'test'; $rc = Invoke-Test; exit $rc }
        default {
            Get-Content -LiteralPath $PSCommandPath -TotalCount 22 | ForEach-Object { $_ -replace '^# ?', '' }
            exit 0
        }
    }
} catch {
    Write-Host ''
    Write-Host ("ERROR at line {0}: {1}" -f $_.InvocationInfo.ScriptLineNumber, $_.Exception.Message)
    try { Write-KitLog -Message ('ERROR at line {0}: {1}' -f $_.InvocationInfo.ScriptLineNumber, $_.Exception.Message) } catch { }
    exit 1
}
