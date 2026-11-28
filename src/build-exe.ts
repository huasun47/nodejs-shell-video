import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { ensureConsoleHelper } from "./terminal-scaler";

ensureConsoleHelper();

const distDir = path.resolve(__dirname);
const exePath = path.join(distDir, "AsciiVideoClient.exe");
const csPath = path.join(distDir, "AsciiVideoClient.cs");
const nodeExeEscaped = process.execPath.replace(/\\/g, "\\\\");
const entryJsEscaped = path.join(distDir, "index.js").replace(/\\/g, "\\\\");
const workDirEscaped = path.resolve(distDir, "..").replace(/\\/g, "\\\\");

const csSource = `
using System;
using System.Diagnostics;
using System.IO;

public static class ClientLauncher {
    [STAThread]
    public static int Main(string[] args) {
        string nodeExe = "${nodeExeEscaped}";
        if (!File.Exists(nodeExe)) {
            nodeExe = "node.exe";
        }
        string entryJs = "${entryJsEscaped}";
        string extraArgs = args.Length > 0 ? " " + string.Join(" ", args) : "";

        var psi = new ProcessStartInfo {
            FileName = nodeExe,
            Arguments = "\\"" + entryJs + "\\"" + extraArgs,
            WorkingDirectory = "${workDirEscaped}",
            UseShellExecute = false,
            CreateNoWindow = true
        };
        using (var proc = Process.Start(psi)) {
            if (proc != null) {
                proc.WaitForExit();
                return proc.ExitCode;
            }
        }
        return 0;
    }
}
`;

fs.writeFileSync(csPath, csSource, "utf8");

const cscCandidates = [
  "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe",
  "C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"
];
const cscPath = cscCandidates.find((p) => fs.existsSync(p));
const iconIcoPath = path.resolve(distDir, "..", "resources", "app-icon.ico");
if (cscPath) {
  const cscArgs = ["/nologo", "/optimize+", "/target:winexe", `/out:${exePath}`];
  if (fs.existsSync(iconIcoPath)) {
    cscArgs.push(`/win32icon:${iconIcoPath}`);
  }
  cscArgs.push(csPath);
  execFileSync(cscPath, cscArgs, { windowsHide: true, stdio: "pipe" });
}
