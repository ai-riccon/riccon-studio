import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * 可运行「假引擎」fixture（用于 T037 更新后自动重启断言）：
 * - 通过 PowerShell Add-Type 编译一个小型 .NET 控制台 exe
 * - 行为：解析 --port → 写 XDG_STATE_HOME/opencode/service.json → 监听 /api/info 返回 {version,pid}
 * - 版本号编译期注入（可伪装 2.4.8 等），满足 @opencode/client ensure 的注册/探活协议
 */

const CS_TEMPLATE = `using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;

internal static class FakeEngine
{
    private static void Main(string[] args)
    {
        var port = 0;
        for (var i = 0; i + 1 < args.Length; i++)
        {
            if (args[i] == "--port")
            {
                int.TryParse(args[i + 1], out port);
            }
        }
        var version = "__VERSION__";
        var stateHome = Environment.GetEnvironmentVariable("XDG_STATE_HOME");
        if (string.IsNullOrEmpty(stateHome))
        {
            stateHome = Path.Combine(Path.GetTempPath(), "fake-engine-state");
        }
        var dir = Path.Combine(stateHome, "opencode");
        Directory.CreateDirectory(dir);
        var url = "http://127.0.0.1:" + port;
        var pid = Process.GetCurrentProcess().Id;
        var registration = "{\\"id\\":\\"" + Guid.NewGuid() + "\\",\\"pid\\":" + pid + ",\\"url\\":\\"" + url + "\\",\\"version\\":\\"" + version + "\\"}";
        File.WriteAllText(Path.Combine(dir, "service.json"), registration);
        var listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        while (true)
        {
            using (var client = listener.AcceptTcpClient())
            {
                var stream = client.GetStream();
                var buffer = new byte[8192];
                var read = stream.Read(buffer, 0, buffer.Length);
                var request = Encoding.ASCII.GetString(buffer, 0, Math.Max(read, 0));
                var body = "{\\"version\\":\\"" + version + "\\",\\"pid\\":" + pid + "}";
                var status = request.StartsWith("GET /api/info") ? "200 OK" : "404 Not Found";
                var response = Encoding.UTF8.GetBytes(
                    "HTTP/1.1 " + status + "\\r\\nContent-Type: application/json\\r\\nContent-Length: " +
                    Encoding.UTF8.GetByteCount(body) + "\\r\\nConnection: close\\r\\n\\r\\n" + body);
                stream.Write(response, 0, response.Length);
            }
        }
    }
}
`

export function isFakeEngineSupported(): boolean {
  return process.platform === 'win32'
}

/** 编译指定版本的假引擎 exe，返回其绝对路径。 */
export async function buildFakeEngine(workDir: string, version: string): Promise<string> {
  await mkdir(workDir, { recursive: true })
  const sourcePath = join(workDir, `fake-engine-${version}.cs`)
  const exePath = join(workDir, `fake-engine-${version}.exe`)
  await writeFile(sourcePath, CS_TEMPLATE.replaceAll('__VERSION__', version), 'utf8')
  const escape = (value: string): string => value.replace(/'/g, "''")
  const script = `Add-Type -Path '${escape(sourcePath)}' -OutputAssembly '${escape(exePath)}' -OutputType ConsoleApplication`
  const result = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { encoding: 'utf8', timeout: 60000 }
  )
  if (result.status !== 0 || !existsSync(exePath)) {
    throw new Error(
      `编译假引擎失败（Add-Type）：${result.stderr ?? ''} ${result.stdout ?? ''}`.trim()
    )
  }
  return exePath
}
