param([string]$From, [switch]$NoTest)
# 자동매매 설치·업데이트 (미니피씨 윈도우용). 설치.cmd 가 깃허브에서 프로그램을 받아 이 파일을 실행함
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
$Root = Join-Path $env:USERPROFILE 'autotrade'
$Prog = Join-Path $Root 'stock'
$Data = Join-Path $env:USERPROFILE 'autotrade-data'
function Say($m){ Write-Host $m }
try {
Say ''
Say '== 자동매매 설치 =='

# 1) 노드(프로그램 실행기)
$node = Get-Command node -ErrorAction SilentlyContinue
if(-not $node){
  Say '노드(프로그램 실행기)가 없어 설치합니다. 마이크로소프트 윈겟으로 받으며 몇 분 걸립니다...'
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements --silent | Out-Host
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
  $node = Get-Command node -ErrorAction SilentlyContinue
  if(-not $node){ throw '노드 설치에 실패했습니다. 컴퓨터를 다시 켠 뒤 설치를 다시 실행해 주세요.' }
}
$NodeExe = $node.Source
Say ('노드 ' + (& $NodeExe -v) + ' 확인')

# 2) 프로그램 파일 (설정·장부·기록은 autotrade-data 폴더라 지워지지 않음)
if($From){
  New-Item -ItemType Directory -Force $Root | Out-Null
  if(Test-Path $Prog){ Remove-Item $Prog -Recurse -Force }
  Copy-Item $From $Prog -Recurse
}
if(-not (Test-Path (Join-Path $Prog 'bot\live\run.js'))){ throw '프로그램 파일이 없습니다: ' + $Prog }
Say ('프로그램 위치: ' + $Prog)

# 3) 이 컴퓨터에서 시험 (가짜 한투 서버, 실제 주문 없음)
if(-not $NoTest){
  Say '이 컴퓨터에서 시험 중 (1분 정도)...'
  $env:BROKER = 'ls'
  $o1 = & $NodeExe (Join-Path $Prog 'bot\live\test_live.js') | Select-Object -Last 1; $e1 = $LASTEXITCODE
  $o2 = & $NodeExe (Join-Path $Prog 'bot\live\test_day.js') | Select-Object -Last 1; $e2 = $LASTEXITCODE
  Remove-Item Env:BROKER
  $o3 = & $NodeExe (Join-Path $Prog 'bot\test_kis.js') | Select-Object -Last 1; $e3 = $LASTEXITCODE
  Say ('  주간 규칙 시험: ' + $o1)
  Say ('  단타 시험: ' + $o2)
  Say ('  한투 연결부 시험: ' + $o3)
  if($e1 -ne 0 -or $e2 -ne 0 -or $e3 -ne 0){ throw '시험이 통과하지 않아 설치를 멈춥니다. 이 화면을 사진으로 찍어 클로드에게 보내 주세요.' }
}

# 4) 설정 파일 만들기 (없을 때만)
& $NodeExe -e "require(process.argv[1]).settings()" (Join-Path $Prog 'bot\live\store.js')
Say ('설정·장부·기록 폴더: ' + $Data)

# 5) 예약 실행 (컴퓨터가 잠들어 있으면 깨워서 실행)
$vbs = Join-Path $Prog 'bot\windows\hidden.vbs'
function Reg($name, $script, $triggers, $hours){
  $a = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + $vbs + '" "' + $NodeExe + '" "' + $script + '"')
  $s = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours $hours)
  Register-ScheduledTask -TaskPath '\자동매매\' -TaskName $name -Action $a -Trigger $triggers -Settings $s -Force | Out-Null
}
$days = 'Tuesday','Wednesday','Thursday','Friday','Saturday'
$w1 = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $days -At '00:05'
$w2 = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $days -At '03:05'
Reg '주간 규칙' (Join-Path $Prog 'bot\live\run.js') @($w1,$w2) 1
$d1 = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At '22:20'
Reg '단타' (Join-Path $Prog 'bot\live\daytrade.js') @($d1) 9
Say '예약 실행 등록: 주간 규칙(화~토 0시 5분, 3시 5분 · 미국 장 중) / 단타(월~금 밤 10시 20분부터 미국 장 끝까지)'

# 6) 잠자기 끄기 (전원 연결 상태)
try { powercfg /change standby-timeout-ac 0 | Out-Null; powercfg /change hibernate-timeout-ac 0 | Out-Null; Say '전원 연결 시 잠자기 끔' } catch { Say '잠자기 설정은 직접 꺼 주세요 (설정 > 시스템 > 전원)' }

# 7) 바탕화면 "자동매매" 폴더에 버튼 만들기
$Desk = Join-Path ([Environment]::GetFolderPath('Desktop')) '자동매매'
New-Item -ItemType Directory -Force $Desk | Out-Null
$P = '%USERPROFILE%\autotrade\stock\bot'
$N = if($NodeExe -match '^[\x20-\x7E]+$'){ '"' + $NodeExe + '"' } else { 'node' }
function Btn($file, $lines){ Set-Content -Path (Join-Path $Desk $file) -Value (@('@echo off') + $lines + @('echo.','pause')) -Encoding ASCII }
Btn '키입력.cmd'   @("$N `"$P\live\keys.js`"")
Btn '지금확인.cmd' @("$N `"$P\live\run.js`" --check")
Btn '현황보기.cmd' @("$N `"$P\live\status_view.js`"")
Btn '설정열기.cmd' @('start "" notepad "%USERPROFILE%\autotrade-data\settings.json"')
Btn '멈추기.cmd'   @("powershell -NoProfile -ExecutionPolicy Bypass -File `"$P\windows\control.ps1`" stop")
Btn '다시켜기.cmd' @("powershell -NoProfile -ExecutionPolicy Bypass -File `"$P\windows\control.ps1`" start")
Copy-Item (Join-Path $Prog 'bot\windows\install.cmd') (Join-Path $Desk '업데이트.cmd') -Force
Say ('바탕화면 자동매매 폴더: ' + $Desk)
Remove-Item (Join-Path $Root 'new') -Recurse -Force -ErrorAction SilentlyContinue
Say ''
Say '설치 끝. 다음: 바탕화면 자동매매 폴더의 "키입력"을 눌러 증권사 앱키를 넣으세요.'
} catch {
  Say ''
  Say ('!! 설치 멈춤: ' + $_.Exception.Message)
  Say '이 화면을 사진으로 찍어 클로드에게 보내 주세요.'
}
