import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  PROTOCOL_VERSION,
  searchUkPublicTenders,
  evaluateBidNoBidChecklist,
  explainUkProcurementThresholds,
} from '../server/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');

function walkFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

class StdioMcpClient {
  constructor(env = {}) {
    this.child = spawn(process.execPath, [path.join(PLUGIN_ROOT, 'server/index.mjs')], {
      cwd: PLUGIN_ROOT,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.stderr = '';
    this.nextId = 1;
    this.pending = new Map();
    this.rl = readline.createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const message = JSON.parse(trimmed);
      if (message.id !== undefined && this.pending.has(message.id)) {
        const { resolve, timer } = this.pending.get(message.id);
        clearTimeout(timer);
        this.pending.delete(message.id);
        resolve(message);
      }
    });
    this.child.stderr.on('data', (chunk) => {
      this.stderr += chunk.toString('utf8');
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    const payload = { jsonrpc: '2.0', id, method, params };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for response to ${method} (stderr: ${this.stderr})`));
      }, 5000);
      this.pending.set(id, { resolve, timer });
      this.child.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  async close() {
    this.rl.close();
    this.child.stdin.end();
    await new Promise((resolve) => {
      this.child.once('exit', resolve);
      setTimeout(() => {
        this.child.kill('SIGTERM');
        resolve();
      }, 1000);
    });
  }
}

test('plugin manifests, MCP config, docs and zero em-dash constraint', () => {
  const rootManifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'plugin.json'), 'utf8'));
  const dotPluginManifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, '.plugin/plugin.json'), 'utf8'));
  const mcpConfig = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'mcp.json'), 'utf8'));

  for (const manifest of [rootManifest, dotPluginManifest]) {
    assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    assert.equal(manifest.name, 'tenderlead');
    assert.equal(manifest.homepage, 'https://tenderlead.co.uk');
    assert.deepEqual(manifest.author, {
      name: 'Studea Limited',
      email: 'hello@tenderlead.co.uk',
      url: 'https://tenderlead.co.uk',
    });
    assert.equal(manifest.license, 'MIT');
  }

  assert.equal(dotPluginManifest.logo, 'https://tenderlead.co.uk/apple-touch-icon.png');
  assert.equal(mcpConfig.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
  assert.equal(mcpConfig.mcpServers.tenderlead.type, 'streamable-http');
  assert.equal(mcpConfig.mcpServers.tenderlead.url, 'https://tenderlead.co.uk/mcp');
  assert.equal(mcpConfig.mcpServers['tenderlead-uk-public'].type, 'stdio');
  assert.equal(mcpConfig.mcpServers['tenderlead-uk-public'].command, 'node');
  assert.deepEqual(mcpConfig.mcpServers['tenderlead-uk-public'].args, ['./server/index.mjs']);

  const skillText = fs.readFileSync(path.join(PLUGIN_ROOT, 'skills/tenderlead-uk-tenders/SKILL.md'), 'utf8');
  assert.match(skillText, /^---\nname: tenderlead-uk-tenders\n/);
  assert.match(skillText, /https:\/\/tenderlead\.co\.uk/);

  const licenseText = fs.readFileSync(path.join(PLUGIN_ROOT, 'LICENSE'), 'utf8');
  assert.match(licenseText, /MIT License/);
  assert.match(licenseText, /Studea Limited/);

  const submissionText = fs.readFileSync(path.join(PLUGIN_ROOT, 'SUBMISSION.md'), 'utf8');
  assert.match(submissionText, /DR 57/);
  assert.match(submissionText, /hello@tenderlead\.co\.uk/);

  const readmeText = fs.readFileSync(path.join(PLUGIN_ROOT, 'README.md'), 'utf8');
  assert.match(readmeText, /search_uk_public_tenders/);

  const allFiles = walkFiles(PLUGIN_ROOT);
  for (const file of allFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('\u2014'), false, `Found prohibited em dash in ${path.relative(PLUGIN_ROOT, file)}`);
  }
});

test('stdio MCP server lifecycle, tools/list annotations and offline stub calls', async () => {
  const requestsSeen = [];
  const stubServer = http.createServer((req, res) => {
    requestsSeen.push({ method: req.method, url: req.url });
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    if (reqUrl.pathname === '/cf') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        releases: [
          {
            ocid: 'ocds-b5fd17-cf-1',
            id: '11111111-1111-4111-8111-111111111111',
            date: '2026-12-09T09:00:00Z',
            buyer: { name: 'Camden Council' },
            tender: {
              id: '11111111-1111-4111-8111-111111111111',
              title: 'Cloud Security Monitoring Support',
              description: 'Managed SOC and cloud security service for council systems.',
              procurementMethod: 'open',
              value: { amount: 145000, currency: 'GBP' },
              tenderPeriod: { endDate: '2026-12-30T12:00:00Z' },
              items: [{ classification: { id: '72000000' } }],
              documents: [{ url: 'https://www.contractsfinder.service.gov.uk/Notice/11111111-1111-4111-8111-111111111111' }],
            },
          },
        ],
      }));
      return;
    }
    if (reqUrl.pathname === '/fat') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        releases: [
          {
            ocid: 'ocds-h6vhtk-fat-1',
            id: '045678-2026',
            date: '2026-12-10T10:30:00Z',
            buyer: { name: 'NHS Digital Services Trust' },
            tender: {
              id: '045678-2026',
              title: 'NHS Cloud Platform Migration',
              description: 'Hospital cloud migration and DevOps engineering.',
              procurementMethod: 'open',
              value: { amountGross: 360000, currency: 'GBP' },
              tenderPeriod: { endDate: '2027-01-12T17:00:00Z' },
              items: [{ classification: { id: '72222300' } }],
            },
          },
        ],
      }));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  await new Promise((resolve) => stubServer.listen(0, '127.0.0.1', resolve));
  const { port } = stubServer.address();
  const client = new StdioMcpClient({
    TENDERLEAD_CONTRACTS_FINDER_API_URL: `http://127.0.0.1:${port}/cf`,
    TENDERLEAD_FIND_A_TENDER_API_URL: `http://127.0.0.1:${port}/fat`,
  });

  try {
    const initResp = await client.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'grok-test', version: '1.0.0' },
    });
    assert.equal(initResp.result.protocolVersion, PROTOCOL_VERSION);
    assert.equal(initResp.result.serverInfo.name, 'tenderlead-uk-public');

    client.notify('notifications/initialized', {});

    const listResp = await client.request('tools/list', {});
    const tools = listResp.result.tools;
    assert.deepEqual(tools.map((t) => t.name), [
      'search_uk_public_tenders',
      'evaluate_bid_no_bid_checklist',
      'explain_uk_procurement_thresholds',
    ]);
    for (const tool of tools) {
      assert.deepEqual(tool.annotations, {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      });
      assert.ok(tool.inputSchema);
    }

    const searchResp = await client.request('tools/call', {
      name: 'search_uk_public_tenders',
      arguments: { query: 'cloud', limit: 10 },
    });
    assert.equal(searchResp.result.isError, undefined);
    const searchData = searchResp.result.structuredContent;
    assert.equal(searchData.ok, true);
    assert.equal(searchData.count, 2);
    assert.equal(searchData.tenderlead_url, 'https://tenderlead.co.uk');
    assert.equal(searchData.notices[0].buyer, 'NHS Digital Services Trust');
    assert.equal(searchData.notices[0].value.amount, 300000);
    assert.equal(searchData.notices[0].notice_url, 'https://www.find-tender.service.gov.uk/Notice/045678-2026');
    assert.equal(searchData.notices[1].buyer, 'Camden Council');
    assert.equal(searchData.notices[1].notice_url, 'https://www.contractsfinder.service.gov.uk/Notice/11111111-1111-4111-8111-111111111111');
    assert.equal(requestsSeen.every((req) => req.method === 'GET'), true);

    const bidResp = await client.request('tools/call', {
      name: 'evaluate_bid_no_bid_checklist',
      arguments: {
        title: 'NHS Cloud Platform Migration',
        buyer: 'NHS Digital Services Trust',
        route_type: 'open',
        buyer_type: 'nhs',
        sector_match: 'strong',
        prior_similar_buyer: true,
        region_match: true,
        case_study_count: 3,
        has_mandatory_accreditations: true,
        working_days_to_deadline: 18,
        team_capacity_available: true,
        mobilisation_feasible: true,
        incumbent_entrenched: false,
        bid_effort_proportionate: true,
      },
    });
    const bidData = bidResp.result.structuredContent;
    assert.equal(bidData.decision, 'BID');
    assert.ok(bidData.total_score >= 75);
    assert.equal(bidData.checks.length, 5);

    const skipResp = await client.request('tools/call', {
      name: 'evaluate_bid_no_bid_checklist',
      arguments: {
        title: 'Closed Framework Call-off',
        route_type: 'framework',
        holds_required_framework: false,
        sector_match: 'strong',
        case_study_count: 4,
        has_mandatory_accreditations: true,
      },
    });
    const skipData = skipResp.result.structuredContent;
    assert.equal(skipData.decision, 'SKIP');
    assert.ok(skipData.disqualifiers.length >= 1);

    const reviewResp = await client.request('tools/call', {
      name: 'evaluate_bid_no_bid_checklist',
      arguments: {
        title: 'Council Data Discovery',
        route_type: 'framework',
        sector_match: 'strong',
        region_match: true,
        case_study_count: 2,
        working_days_to_deadline: 16,
        team_capacity_available: true,
      },
    });
    const reviewData = reviewResp.result.structuredContent;
    assert.equal(reviewData.decision, 'REVIEW');
    assert.ok(reviewData.open_questions.length >= 1);

    const thresholdResp = await client.request('tools/call', {
      name: 'explain_uk_procurement_thresholds',
      arguments: {
        authority_type: 'all',
        estimated_value_gbp: 150000,
        value_includes_vat: false,
      },
    });
    const thresholdData = thresholdResp.result.structuredContent;
    assert.equal(thresholdData.thresholds.central_government.goods_and_services.amount_gbp, 135018);
    assert.equal(thresholdData.thresholds.sub_central.goods_and_services.amount_gbp, 207720);
    assert.equal(thresholdData.thresholds.central_government.below_threshold.amount_gbp, 12000);
    assert.equal(thresholdData.thresholds.sub_central.below_threshold.amount_gbp, 30000);
    assert.equal(thresholdData.value_assessment.estimated_vat_inclusive_gbp, 180000);
    assert.equal(thresholdData.value_assessment.authorities.central_government.classification, 'above_regulated_threshold');
    assert.equal(thresholdData.value_assessment.authorities.sub_central.classification, 'regulated_below_threshold');
    assert.equal(thresholdData.references.tenderlead_scoring_guide, 'https://tenderlead.co.uk/bid-no-bid-scoring');

    assert.equal(client.stderr, '');
  } finally {
    await client.close();
    await new Promise((resolve) => stubServer.close(resolve));
  }
});

test('graceful offline/network error handling via injectable fetch and stdio unreachable endpoint', async () => {
  const failingFetch = async () => {
    throw new Error('connect ECONNREFUSED 127.0.0.1:9');
  };
  const offlineResult = await searchUkPublicTenders(
    { query: 'devops', source: 'all' },
    { fetch: failingFetch, timeoutMs: 250 },
  );
  assert.equal(offlineResult.isError, true);
  assert.equal(offlineResult.payload.ok, false);
  assert.equal(offlineResult.payload.error, 'uk_tender_api_unavailable');
  assert.equal(offlineResult.payload.source_errors.length, 2);
  assert.equal(offlineResult.payload.tenderlead_url, 'https://tenderlead.co.uk');

  const slowAbortFetch = async (_url, init) => {
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
  };
  const timeoutResult = await searchUkPublicTenders(
    { source: 'contracts_finder' },
    { fetch: slowAbortFetch, timeoutMs: 120 },
  );
  assert.equal(timeoutResult.isError, true);
  assert.match(timeoutResult.payload.source_errors[0].reason, /Timed out/i);

  const client = new StdioMcpClient({
    TENDERLEAD_CONTRACTS_FINDER_API_URL: 'http://127.0.0.1:1/unreachable-cf',
    TENDERLEAD_FIND_A_TENDER_API_URL: 'http://127.0.0.1:1/unreachable-fat',
    TENDERLEAD_FETCH_TIMEOUT_MS: '500',
  });
  try {
    await client.request('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'offline-test', version: '1' } });
    const callResp = await client.request('tools/call', {
      name: 'search_uk_public_tenders',
      arguments: { query: 'cloud' },
    });
    assert.equal(callResp.result.isError, true);
    assert.equal(callResp.result.structuredContent.error, 'uk_tender_api_unavailable');

    // Verify server stays alive and handles deterministic tools cleanly afterwards.
    const pingResp = await client.request('ping', {});
    assert.deepEqual(pingResp.result, {});
  } finally {
    await client.close();
  }

  // Exercise direct exports cleanly too.
  const directCheck = evaluateBidNoBidChecklist({ title: 'Minimal notice' });
  assert.equal(directCheck.decision, 'REVIEW');
  assert.ok(directCheck.open_questions.length >= 4);
  const weakFitCheck = evaluateBidNoBidChecklist({
    title: 'Low-fit hardware roll-out',
    route_type: 'open',
    sector_match: 'weak',
    case_study_count: 0,
    has_mandatory_accreditations: true,
    working_days_to_deadline: 6,
    team_capacity_available: false,
    incumbent_entrenched: true,
    bid_effort_proportionate: false,
  });
  assert.equal(weakFitCheck.decision, 'SKIP');
  assert.ok(weakFitCheck.total_score < 55);
  const directThresholds = explainUkProcurementThresholds({ authority_type: 'central_government' });
  assert.equal(directThresholds.thresholds.sub_central, undefined);
});
