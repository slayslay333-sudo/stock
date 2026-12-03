param([string]$what)
# 자동매매 예약 실행 멈추기 / 다시 켜기
$tasks = Get-ScheduledTask -TaskPath '\자동매매\' -ErrorAction SilentlyContinue
if(-not $tasks){ Write-Host '등록된 예약 실행이 없습니다. 설치를 먼저 하세요.'; exit }
if($what -eq 'stop'){ $tasks | Disable-ScheduledTask | Out-Null; Write-Host '자동매매 예약 실행을 멈췄습니다. (들고 있는 주식은 그대로입니다)' }
else { $tasks | Enable-ScheduledTask | Out-Null; Write-Host '자동매매 예약 실행을 다시 켰습니다.' }
$tasks = Get-ScheduledTask -TaskPath '\자동매매\'
foreach($t in $tasks){ Write-Host (' · ' + $t.TaskName + ': ' + $(if($t.State -eq 'Disabled'){'멈춤'}else{'켜짐'})) }
