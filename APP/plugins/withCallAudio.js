const { withMainApplication, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

function registerPackage(source) {
  if (source.includes('add(CallAudioPackage())')) return source;
  const marker = 'PackageList(this).packages.apply {';
  if (!source.includes(marker)) throw new Error('CallAudio: MainApplication package list could not be found');
  return source.replace(marker, `${marker}\n          add(CallAudioPackage())`);
}
async function writeSources(androidRoot, packageName) {
  const target = path.join(androidRoot, 'app/src/main/java', ...packageName.split('.'));
  await fs.mkdir(target, { recursive: true });
  for (const name of ['CallAudioModule.kt', 'CallAudioPackage.kt']) {
    const source = await fs.readFile(path.join(__dirname, 'call-audio', name), 'utf8');
    await fs.writeFile(path.join(target, name), source.replaceAll('__PACKAGE__', packageName));
  }
}
module.exports = function withCallAudio(config) {
  config = withMainApplication(config, config => {
    config.modResults.contents = registerPackage(config.modResults.contents);
    return config;
  });
  return withDangerousMod(config, ['android', async config => {
    await writeSources(config.modRequest.platformProjectRoot, config.android.package);
    return config;
  }]);
};
module.exports.registerPackage = registerPackage;
module.exports.writeSources = writeSources;
