import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const API_URL = process.env.LUXEN_API_URL || 'https://luxenaudit.onrender.com/analyze';
const API_KEY = process.env.LUXEN_API_KEY || ''; // Optional key if required by endpoint
const FAIL_ON = process.env.FAIL_ON || 'Critical,High'; // Can be 'Critical', 'High', 'Medium', 'Low'
const GITHUB_TOKEN = process.env.GITHUB_TOKEN; // Needed for commenting on PRs

async function main() {
  console.log(' Starting Luxen Shield Analysis...');
  console.log(` Target API: ${API_URL}`);

  // 1. Identify changed .sol files
  let savedFiles = [];
  
  // Check for manual files via args
  const manualFiles = process.argv.slice(2).filter(arg => arg.endsWith('.sol'));
  if (manualFiles.length > 0) {
      console.log(` Manual files provided: ${manualFiles.join(', ')}`);
      savedFiles = manualFiles.map(f => path.resolve(f)); 
  } else {
      // In a composite action, we are running in the user's repo context.
      // We need to be careful about git commands if the user didn't fetch deep enough.
      try {
        // Only fetch diff for PRs or fallback to all files
        // In GitHub Actions, GITHUB_BASE_REF is the target branch, GITHUB_HEAD_REF is the source branch
        const baseRef = process.env.GITHUB_BASE_REF || 'main'; // Default to main if not provided (e.g. push event)
        console.log(` Comparing against origin/${baseRef}...`);
        
        // Fetch base branch to ensure diff works (if inside git repo)
        try {
            execSync(`git fetch origin ${baseRef} --depth=1`, { stdio: 'ignore' }); 
        } catch (e) {
            // ignore fetch error if not in git repo
        }
    
        const diffCommand = `git diff --name-only origin/${baseRef} -- '*.sol'`;
        const files = execSync(diffCommand).toString().trim().split('\n').filter(f => f);
        
        if (files.length === 0) {
          console.log('✅ No .sol files changed. Skipping analysis.');
          process.exit(0);
        }
        
        savedFiles = files;
        console.log(` Found ${files.length} changed Solidity files:`);
        files.forEach(f => console.log(` - ${f}`));
    
      } catch (error) {
        console.warn('⚠️ Could not determine changed files via git. Usage: node scan.js [file1.sol] [file2.sol]');
        console.error(error.message);
        process.exit(1); 
      }
  }

  // 2. Analyze each file
  let allFindings = [];
  let hasFailure = false;

  for (const file of savedFiles) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      console.log(`Analysing ${file}...`);
      
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(API_KEY ? { 'Authorization': `Bearer ${API_KEY}` } : {})
        },
        body: JSON.stringify({ code: content })
      });

      if (!response.ok) {
        throw new Error(`API returned ${response.status}: ${response.statusText}`);
      }

      const result = await response.json();
      
      // The API response structure matches lib/scanner.ts: { findings: [...] }
      if (result.findings && result.findings.length > 0) {
        result.findings.forEach(finding => {
          allFindings.push({ ...finding, file });
        });
      }
      
    } catch (err) {
      console.error(`❌ Error analysing ${file}:`, err.message);
      // Don't crash the whole process, just log error for this file
    }
  }

  // 3. Report Results
  if (allFindings.length === 0) {
    console.log('✅ No vulnerabilities found via Luxen Shield.');
    process.exit(0);
  }

  console.log('\n🔍 --- Analysis Results ---');
  
  // Group by file
  const findingsByFile = allFindings.reduce((acc, finding) => {
    acc[finding.file] = acc[finding.file] || [];
    acc[finding.file].push(finding);
    return acc;
  }, {});

  let summaryMarkdown = `## 🛡️ Luxen Shield Security Report\n\n`;
  let failLevels = FAIL_ON.split(',').map(l => l.trim().toLowerCase());

  for (const [file, findings] of Object.entries(findingsByFile)) {
    console.log(`\nFile: ${file}`);
    summaryMarkdown += `### 📄 ${file}\n\n`;
    
    summaryMarkdown += `| ID | Severity | Title | Line |\n`;
    summaryMarkdown += `|---|---|---|---|\n`;

    findings.forEach(f => {
      const severityIcon = f.type === 'Critical' ? '🔴' : f.type === 'High' ? '🟠' : f.type === 'Medium' ? '🟡' : '🔵';
      console.log(`  ${severityIcon} [${f.type}] ${f.title} (Line ${f.line})`);
      
      summaryMarkdown += `| ${f.id} | ${severityIcon} ${f.type} | ${f.title} | ${f.line} |\n`;

      if (failLevels.includes(f.type.toLowerCase())) {
        hasFailure = true;
      }
    });
    summaryMarkdown += `\n`;
  }

  // 4. Post to GitHub PR (if Token available)
  if (GITHUB_TOKEN && process.env.GITHUB_REPOSITORY && process.env.GITHUB_PR_NUMBER) {
    // We need to determine PR number. In 'pull_request', it's in context.
    // Easier to use standard 'actions/github-script' step in YAML to post comment, 
    // or just print markdown to a file and let a subsequent step handle it.
    // Let's write to a summary file for GITHUB_STEP_SUMMARY
    
    if (process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryMarkdown);
    }
  } else {
      console.log('\n(Skipping PR comment - no GITHUB_TOKEN or PR context)');
  }

  if (hasFailure) {
    console.error(`\n❌ Analysis failed: Critical/High vulnerabilities detected.`);
    process.exit(1);
  } else {
    console.log(`\n✅ Analysis passed (No Critical/High issues).`);
    process.exit(0);
  }
}

main().catch(err => {
  console.error('Fatal Script Error:', err);
  process.exit(1);
});
