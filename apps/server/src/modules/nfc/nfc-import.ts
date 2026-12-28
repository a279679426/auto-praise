import { parse } from 'csv-parse/sync';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { fail } from './nfc-common.js';

const LIMIT = 20 * 1024 * 1024;
type Node = Record<string, unknown>;
const obj = (value: unknown): Node =>
  value !== null && typeof value === 'object' ? (value as Node) : {};
const list = (value: unknown): unknown[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];
const xml = (value: string) => {
  if (/<!DOCTYPE|<!ENTITY/i.test(value))
    fail('IMPORT_INVALID', '不支持 XML 实体或 DTD', 400);
  if (XMLValidator.validate(value) !== true)
    fail('IMPORT_INVALID', 'XML 文件格式错误', 400);
  return new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    processEntities: true,
    isArray: (name) =>
      ['row', 'c', 'si', 'r', 't', 'sheet', 'Relationship'].includes(name),
  }).parse(value) as Node;
};
async function unzip(buffer: Buffer): Promise<Map<string, Buffer>> {
  const zip = await new Promise<ZipFile>((resolve, reject) =>
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (err, file) => (err ? reject(err) : resolve(file)),
    ),
  );
  return new Promise((resolve, reject) => {
    const files = new Map<string, Buffer>();
    let total = 0;
    let entries = 0;
    let settled = false;
    const stop = (error: unknown) => {
      if (settled) return;
      settled = true;
      zip.close();
      reject(error);
    };
    zip.on('error', () => stop(new Error('INVALID_ZIP')));
    zip.on('entry', (entry: Entry) => {
      if (
        ++entries > 500 ||
        entry.uncompressedSize > LIMIT ||
        (total += entry.uncompressedSize) > LIMIT ||
        entry.generalPurposeBitFlag & 1 ||
        /(^\/|\\|(^|\/)\.\.\/|vbaProject|externalLinks)/i.test(
          entry.fileName,
        ) ||
        files.has(entry.fileName)
      )
        return stop(new Error('UNSAFE_ZIP'));
      if (entry.fileName.endsWith('/')) {
        zip.readEntry();
        return;
      }
      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return stop(new Error('INVALID_ZIP'));
        let size = 0;
        const chunks: Buffer[] = [];
        stream.on('error', () => stop(new Error('INVALID_ZIP')));
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > entry.uncompressedSize || size > LIMIT) {
            stream.destroy();
            stop(new Error('ZIP_LIMIT'));
          } else chunks.push(chunk);
        });
        stream.on('end', () => {
          if (settled) return;
          if (size !== entry.uncompressedSize)
            return stop(new Error('INVALID_ZIP'));
          files.set(entry.fileName, Buffer.concat(chunks));
          zip.readEntry();
        });
      });
    });
    zip.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(files);
      }
    });
    zip.readEntry();
  });
}
function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(text).join('');
  const node = obj(value);
  if ('#text' in node) return text(node['#text']);
  if ('t' in node) return text(node.t);
  if ('r' in node) return text(node.r);
  return '';
}
export async function parseImport(file: {
  originalname: string;
  buffer: Buffer;
}): Promise<Record<string, string>[]> {
  if (!file.buffer.length || file.buffer.length > 2 * 1024 * 1024)
    fail('IMPORT_INVALID', '文件为空或超过 2MiB', 413);
  try {
    let cells: string[][];
    if (/\.csv$/i.test(file.originalname)) {
      const source = new TextDecoder('utf-8', { fatal: true }).decode(
        file.buffer,
      );
      cells = parse(source, {
        bom: true,
        skip_empty_lines: true,
        max_record_size: 16384,
        relax_column_count: false,
      }) as string[][];
    } else if (/\.xlsx$/i.test(file.originalname)) {
      const files = await unzip(file.buffer);
      for (const [name, content] of files)
        if (
          /\.xml$|\.rels$/i.test(name) &&
          /<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External|<[^>]*:?f(?:\s|>)/i.test(
            content.toString('utf8'),
          )
        )
          fail('IMPORT_INVALID', '文件包含公式或外部引用', 400);
      const workbook = files.get('xl/workbook.xml');
      const relations = files.get('xl/_rels/workbook.xml.rels');
      if (!workbook || !relations) throw new Error('NO_WORKBOOK');
      const sheets = list(
        obj(obj(xml(workbook.toString()).workbook).sheets).sheet,
      );
      if (sheets.length !== 1)
        fail('IMPORT_INVALID', '请仅保留一个工作表', 400);
      const rid = obj(sheets[0])['@_r:id'];
      const relation = list(
        obj(xml(relations.toString()).Relationships).Relationship,
      )
        .map(obj)
        .find((r) => r['@_Id'] === rid);
      let sheetName = text(relation?.['@_Target']);
      sheetName = sheetName.startsWith('/')
        ? sheetName.slice(1)
        : 'xl/' + sheetName;
      if (sheetName.includes('..')) throw new Error('BAD_WORKSHEET');
      const sheet = files.get(sheetName);
      if (!sheet) throw new Error('NO_WORKSHEET');
      const shared = files.get('xl/sharedStrings.xml');
      const strings = shared
        ? list(obj(xml(shared.toString()).sst).si).map(text)
        : [];
      const rows = list(
        obj(obj(xml(sheet.toString()).worksheet).sheetData).row,
      );
      if (rows.length > 1001)
        fail('IMPORT_INVALID', '文件最多 1000 行数据', 400);
      cells = rows.map((row) => {
        const result: string[] = [];
        for (const cell of list(obj(row).c).map(obj)) {
          const match = text(cell['@_r']).match(/^([A-Z]{1,2})[1-9]\d*$/);
          if (!match) throw new Error('BAD_CELL');
          let index = 0;
          for (const ch of match[1]) index = index * 26 + ch.charCodeAt(0) - 64;
          index--;
          if (index > 3 || result[index] !== undefined)
            throw new Error('BAD_COLUMN');
          const v = text(cell.v);
          let value =
            cell['@_t'] === 's'
              ? strings[Number(v)]
              : cell['@_t'] === 'inlineStr'
                ? text(cell.is)
                : v;
          if (value === undefined) throw new Error('BAD_STRING');
          result[index] = value;
        }
        return Array.from({ length: 4 }, (_, i) => result[i] ?? '');
      });
      const length = cells[0]?.findLastIndex((v) => v !== '') ?? -1;
      cells = cells.map((row) => row.slice(0, length + 1));
    } else fail('IMPORT_INVALID', '仅支持 CSV 或 XLSX', 400);
    if (cells.length < 2 || cells.length > 1001)
      fail('IMPORT_INVALID', '文件需要 1 至 1000 行数据', 400);
    const headers = cells[0].map((v) => v.trim());
    if (
      new Set(headers).size !== headers.length ||
      headers.some(
        (h) => !['sequence', 'url', 'entryId', 'remark'].includes(h),
      ) ||
      !headers.some((h) => h === 'url' || h === 'entryId')
    )
      fail('IMPORT_INVALID', '列名应为 sequence、url、entryId、remark', 400);
    return cells
      .slice(1)
      .map((row) =>
        Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])),
      );
  } catch (e) {
    if (e instanceof Error && 'getStatus' in e) throw e;
    fail('IMPORT_INVALID', '文件格式错误或内容超出限制', 400);
  }
}
