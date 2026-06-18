import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const distDir = join(root, "dist");
const outDir = join(root, "offline-package");

if (!existsSync(distDir)) {
  throw new Error("dist folder not found. Run `npm run build` first.");
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
cpSync(distDir, outDir, { recursive: true });

const macLauncher = `#!/bin/bash
cd "$(dirname "$0")"
PORT=4174
URL="http://127.0.0.1:$PORT/"
LOG="/tmp/font-parsing-offline.log"

echo "Font Parsing 离线包启动器"
echo "当前目录：$(pwd)"
echo
echo "说明：这里不会安装任何文件，也不会上传字体。"
echo "它只会用本机已有的 Python 临时启动一个本地网页服务。"
echo

if command -v python3 >/dev/null 2>&1; then
  PYTHON_CMD="python3"
elif command -v python >/dev/null 2>&1; then
  PYTHON_CMD="python"
else
  echo "未找到 Python。"
  echo "这个启动器需要 Python 3 来临时打开本地网页服务。"
  echo "macOS 上安装 Python 通常需要在安装器里手动确认。"
  echo
  read -r -p "是否打开 Python 官方下载页面？[Y/n] " INSTALL_CHOICE
  case "$INSTALL_CHOICE" in
    n|N|no|NO)
      echo "已取消。也可以用任意本地静态服务器打开这个文件夹。"
      ;;
    *)
      open "https://www.python.org/downloads/macos/"
      echo "请安装 Python 3，安装完成后再双击本文件。"
      ;;
  esac
  read -r -p "按回车退出..."
  exit 1
fi

echo "检测到 Python：$($PYTHON_CMD --version 2>&1)"
PYTHON_MAJOR="$($PYTHON_CMD -c 'import sys; print(sys.version_info[0])' 2>/dev/null || echo "")"
echo "正在启动本地网页服务：$URL"
echo "日志文件：$LOG"
echo

if [ "$PYTHON_MAJOR" = "3" ]; then
  "$PYTHON_CMD" -m http.server "$PORT" --bind 127.0.0.1 >"$LOG" 2>&1 &
else
  "$PYTHON_CMD" -m SimpleHTTPServer "$PORT" >"$LOG" 2>&1 &
fi
SERVER_PID=$!

sleep 1

if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
  echo "本地网页服务启动失败。"
  echo "常见原因：端口 $PORT 已被占用，或 Python 启动异常。"
  echo
  echo "最近日志："
  tail -n 20 "$LOG"
  read -r -p "按回车退出..."
  exit 1
fi

if command -v curl >/dev/null 2>&1; then
  if ! curl -fsI "$URL" >/dev/null 2>&1; then
    echo "服务已启动，但暂时无法访问 $URL。"
    echo "请确认浏览器地址是 $URL，不要换成局域网 IP。"
    echo "如果仍打不开，可能是安全软件或端口占用导致。"
    echo
    echo "最近日志："
    tail -n 20 "$LOG"
    read -r -p "按回车退出..."
    exit 1
  fi
fi

open "$URL"
echo "启动成功：$URL"
echo "如果浏览器没有自动打开，请手动复制上面的地址到浏览器。"
echo "关闭这个终端窗口后，页面通常仍可继续使用；如需完全停止，可结束 Python 进程或重启电脑。"
read -r -p "按回车关闭这个窗口..."
`;

const winLauncher = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=4174
set URL=http://127.0.0.1:%PORT%/
set LOG=%TEMP%\\font-parsing-offline.log

echo Font Parsing 离线包启动器
echo 当前目录：%CD%
echo.
echo 说明：这里不会安装任何文件，也不会上传字体。
echo 它只会用本机已有的 Python 临时启动一个本地网页服务。
echo.

where py >nul 2>nul
if %errorlevel%==0 (
  set PYTHON_EXE=py
  set PYTHON_ARGS=-3
  goto START_SERVER
)

where python >nul 2>nul
if %errorlevel%==0 (
  set PYTHON_EXE=python
  set PYTHON_ARGS=
  goto START_SERVER
)

echo 未找到 Python。
echo 这个启动器需要 Python 3 来临时打开本地网页服务。
echo.

where winget >nul 2>nul
if %errorlevel%==0 (
  echo 检测到 Windows 包管理器 winget。
  echo 可以尝试用 winget 安装 Python 3。这个步骤需要联网，可能需要管理员权限。
  choice /c YN /m "是否现在安装 Python 3"
  if errorlevel 2 goto PYTHON_DOWNLOAD_PAGE
  winget install -e --id Python.Python.3 --source winget
  echo.
  echo 如果安装成功，请关闭这个窗口后重新双击本文件。
  pause
  exit /b 1
)

:PYTHON_DOWNLOAD_PAGE
echo 未检测到可自动安装的方式，或者你选择了手动安装。
choice /c YN /m "是否打开 Python 官方下载页面"
if errorlevel 2 (
  echo 已取消。也可以用任意本地静态服务器打开这个文件夹。
  pause
  exit /b 1
)
start "" "https://www.python.org/downloads/windows/"
echo 请安装 Python 3，安装完成后重新双击本文件。
pause
exit /b 1

:START_SERVER
echo 检测到 Python：
%PYTHON_EXE% %PYTHON_ARGS% --version
echo 正在启动本地网页服务：%URL%
echo 日志文件：%LOG%
echo.

start "Font Parsing local server" /min cmd /c ""%PYTHON_EXE%" %PYTHON_ARGS% -m http.server %PORT% --bind 127.0.0.1 > "%LOG%" 2>&1"
timeout /t 2 >nul

powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%URL%' -Method Head -TimeoutSec 3; if ($r.StatusCode -lt 400) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
if not %errorlevel%==0 (
  echo 本地网页服务启动失败，或暂时无法访问 %URL%。
  echo 常见原因：端口 %PORT% 已被占用、Python 启动异常，或安全软件阻止本地访问。
  echo 请确认浏览器地址是 %URL%，不要换成局域网 IP。
  echo.
  echo 最近日志：
  if exist "%LOG%" type "%LOG%"
  pause
  exit /b 1
)

start "" "%URL%"
echo 启动成功：%URL%
echo 如果浏览器没有自动打开，请手动复制上面的地址到浏览器。
pause
`;

const readme = `# Font Parsing 离线使用包

这个文件夹已经包含网页运行所需的静态文件，可以离线本地使用。

## macOS

双击 \`启动本地网页.command\`。

如果系统提示无法打开，可以在终端进入本文件夹后执行：

\`\`\`bash
chmod +x 启动本地网页.command
./启动本地网页.command
\`\`\`

## Windows

双击 \`启动本地网页.bat\`。

## 手动方式

也可以在本文件夹执行：

\`\`\`bash
python3 -m http.server 4174 --bind 127.0.0.1
\`\`\`

然后浏览器打开：

\`\`\`
http://127.0.0.1:4174/
\`\`\`

说明：字体解析在浏览器本地完成，不会上传字体文件。

## 常见问题

- 这个离线包不会静默安装任何东西；启动脚本只是用 Python 开一个本地网页服务。
- 如果电脑没有 Python，Windows 会在你确认后尝试用 \`winget\` 安装 Python 3；macOS 会打开 Python 官方下载页，让你手动安装。
- 如果打不开 \`http://127.0.0.1:4174/\`，请看启动窗口里的提示和日志。常见原因是没有安装 Python、4174 端口被占用，或安全软件阻止本机访问。
- \`127.0.0.1\` 只代表当前这台电脑。同事在自己的电脑上使用时，也应该打开他自己电脑上的 \`http://127.0.0.1:4174/\`，不要访问你的电脑 IP。
`;

writeFileSync(join(outDir, "启动本地网页.command"), macLauncher);
writeFileSync(join(outDir, "启动本地网页.bat"), winLauncher);
writeFileSync(join(outDir, "README-离线使用.md"), readme);
chmodSync(join(outDir, "启动本地网页.command"), 0o755);

console.log(`Offline package created: ${outDir}`);
