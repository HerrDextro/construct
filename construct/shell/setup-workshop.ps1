# Sets up what agents need to change Construct: its source code, and the tools to build it.
# Started by Construct itself the first time it is needed. Safe to run again if it was interrupted.
param([string]$Profile = "$env:LOCALAPPDATA\Construct", [string]$Release = '0.0.0')

$ErrorActionPreference = 'Stop'
$repo = 'https://github.com/HerrDextro/construct.git'
$source = Join-Path $Profile 'source'

function Update-SearchPath {
    $env:Path = @(
        [Environment]::GetEnvironmentVariable('Path', 'Machine')
        [Environment]::GetEnvironmentVariable('Path', 'User')
        "$env:USERPROFILE\.local\bin"
        "$env:APPDATA\npm"
    ) -join ';'
}

function Install-Tool([string]$Command, [string]$Package, [string]$Name) {
    if (Get-Command $Command -ErrorAction SilentlyContinue) { return }
    Write-Host "Installing $Name..." -ForegroundColor Cyan
    winget install --exact --id $Package --silent --accept-source-agreements --accept-package-agreements
    Update-SearchPath
    if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) { throw "$Name could not be installed." }
}

function Invoke-Step([string]$Description, [scriptblock]$Step, [int]$Attempts = 1) {
    for ($attempt = 1; ; $attempt++) {
        Write-Host $Description -ForegroundColor Cyan
        & $Step
        if ($LASTEXITCODE -eq 0) { return }
        if ($attempt -ge $Attempts) { throw "That didn't work: $Description" }
        Write-Host "That didn't work. Trying again in $($attempt * 10) seconds..." -ForegroundColor Yellow
        Start-Sleep -Seconds ($attempt * 10)
    }
}

try {
    Write-Host "`nSetting up Construct's workshop. This needs about 4 GB of disk space.`n"
    Update-SearchPath
    Install-Tool git 'Git.Git' 'Git'
    Install-Tool node 'OpenJS.NodeJS.LTS' 'Node.js'
    Install-Tool claude 'Anthropic.ClaudeCode' 'Claude Code'

    if (-not (Test-Path "$source\.git")) {
        # Kept apart until it is complete, so that closing this window halfway doesn't leave a broken copy.
        $partial = "$source.partial"
        Invoke-Step 'Downloading the source...' -Attempts 4 {
            if (Test-Path $partial) { Remove-Item $partial -Recurse -Force }
            git -c core.longpaths=true clone --config core.longpaths=true --config core.autocrlf=false $repo $partial
        }
        Move-Item $partial $source
    }
    Set-Location $source
    # Everything over base Element is worked out against this branch.
    if (-not (git branch --list upstream)) { Invoke-Step 'Finding base Element...' { git branch upstream origin/upstream } }
    if (-not (git config user.email)) {
        git config user.name 'Construct'
        git config user.email 'construct@localhost'
    }

    # A copy from before Construct could bring itself up to date. Newer ones do this from inside the app.
    if ($Release -ne '0.0.0') {
        Invoke-Step 'Looking for updates...' -Attempts 3 { git fetch --quiet origin "+refs/tags/v${Release}:refs/tags/v$Release" }
        git merge-base --is-ancestor "v$Release" HEAD
        if ($LASTEXITCODE -ne 0) {
            if (git status --porcelain) { throw "There are changes in $source that aren't committed. Commit or discard them first." }
            Write-Host "Adding what is new in $Release to your copy..." -ForegroundColor Cyan
            git merge --quiet --no-edit "v$Release"
            if ($LASTEXITCODE -ne 0) {
                git merge --abort
                throw "Your own features clash with version $Release. They are safe in $source, and Construct works without them."
            }
        }
    }

    if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
        Invoke-Step 'Installing pnpm...' -Attempts 3 { npm install --global pnpm@12.25.1 }
    }
    Invoke-Step 'Installing dependencies...' -Attempts 3 { pnpm install --frozen-lockfile }
    Invoke-Step 'Building...' { pnpm construct build }
    Set-Content -Path (Join-Path $Profile 'workshop.txt') -Value $source -Encoding utf8

    Write-Host "`nDone. Go back to Construct." -ForegroundColor Green
    Start-Sleep -Seconds 3
}
catch {
    Write-Host "`n$_" -ForegroundColor Red
    Read-Host 'Press Enter to close. You can start this again from Construct'
    exit 1
}
