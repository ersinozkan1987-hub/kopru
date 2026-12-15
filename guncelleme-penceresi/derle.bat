@echo off
REM ====================================================================
REM  Guncelleme penceresi: dist\kopru-guncelleme.exe
REM  Windowsun parcasi olan .NET Framework 4.x derleyicisiyle derlenir; ek kurulum gerekmez.
REM ====================================================================
setlocal
cd /d "%~dp0"
if not exist dist mkdir dist
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /optimize+ /target:winexe /platform:anycpu ^
  /win32icon:..\client\build\ikon.ico ^
  /resource:..\client\build\logo-256.png,logo.png ^
  /r:System.Windows.Forms.dll /r:System.Drawing.dll ^
  /out:dist\kopru-guncelleme.exe Pencere.cs
exit /b %ERRORLEVEL%
