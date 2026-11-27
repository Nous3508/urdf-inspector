@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "ENTRY=%~dp0dist\URDF_Inspector.html"

if not exist "%ENTRY%" (
  echo.
  echo  [URDF Inspector] 还没有构建产物。
  echo.
  echo  请先在当前目录执行：
  echo      npm ci
  echo      npm run build
  echo.
  echo  构建完成后会生成 dist\URDF_Inspector.html，再次双击本文件即可打开。
  echo.
  pause
  exit /b 1
)

start "" "%ENTRY%"
exit /b 0
