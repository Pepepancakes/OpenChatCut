// Wording of the folder "Test" results, shared by the storage-root and media-folder probes.
// Kept free of imports: data-dir.ts resolves before the keystore, so it cannot read the
// interface language itself and its callers pass the wording in.
export interface DirProbeText {
  readonly unset: (dir: string) => string;
  readonly notAbsolute: string;
  readonly writable: (dir: string) => string;
  readonly notWritable: (reason: string) => string;
  readonly failed: string;
}

export const DIR_PROBE_TEXT: { readonly zh: DirProbeText; readonly en: DirProbeText } = {
  zh: {
    unset: (dir) => `未设置 · 使用默认目录 ${dir}`,
    notAbsolute: '必须是绝对路径（可用 ~/ 开头）',
    writable: (dir) => `目录可写 · ${dir}`,
    notWritable: (reason) => `目录不可写 · ${reason}`,
    failed: '目录检查失败',
  },
  en: {
    unset: (dir) => `Not set · Using the default folder ${dir}`,
    notAbsolute: 'Enter a full path (it may start with ~/)',
    writable: (dir) => `Folder is writable · ${dir}`,
    notWritable: (reason) => `Folder is not writable · ${reason}`,
    failed: 'Folder check failed',
  },
};
