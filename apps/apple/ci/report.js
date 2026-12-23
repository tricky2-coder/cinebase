// Turns the build and test logs into notes on the GitHub run, and saves the screenshots the tests took as small JPEGs.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const device = process.argv[2] || 'app';
const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n') : []);
const esc = s => s.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');
const tell = (kind, title, lines) => { for (let i = 0; i < lines.length && i < 200; i += 50) console.log(`::${kind} title=${device}: ${title}::${esc(lines.slice(i, i + 50).join('\n'))}`); };
const short = l => l.replace(process.cwd() + '/', '').replace(/^.*\/apps\/apple\//, '').slice(0, 600);
const once = a => [...new Set(a)];

const build = read('build.log'), test = read('test.log');
tell('error', 'does not build', once(build.filter(l => /(^|\s)(fatal )?error:/.test(l) || /The following build commands failed/.test(l)).map(short)));
tell('warning', 'warnings', once(build.filter(l => /\.swift:\d+:\d+: warning:/.test(l)).map(short)).slice(0, 60));
tell('error', 'tests failed', once(test.filter(l => /: error: |^\s*(Fatal|Thread \d+ Crashed)|xcodebuild: error|crashed/i.test(l)).map(short)).slice(0, 60));
tell('notice', 'notes', once(test.map(l => (l.match(/CB-NOTE (.*)/) || l.match(/^Test Case .*(passed|failed) \(.*/) || l.match(/^\s*Executed \d+ tests.*/) || [])[0]).filter(Boolean)).map(l => l.trim()));

// What the app was doing (see freeze.sh): while it kept a processor busy for 20 seconds, and while the test scrolled quickly
const doing = (file, kind, title) => {
  const all = read(file);
  if (!all.length) return;
  // Only the main thread draws. Its part of the tree goes up to the next thread.
  const isThread = l => /^\s+\d+ Thread_/.test(l), named = all.findIndex(l => isThread(l) && /main.thread/i.test(l));
  const from = named < 0 ? all.findIndex(isThread) : named; // without a name it is the first one
  if (from < 0) return tell(kind, title, ['no threads in ' + file]);
  const to = all.findIndex((l, i) => i > from && isThread(l));
  const main = all.slice(from, to < 0 ? undefined : to), whole = Number((main[0] || '').match(/\d+/)?.[0] || 0);
  const waits = main.filter(l => /mach_msg2?_trap/.test(l)).reduce((n, l) => n + Number(l.replace(/^[\s+!:|]*/, '').match(/^\d+/)?.[0] || 0), 0);
  const most = new Map();
  for (const l of main) {
    const m = l.replace(/^[\s+!:|]*/, '').match(/^(\d+) (.*?)\s+\(in CineBase(?:TV)?(?:\.debug\.dylib)?\)/);
    if (m) most.set(m[2].slice(0, 170), Math.max(most.get(m[2].slice(0, 170)) || 0, Number(m[1])));
  }
  const own = [...most].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([f, n]) => `${n} ${f}`);
  const top = all.findIndex(l => /Sort by top of stack/.test(l));
  tell(kind, title, [`main thread: ${whole} samples, ${waits} of them waiting`, ...own, '--- most time in', ...(top < 0 ? [] : all.slice(top + 1, top + 16).map(l => l.trim().slice(0, 170)))]);
};
for (const n of [1, 2, 3]) doing(`freeze${n}.txt`, 'warning', `busy for 20 seconds (${n})`);
doing('scroll.txt', 'notice', 'scrolling quickly');

if (fs.existsSync('result.xcresult')) {
  try {
    execFileSync('xcrun', ['xcresulttool', 'export', 'attachments', '--path', 'result.xcresult', '--output-path', 'attachments'], { stdio: 'ignore' });
    const dir = path.join('shots', device.toLowerCase().replace(/\W+/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    for (const t of JSON.parse(fs.readFileSync('attachments/manifest.json', 'utf8'))) {
      for (const a of t.attachments) {
        const name = String(a.suggestedHumanReadableName || '').replace(/_\d+_[0-9A-F-]{36}/i, '').replace(/\.\w+$/, '');
        if (!/\.(png|jpe?g|heic)$/i.test(a.exportedFileName) || !/^(tv-)?\d\d-/.test(name)) continue;
        execFileSync('sips', ['-Z', '1100', '-s', 'format', 'jpeg', '-s', 'formatOptions', '62', path.join('attachments', a.exportedFileName), '--out', path.join(dir, `${name}.jpg`)], { stdio: 'ignore' });
      }
    }
    console.log(fs.readdirSync(dir).join('\n'));
  } catch (e) { console.log(`::warning title=${device}: no screenshots::${esc(String(e.message))}`); }
}
