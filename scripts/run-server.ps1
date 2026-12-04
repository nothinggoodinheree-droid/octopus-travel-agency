# Dijalankan oleh Windows Scheduled Task "Octopus Travel Agency".
Set-Location 'D:\octopus-travel-agency'
& 'C:\Program Files\nodejs\node.exe' 'server.js' *>> 'data\server.log'
