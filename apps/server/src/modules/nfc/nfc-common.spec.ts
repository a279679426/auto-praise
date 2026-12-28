import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check, digest, target } from './nfc-common.js';
import { parseImport } from './nfc-import.js';
import { schemas } from './nfc-contract.js';
const fixtures = JSON.parse(
  readFileSync(
    new URL('../../../../../plan/stage-a/ndef-uri-cases.json', import.meta.url),
    'utf8',
  ),
) as { url: string; messageSizeBytes: number }[];
describe('NFC contract and encoding', () => {
  it('keeps runtime validation synchronized with the reviewed OpenAPI', () => {
    const source = JSON.parse(
      readFileSync(
        new URL(
          '../../../../../plan/stage-a/nfc-openapi.json',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    expect(schemas).toEqual(source.components.schemas);
  });
  for (const [index, row] of fixtures.entries())
    it(`NDEF fixture ${index + 1}`, () =>
      expect(target(row.url).messageSizeBytes).toBe(row.messageSizeBytes));
  it('preserves full URL and parameter ordering', () => {
    const url = 'https://nfc.example/t/A?b=2&a=%2F';
    expect(target(url).targetUrl).toBe(url);
    expect(target(url).targetDigest).not.toBe(
      target(url.replace('b=2&a=%2F', 'a=%2F&b=2')).targetDigest,
    );
  });
  for (const url of [
    'http://example.org',
    'https://localhost/t/a',
    'https://a:b@example.org/',
    'https://example.org/#a',
    ' https://example.org',
    'https://example.org/\n',
  ])
    it('rejects unsafe URL ' + JSON.stringify(url), () =>
      expect(() => target(url)).toThrow(),
    );
  it('uses property-order independent request fingerprints', () =>
    expect(digest({ a: 1, b: { c: 2 } })).toBe(digest({ b: { c: 2 }, a: 1 })));
  it('rejects credential extras and invalid tokens', () =>
    expect(() =>
      check('PairComplete', {
        requestId: 'x',
        sessionId: 'x',
        sessionSecret: 'bad',
        terminalToken: 'bad',
        extra: true,
      }),
    ).toThrow());
  it('requires exactly one source for a task and a reason for overwrite', () => {
    const input = {
      requestId: crypto.randomUUID(),
      merchantId: 'm',
      storeId: 's',
      terminalId: 't',
      writePolicy: 'EMPTY_ONLY',
      expiresAt: new Date().toISOString(),
    };
    expect(() => check('TaskInput', input)).toThrow();
    expect(() =>
      check('TaskInput', {
        ...input,
        targetUrl: 'https://example.org',
        entryId: 'e',
      }),
    ).toThrow();
    expect(() =>
      check('TaskInput', {
        ...input,
        targetUrl: 'https://example.org',
        writePolicy: 'OVERWRITE',
      }),
    ).toThrow();
    expect(
      check('TaskInput', { ...input, targetUrl: 'https://example.org' }),
    ).toBeTruthy();
  });
  it('requires the exact verification structure', () =>
    expect(() =>
      check('Verification', {
        permitId: 'p',
        readbackUrl: 'https://example.org',
        recordsTotal: 2,
        uriRecordCount: 1,
        liveRead: true,
        observedAt: new Date().toISOString(),
      }),
    ).toThrow());
  it('parses quoted CSV and refuses inconsistent columns', async () => {
    expect(
      await parseImport({
        originalname: 'test.csv',
        buffer: Buffer.from('sequence,url,remark\n1,https://example.org,"a,b"'),
      }),
    ).toEqual([{ sequence: '1', url: 'https://example.org', remark: 'a,b' }]);
    await expect(
      parseImport({
        originalname: 'test.csv',
        buffer: Buffer.from('url\na,b'),
      }),
    ).rejects.toThrow();
  });
  it('rejects invalid archives and excessive rows', async () => {
    await expect(
      parseImport({ originalname: 'x.xlsx', buffer: Buffer.from('not a zip') }),
    ).rejects.toThrow();
    await expect(
      parseImport({
        originalname: 'x.csv',
        buffer: Buffer.from('url\n' + 'https://example.org\n'.repeat(1001)),
      }),
    ).rejects.toThrow();
  });
  it('parses the supported XLSX table', async () => {
    const buffer = readFileSync(
      new URL(
        '../../../../../test/fixtures/nfc-import/valid.xlsx',
        import.meta.url,
      ),
    );
    expect(await parseImport({ originalname: 'tasks.xlsx', buffer })).toEqual([
      { sequence: '0', url: 'https://example.org' },
    ]);
  });
  it('decodes XLSX XML escapes without changing signed URL parameters', async () => {
    const buffer = readFileSync(
      new URL(
        '../../../../../test/fixtures/nfc-import/query.xlsx',
        import.meta.url,
      ),
    );
    expect(
      (await parseImport({ originalname: 'tasks.xlsx', buffer }))[0].url,
    ).toBe('https://example.org/t/A?b=2&a=%2F');
  });
  for (const fixture of [
    'formula',
    'external',
    'entity',
    'zip-limit',
    'malformed',
  ])
    it('refuses XLSX ' + fixture, async () => {
      const buffer = readFileSync(
        new URL(
          '../../../../../test/fixtures/nfc-import/' + fixture + '.xlsx',
          import.meta.url,
        ),
      );
      await expect(
        parseImport({ originalname: 'tasks.xlsx', buffer }),
      ).rejects.toThrow();
    });
});
