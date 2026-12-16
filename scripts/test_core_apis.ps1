param(
  [string]$BaseUrl = "http://127.0.0.1:8000",
  [string]$CredentialsFile = ".\var\.local_seed_credentials.json"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $CredentialsFile)) {
  Write-Error "Credentials file not found at $CredentialsFile. Run scripts.seed first."
  exit 1
}

$creds = Get-Content $CredentialsFile -Raw | ConvertFrom-Json
$shopperA = "shopper0001@example.com"
$shopperAPassword = $creds.$shopperA.password

Write-Output "1. Checking backend health..."
$health = Invoke-WebRequest -Uri "$BaseUrl/api/v1/health" -UseBasicParsing
Write-Output ("   GET /api/v1/health -> " + $health.StatusCode + " " + $health.Content)

Write-Output "2. Signing in as Shopper A ($shopperA)..."
$loginBody = @{ email = $shopperA; password = $shopperAPassword } | ConvertTo-Json
$loginRes = Invoke-WebRequest -Uri "$BaseUrl/api/v1/sessions" -Method Post -ContentType "application/json" -Body $loginBody -SessionVariable webSession -UseBasicParsing
$sessionData = $loginRes.Content | ConvertFrom-Json
$csrfHeaders = @{ "X-CSRF-Token" = $sessionData.csrf_token }
Write-Output ("   POST /api/v1/sessions -> " + $loginRes.StatusCode + " actor=" + $sessionData.actor_id + " role=" + $sessionData.role)

Write-Output "3. Retrieving own order ORD-1042..."
$ord1042 = Invoke-WebRequest -Uri "$BaseUrl/api/v1/orders/ORD-1042" -WebSession $webSession -UseBasicParsing
Write-Output ("   GET /api/v1/orders/ORD-1042 -> " + $ord1042.StatusCode)

Write-Output "4. Testing inaccessible foreign order ORD-2048..."
try {
  Invoke-WebRequest -Uri "$BaseUrl/api/v1/orders/ORD-2048" -WebSession $webSession -UseBasicParsing | Out-Null
} catch {
  Write-Output ("   GET /api/v1/orders/ORD-2048 -> " + $_.Exception.Response.StatusCode.value__ + " (expected 404)")
}

Write-Output "5. Creating a conversation..."
$convRes = Invoke-WebRequest -Uri "$BaseUrl/api/v1/conversations" -Method Post -ContentType "application/json" -Body "{}" -Headers $csrfHeaders -WebSession $webSession -UseBasicParsing
$convData = $convRes.Content | ConvertFrom-Json
$convId = $convData.conversation_id
Write-Output ("   POST /api/v1/conversations -> " + $convRes.StatusCode + " id=" + $convId + " state=" + $convData.state)

Write-Output "6. Sending a message & testing duplicate idempotency..."
$clientMsgId = [guid]::NewGuid().ToString()
$msgBody = @{ client_message_id = $clientMsgId; text = "Where is my order ORD-1042?" } | ConvertTo-Json
$msgRes = Invoke-WebRequest -Uri "$BaseUrl/api/v1/conversations/$convId/messages" -Method Post -ContentType "application/json" -Body $msgBody -Headers $csrfHeaders -WebSession $webSession -UseBasicParsing
$msgReplay = Invoke-WebRequest -Uri "$BaseUrl/api/v1/conversations/$convId/messages" -Method Post -ContentType "application/json" -Body $msgBody -Headers $csrfHeaders -WebSession $webSession -UseBasicParsing
$replayJson = $msgReplay.Content | ConvertFrom-Json
Write-Output ("   POST message -> " + $msgRes.StatusCode + " | Replay replayed=" + $replayJson.replayed)

Write-Output "7. Reading conversation history & detail..."
$histRes = Invoke-WebRequest -Uri "$BaseUrl/api/v1/conversations" -WebSession $webSession -UseBasicParsing
$detRes = Invoke-WebRequest -Uri "$BaseUrl/api/v1/conversations/$convId" -WebSession $webSession -UseBasicParsing
Write-Output ("   GET /conversations -> " + $histRes.StatusCode + " | GET /conversations/{id} -> " + $detRes.StatusCode)

Write-Output "8. Logging out cleanly..."
$logoutRes = Invoke-WebRequest -Uri "$BaseUrl/api/v1/sessions/current" -Method Delete -Headers $csrfHeaders -WebSession $webSession -UseBasicParsing
Write-Output ("   DELETE /api/v1/sessions/current -> " + $logoutRes.StatusCode)
Write-Output ("Created persistent development conversation: " + $convId)
