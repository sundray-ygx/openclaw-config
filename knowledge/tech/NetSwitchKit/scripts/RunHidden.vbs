' Run a command with no console window at all.
'
' Task Scheduler starts wscript.exe, which is a GUI-subsystem program and has no
' console of its own. Shell.Run with window style 0 then creates the child with
' SW_HIDE, so powershell.exe never gets a visible console.
'
' Using powershell.exe directly from the task does NOT work: -WindowStyle Hidden
' only hides the console after conhost has already created and shown it, which is
' the one-frame flash a per-minute task turns into a constant annoyance.
'
' Usage: wscript.exe //B //Nologo RunHidden.vbs "exe" "arg" "arg" ...
' Window style 0 = hidden, True = wait for the child, so the task stays
' "running" for its whole duration and MultipleInstances=IgnoreNew still holds.
Option Explicit
Dim sh, cmd, i, a
Set sh = CreateObject("WScript.Shell")
If WScript.Arguments.Count = 0 Then WScript.Quit 1
cmd = ""
For i = 0 To WScript.Arguments.Count - 1
    a = WScript.Arguments(i)
    If a = "" Or InStr(a, " ") > 0 Or InStr(a, vbTab) > 0 Then a = """" & a & """"
    If i > 0 Then cmd = cmd & " "
    cmd = cmd & a
Next
sh.Run cmd, 0, True
