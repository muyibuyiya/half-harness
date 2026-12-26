import fs from 'node:fs';
import { cleanPreset, problems, type Library, type PresetAction } from '../../shared/ensemblePresets';
import type { HarnessConfig } from './types';

export class PresetStore {
  constructor(private file: string) {}
  private read(): Library {
    if (!fs.existsSync(this.file)) return { revision: 0, items: [] };
    const data: Library = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (!Number.isSafeInteger(data.revision) || !Array.isArray(data.items))
      throw Error('Invalid preset library');
    const items = data.items.map(cleanPreset);
    if (new Set(items.map((p) => p.id)).size !== items.length) throw Error('Duplicate preset IDs');
    return { revision: data.revision, items };
  }
  private write(data: Library) {
    data.revision++;
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
  }
  removeProject(project: string) {
    const data = this.read();
    const items = data.items.filter((p) => p.projectId !== project);
    if (items.length !== data.items.length) this.write({ ...data, items });
  }
  act(project: string | null, action: PresetAction, cfg: HarnessConfig): Library {
    const data = this.read();
    if (action.type !== 'list') {
      if (action.revision !== data.revision) throw Error('Preset library changed. Reopen to refresh.');
      const id = action.type === 'save' ? action.preset.id : action.id;
      const old = data.items.find((p) => p.id === id);
      if (old?.projectId && old.projectId !== project) throw Error('Different project');
      if (action.type === 'delete' && old) data.items = data.items.filter((p) => p !== old);
      else if (action.type === 'save') {
        const p = cleanPreset(action.preset);
        if ((p.projectId && p.projectId !== project) || problems(p, cfg).length)
          throw Error('Check project, model and prompt settings.');
        if (old) data.items[data.items.indexOf(old)] = p;
        else data.items.unshift(p);
      } else throw Error('Unknown preset');
      this.write(data);
    }
    return {
      revision: data.revision,
      items: data.items.filter((p) => !p.projectId || p.projectId === project)
    };
  }
}
