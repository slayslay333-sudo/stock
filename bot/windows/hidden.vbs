' Runs a command with no window (used by scheduled tasks)
Set sh = CreateObject("WScript.Shell")
cmd = ""
For Each a In WScript.Arguments
  cmd = cmd & " """ & a & """"
Next
WScript.Quit sh.Run(Trim(cmd), 0, True)
