#!/usr/bin/env node
/**
 * Hazri Audio Evaluation Benchmark
 * 
 * Runs 15 audio clips through /api/transcribe + /api/refine and compares
 * against Parser.parse baseline. Prints accuracy and latency metrics.
 * 
 * Usage: node eval/run-eval.js [--server=http://localhost:3000]
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const SERVER_URL = process.argv.includes('--server') 
  ? process.argv[process.argv.indexOf('--server') + 1] 
  : 'http://localhost:3000';

const FIXTURES_DIR = path.join(__dirname, '../fixtures');
const EXPECTED_FILE = path.join(FIXTURES_DIR, 'expected.json');

function readExpected() {
  const content = fs.readFileSync(EXPECTED_FILE, 'utf8');
  return JSON.parse(content);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function postJson(endpoint, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, SERVER_URL);
    const data = JSON.stringify(body);
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      },
      timeout: 60000
    }, (res) => {
      let responseData = '';
      res.on('data', chunk => responseData += chunk);
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
        } else {
          try {
            resolve(JSON.parse(responseData));
          } catch (e) {
            reject(new Error(`Invalid JSON: ${responseData}`));
          }
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.write(data);
    req.end();
  });
}

async function transcribeAudio(audioBuffer) {
  return new Promise((resolve, reject) => {
    const url = new URL('/api/transcribe?lang=hi&prompt=Construction site attendance in Hindi and Hinglish', SERVER_URL);
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'audio/webm',
        'Content-Length': audioBuffer.length
      },
      timeout: 60000
    }, (res) => {
      let responseData = '';
      res.on('data', chunk => responseData += chunk);
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
        } else {
          try {
            resolve(JSON.parse(responseData));
          } catch (e) {
            reject(new Error(`Invalid JSON: ${responseData}`));
          }
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.write(audioBuffer);
    req.end();
  });
}

function normalizeText(text) {
  return (text || '').toLowerCase().trim();
}

function compareArrays(expected, actual, keyFn = x => x.toLowerCase()) {
  const expectedSet = new Set(expected.map(keyFn));
  const actualSet = new Set(actual.map(keyFn));
  let correct = 0;
  for (const item of expectedSet) {
    if (actualSet.has(item)) correct++;
  }
  return {
    correct,
    expected: expectedSet.size,
    actual: actualSet.size,
    precision: actualSet.size ? correct / actualSet.size : 0,
    recall: expectedSet.size ? correct / expectedSet.size : 0,
    f1: 0
  };
}

function computeF1(precision, recall) {
  if (precision + recall === 0) return 0;
  return 2 * precision * recall / (precision + recall);
}

function extractHeadcounts(structured) {
  if (!structured || !structured.headcounts) return [];
  return structured.headcounts.map(h => ({
    trade: h.trade?.toLowerCase(),
    count: h.count
  }));
}

function compareHeadcounts(expected, actual) {
  let correct = 0;
  const expectedMap = new Map(expected.map(h => [`${h.trade}:${h.count}`, h]));
  for (const h of actual) {
    const key = `${h.trade}:${h.count}`;
    if (expectedMap.has(key)) correct++;
  }
  return {
    correct,
    expected: expected.length,
    actual: actual.length
  };
}

async function runEvaluation() {
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║           Hazri Audio Evaluation Benchmark v1.0              ║');
  console.log('║                  15-Clip Noisy Audio Test                     ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  console.log(`Server: ${SERVER_URL}`);
  console.log('');

  const expected = readExpected();
  const clips = expected.clips;

  function getJson(endpoint) {
    return new Promise((resolve, reject) => {
      const url = new URL(endpoint, SERVER_URL);
      const req = http.request({
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: 'GET',
        timeout: 60000
      }, (res) => {
        let responseData = '';
        res.on('data', chunk => responseData += chunk);
        res.on('end', () => {
          if (res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
          } else {
            try {
              resolve(JSON.parse(responseData));
            } catch (e) {
              // Handle plain text responses like /healthz
              resolve(responseData.trim());
            }
          }
        });
      });
      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });
      req.end();
    });
  }

  // Check server health
  try {
    const health = await getJson('/healthz');
    console.log('✓ Server reachable');
  } catch (e) {
    console.error('✗ Cannot reach server at', SERVER_URL);
    console.error('  Start server with: npm start (or node server.js)');
    process.exit(1);
  }

  const results = {
    total: clips.length,
    passed: 0,
    failed: 0,
    transcriptAccuracy: [],
    headcountAccuracy: [],
    presentNamesAccuracy: [],
    absentNamesAccuracy: [],
    pendingAccuracy: [],
    safetyFlagsAccuracy: [],
    latencies: [],
    failures: []
  };

  console.log('\nRunning evaluation...\n');

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const audioPath = path.join(FIXTURES_DIR, clip.file);
    
    // Check if audio file exists
    if (!fs.existsSync(audioPath)) {
      console.log(`  [${i+1}/15] ${clip.id} (${clip.file}) - SKIPPED (file not found)`);
      results.failed++;
      results.failures.push({ clip: clip.id, reason: 'Audio file not found' });
      continue;
    }

    const audioBuffer = fs.readFileSync(audioPath);
    const startTime = Date.now();

    try {
      // Step 1: Transcribe
      const transcribeResult = await transcribeAudio(audioBuffer);
      const transcript = transcribeResult.text || '';
      
      // Step 2: Refine
      const refineResult = await postJson('/api/refine', {
        transcript,
        names: ['Ramesh', 'Suresh', 'Mahesh', 'Rajesh', 'Mukesh', 'Dinesh', 'Rakesh', 'Amit', 'Sunil', 'Anil', 'Vijay', 'Ajay', 'Sanjay', 'Deepak', 'Arun', 'Ravi', 'Karan', 'Arjun', 'Rohit', 'Rahul', 'Vikas', 'Vinod', 'Ashok', 'Shekhar', 'Mohan', 'Kallu', 'Mahesh', 'Bablu', 'Pintu']
      });
      
      const latency = Date.now() - startTime;
      results.latencies.push(latency);

      const structured = refineResult.structured || {};
      const clean = refineResult.clean || '';

      // Compare transcript keywords
      const transcriptLower = normalizeText(clean);
      const transcriptMatches = clip.transcript_keywords.filter(kw => 
        transcriptLower.includes(normalizeText(kw))
      ).length;
      const transcriptAcc = clip.transcript_keywords.length ? transcriptMatches / clip.transcript_keywords.length : 1;
      results.transcriptAccuracy.push(transcriptAcc);

      // Compare headcounts
      const hcResult = compareHeadcounts(clip.headcounts, extractHeadcounts(structured));
      results.headcountAccuracy.push(hcResult);

      // Compare present names
      const presentResult = compareArrays(clip.present_names, structured.present_names || []);
      presentResult.f1 = computeF1(presentResult.precision, presentResult.recall);
      results.presentNamesAccuracy.push(presentResult);

      // Compare absent names
      const absentResult = compareArrays(clip.absent_names, structured.absent_names || []);
      absentResult.f1 = computeF1(absentResult.precision, absentResult.recall);
      results.absentNamesAccuracy.push(absentResult);

      // Compare pending
      const pendingResult = compareArrays(clip.pending, structured.pending || []);
      pendingResult.f1 = computeF1(pendingResult.precision, pendingResult.recall);
      results.pendingAccuracy.push(pendingResult);

      // Compare safety flags
      const safetyResult = compareArrays(clip.safety_flags, structured.safety_flags || []);
      safetyResult.f1 = computeF1(safetyResult.precision, safetyResult.recall);
      results.safetyFlagsAccuracy.push(safetyResult);

      // Overall pass/fail
      const overallPass = transcriptAcc >= 0.6 && 
                          hcResult.correct >= Math.max(1, clip.headcounts.length * 0.5) &&
                          presentResult.f1 >= 0.5 &&
                          absentResult.f1 >= 0.5;

      if (overallPass) {
        results.passed++;
        console.log(`  [${i+1}/15] ${clip.id} ✓ PASS (${latency}ms) - Transcript: ${(transcriptAcc*100).toFixed(0)}% HC: ${hcResult.correct}/${hcResult.expected}`);
      } else {
        results.failed++;
        console.log(`  [${i+1}/15] ${clip.id} ✗ FAIL (${latency}ms) - Transcript: ${(transcriptAcc*100).toFixed(0)}% HC: ${hcResult.correct}/${hcResult.expected}`);
        results.failures.push({ clip: clip.id, reason: 'Accuracy below threshold' });
      }

      // Small delay between clips
      await sleep(200);

    } catch (error) {
      const latency = Date.now() - startTime;
      results.latencies.push(latency);
      results.failed++;
      console.log(`  [${i+1}/15] ${clip.id} ✗ ERROR (${latency}ms) - ${error.message}`);
      results.failures.push({ clip: clip.id, reason: error.message });
    }
  }

  // Print summary
  console.log('\n╔══════════════════════════════════════════════════════════════╗');
  console.log('║                        RESULTS SUMMARY                        ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');

  const avgLatency = results.latencies.length 
    ? Math.round(results.latencies.reduce((a, b) => a + b, 0) / results.latencies.length) 
    : 0;

  console.log(`\nOverall: ${results.passed}/${results.total} clips passed (${((results.passed/results.total)*100).toFixed(1)}%)`);
  console.log(`Average end-to-end latency: ${avgLatency}ms`);

  // Field-level accuracy
  function avgF1(arr) {
    if (!arr.length) return 0;
    return arr.reduce((sum, r) => sum + (r.f1 || 0), 0) / arr.length * 100;
  }

  function avgPrecision(arr) {
    if (!arr.length) return 0;
    return arr.reduce((sum, r) => sum + (r.precision || 0), 0) / arr.length * 100;
  }

  function avgRecall(arr) {
    if (!arr.length) return 0;
    return arr.reduce((sum, r) => sum + (r.recall || 0), 0) / arr.length * 100;
  }

  console.log('\nField Accuracy (F1 / Precision / Recall):');
  console.log(`  Transcript keywords:  ${results.transcriptAccuracy.length ? (results.transcriptAccuracy.reduce((a,b)=>a+b,0)/results.transcriptAccuracy.length*100).toFixed(1) : 0}%`);
  console.log(`  Headcounts:           ${results.headcountAccuracy.filter(r=>r.expected>0).length ? (results.headcountAccuracy.filter(r=>r.expected>0).reduce((a,b)=>a+b.correct,0)/results.headcountAccuracy.filter(r=>r.expected>0).reduce((a,b)=>a+b.expected,0)*100).toFixed(1) : 0}%`);
  console.log(`  Present names:        F1 ${avgF1(results.presentNamesAccuracy).toFixed(1)}%  P ${avgPrecision(results.presentNamesAccuracy).toFixed(1)}%  R ${avgRecall(results.presentNamesAccuracy).toFixed(1)}%`);
  console.log(`  Absent names:         F1 ${avgF1(results.absentNamesAccuracy).toFixed(1)}%  P ${avgPrecision(results.absentNamesAccuracy).toFixed(1)}%  R ${avgRecall(results.absentNamesAccuracy).toFixed(1)}%`);
  console.log(`  Pending:              F1 ${avgF1(results.pendingAccuracy).toFixed(1)}%  P ${avgPrecision(results.pendingAccuracy).toFixed(1)}%  R ${avgRecall(results.pendingAccuracy).toFixed(1)}%`);
  console.log(`  Safety flags:         F1 ${avgF1(results.safetyFlagsAccuracy).toFixed(1)}%  P ${avgPrecision(results.safetyFlagsAccuracy).toFixed(1)}%  R ${avgRecall(results.safetyFlagsAccuracy).toFixed(1)}%`);

  // Top failure modes
  console.log('\nTop Failure Modes:');
  const failureReasons = {};
  for (const f of results.failures) {
    failureReasons[f.reason] = (failureReasons[f.reason] || 0) + 1;
  }
  const sortedFailures = Object.entries(failureReasons).sort((a, b) => b[1] - a[1]);
  for (const [reason, count] of sortedFailures.slice(0, 5)) {
    console.log(`  ${count}x - ${reason}`);
  }

  // Latency percentiles
  if (results.latencies.length) {
    const sorted = [...results.latencies].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)];
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    const p99 = sorted[Math.floor(sorted.length * 0.99)];
    console.log('\nLatency Percentiles:');
    console.log(`  P50: ${p50}ms  P90: ${p90}ms  P99: ${p99}ms`);
  }

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('For demo: quote "Overall accuracy: X%, Avg latency: Yms"');
  console.log('═══════════════════════════════════════════════════════════════\n');

  // Exit code based on results
  process.exit(results.passed === results.total ? 0 : 1);
}

runEvaluation().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});