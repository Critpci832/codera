// Pinned toolchains. Every file comes from the project's official distribution and is
// verified against the checksum published by that project before it is used.
// Values for the non-GitHub toolchains are produced by scripts/pin-runtimes.mjs, which
// reads each project's own checksum files and re-downloads the file to confirm them.
import type { RuntimeDef, SelfTest } from './manager';
import { PINNED } from './pinned';

const PBS = 'https://github.com/astral-sh/python-build-standalone/releases/download/20241206/';
const TEMURIN = 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13%2B9/';
const PWSH = 'https://github.com/PowerShell/PowerShell/releases/download/v7.6.10/';

const helloC = '#include <stdio.h>\nint main(void) { printf("42\\n"); return 0; }\n';
const helloCpp = '#include <iostream>\n#include <string>\n#include <vector>\nint main() { std::vector<std::string> v{"4", "2"}; std::cout << v[0] << v[1] << std::endl; }\n';
const zigTests = (exe: string): SelfTest[] => [
  { exe, args: ['cc', '-std=c17', '-O0', '-g0', '-fno-sanitize=all', '-o', 'hello' + (exe.endsWith('.exe') ? '.exe' : ''), 'hello.c'], files: { 'hello.c': helloC }, env: { ZIG_GLOBAL_CACHE_DIR: '{dir}/.zig-cache', ZIG_LOCAL_CACHE_DIR: '{work}/.zc' }, timeoutMs: 900_000, label: 'Preparing the C compiler (one-time, takes about a minute)' },
  { exe, args: ['c++', '-std=c++20', '-O0', '-g0', '-fno-sanitize=all', '-o', 'hello2' + (exe.endsWith('.exe') ? '.exe' : ''), 'hello.cpp'], files: { 'hello.cpp': helloCpp }, env: { ZIG_GLOBAL_CACHE_DIR: '{dir}/.zig-cache', ZIG_LOCAL_CACHE_DIR: '{work}/.zc' }, timeoutMs: 1_800_000, label: 'Building the C++ standard library (one-time, can take a few minutes)' },
];

export const RUNTIME_CATALOG: RuntimeDef[] = [
  {
    id: 'python', name: 'Python', version: '3.12.8',
    source: 'github.com/astral-sh/python-build-standalone (release 20241206)',
    smokeTest: ['-c', 'import sys, json, sqlite3; print(sys.version_info[:2])'],
    platforms: {
      'win32-x64': { url: PBS + 'cpython-3.12.8%2B20241206-x86_64-pc-windows-msvc-install_only_stripped.tar.gz', sha256: '236aaa1b7b7ceecc7f327df50a8a45fbe32e9449427fa18541b94e78873cb513', sizeMB: 21, exe: 'python/python.exe', format: 'tar.gz' },
      'win32-ia32': { url: PBS + 'cpython-3.12.8%2B20241206-i686-pc-windows-msvc-install_only_stripped.tar.gz', sha256: '8e62562ef4cef48ba77dc8ccf3d0505fc7dfbb43fc2b611fe823878c06169676', sizeMB: 20, exe: 'python/python.exe', format: 'tar.gz' },
      'linux-x64': { url: PBS + 'cpython-3.12.8%2B20241206-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz', sha256: 'a19f6765df233ec3943c5e975c104a2ffd60ba1258cb038d7d6b8208308921c0', sizeMB: 30, exe: 'python/bin/python3', format: 'tar.gz' },
    },
  },
  {
    id: 'jdk', name: 'Java (Eclipse Temurin JDK)', version: '21.0.13',
    source: 'Eclipse Adoptium — github.com/adoptium/temurin21-binaries',
    platforms: {
      'win32-x64': { artifacts: [{ url: TEMURIN + 'OpenJDK21U-jdk_x64_windows_hotspot_21.0.13_9.zip', sha256: 'a4dbaa05fca4bd89d84584e58c459bd732efebb1722af80ab13c6516832004f9', sizeMB: 196, format: 'zip', strip: 1 }], exe: 'bin/java.exe', tests: [{ exe: 'bin/javac.exe', args: ['-version'] }] },
      'linux-x64': { artifacts: [{ url: TEMURIN + 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.13_9.tar.gz', sha256: 'd7f5d5cf865a2902b70ff549b97586a7d3f234e016f041ab447ea740c7d66d1c', sizeMB: 198, format: 'tar.gz', strip: 1 }], exe: 'bin/java', tests: [{ exe: 'bin/javac', args: ['-version'] }] },
    },
  },
  {
    id: 'kotlin', name: 'Kotlin compiler', version: '2.5.0', deps: ['jdk'],
    source: 'JetBrains — github.com/JetBrains/kotlin',
    platforms: Object.fromEntries(['win32-x64', 'linux-x64'].map(k => [k, {
      artifacts: [{ url: 'https://github.com/JetBrains/kotlin/releases/download/v2.5.0/kotlin-compiler-2.5.0.zip', sha256: 'eed3e0c994d7588d27f74e80c5623a97118006d78ed2c5bb756af97903815a27', sizeMB: 87, format: 'zip' as const, strip: 1 }],
      exe: 'lib/kotlin-compiler.jar', tests: [],
    }])),
  },
  {
    id: 'zig', name: 'C & C++ compiler (Zig / Clang)', version: '0.13.0',
    source: 'Zig Software Foundation — the official "ziglang" package on pypi.org',
    platforms: {
      'win32-x64': { artifacts: [{ url: 'https://files.pythonhosted.org/packages/e0/0c/66f4710aedf5544e15779ff9c6e770322986e15daf9299b1a4df0be19e09/ziglang-0.13.0-py3-none-win_amd64.whl', sha256: 'b64b2aa936ebbfeecfbb2611df331a5474edebe1246b98c2f56d6ae4d58b71fc', sizeMB: 76, format: 'zip' }], exe: 'ziglang/zig.exe', tests: zigTests('ziglang/zig.exe') },
      'linux-x64': { artifacts: [{ url: 'https://files.pythonhosted.org/packages/0c/b7/ecfdce6368cc3664d301f7f52db4fe1004aa7da7a12c4a9bf1de534ff6ab/ziglang-0.13.0-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64.whl', sha256: '3ce0c9f16547e5d61b32e0d226926e9a2552ef4b91fccf7ab5ea1a623a77824b', sizeMB: 77, format: 'zip' }], exe: 'ziglang/zig', tests: zigTests('ziglang/zig') },
    },
  },
  {
    id: 'pwsh', name: 'PowerShell', version: '7.6.10',
    source: 'Microsoft — github.com/PowerShell/PowerShell',
    platforms: {
      'win32-x64': { artifacts: [{ url: PWSH + 'PowerShell-7.6.10-win-x64.zip', sha256: '7d871531806eb1646264e4bbabd9f0c30c23355591bc756bb9909448c29ae166', sizeMB: 105, format: 'zip' }], exe: 'pwsh.exe', tests: [{ exe: 'pwsh.exe', args: ['-NoLogo', '-NoProfile', '-Command', '6*7'], expect: '42', env: { POWERSHELL_TELEMETRY_OPTOUT: '1' } }] },
      'linux-x64': { artifacts: [{ url: PWSH + 'powershell-7.6.10-linux-x64.tar.gz', sha256: 'e261cabc91c78a9afe8d1e5f24731ab0d38204735ab2ec94b0af55102652e10d', sizeMB: 70, format: 'tar.gz' }], exe: 'pwsh', tests: [{ exe: 'pwsh', args: ['-NoLogo', '-NoProfile', '-Command', '6*7'], expect: '42', env: { POWERSHELL_TELEMETRY_OPTOUT: '1' } }] },
    },
  },
  {
    id: 'ruby', name: 'Ruby', version: '3.4',
    source: 'RubyInstaller for Windows (github.com/oneclick/rubyinstaller2)',
    platforms: {
      'win32-x64': { artifacts: [{ url: 'https://github.com/oneclick/rubyinstaller2/releases/download/RubyInstaller-3.4.9-1/rubyinstaller-3.4.9-1-x64.7z', sha256: '4375268618b61dadf53bf8e54beaca74ea30580c90d3c47ea9f2a134bd3e494e', sizeMB: 16, format: '7z', strip: 1 }], exe: 'bin/ruby.exe', tests: [{ exe: 'bin/ruby.exe', args: ['--disable-gems', '-e', 'puts 6*7'], expect: '42' }] },
    },
  },
  ...PINNED,
];
