# Serve the app from this PC and open it in Chrome on a USB-connected Android phone.
# Uses `adb reverse`, so the phone reaches the dev server as http://localhost:5173 over the cable
# (no Wi-Fi needed, nothing exposed on the network). Edits hot-reload on the phone.
# Sends no taps: it only opens the URL with an intent.
param([int]$Port = 5173, [string]$Adb = $(if ($env:ANDROID_HOME) { Join-Path $env:ANDROID_HOME "platform-tools\adb.exe" } else { "adb" }))
$ErrorActionPreference = "Stop"
$dev = & $Adb devices | Select-String "\sdevice$"
if (-not $dev) { throw "No phone found. Plug it in, unlock it and accept the USB debugging prompt." }
& $Adb reverse "tcp:$Port" "tcp:$Port" | Out-Null
& $Adb shell am start -a android.intent.action.VIEW -d "http://localhost:$Port/" -p com.android.chrome | Out-Null
Write-Host "Opened http://localhost:$Port/ on the phone. Press Ctrl+C to stop the server."
# Bind to 127.0.0.1: adb reverse connects over IPv4, and Vite's default may listen on IPv6 only.
npx.cmd vite --host 127.0.0.1 --port $Port --strictPort
