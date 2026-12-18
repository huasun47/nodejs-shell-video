import { execFileSync, spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ConsoleLayoutResult, MediaInfo, PlayerSessionConfig, RenderOptions } from "./types";

const CONCTL_CS_SOURCE = String.raw`
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

public static class Program {
    [StructLayout(LayoutKind.Sequential)]
    public struct COORD {
        public short X;
        public short Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SMALL_RECT {
        public short Left;
        public short Top;
        public short Right;
        public short Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CONSOLE_FONT_INFOEX {
        public uint cbSize;
        public uint nFont;
        public COORD dwFontSize;
        public int FontFamily;
        public int FontWeight;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string FaceName;
    }

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadImage(IntPtr hInst, string lpszName, uint uType, int cxDesired, int cyDesired, uint fuLoad);

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, out RECT pvParam, uint fWinIni);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetConsoleWindow();

    [DllImport("kernel32.dll")]
    private static extern bool SetConsoleOutputCP(uint wCodePageID);

    [DllImport("kernel32.dll")]
    private static extern bool SetConsoleCP(uint wCodePageID);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GetStdHandle(int nStdHandle);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool SetCurrentConsoleFontEx(IntPtr hConsoleOutput, bool bMaximumWindow, ref CONSOLE_FONT_INFOEX lpConsoleCurrentFontEx);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool GetCurrentConsoleFontEx(IntPtr hConsoleOutput, bool bMaximumWindow, ref CONSOLE_FONT_INFOEX lpConsoleCurrentFontEx);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern COORD GetLargestConsoleWindowSize(IntPtr hConsoleOutput);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleScreenBufferSize(IntPtr hConsoleOutput, COORD dwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleWindowInfo(IntPtr hConsoleOutput, bool bAbsolute, ref SMALL_RECT lpConsoleWindow);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);

    public static int Main(string[] args) {
        if (args.Length >= 8 && args[0] == "--open-app") {
            string edgeExe = args[1];
            string url = args[2];
            string profileDir = args[3];
            string w = args[4];
            string h = args[5];
            string x = args[6];
            string y = args[7];
            string profileArg = string.IsNullOrEmpty(profileDir) ? "" : " --user-data-dir=\"" + profileDir + "\"";
            var psi = new ProcessStartInfo {
                FileName = edgeExe,
                Arguments = "--app=\"" + url + "\"" + profileArg + " --window-size=" + w + "," + h + " --window-position=" + x + "," + y + " --no-first-run --no-default-browser-check",
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Normal
            };
            var proc = Process.Start(psi);
            Console.WriteLine(proc != null ? proc.Id.ToString() : "0");
            return 0;
        }

        if (args.Length >= 4 && args[0] == "--launch") {
            string nodeExe = args[1];
            string playerScript = args[2];
            string sessionFile = args[3];
            var psi = new ProcessStartInfo {
                FileName = @"C:\Windows\System32\conhost.exe",
                Arguments = "-- \"" + nodeExe + "\" \"" + playerScript + "\" \"" + sessionFile + "\"",
                UseShellExecute = true,
                WindowStyle = ProcessWindowStyle.Normal
            };
            var proc = Process.Start(psi);
            Console.WriteLine(proc != null ? proc.Id.ToString() : "0");
            return 0;
        }

        string outPath = args.Length >= 4 ? args[3] : "";
        try {
            int srcW = args.Length >= 1 ? int.Parse(args[0]) : 1280;
            int srcH = args.Length >= 2 ? int.Parse(args[1]) : 720;
            short reqFontY = args.Length >= 3 ? short.Parse(args[2]) : (short)4;

            SetProcessDPIAware();
            SetConsoleOutputCP(65001);
            SetConsoleCP(65001);

            IntPtr hOut = GetStdHandle(-11);
            IntPtr hIn = GetStdHandle(-10);

            string[] fontCandidates = new string[] { "Consolas", "Cascadia Mono", "Lucida Console" };
            foreach (string face in fontCandidates) {
                var font = new CONSOLE_FONT_INFOEX();
                font.cbSize = (uint)Marshal.SizeOf(font);
                font.FontFamily = 54;
                font.FontWeight = 400;
                font.FaceName = face;
                font.dwFontSize = new COORD { X = 0, Y = reqFontY };
                if (SetCurrentConsoleFontEx(hOut, false, ref font)) {
                    var check = new CONSOLE_FONT_INFOEX();
                    check.cbSize = (uint)Marshal.SizeOf(check);
                    GetCurrentConsoleFontEx(hOut, false, ref check);
                    if (string.Equals(check.FaceName, face, StringComparison.OrdinalIgnoreCase)) {
                        break;
                    }
                }
            }

            var cur = new CONSOLE_FONT_INFOEX();
            cur.cbSize = (uint)Marshal.SizeOf(cur);
            GetCurrentConsoleFontEx(hOut, false, ref cur);

            int cellY = Math.Max(2, (int)cur.dwFontSize.Y);
            int cellX = cur.dwFontSize.X > 0 ? (int)cur.dwFontSize.X : Math.Max(1, cellY / 2);

            COORD maxWin = GetLargestConsoleWindowSize(hOut);
            int maxCols = Math.Max(80, (int)maxWin.X);
            int maxRows = Math.Max(30, (int)maxWin.Y);

            // Fill ~86% of available screen work area while preserving exact image/video aspect ratio
            int usableCols = Math.Max(60, (int)Math.Floor((maxCols - 4) * 0.86));
            int usableRows = Math.Max(25, (int)Math.Floor((maxRows - 4) * 0.86));

            double srcAspect = (double)Math.Max(1, srcW) / (double)Math.Max(1, srcH);
            double cellRatio = srcAspect * ((double)cellY / (double)cellX);

            int cols, rows;
            if (usableRows * cellRatio <= usableCols) {
                rows = usableRows;
                cols = (int)Math.Round(rows * cellRatio);
            } else {
                cols = usableCols;
                rows = (int)Math.Round(cols / cellRatio);
            }

            cols = Math.Max(40, Math.Min(maxCols - 2, cols));
            rows = Math.Max(16, Math.Min(maxRows - 2, rows));

            // 3-step exact resize to eliminate scrollbars and never fail shrinking/growing
            var minRect = new SMALL_RECT { Left = 0, Top = 0, Right = 0, Bottom = 0 };
            SetConsoleWindowInfo(hOut, true, ref minRect);

            var bufCoord = new COORD { X = (short)cols, Y = (short)rows };
            SetConsoleScreenBufferSize(hOut, bufCoord);

            var targetRect = new SMALL_RECT {
                Left = 0,
                Top = 0,
                Right = (short)(cols - 1),
                Bottom = (short)(rows - 1)
            };
            SetConsoleWindowInfo(hOut, true, ref targetRect);
            SetConsoleScreenBufferSize(hOut, bufCoord);

            // Configure console modes: enable VT100, disable EOL wrap (no auto-scroll!), disable QuickEdit freeze
            uint outMode;
            if (GetConsoleMode(hOut, out outMode)) {
                outMode = (outMode | 0x0001u | 0x0004u) & ~0x0002u;
                SetConsoleMode(hOut, outMode);
            }
            uint inMode;
            if (GetConsoleMode(hIn, out inMode)) {
                inMode = (inMode & ~0x0040u) | 0x0080u;
                SetConsoleMode(hIn, inMode);
            }

            // Center terminal window in primary screen work area and ensure visible foreground state
            IntPtr hwnd = GetConsoleWindow();
            if (hwnd != IntPtr.Zero) {
                try {
                    string exeDir = AppDomain.CurrentDomain.BaseDirectory;
                    string icoPath = Path.GetFullPath(Path.Combine(exeDir, "..", "resources", "app-icon.ico"));
                    if (File.Exists(icoPath)) {
                        IntPtr hIconSmall = LoadImage(IntPtr.Zero, icoPath, 1u, 16, 16, 0x0010u);
                        IntPtr hIconBig = LoadImage(IntPtr.Zero, icoPath, 1u, 48, 48, 0x0010u);
                        if (hIconSmall != IntPtr.Zero) SendMessage(hwnd, 0x0080u, (IntPtr)0, hIconSmall);
                        if (hIconBig != IntPtr.Zero) SendMessage(hwnd, 0x0080u, (IntPtr)1, hIconBig);
                    }
                } catch {}
                ShowWindow(hwnd, 1); // SW_SHOWNORMAL (overrides any inherited SW_HIDE)
                ShowWindow(hwnd, 5); // SW_SHOW
                System.Threading.Thread.Sleep(35);
                RECT workArea;
                RECT winRect;
                if (SystemParametersInfo(0x0030u, 0, out workArea, 0) && GetWindowRect(hwnd, out winRect)) {
                    int winW = winRect.Right - winRect.Left;
                    int winH = winRect.Bottom - winRect.Top;
                    int workW = workArea.Right - workArea.Left;
                    int workH = workArea.Bottom - workArea.Top;
                    int posX = workArea.Left + Math.Max(0, (workW - winW) / 2);
                    int posY = workArea.Top + Math.Max(0, (workH - winH) / 2);
                    SetWindowPos(hwnd, IntPtr.Zero, posX, posY, 0, 0, 0x0001u | 0x0040u);
                }
                SetForegroundWindow(hwnd);
            }

            string json = string.Format(
                "{{\"ok\":true,\"cols\":{0},\"rows\":{1},\"fontX\":{2},\"fontY\":{3},\"maxCols\":{4},\"maxRows\":{5},\"faceName\":\"{6}\"}}",
                cols, rows, cellX, cellY, maxCols, maxRows, (cur.FaceName ?? "Consolas").Replace("\"", "")
            );
            if (!string.IsNullOrEmpty(outPath)) {
                File.WriteAllText(outPath, json, System.Text.Encoding.UTF8);
            }
            return 0;
        } catch (Exception ex) {
            if (!string.IsNullOrEmpty(outPath)) {
                string safeMsg = ex.Message.Replace("\\", "/").Replace("\"", "'").Replace("\r", " ").Replace("\n", " ");
                File.WriteAllText(outPath, "{\"ok\":false,\"error\":\"" + safeMsg + "\"}", System.Text.Encoding.UTF8);
            }
            return 1;
        }
    }
}
`;

export function ensureConsoleHelper(): string {
  const helperDir = path.resolve(__dirname, "..", "dist");
  fs.mkdirSync(helperDir, { recursive: true });
  const exePath = path.join(helperDir, "conctl.exe");
  const csPath = path.join(helperDir, "conctl.cs");

  if (fs.existsSync(exePath)) {
    const existingCs = fs.existsSync(csPath) ? fs.readFileSync(csPath, "utf8") : "";
    if (existingCs === CONCTL_CS_SOURCE) {
      return exePath;
    }
  }

  fs.writeFileSync(csPath, CONCTL_CS_SOURCE, "utf8");

  const cscCandidates = [
    "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe",
    "C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"
  ];
  const cscPath = cscCandidates.find((p) => fs.existsSync(p));
  if (!cscPath) {
    throw new Error("未找到系统自带 .NET csc.exe 编译器，无法构建终端自动缩放辅助组件。");
  }

  const iconIcoPath = path.resolve(helperDir, "..", "resources", "app-icon.ico");
  const cscArgs = ["/nologo", "/optimize+", "/target:exe", `/out:${exePath}`];
  if (fs.existsSync(iconIcoPath)) {
    cscArgs.push(`/win32icon:${iconIcoPath}`);
  }
  cscArgs.push(csPath);

  execFileSync(cscPath, cscArgs, {
    windowsHide: true,
    stdio: "pipe"
  });

  return exePath;
}

export function applyAutoConsoleScale(
  conctlPath: string,
  srcWidth: number,
  srcHeight: number,
  preferredFontY = 4
): ConsoleLayoutResult {
  const tmpJson = path.join(
    os.tmpdir(),
    `ascii_layout_${process.pid}_${Date.now()}.json`
  );
  try {
    execFileSync(
      conctlPath,
      [String(srcWidth), String(srcHeight), String(preferredFontY), tmpJson],
      { stdio: "inherit" }
    );
    if (fs.existsSync(tmpJson)) {
      const parsed = JSON.parse(fs.readFileSync(tmpJson, "utf8")) as ConsoleLayoutResult;
      fs.unlinkSync(tmpJson);
      if (parsed.ok) {
        return parsed;
      }
    }
  } catch {
    // Fallback below if not attached to conhost
  } finally {
    if (fs.existsSync(tmpJson)) {
      try {
        fs.unlinkSync(tmpJson);
      } catch {}
    }
  }

  const cols = process.stdout.columns || 160;
  const rows = process.stdout.rows || 50;
  return {
    ok: false,
    cols,
    rows,
    fontX: 2,
    fontY: 4,
    maxCols: cols,
    maxRows: rows,
    faceName: "Consolas"
  };
}

export function estimateGridDimensions(srcWidth: number, srcHeight: number, fontY = 4): {
  cols: number;
  rows: number;
  fontX: number;
  fontY: number;
} {
  const fontX = Math.max(1, Math.floor(fontY / 2));
  const estMaxCols = Math.floor(1707 / fontX);
  const estMaxRows = Math.floor(1000 / fontY);
  const usableCols = Math.floor((estMaxCols - 4) * 0.86);
  const usableRows = Math.floor((estMaxRows - 4) * 0.86);
  const cellRatio = (srcWidth / Math.max(1, srcHeight)) * (fontY / fontX);
  let cols: number;
  let rows: number;
  if (usableRows * cellRatio <= usableCols) {
    rows = usableRows;
    cols = Math.round(rows * cellRatio);
  } else {
    cols = usableCols;
    rows = Math.round(cols / cellRatio);
  }
  return { cols, rows, fontX, fontY };
}

export function launchAutoScaledTerminalSession(
  media: MediaInfo,
  options: RenderOptions,
  ffmpegPath: string
): { pid: number; sessionFile: string } {
  const conctlPath = ensureConsoleHelper();
  const playerScript = path.resolve(__dirname, "terminal-player.js");

  const sessionConfig: PlayerSessionConfig = {
    filePath: media.filePath,
    media,
    options,
    ffmpegPath,
    conctlPath
  };

  const sessionFile = path.join(
    os.tmpdir(),
    `ascii_player_session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.json`
  );
  fs.writeFileSync(sessionFile, JSON.stringify(sessionConfig, null, 2), "utf8");

  const stdout = execFileSync(
    conctlPath,
    ["--launch", process.execPath, playerScript, sessionFile],
    { encoding: "utf8", windowsHide: true }
  );
  const pid = parseInt(stdout.trim(), 10) || 0;

  return {
    pid,
    sessionFile
  };
}
