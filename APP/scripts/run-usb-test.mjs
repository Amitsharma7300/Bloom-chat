import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.dirname(app);
const backend = path.join(root, 'BACKEND');
const data = path.join(app, 'qa', 'device-api');
const apk = path.join(app, 'Bloom-USB-Test.apk');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Run-Bloom-USB-Test.cmd [--build] [--serial DEVICE_SERIAL]');
  process.exit(0);
}
const adb = path.join(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'), 'platform-tools', 'adb.exe');
const env = { ...process.env, NODE_ENV: 'production', EXPO_PUBLIC_API_URL: 'http://localhost:5000', DATA_DIR: data, PORT: '5000' };
function run(command, parameters, cwd = root, capture = false) {
  const result = spawnSync(command, parameters, { cwd, env, windowsHide: true, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(command)} failed. ${capture ? result.stderr || '' : ''}`);
  return result.stdout || '';
}
async function health() {
  try {
    const response = await fetch('http://127.0.0.1:5000/health', { signal: AbortSignal.timeout(2000) });
    const value = await response.json();
    if (value.service !== 'bloomchat-api') throw new Error('Port 5000 is occupied by another service.');
    return response.ok && value.status === 'ok';
  } catch (error) {
    if (error.message.includes('occupied')) throw error;
    return false;
  }
}
try {
  const serialIndex = args.indexOf('--serial');
  let serial = serialIndex >= 0 ? args[serialIndex + 1] : null;
  if (!serial) {
    const devices = [...run(adb, ['devices'], root, true).matchAll(/^([^\s]+)\s+device\s*$/gm)].map(match => match[1]);
    if (devices.length !== 1) throw new Error('Connect one authorized USB phone, or pass --serial DEVICE_SERIAL.');
    serial = devices[0];
  }
  if (args.includes('--build')) {
    const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java.exe') : 'java';
    run(java, ['-Xmx64m', '-Xms64m', '-Dorg.gradle.appname=gradlew', '-jar', 'gradle/wrapper/gradle-wrapper.jar', 'assembleUsbTest', '--console', 'plain', '--no-daemon', '-PreactNativeArchitectures=arm64-v8a', '--max-workers=2'], path.join(app, 'android'));
    fs.copyFileSync(path.join(app, 'android', 'app', 'build', 'outputs', 'apk', 'usbTest', 'app-usbTest.apk'), apk);
  }
  if (!fs.existsSync(apk)) throw new Error('The APK is missing. Run this launcher with --build first.');
  if (!(await health())) {
    run(process.execPath, [path.join(backend, 'node_modules', 'typescript', 'bin', 'tsc')], backend);
    fs.mkdirSync(data, { recursive: true });
    const out = fs.openSync(path.join(data, 'server.log'), 'a');
    const err = fs.openSync(path.join(data, 'server-error.log'), 'a');
    const server = spawn(process.execPath, ['dist/index.js'], { cwd: backend, env, detached: true, windowsHide: true, stdio: ['ignore', out, err] });
    server.on('error', error => console.error(error.message));
    server.unref();
    fs.closeSync(out); fs.closeSync(err);
    if (server.pid) fs.writeFileSync(path.join(data, 'server.pid'), String(server.pid));
    for (let attempt = 0; attempt < 30 && !(await health()); attempt++) await new Promise(resolve => setTimeout(resolve, 500));
    if (!(await health())) throw new Error('The API did not start. Check APP/qa/device-api/server-error.log.');
  }
  run(adb, ['-s', serial, 'reverse', 'tcp:5000', 'tcp:5000']);
  run(adb, ['-s', serial, 'install', '-r', apk]);
  run(adb, ['-s', serial, 'shell', 'am', 'start', '-n', 'com.indiery1235.bloomchatmobile.usbtest/com.indiery1235.bloomchatmobile.MainActivity']);
  console.log('Bloom Test is running. Keep the computer and USB connection active while testing.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
