# Luxen Shield GitHub Action

This repository includes a GitHub Action workflow that automatically scans your Solidity smart contracts for vulnerabilities using the Luxen Shield API.

## Overview

The workflow acts as a CI/CD Gatekeeper:
1. Triggered on Pull Requests (opening, synchronizing) and Pushes to `main`.
2. Identifies changed `.sol` files.
3. Sends code to the Luxen Shield Analysis Engine.
4. Reports findings in the GitHub Action Summary.
5. **Blocks the build** if Critical or High severity issues are found.
6. (Optional) Posts a comment on the PR if issue are found.

## Usage

Create a workflow file (e.g., `.github/workflows/security.yml`) in your repository:

```yaml
name: Luxen Shield Security Scan

on: [push, pull_request]

jobs:
  luxen-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      
      - name: Run Luxen Shield Analysis
        uses: luxenlabs/luxen-shield@main
        with:
          # failures on Critical and High severities by default
          fail_on: 'Critical,High' 
          # api_key: ${{ secrets.LUXEN_API_KEY }} # Optional
```

## Configuration Inputs

| Input | Description | Default |
|---|---|---|
| `api_key` | Authenticated API Key for Pro features | `''` |
| `fail_on` | Severity levels that trigger build failure | `Critical,High` |
| `github_token` | Token for posting PR comments | `${{ github.token }}` |

## Manual Usage

You can still run the analysis script locally if you clone this repo:

```bash
# Analyze specific files
node scripts/ci/scan.js path/to/Contract.sol

# Analyze changed files (requires git context)
node scripts/ci/scan.js
```

## Troubleshooting

- **"No .sol files changed"**: The script uses `git diff` to find changes. If run locally without arguments, ensure you are in a git repository and there are changes relative to `main` (or specify files manually).
- **API Error**: Ensure `LUXEN_API_URL` is reachable from the runner.
