import type { LabDefinition, StageDefinition } from './lab-schema';

export interface PubResult { ok: boolean; lines: string[]; installed: string[] }

/** The only command the Terminal accepts: `flutter pub add <package> [<package>...]`. */
export function runTerminal(command: string, lab: Pick<LabDefinition, 'packages' | 'appPackage'>, stage: Pick<StageDefinition, 'allowedPackages'>, installed: string[]): PubResult {
  const cmd = command.trim().replace(/\s+/g, ' ');
  const m = /^flutter pub add ((?:[a-z0-9_]+ ?)+)$/.exec(cmd);
  if (!m) {
    return { ok: false, installed, lines: [cmd ? `arch-lab: only "flutter pub add <package>" is available in this terminal.` : ''] };
  }
  const names = m[1].trim().split(' ');
  const lines: string[] = [];
  const next = [...installed];
  const added: string[] = [];
  for (const n of names) {
    const info = lab.packages[n];
    if (!info) {
      return { ok: false, installed, lines: [
        'Resolving dependencies...',
        `Because ${lab.appPackage} depends on ${n} any which doesn't exist (could not find package ${n} at https://pub.dev), version solving failed.`,
      ] };
    }
    if (!stage.allowedPackages.includes(n) && !installed.includes(n)) {
      return { ok: false, installed, lines: [`arch-lab: "${n}" is not part of this stage. Packages for this stage: ${stage.allowedPackages.join(', ') || '(none)'}.`] };
    }
    if (installed.includes(n)) lines.push(`"${n}" is already in "dependencies". Will try to update the constraint.`);
    else { next.push(n); added.push(n); }
  }
  lines.push('Resolving dependencies...', 'Downloading packages...');
  let changed = 0;
  for (const n of added) {
    lines.push(`+ ${n} ${lab.packages[n].version}`);
    changed++;
    for (const extra of lab.packages[n].adds ?? []) { lines.push(extra); changed++; }
  }
  lines.push(changed ? `Changed ${changed} ${changed === 1 ? 'dependency' : 'dependencies'}!` : 'Got dependencies!');
  return { ok: true, lines, installed: next };
}

export function renderPubspec(lab: Pick<LabDefinition, 'packages' | 'appPackage'>, installed: string[]): string {
  const deps = installed.filter((n) => lab.packages[n]).sort().map((n) => `  ${n}: ^${lab.packages[n].version}`);
  return [
    `name: ${lab.appPackage}`,
    `description: "${lab.appPackage} (arch-lab)"`,
    `publish_to: 'none'`,
    `version: 1.0.0+1`,
    ``,
    `environment:`,
    `  sdk: ^3.6.0`,
    ``,
    `dependencies:`,
    `  flutter:`,
    `    sdk: flutter`,
    `  cupertino_icons: ^1.0.8`,
    ...deps,
    ``,
    `dev_dependencies:`,
    `  flutter_test:`,
    `    sdk: flutter`,
    `  flutter_lints: ^5.0.0`,
    ``,
    `flutter:`,
    `  uses-material-design: true`,
    ``,
  ].join('\n');
}
