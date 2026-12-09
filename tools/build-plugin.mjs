import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { parameterDefinitions } from '../plugin/parameters.mjs';

const root = new URL('../', import.meta.url);

async function source(path) {
  return (await readFile(new URL(path, root), 'utf8')).replace(/\r\n/g, '\n').trimEnd();
}

async function inline(path) {
  const code = (await source(path)).replace(/^export (?=const |function |class )/gm, '');
  if (/^(import|export)\b/m.test(code)) throw new Error(`${path} ist kein eigenständiges Modul`);
  return code;
}

const { version } = JSON.parse(await source('package.json'));
const machines = await source('machines.js');
const { MACHINES } = runInNewContext(machines + '\nSKY_CONTROLS', {}, { filename: 'machines.js' });
const manifest = {
  id: 'da-sky',
  name: 'DA SKY',
  version,
  apiVersion: 1,
  description: 'Stereo-Studiohall mit zwölf Maschinen, von Room und Spring bis Shimmer und Inverse.',
  channels: { inputs: 2, outputs: 2 },
  latency: 0,
  // Nebula/Shimmer bis 30 s plus verlängertes Bass-Decay, Infinite hält länger.
  tail: 60,
  uses: ['reverbMode', 'send'],
  parameters: parameterDefinitions(MACHINES),
};

const worklet = [
  await inline('reverb-core.js'),
  await inline('plugin/processor.mjs'),
  `registerSkyPlugin(${JSON.stringify(manifest.parameters)});`,
].join('\n\n');

const [css, script] = await Promise.all([source('plugin/window.css'), source('plugin/window.js')]);
const html = (await source('plugin/window.html'))
  .replace('/* INLINE_STYLES */', () => css.replace(/<\/style/gi, '<\\/style'))
  .replace('/* INLINE_SCRIPT */', () => (machines + '\n\n' + script).replace(/<\/script/gi, '<\\/script'));

const artifact = [
  `// DA SKY ${version} · PHASE FX API v${manifest.apiVersion}`,
  '// Generiert von tools/build-plugin.mjs. Bitte nicht von Hand bearbeiten.',
  '// Ausführbarer Code.',
  `const manifest = ${JSON.stringify(manifest, null, 2)};`,
  `const worklet = ${JSON.stringify(worklet)};`,
  await inline('plugin/instance.mjs'),
  `const ui = { html: ${JSON.stringify(html)}, width: 900, height: 540 };`,
  'export default { manifest, worklet, create: createFactory(manifest.parameters), ui };',
  '',
].join('\n');

const folder = new URL('phasefx/', root);
const name = `${manifest.id}.phasefx.js`;
await mkdir(folder, { recursive: true });
await writeFile(new URL(name, folder), artifact);
console.log(`phasefx/${name} (${(Buffer.byteLength(artifact) / 1024).toFixed(1)} KiB)`);
