# Names the processes that hold a file open, by Windows' own Restart Manager.
param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Holders {
  [StructLayout(LayoutKind.Sequential)] struct Unique { public int Pid; public System.Runtime.InteropServices.ComTypes.FILETIME Started; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Info {
    public Unique Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string App;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Service;
    public int Type; public uint Status; public uint Session; [MarshalAs(UnmanagedType.Bool)] public bool Restartable;
  }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint session, int flags, StringBuilder key);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint session, uint files, string[] names, uint apps, IntPtr a, uint services, string[] s);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint session, out uint needed, ref uint count, [In, Out] Info[] found, ref uint reasons);
  public static List<int> Of(string path) {
    uint session; var pids = new List<int>();
    int error = RmStartSession(out session, 0, new StringBuilder(64));
    if (error != 0) throw new Exception("RmStartSession " + error);
    try {
      error = RmRegisterResources(session, 1, new[] { path }, 0, IntPtr.Zero, 0, null);
      if (error != 0) throw new Exception("RmRegisterResources " + error);
      uint needed, count = 32, reasons = 0; var found = new Info[count];
      error = RmGetList(session, out needed, ref count, found, ref reasons);
      if (error != 0) throw new Exception("RmGetList " + error);
      for (int i = 0; i < count; i++) pids.Add(found[i].Process.Pid);
    } finally { RmEndSession(session); }
    return pids;
  }
}
'@
$files = if (Test-Path -LiteralPath $Path -PathType Container) { @(Get-ChildItem -LiteralPath $Path -Recurse -File | ForEach-Object { $_.FullName }) } else { @($Path) }
foreach ($file in $files) {
  foreach ($id in [Holders]::Of($file)) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
    "$(Split-Path $file -Leaf) is held by $($process.Name) $id"
  }
}
