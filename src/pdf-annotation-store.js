import {cleanPDFMarks} from './pdf-marks.js';
const drafts=new Map();
export function annotationStore(db, userId, path, device) {
  const key = userId + '|' + path;
  const empty = () => ({marks: [], version: 0});
  const query = fields => db.from('pdf_annotations').select(fields).eq('user_id', userId).eq('file_path', path).maybeSingle();
  async function remember(value) {
    await device?.saveAnnotation(path, value);
    return value;
  }
  return {
    draft: () => drafts.get(key),
    keep(value) {drafts.set(key, structuredClone(value));},
    clear() {drafts.delete(key);},
    async load() {
      if (!db || !userId) return empty();
      const cached = await device?.readAnnotation(path);
      if (cached && globalThis.navigator?.onLine === false) return cached;
      try {
        if (cached) {
          const {data, error} = await query('version');
          if (error) throw error;
          if ((data?.version ?? 0) === cached.version) return cached;
        }
        const {data, error} = await query('marks,version');
        if (error) throw error;
        return remember(data || empty());
      } catch (error) {
        if (cached) return cached;
        throw error;
      }
    },
    async save(marks, version) {
      if (!db || !userId) throw Error('请先登录 / Sign in first');
      const {data, error} = await db.rpc('save_pdf_annotations', {p_file_path: path, p_marks: marks, p_version: version});
      if (!error) {
        drafts.delete(key);
        return remember(data);
      }
      const current = await query('marks,version');
      if (!current.error && current.data && JSON.stringify(cleanPDFMarks(current.data.marks)) === JSON.stringify(cleanPDFMarks(marks))) {
        drafts.delete(key);
        return remember(current.data);
      }
      throw error;
    }
  };
}
export function clearAnnotationDrafts(owner){for(const key of drafts.keys())if(key.startsWith(owner+'|'))drafts.delete(key);}

if(typeof window!=='undefined')window.addEventListener('beforeunload',event=>{if(drafts.size){event.preventDefault();event.returnValue='';}});
