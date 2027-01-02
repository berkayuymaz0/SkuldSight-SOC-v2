import { describe, expect, it } from 'vitest';
import { defangIoc, defangText } from './defang';

describe('defangIoc', () => {
  it.each([
    ['evil.com', 'domain', 'evil[.]com'],
    ['1.2.3.4', 'ip', '1[.]2[.]3[.]4'],
    ['https://evil.com/a.php', 'url', 'hxxps://evil[.]com/a.php'],
    ['2001:db8::1', 'ip', '2001:db8::1'],
    ['d41d8cd98f00b204e9800998ecf8427e', 'file', 'd41d8cd98f00b204e9800998ecf8427e'],
  ])('%s', (value, kind, expected) => {
    expect(defangIoc(value, kind)).toBe(expected);
  });
});
import { refangText } from './normalize';

describe('defangText', () => {
  it.each([
    ['https://evil.com/a.php?u=http://x.org/b', 'hxxps://evil[.]com/a.php?u=hxxp://x[.]org/b', []],
    ['IOC: evil.com', 'IOC: evil[.]com', ['evil.com']],
    ['login.evil.com, evil.com.', 'login[.]evil[.]com, evil[.]com.', ['evil.com']],
    ['notevil.com evil.com.tr', 'notevil.com evil.com.tr', ['evil.com']],
    ['1.2.3.4:8080 and 11.2.3.4', '1[.]2[.]3[.]4:8080 and 11.2.3.4', ['1.2.3.4']],
    ['setup.exe v2.3.1', 'setup.exe v2.3.1', ['evil.com']],
  ])('%s', (input, output, hosts) => {
    expect(defangText(input, hosts)).toBe(output);
    expect(defangText(output, hosts)).toBe(output);
    expect(refangText(output)).toBe(input);
  });

  it('does not defang an already defanged host twice', () => {
    expect(defangText('https://evil[.]com/', ['evil.com'])).toBe('hxxps://evil[.]com/');
  });
});
