// @vitest-environment happy-dom
// Dosyadan IoC içe alma: uzantıya göre sütun kuralı ve metin kodlaması.

import { describe, expect, it } from 'vitest';

import { initBatchExport } from './batch-csv';
import { decodeIocFileBytes, parseFileToIocLines } from './file-input';
import { popupState } from '@/ui/popup/state';

describe('parseFileToIocLines', () => {
  it('keeps whole lines in text files: URLs with , and ; are not cut', () => {
    const text = 'https://evil.com/x;jsessionid=abc\nhttps://evil.com/a?x=1,2\nhxxps://evil[.]com/p,q';
    expect(parseFileToIocLines(text, 'iocs.txt')).toEqual([
      'https://evil.com/x;jsessionid=abc',
      'https://evil.com/a?x=1,2',
      'hxxps://evil[.]com/p,q',
    ]);
    expect(parseFileToIocLines('https://a.example/x,y')).toEqual(['https://a.example/x,y']);
  });

  it('splits tab-delimited text (Excel "Text (Tab delimited)") on tabs only', () => {
    expect(parseFileToIocLines('indicator\tnote\nevil.com\tseen, twice\n# skip\n8.8.8.8', 'export.txt'))
      .toEqual(['evil.com', '8.8.8.8']);
  });

  it('reads the first CSV column in .csv files, honouring quotes', () => {
    expect(parseFileToIocLines('ioc;type\nevil.com;domain\n"https://a.com/x,y",malicious', 'list.CSV'))
      .toEqual(['evil.com', 'https://a.com/x,y']);
  });
});

describe('decodeIocFileBytes', () => {
  const utf16 = (s: string, be: boolean) =>
    new Uint8Array([...(be ? [0xfe, 0xff] : [0xff, 0xfe]),
      ...[...s].flatMap((ch) => (be ? [0, ch.charCodeAt(0)] : [ch.charCodeAt(0), 0]))]).buffer;

  it('decodes UTF-16 LE/BE (BOM) and UTF-8 files', () => {
    for (const be of [false, true]) {
      expect(parseFileToIocLines(decodeIocFileBytes(utf16('evil.com\r\n8.8.8.8', be)), 'u.txt'))
        .toEqual(['evil.com', '8.8.8.8']);
    }
    const utf8 = new TextEncoder().encode('﻿pример.рф\n1.1.1.1').buffer as ArrayBuffer;
    expect(parseFileToIocLines(decodeIocFileBytes(utf8), 'u.txt')).toEqual(['pример.рф', '1.1.1.1']);
  });
});

describe('imported file name', () => {
  it('labels the batch with the file only while the lines still match the import', () => {
    popupState.lastImportedFileName = 'iocs.txt';
    popupState.lastImportedLinesKey = 'a.com\nb.com';
    initBatchExport(['a.com', 'b.com']);
    expect(popupState.lastImportedFileName).toBe('iocs.txt');
    initBatchExport(['a.com', 'c.com']);
    expect(popupState.lastImportedFileName).toBe('');
    initBatchExport(['a.com', 'b.com']);
    expect(popupState.lastImportedFileName).toBe('');
  });
});
