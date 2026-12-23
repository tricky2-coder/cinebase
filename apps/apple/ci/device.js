// Prints the id of the newest simulator with this name: node ci/device.js "iPhone 17 Pro"
const { execFileSync } = require('child_process');
const all = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { maxBuffer: 1e8 })).devices;
const version = r => (r.match(/(\d+)-(\d+)/) || [0, 0, 0]).slice(1).map(Number);
const found = Object.keys(all).sort((a, b) => version(b)[0] - version(a)[0] || version(b)[1] - version(a)[1])
  .flatMap(r => all[r]).find(d => d.name === process.argv[2]);
if (!found) {
  console.error(`::error::There is no simulator called ${process.argv[2]}. There are: ${[...new Set(Object.values(all).flat().map(d => d.name))].join(', ')}`);
  process.exit(1);
}
console.log(found.udid);
