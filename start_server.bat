@echo off
chcp 65001 >nul
echo ================================================
echo   AP Monitoring System - Local Server
echo ================================================
echo.
echo Starting PHP built-in server on port 8000...
echo.
echo Access the dashboard at: http://localhost:8000
echo Press Ctrl+C to stop the server
echo.

php -S localhost:8000 -t .

pause