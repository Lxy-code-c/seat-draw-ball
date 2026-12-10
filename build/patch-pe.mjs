// 在 Linux/macOS 上给 Windows exe 写入图标与版本信息（纯 JS，不需要 wine）。
// 用法：node patch-pe.mjs <exe> <icon.ico> <版本，如 3.4.1> [FileDescription]
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit';
import fs from 'node:fs';

const [exePath, icoPath, ver = '0.0.0', desc = 'Seat Draw Widget (抽取座号)'] = process.argv.slice(2);
if (!exePath || !icoPath) {
  console.error('用法: node patch-pe.mjs <exe> <icon.ico> [版本]');
  process.exit(2);
}
const parts = ver.split('.').map((n) => parseInt(n, 10) || 0);

const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = NtExecutableResource.from(exe);

// Electron 自带一张版本信息表，不去掉的话资源管理器会显示 "Electron <版本>"
res.entries = res.entries.filter((e) => e.type !== 16);

const icons = Data.IconFile.from(fs.readFileSync(icoPath)).icons;
Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  icons.map((i) => i.data)
);

const vi = Resource.VersionInfo.createEmpty();
vi.setFileVersion(parts[0], parts[1], parts[2], 0);
vi.setProductVersion(parts[0], parts[1], parts[2], 0);
vi.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    CompanyName: 'Lxy-code-c',
    FileDescription: desc,
    FileVersion: ver,
    InternalName: 'SeatDraw',
    LegalCopyright: 'MIT License',
    OriginalFilename: 'SeatDraw.exe',
    ProductName: '抽取座号',
    ProductVersion: ver,
  }
);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('已写入图标与版本信息: ' + exePath + ' -> ' + ver);
