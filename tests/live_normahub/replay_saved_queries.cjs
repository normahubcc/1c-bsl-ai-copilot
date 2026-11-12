// Offline selected-SELECT replay. No inference, NormaHub key or BSL host execution.
// The operator CLI reads its external signing key for the isolated 1C job.
// Parameter values below come from frozen task requirements, never model output.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { request: makeRequest } = require('../helpers/runnerData');
const { queryChoices } = require('../../out/features/create-validation-plan/model/queryChoices');
const { additionalParameterNames } = require('../../out/entities/runner/model/parameters');
const { sha256Text } = require('../../out/shared/lib/sha256');

process.umask(0o077);
const [inputArg, outputArg, keyDirectoryArg] = process.argv.slice(2);
if (!inputArg || !outputArg || !keyDirectoryArg) throw Error('Pass saved live run, new output directory and external operator key directory.');
const input = path.resolve(inputArg), output = path.resolve(outputArg), keyDirectory = path.resolve(keyDirectoryArg);
if (fs.existsSync(output)) throw Error('Output directory must be new.');
const profileFile = path.join(input, 'operator-profile.json');
const profile = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
assert.equal(profile.schemaVersion, 2);
assert.equal(profile.kind, 'query_text_fixture_v2');
const corpus = JSON.parse(fs.readFileSync(path.join(input, 'corpus-before-run.json'), 'utf8')).cases;
const saved = JSON.parse(fs.readFileSync(path.join(input, 'results.json'), 'utf8')).results;
const bindings = {
    q09: [{ name: 'Число', value: { type: 'number', value: '2' } }],
    q10: [{ name: 'ТочноеЧисло', value: { type: 'number', value: '9007199254740993.125' } }],
    q11: [{ name: 'ДатаОстатков', value: { type: 'date', value: '2025-12-31T23:59:59' } }],
    q18: [{ name: 'Текст', value: { type: 'string', value: 'A;"B"' } }]
};
const ids = Object.keys(bindings);
for (const id of ids) {
    const task = corpus.find(item => item.id === id), result = saved.find(item => item.id === id);
    assert.ok(task && result?.status === 'unbound_model_parameter', `${id}: expected saved unsupported AI candidate`);
}
fs.mkdirSync(output, { mode: 0o700 });
const write = (name, value) => fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2), { mode: 0o600 });
const cli = path.resolve(__dirname, '../../dist/runner-cli.js');
const summary = [];
for (const id of ids) {
    const task = corpus.find(item => item.id === id), result = saved.find(item => item.id === id);
    const choices = queryChoices(result.generated);
    assert.equal(choices.length, 1, `${id}: one complete selected SELECT required`);
    const choice = choices[0], parameters = bindings[id];
    assert.deepEqual(additionalParameterNames(choice.query).map(name => name.toLowerCase()).sort(),
        parameters.map(parameter => parameter.name.toLowerCase()).sort(), `${id}: bindings must be independently declared and exact`);
    const request = makeRequest(profile, choice.query, true);
    request.schemaVersion = 2;
    request.parameters = parameters;
    request.candidateCode = result.generated;
    request.candidate.candidateHash = sha256Text(result.generated);
    request.selection = { start: choice.start, end: choice.end, format: choice.format };
    request.contract.id = `offline.replay.${id}`;
    request.contract.intent = task.intent;
    request.contract.requirement = { reference: `own-live-corpus/${id}`,
        sha256: crypto.createHash('sha256').update(task.intent, 'utf8').digest('hex') };
    request.contract.preconditions = ['Own fixture only: A/W1 rows 6+6, stock 10; no other records.'];
    request.contract.assertion.mode = task.mode;
    request.contract.assertion.expected = task.expected;
    const requestFile = path.join(output, `${id}-request.json`), destination = path.join(output, `${id}-engine`);
    write(`${id}-request.json`, request);
    const run = spawnSync(process.execPath, [cli, 'run', '--profile', profileFile, '--request', requestFile,
        '--private-key', path.join(keyDirectory, 'private.pem'), '--output', destination],
        { encoding: 'utf8', timeout: 180000, maxBuffer: 2 * 1024 * 1024 });
    write(`${id}-cli.json`, { exitCode: run.status, stdout: run.stdout, stderr: run.stderr });
    const assessmentFile = path.join(destination, 'assessment.json');
    const assessment = fs.existsSync(assessmentFile) ? JSON.parse(fs.readFileSync(assessmentFile, 'utf8')) : null;
    let signatureVerified = false;
    if (assessment?.queryExecutionVerified) {
        const verify = spawnSync(process.execPath, [cli, 'verify', '--profile', profileFile, '--request', requestFile,
            '--challenge', path.join(destination, 'challenge.json'), '--receipt', path.join(destination, 'receipt.json'),
            '--public-key', path.join(keyDirectory, 'public.pem')],
            { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024 });
        signatureVerified = verify.status === 0;
        write(`${id}-verify.json`, { exitCode: verify.status, stdout: verify.stdout, stderr: verify.stderr });
    }
    const row = { id, originalStatus: result.status, modelCalled: false, fullBslExecution: 'not_run',
        selectedQueryHash: sha256Text(choice.query), runnerExitCode: run.status,
        queryExecutionVerified: assessment?.queryExecutionVerified ?? false,
        comparison: assessment?.comparison?.status ?? 'not_run', signatureVerified };
    summary.push(row);
    write('summary.json', summary);
    console.log(JSON.stringify(row));
}
