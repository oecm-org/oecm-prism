import { chmod, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { buildSite, SITES } from '../src/sites.ts';
import { temporary, testConfig, write } from './helpers.ts';

/** Stands in for Archi: a program that gets the arguments of Java, and for the screen it draws on. */
async function fakeArchi(java: string): Promise<string> {
  const directory = await temporary();
  await write(directory, {
    'java/bin/java': `#!/bin/sh\n${java}`,
    'bin/xvfb-run': '#!/bin/sh\nshift\nexec "$@"',
    'archi/plugins/org.eclipse.equinox.launcher_1.jar': '',
  });
  await chmod(join(directory, 'java/bin/java'), 0o755);
  await chmod(join(directory, 'bin/xvfb-run'), 0o755);
  onTestFinished(() => void vi.unstubAllEnvs());
  vi.stubEnv('JAVA_HOME', join(directory, 'java'));
  vi.stubEnv('PATH', `${join(directory, 'bin')}:${process.env['PATH']}`);
  return join(directory, 'archi');
}

describe('the report of Archi', () => {
  it('is made of the ArchiMate export and opens at the first diagram', async () => {
    const config = await testConfig({
      ARCHI_DIR: await fakeArchi(`
        while [ $# -gt 0 ]; do
          case $1 in
            --xmlexchange.import) read=$2 ;;
            --html.createReport) write=$2 ;;
          esac
          shift
        done
        cp "$read" "$write/index.html"`),
    });
    await write(config.exports, {
      'archimate/model.xml':
        '<a href="elements/x.html">x</a><a href="model/views/view a.html">A</a><a href="model/views/b.html">B</a>',
    });
    const output = resolve(await temporary(), 'site');
    await buildSite(SITES['archi']!, config, output, new AbortController().signal);
    expect(await readFile(join(output, 'index.html'), 'utf8')).toContain('elements/x.html');
    expect(await readdir(output)).toEqual(['index.html']);
    expect(await SITES['archi']!.start!(output)).toBe('?view=view+a');
  });

  it('says what Archi said when there is none, since Archi ends well after an error', async () => {
    const config = await testConfig({
      ARCHI_DIR: await fakeArchi(`
        echo 'org.xml.sax.SAXParseException; lineNumber: 7: No such attribute'
        echo '	at somewhere'`),
    });
    await expect(
      buildSite(SITES['archi']!, config, await temporary(), new AbortController().signal),
    ).rejects.toThrow(/^org\.xml\.sax\.SAXParseException; lineNumber: 7: No such attribute$/);
  });

  it('leaves nothing behind, also when it is stopped', async () => {
    const config = await testConfig({ ARCHI_DIR: await fakeArchi('sleep 30') });
    const stop = new AbortController();
    const directory = await temporary();
    const built = buildSite(SITES['archi']!, config, join(directory, 'site'), stop.signal);
    const files = () => readdir(directory, { recursive: true });
    await vi.waitFor(async () => expect(await files()).toContain('site/.archi/output'));
    stop.abort(new Error('stopped'));
    await expect(built).rejects.toThrow('stopped');
    expect(await files()).toEqual([]);
  });
});
