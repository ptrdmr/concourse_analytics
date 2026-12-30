# Parse only. Never source, launch or evaluate the nightly script as a whole.
using namespace System.Management.Automation.Language
$ErrorActionPreference = 'Stop'
$src = Join-Path (Split-Path -Parent $PSScriptRoot) 'run_nightly.ps1'
$tokens = $errors = $null
$ast = [Parser]::ParseFile($src, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw "Nightly parse failed: $errors" }
$steps = @($ast.EndBlock.Statements | Where-Object {
    $_ -is [FunctionDefinitionAst] -and $_.Name -in 'Invoke-Step','Invoke-OptionalStep'
})
$pipeline = @($ast.EndBlock.Statements | Where-Object { $_ -is [TryStatementAst] })
if ($steps.Count -ne 2 -or $pipeline.Count -ne 1) { throw 'Unexpected orchestration structure' }

# Rewrite command tokens before compiling any block. Neither Python nor Git
# command strings ever reach a shell. Unknown or dynamic commands fail closed.
$redirect = @{
    'Invoke-Expression' = 'Record-Command'
    'git' = 'Fake-Status'
    'Get-Command' = 'No-Op'
    'Get-ChildItem' = 'No-Op'
    'New-Item' = 'No-Op'
    'Copy-Item' = 'No-Op'
    'Test-Path' = 'No-Op'
    'Write-Log' = 'Record-Log'
    'Invoke-GitPull' = 'Fake-Pull'
    'Invoke-GitPush' = 'Fake-Push'
    'Test-LaborOutput' = 'Fake-Labor'
    'Test-PathUnderPublicData' = 'No-Op'
    'Get-PorcelainPath' = 'No-Op'
}
$allowed = 'Invoke-Step','Invoke-OptionalStep','Out-Null','Out-Host','Join-Path',
           'Where-Object','ForEach-Object','Measure-Object','Get-Date'
function Safe-Block($node) {
    $text = $node.Extent.Text
    $nodes = $node.FindAll({
        param($n)
        $n -is [CommandAst] -or $n -is [ExitStatementAst] -or $n -is [FileRedirectionAst]
    }, $true) | Sort-Object { $_.Extent.StartOffset } -Descending
    foreach ($n in $nodes) {
        if ($n -is [FileRedirectionAst]) { throw 'Unexpected file redirection' }
        if ($n -is [ExitStatementAst]) {
            $extent = $n.Extent
            if ($extent.Text -notmatch '^exit ([01])$') { throw 'Unexpected exit' }
            $replacement = "return $($Matches[1])"
        } else {
            $name = $n.GetCommandName()
            if (!$name -or $n.InvocationOperator -ne [TokenKind]::Unknown) { throw 'Dynamic command' }
            if ($name -in $allowed) { continue }
            if (!$redirect.ContainsKey($name)) { throw "Unstubbed command: $name" }
            $extent = $n.CommandElements[0].Extent
            $replacement = $redirect[$name]
        }
        $offset = $extent.StartOffset - $node.Extent.StartOffset
        $text = $text.Remove($offset, $extent.Text.Length).Insert($offset, $replacement)
    }
    return [scriptblock]::Create($text)
}

function No-Op {}
function Record-Log($message) {
    if ($message -like 'WARN:*' -or $message -like 'ERROR:*') { $warnings.Add($message) }
}
function Fake-Pull { $calls.Add('pull') }
function Fake-Push { $calls.Add('push') }
function Fake-Labor { $calls.Add('validate labor'); return $true }
function Fake-Status {
    $calls.Add("git $args")
    if ($args -contains 'public/data') { ' M public/data/summary.json' }
}
function Record-Command([string]$command) {
    $calls.Add($command)
    $code = 0
    if ($command -eq 'python scripts/publish_business_review.py') {
        $code = $reviewExit
        if ($throwReview) { throw 'Synthetic launch failure' }
    }
    Set-Variable -Scope 1 -Name LASTEXITCODE -Value $code
}

foreach ($step in $steps) { . (Safe-Block $step) }
$body = Safe-Block $pipeline[0]
$Root = $PSScriptRoot
$SkipPush = $false
$LaborFiles = @()
$LaborSnapshot = 'unused'
$expected = @(
    'pull', 'python scripts/pull_journal.py --nightly', 'python scripts/export_dashboards.py',
    'python scripts/generate_specialty_cocktails_json.py', 'python scripts/pull_7shifts_labor.py',
    'validate labor', 'python scripts/build_employees.py', 'python scripts/publish_business_review.py',
    'python scripts/push_lane_chart.py', 'git status --porcelain', 'git add public/data',
    'git status --porcelain public/data', 'git commit', 'push',
    'python scripts/daily_review.py', 'python scripts/period_review.py --due'
)
# All publisher failures map to exit 1; additionally exercise a thrown launch error.
foreach ($case in 'nonzero','healthy','throws','healthy') {
    $reviewExit = [int]($case -eq 'nonzero')
    $throwReview = $case -eq 'throws'
    $calls = [Collections.Generic.List[string]]::new()
    $warnings = [Collections.Generic.List[string]]::new()
    $result = & $body
    if ($warnings.Count -ne [int]($case -ne 'healthy') -or
        ($warnings.Count -and $warnings[0] -notlike 'WARN: Business review *')) {
        throw "Unexpected $case warnings: $warnings"
    }
    $actual = $calls -replace '^git commit -m "chore\(data\): nightly refresh \d{4}-\d\d-\d\d"$','git commit'
    if ("$result" -ne '0' -or ($actual -join '|') -cne ($expected -join '|')) {
        throw "Unexpected $case trace (exit $result): $($calls -join ', ')"
    }
    Write-Output "PASS: $case - one complete stubbed trace, no failed-run notification"
}
